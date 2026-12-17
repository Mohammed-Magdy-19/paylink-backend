import { loadBillerIntegrationConfig } from '../../src/modules/biller-integration/application/biller-integration-config';

const RESILIENCE = {
  TIMEOUT_MS: '3000',
  MAX_CONCURRENT: '10',
  QUEUE_SIZE: '0',
  BREAKER_FAILURE_THRESHOLD: '5',
  BREAKER_HALF_OPEN_AFTER_MS: '30000',
  RETRY_ATTEMPTS: '2',
  RETRY_BASE_DELAY_MS: '200',
};

export function billerEnv(
  code: string,
  baseUrl: string,
  overrides: Record<string, string | undefined> = {},
): NodeJS.ProcessEnv {
  const values: Record<string, string | undefined> = {
    BASE_URL: baseUrl,
    ...RESILIENCE,
    ...(code === 'TOPUPNET' ? { CALLBACK_URL: 'https://paylink.internal/callbacks/billers/topupnet' } : {}),
    ...overrides,
  };
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => [`BILLER_${code}_${name}`, value]),
  );
}

function fullEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    BILLERS_ENABLED: 'ELECTROCO,AQUACO,TOPUPNET',
    ...billerEnv('ELECTROCO', 'http://electroco.internal:4001'),
    ...billerEnv('AQUACO', 'http://aquaco.internal:4002'),
    ...billerEnv('TOPUPNET', 'http://topupnet.internal:4003'),
    ...overrides,
  };
}

function messageOf(env: NodeJS.ProcessEnv): string {
  try {
    loadBillerIntegrationConfig(env);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'no error';
}

describe('loadBillerIntegrationConfig (Q46)', () => {
  it('test_config_reads_every_enabled_biller_in_the_listed_order', () => {
    const config = loadBillerIntegrationConfig(fullEnv());

    expect(config.billers.map((biller) => biller.code)).toEqual([
      'ELECTROCO',
      'AQUACO',
      'TOPUPNET',
    ]);
    expect(config.billers[0]).toEqual({
      code: 'ELECTROCO',
      baseUrl: 'http://electroco.internal:4001',
      timeoutMs: 3000,
      callbackUrl: null,
      maxConcurrent: 10,
      queueSize: 0,
      breakerFailureThreshold: 5,
      breakerHalfOpenAfterMs: 30000,
      retryAttempts: 2,
      retryBaseDelayMs: 200,
    });
    expect(config.billers[2].callbackUrl).toBe('https://paylink.internal/callbacks/billers/topupnet');
  });

  it('test_config_selects_only_the_billers_named_in_billers_enabled', () => {
    const config = loadBillerIntegrationConfig(fullEnv({ BILLERS_ENABLED: ' topupnet , ELECTROCO ' }));

    expect(config.billers.map((biller) => biller.code)).toEqual(['TOPUPNET', 'ELECTROCO']);
  });

  it('test_config_does_not_need_settings_for_a_biller_that_is_not_enabled', () => {
    const env = { BILLERS_ENABLED: 'ELECTROCO', ...billerEnv('ELECTROCO', 'http://electroco.internal') };

    expect(loadBillerIntegrationConfig(env).billers).toHaveLength(1);
  });

  it.each([
    ['BILLERS_ENABLED', { BILLERS_ENABLED: undefined }],
    ['BILLERS_ENABLED', { BILLERS_ENABLED: '  ' }],
  ])('test_config_requires_%s', (name, overrides) => {
    expect(messageOf(fullEnv(overrides))).toContain(name);
  });

  it('test_config_rejects_an_unknown_biller_code_and_lists_the_known_ones', () => {
    const message = messageOf(fullEnv({ BILLERS_ENABLED: 'ELECTROCO,NILECO' }));

    expect(message).toContain('NILECO');
    expect(message).toContain('ELECTROCO');
  });

  it('test_config_rejects_a_biller_listed_twice', () => {
    expect(messageOf(fullEnv({ BILLERS_ENABLED: 'ELECTROCO,ELECTROCO' }))).toContain('ELECTROCO');
  });

  it.each([
    'BASE_URL',
    'TIMEOUT_MS',
    'MAX_CONCURRENT',
    'QUEUE_SIZE',
    'BREAKER_FAILURE_THRESHOLD',
    'BREAKER_HALF_OPEN_AFTER_MS',
    'RETRY_ATTEMPTS',
    'RETRY_BASE_DELAY_MS',
  ])('test_config_has_no_default_for_%s_and_names_it_when_missing', (setting) => {
    const env = fullEnv({ [`BILLER_AQUACO_${setting}`]: undefined });

    expect(messageOf(env)).toContain(`BILLER_AQUACO_${setting}`);
  });

  it('test_config_requires_the_callback_url_for_topupnet_only', () => {
    expect(messageOf(fullEnv({ BILLER_TOPUPNET_CALLBACK_URL: undefined }))).toContain(
      'BILLER_TOPUPNET_CALLBACK_URL',
    );
    expect(loadBillerIntegrationConfig(fullEnv()).billers[0].callbackUrl).toBeNull();
  });

  it.each([
    ['TIMEOUT_MS', '0'],
    ['TIMEOUT_MS', '-5'],
    ['TIMEOUT_MS', '1.5'],
    ['TIMEOUT_MS', 'fast'],
    ['MAX_CONCURRENT', '0'],
    ['QUEUE_SIZE', '-1'],
    ['BREAKER_FAILURE_THRESHOLD', '0'],
    ['BREAKER_HALF_OPEN_AFTER_MS', '0'],
    ['RETRY_ATTEMPTS', '-1'],
    ['RETRY_BASE_DELAY_MS', '-1'],
    ['RETRY_ATTEMPTS', '2 retries'],
  ])('test_config_rejects_%s_equal_to_%s', (setting, value) => {
    const env = fullEnv({ [`BILLER_ELECTROCO_${setting}`]: value });

    expect(messageOf(env)).toContain(`BILLER_ELECTROCO_${setting}`);
  });

  it.each(['', 'electroco.internal', 'ftp://electroco.internal', 'not a url'])(
    'test_config_rejects_the_base_url_%j',
    (value) => {
      expect(messageOf(fullEnv({ BILLER_ELECTROCO_BASE_URL: value }))).toContain(
        'BILLER_ELECTROCO_BASE_URL',
      );
    },
  );

  it('test_config_allows_zero_retries_and_zero_queue_and_zero_retry_delay', () => {
    const env = fullEnv({
      BILLER_ELECTROCO_RETRY_ATTEMPTS: '0',
      BILLER_ELECTROCO_QUEUE_SIZE: '0',
      BILLER_ELECTROCO_RETRY_BASE_DELAY_MS: '0',
    });

    expect(loadBillerIntegrationConfig(env).billers[0].retryAttempts).toBe(0);
  });

  it('test_config_error_never_repeats_a_value_it_was_given', () => {
    const message = messageOf(fullEnv({ BILLER_ELECTROCO_TIMEOUT_MS: 'super-secret-token' }));

    expect(message).not.toContain('super-secret-token');
  });
});
