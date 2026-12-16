import { Test } from '@nestjs/testing';
import {
  CONFIG_STORE,
  ConfigEntry,
  InMemoryConfigStore,
  Money,
} from '../../../../src/shared';
import {
  FeeCalculatorService,
  FeesCommissionsModule,
  toFeeQuoteResponseDto,
} from '@modules/fees-commissions';

const TEST_CONFIG_ENTRIES: ConfigEntry[] = [
  { key: 'fee.fixed', value: '2.50', valueType: 'money' },
  { key: 'fee.mobile.rate', value: '0.015', valueType: 'rate' },
  { key: 'fee.mobile.minimum', value: '1.00', valueType: 'money' },
  { key: 'fee.internet.threshold', value: '200.00', valueType: 'money' },
  { key: 'fee.internet.low', value: '2.00', valueType: 'money' },
  { key: 'fee.internet.high', value: '4.00', valueType: 'money' },
  { key: 'commission.agent.rate', value: '0.40', valueType: 'rate' },
];

describe('Fees & Commissions API & Nest DI', () => {
  it('test_fee_quote_response_uses_money_strings', () => {
    const dto = toFeeQuoteResponseDto({
      fee: Money.fromString('2.50'),
      total: Money.fromString('352.50'),
      appliedStrategy: 'FIXED',
    });

    expect(dto).toEqual({
      fee: '2.50',
      total: '352.50',
      appliedStrategy: 'FIXED',
    });
    expect(typeof dto.fee).toBe('string');
    expect(typeof dto.total).toBe('string');
  });

  it('test_fee_calculator_resolves_through_nest_di', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [FeesCommissionsModule],
    })
      .overrideProvider(CONFIG_STORE)
      .useValue(new InMemoryConfigStore(TEST_CONFIG_ENTRIES))
      .compile();

    const calculator = moduleRef.get(FeeCalculatorService);
    const quote = await calculator.quoteFee({
      serviceType: 'ELECTRICITY',
      billerCode: 'ELECTROCO',
      billAmount: Money.fromString('350.00'),
      at: new Date('2026-12-05T12:00:00.000Z'),
    });

    expect(quote.fee.toString()).toBe('2.50');
    expect(quote.total.toString()).toBe('352.50');

    await moduleRef.close();
  });
});
