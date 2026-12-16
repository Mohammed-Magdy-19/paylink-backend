import { Inject, Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Money } from '../../src/shared';
import {
  BILLER_ADAPTER_FACTORY,
  BillerAdapterFactory,
  BillerIntegrationModule,
  FakeBillerAdapter,
} from '../../src/modules/biller-integration';
import { captureAsync } from './capture-async';

const METER = { meterNumber: '123456' };

// Stands in for B4a: it sees the factory only through the public entry.
@Injectable()
class PayBillConsumer {
  constructor(
    @Inject(BILLER_ADAPTER_FACTORY)
    private readonly billers: BillerAdapterFactory,
  ) {}

  async pay(billerCode: string, paymentReference: string) {
    const adapter = this.billers.resolve(billerCode);
    if (!(await adapter.isAvailable())) {
      return { status: 'UNAVAILABLE' as const };
    }
    return adapter.pay({
      billerCode,
      paymentReference,
      idempotencyKey: `key-${paymentReference}`,
      fields: METER,
      amount: Money.fromString('122.50'),
    });
  }
}

function consumerModuleWith(fake: FakeBillerAdapter) {
  @Module({
    imports: [BillerIntegrationModule.register([fake])],
    providers: [PayBillConsumer],
  })
  class ConsumerModule {}
  return ConsumerModule;
}

