import {
  ConfigEntry,
  ConfigService,
  InMemoryConfigStore,
  Money,
} from '../../src/shared';

const entries: ConfigEntry[] = [
  { key: 'payment.single.min', value: '5.00', valueType: 'money' },
  { key: 'payment.single.max', value: '10000.00', valueType: 'money' },
  { key: 'fee.mobile.rate', value: '0.015', valueType: 'rate' },
  { key: 'velocity.window', value: '60', valueType: 'duration' },
  { key: 'biller.retry.first', value: '1', valueType: 'duration' },
  { key: 'notification.retries', value: '3', valueType: 'integer' },
  {
    key: 'promotion.start_date',
    value: '2026-12-01',
    valueType: 'promotion-date',
  },
  {
    key: 'promotion.biller_code',
    value: 'ELECTROCO',
    valueType: 'string',
  },
];

function createConfigService(configEntries: readonly ConfigEntry[] = entries) {
  return new ConfigService(new InMemoryConfigStore(configEntries));
}

describe('ConfigService', () => {
  it('test_limit_change_without_restart', async () => {
    const store = new InMemoryConfigStore(entries);
    const config = new ConfigService(store);

    await config.getMoney('payment.single.min');
    await store.set('payment.single.min', '6.00', 'money', 'test-user');

    expect(await config.getMoney('payment.single.min')).toEqual(
      Money.fromString('6.00'),
    );
  });

  it('test_missing_config_key_fails_fast', async () => {
    const config = createConfigService(
      entries.filter((entry) => entry.key !== 'payment.single.min'),
    );

    await expect(config.getMoney('payment.single.min')).rejects.toThrow(
      'Missing configuration key: payment.single.min',
    );
  });

  it('test_config_set_rejects_out_of_range', async () => {
    const config = createConfigService();

    await expect(
      config.set('fee.mobile.rate', '1.01', 'test-user'),
    ).rejects.toThrow('outside allowed range');
  });

  it('test_config_min_not_above_max', async () => {
    const config = createConfigService();

    await expect(
      config.set('payment.single.min', '10000.01', 'test-user'),
    ).rejects.toThrow('must not exceed');
  });

  it('test_config_set_rejects_unknown_key', async () => {
    await expect(
      createConfigService().set('unregistered.key', '1', 'test-user'),
    ).rejects.toThrow('Unknown configuration key: unregistered.key');
  });

  it('test_config_getters_return_typed_values', async () => {
    const config = createConfigService();

    expect(await config.getMoney('payment.single.min')).toEqual(
      Money.fromString('5.00'),
    );
    expect(await config.getInteger('notification.retries')).toBe(3);
    expect(await config.getDurationSeconds('biller.retry.first')).toBe(60);
    expect(await config.getRate('fee.mobile.rate')).toBe('0.015');
    expect(await config.getPromotionDate('promotion.start_date')).toEqual(
      new Date('2026-12-01T00:00:00.000Z'),
    );
    expect(await config.getString('promotion.biller_code')).toBe('ELECTROCO');
  });

  it('rejects empty string configuration values', async () => {
    await expect(
      createConfigService().set('promotion.biller_code', '   ', 'test-user'),
    ).rejects.toThrow('must not be empty');
  });
});
