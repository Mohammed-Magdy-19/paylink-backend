import { Test } from '@nestjs/testing';
import { PrismaService } from '../../../../src/shared/db';
import {
  IllegalTransitionError,
  PaymentProcessingModule,
  PaymentStateService,
  PaymentStatus,
  PaymentTransitionEvent,
} from '@modules/payment-processing';

describe('PaymentProcessingModule (Nest DI)', () => {
  it('resolves PaymentStateService and enforces state machine rules via DI', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PaymentProcessingModule],
    }).compile();

    const service = moduleRef.get(PaymentStateService);
    const t0 = new Date('2026-12-16T10:00:00.000Z');
    const t1 = new Date('2026-12-16T10:00:01.000Z');
    const t2 = new Date('2026-12-16T10:00:02.000Z');

    await service.createPayment({ paymentId: 'pay-di-1', at: t0 });
    await service.transition({
      paymentId: 'pay-di-1',
      toState: PaymentStatus.FundsHeld,
      event: PaymentTransitionEvent.FUNDS_HELD,
      at: t1,
    });

    await expect(
      service.transition({
        paymentId: 'pay-di-1',
        toState: PaymentStatus.Completed,
        event: PaymentTransitionEvent.BILLER_CONFIRMED,
        at: t2,
      }),
    ).rejects.toThrow(IllegalTransitionError);

    const history = await service.getHistory('pay-di-1');
    expect(history).toHaveLength(2);

    await moduleRef.close();
  });

  it('wires real biller adapters when useRealBillersFromEnv is true', async () => {
    const savedEnv = { ...process.env };
    try {
      process.env.BILLERS_ENABLED = 'ELECTROCO';
      process.env.BILLER_ELECTROCO_BASE_URL = 'http://localhost:4001';
      process.env.BILLER_ELECTROCO_TIMEOUT_MS = '3000';
      process.env.BILLER_ELECTROCO_MAX_CONCURRENT = '10';
      process.env.BILLER_ELECTROCO_QUEUE_SIZE = '0';
      process.env.BILLER_ELECTROCO_BREAKER_FAILURE_THRESHOLD = '5';
      process.env.BILLER_ELECTROCO_BREAKER_HALF_OPEN_AFTER_MS = '30000';
      process.env.BILLER_ELECTROCO_RETRY_ATTEMPTS = '2';
      process.env.BILLER_ELECTROCO_RETRY_BASE_DELAY_MS = '200';

      const moduleRef = await Test.createTestingModule({
        imports: [
          PaymentProcessingModule.register({
            useInMemory: true,
            useRealBillersFromEnv: true,
          }),
        ],
      })
        .overrideProvider(PrismaService)
        .useValue({})
        .compile();

      expect(moduleRef.get(PaymentStateService)).toBeDefined();
      await moduleRef.close();
    } finally {
      process.env = savedEnv;
    }
  });
});
