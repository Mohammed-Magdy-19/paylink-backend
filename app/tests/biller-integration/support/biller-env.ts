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