describe('BillerIntegrationModule', () => {
  it('test_module_provides_a_factory_that_resolves_the_registered_adapters', async () => {
    const electro = new FakeBillerAdapter('ELECTROCO');
    const aqua = new FakeBillerAdapter('AQUACO');

    const outcome = await captureAsync(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [BillerIntegrationModule.register([electro, aqua])],
      }).compile();
      return moduleRef.get<BillerAdapterFactory>(BILLER_ADAPTER_FACTORY);
    });

    expect(outcome.kind).toBe('value');
    if (outcome.kind === 'value') {
      expect(outcome.value.resolve('ELECTROCO')).toBe(electro);
      expect(outcome.value.resolve('AQUACO')).toBe(aqua);
    }
  });

  it('test_module_with_no_adapters_compiles_and_resolves_nothing', async () => {
    const outcome = await captureAsync(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [BillerIntegrationModule.register([])],
      }).compile();
      return moduleRef.get<BillerAdapterFactory>(BILLER_ADAPTER_FACTORY);
    });

    expect(outcome.kind).toBe('value');
    if (outcome.kind === 'value') {
      expect(() => outcome.value.resolve('ELECTROCO')).toThrow();
    }
  });

  it('test_module_rejects_two_adapters_with_the_same_biller_code', () => {
    const duplicate = [
      new FakeBillerAdapter('ELECTROCO'),
      new FakeBillerAdapter('ELECTROCO'),
    ];

    expect(() => BillerIntegrationModule.register(duplicate)).toThrow(
      'ELECTROCO',
    );
  });

  it('test_module_lets_a_consumer_pay_through_the_injected_factory_and_the_fake', async () => {
    const fake = new FakeBillerAdapter('ELECTROCO');
    const moduleRef = await Test.createTestingModule({
      imports: [consumerModuleWith(fake)],
    }).compile();
    const consumer = moduleRef.get(PayBillConsumer);

    const first = await captureAsync(() => consumer.pay('ELECTROCO', 'PAY-1'));
    const replay = await captureAsync(() => consumer.pay('ELECTROCO', 'PAY-1'));

    expect(first).toEqual({
      kind: 'value',
      value: { status: 'CONFIRMED', billerTransactionId: 'FAKE-TX-1' },
    });
    expect(replay).toEqual(first);
    expect(fake.processedCount('PAY-1')).toBe(1);
    expect(fake.payRequests).toHaveLength(2);
  });

  it('test_module_consumer_sees_an_unavailable_biller_before_any_payment', async () => {
    const fake = new FakeBillerAdapter('ELECTROCO');
    fake.setAvailable(false);
    const moduleRef = await Test.createTestingModule({
      imports: [consumerModuleWith(fake)],
    }).compile();
    const consumer = moduleRef.get(PayBillConsumer);

    const outcome = await captureAsync(() => consumer.pay('ELECTROCO', 'PAY-2'));

    expect(outcome).toEqual({ kind: 'value', value: { status: 'UNAVAILABLE' } });
    expect(fake.payRequests).toHaveLength(0);
  });

  // US-15 / FR-15: billers with different capabilities behave the same through
  // one interface. The consumer code below never branches on the biller.
  it('test_three_billers_same_interface', async () => {
    const electro = new FakeBillerAdapter('ELECTROCO').addBill(METER, {
      billReference: 'EL-1',
      customerName: 'Mona Adel',
      amountDue: Money.fromString('122.50'),
    });
    const aqua = new FakeBillerAdapter('AQUACO')
      .addBill(METER, {
        billReference: 'AQ-1',
        customerName: null,
        amountDue: Money.fromString('80.00'),
      })
      .willPay({ status: 'REFUSED', reason: 'AMOUNT_MISMATCH' });
    const topUp = new FakeBillerAdapter('TOPUPNET', {
      supportsInquiry: false,
    }).willPay({ status: 'ACCEPTED', billerTransactionId: 'TN-1' });
    const moduleRef = await Test.createTestingModule({
      imports: [BillerIntegrationModule.register([electro, aqua, topUp])],
    }).compile();
    const factory = moduleRef.get<BillerAdapterFactory>(BILLER_ADAPTER_FACTORY);

    const results = await Promise.all(
      ['ELECTROCO', 'AQUACO', 'TOPUPNET'].map(async (code) => {
        const adapter = factory.resolve(code);
        const inquiry = await captureAsync(() =>
          adapter.inquiry({ billerCode: code, fields: METER }),
        );
        const paid = await adapter.pay({
          billerCode: code,
          paymentReference: `PAY-${code}`,
          idempotencyKey: `key-${code}`,
          fields: METER,
          amount: Money.fromString('50.00'),
        });
        return { code, inquiry: inquiry.kind, paid: paid.status };
      }),
    );

    expect(results).toEqual([
      { code: 'ELECTROCO', inquiry: 'value', paid: 'CONFIRMED' },
      { code: 'AQUACO', inquiry: 'value', paid: 'REFUSED' },
      { code: 'TOPUPNET', inquiry: 'error', paid: 'ACCEPTED' },
    ]);
  });

  // US-15 / NFR-3 at the port level: one biller down leaves another untouched.
  // The circuit breaker itself arrives with C2b.
  it('test_one_biller_unavailable_does_not_affect_another_biller', async () => {
    const electro = new FakeBillerAdapter('ELECTROCO');
    const aqua = new FakeBillerAdapter('AQUACO');
    electro.setAvailable(false);
    const moduleRef = await Test.createTestingModule({
      imports: [BillerIntegrationModule.register([electro, aqua])],
    }).compile();
    const factory = moduleRef.get<BillerAdapterFactory>(BILLER_ADAPTER_FACTORY);

    const electroUp = await factory.resolve('ELECTROCO').isAvailable();
    const aquaUp = await factory.resolve('AQUACO').isAvailable();
    const aquaPaid = await factory.resolve('AQUACO').pay({
      billerCode: 'AQUACO',
      paymentReference: 'PAY-AQ',
      idempotencyKey: 'key-PAY-AQ',
      fields: METER,
      amount: Money.fromString('80.00'),
    });

    expect(electroUp).toBe(false);
    expect(aquaUp).toBe(true);
    expect(aquaPaid.status).toBe('CONFIRMED');
  });

  it('test_module_consumer_gets_biller_unavailable_for_an_unregistered_biller', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [consumerModuleWith(new FakeBillerAdapter('ELECTROCO'))],
    }).compile();
    const consumer = moduleRef.get(PayBillConsumer);

    const outcome = await captureAsync(() => consumer.pay('NOSUCH', 'PAY-3'));

    expect(outcome.kind).toBe('error');
    if (outcome.kind === 'error') {
      expect((outcome.error as { code?: string }).code).toBe(
        'BILLER_UNAVAILABLE',
      );
    }
  });
});
