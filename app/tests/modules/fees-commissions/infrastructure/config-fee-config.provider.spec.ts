import { ConfigEntry, ConfigService, InMemoryConfigStore } from '../../../../src/shared';
import { ConfigFeeConfigProvider } from '../../../../src/modules/fees-commissions/infrastructure/config-fee-config.provider';

const FULL_CONFIG_ENTRIES: ConfigEntry[] = [
  { key: 'fee.fixed', value: '2.50', valueType: 'money' },
  { key: 'fee.mobile.rate', value: '0.015', valueType: 'rate' },
  { key: 'fee.mobile.minimum', value: '1.00', valueType: 'money' },
  { key: 'fee.internet.threshold', value: '200.00', valueType: 'money' },
  { key: 'fee.internet.low', value: '2.00', valueType: 'money' },
  { key: 'fee.internet.high', value: '4.00', valueType: 'money' },
  { key: 'commission.agent.rate', value: '0.40', valueType: 'rate' },
  { key: 'promotion.biller_code', value: 'ELECTROCO', valueType: 'string' },
  {
    key: 'promotion.start_date',
    value: '2026-12-01',
    valueType: 'promotion-date',
  },
  {
    key: 'promotion.end_date',
    value: '2026-12-10',
    valueType: 'promotion-date',
  },
];

describe('ConfigFeeConfigProvider (infrastructure)', () => {
  it('reads fee rules, commission rate, and promotion from ConfigService', async () => {
    const configService = new ConfigService(
      new InMemoryConfigStore(FULL_CONFIG_ENTRIES),
    );
    const provider = new ConfigFeeConfigProvider(configService);

    expect(await provider.getFeeRule('ELECTRICITY')).toEqual({
      strategyType: 'FIXED',
      parameters: { fixedAmount: '2.50' },
    });
    expect(await provider.getFeeRule('WATER')).toEqual({
      strategyType: 'FIXED',
      parameters: { fixedAmount: '2.50' },
    });
    expect(await provider.getFeeRule('MOBILE_TOPUP')).toEqual({
      strategyType: 'PERCENTAGE',
      parameters: { rate: '0.015', minimumFee: '1.00' },
    });
    expect(await provider.getFeeRule('INTERNET')).toEqual({
      strategyType: 'TIERED',
      parameters: { threshold: '200.00', lowFee: '2.00', highFee: '4.00' },
    });
    expect(await provider.getFeeRule('UNKNOWN')).toBeNull();
    expect(await provider.getAgentCommissionRate()).toBe('0.40');
    expect(await provider.getPromotion()).toEqual({
      billerCode: 'ELECTROCO',
      startsAt: new Date('2026-12-01T00:00:00.000Z'),
      endsAt: new Date('2026-12-10T00:00:00.000Z'),
    });
  });

  it('returns null promotion when promotion keys are not configured', async () => {
    const entriesWithoutPromo = FULL_CONFIG_ENTRIES.filter(
      (entry) => !entry.key.startsWith('promotion.'),
    );
    const provider = new ConfigFeeConfigProvider(
      new ConfigService(new InMemoryConfigStore(entriesWithoutPromo)),
    );

    expect(await provider.getPromotion()).toBeNull();
  });
});
