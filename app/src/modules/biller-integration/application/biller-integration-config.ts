import { BillerResilienceConfig } from '../resilience/resilient-biller-adapter';

// The billers PayLink has a real adapter for. TESTBILLER is the C6 proof
// adapter: its only application footprint is inside Biller Integration plus
// its BILLER_TESTBILLER_* configuration (US-29, NFR-4).
export const KNOWN_BILLER_CODES = [
  'ELECTROCO',
  'AQUACO',
  'TOPUPNET',
  'TESTBILLER',
] as const;
export type KnownBillerCode = (typeof KNOWN_BILLER_CODES)[number];

export interface BillerConnectionConfig extends BillerResilienceConfig {
  readonly code: KnownBillerCode;
  readonly baseUrl: string;
  // The longest the biller may take to answer one HTTP request.
  readonly timeoutMs: number;
  // Where TopUpNet reports its result later; null for the other billers.
  readonly callbackUrl: string | null;
  readonly apiVersion?: 'v1' | 'v2';
  readonly signingKey?: string;
}

export interface BillerIntegrationConfig {
  readonly billers: readonly BillerConnectionConfig[];
}

// Reads the biller settings from the environment (Q46). Nothing has a default
// in code: a missing or invalid value stops the start-up and names the variable.
// The message never repeats the value it was given, so a secret pasted into the
// wrong variable does not end up in a log.
export function loadBillerIntegrationConfig(env: NodeJS.ProcessEnv): BillerIntegrationConfig {
  const listed = (env.BILLERS_ENABLED ?? '')
    .split(',')
    .map((code) => code.trim().toUpperCase())
    .filter((code) => code.length > 0);
  if (listed.length === 0) {
    throw new Error(
      `BILLERS_ENABLED is required: list the billers to enable, from ${KNOWN_BILLER_CODES.join(', ')}`,
    );
  }

  const seen = new Set<string>();
  const billers = listed.map((code) => {
    if (!isKnownBillerCode(code)) {
      throw new Error(
        `BILLERS_ENABLED names an unknown biller "${code}"; known billers: ${KNOWN_BILLER_CODES.join(', ')}`,
      );
    }
    if (seen.has(code)) {
      throw new Error(`BILLERS_ENABLED lists ${code} more than once`);
    }
    seen.add(code);
    return readBiller(env, code);
  });

  return { billers };
}

function isKnownBillerCode(code: string): code is KnownBillerCode {
  return (KNOWN_BILLER_CODES as readonly string[]).includes(code);
}

function readBiller(env: NodeJS.ProcessEnv, code: KnownBillerCode): BillerConnectionConfig {
  const setting = (name: string): string => {
    const key = `BILLER_${code}_${name}`;
    const raw = env[key];
    if (raw === undefined || raw.trim() === '') {
      throw new Error(`${key} is required and has no default`);
    }
    return raw.trim();
  };
  const url = (name: string): string => {
    const value = setting(name);
    if (!isHttpUrl(value)) {
      throw new Error(`BILLER_${code}_${name} must be an http or https URL`);
    }
    return value;
  };
  const integer = (name: string, minimum: number): number => {
    const value = setting(name);
    if (!/^-?\d+$/.test(value) || Number(value) < minimum) {
      throw new Error(`BILLER_${code}_${name} must be a whole number of at least ${minimum}`);
    }
    return Number(value);
  };

  const base: BillerConnectionConfig = {
    code,
    baseUrl: url('BASE_URL'),
    timeoutMs: integer('TIMEOUT_MS', 1),
    callbackUrl: code === 'TOPUPNET' ? url('CALLBACK_URL') : null,
    maxConcurrent: integer('MAX_CONCURRENT', 1),
    queueSize: integer('QUEUE_SIZE', 0),
    breakerFailureThreshold: integer('BREAKER_FAILURE_THRESHOLD', 1),
    breakerHalfOpenAfterMs: integer('BREAKER_HALF_OPEN_AFTER_MS', 1),
    retryAttempts: integer('RETRY_ATTEMPTS', 0),
    retryBaseDelayMs: integer('RETRY_BASE_DELAY_MS', 0),
  };

  if (code !== 'ELECTROCO') {
    return base;
  }

  const rawVersion = env.BILLER_ELECTROCO_API_VERSION?.trim();
  if (!rawVersion) {
    return base;
  }
  if (rawVersion !== 'v1' && rawVersion !== 'v2') {
    throw new Error('BILLER_ELECTROCO_API_VERSION must be v1 or v2');
  }
  if (rawVersion === 'v2') {
    const signingKey = setting('SIGNING_KEY');
    return { ...base, apiVersion: 'v2', signingKey };
  }
  return { ...base, apiVersion: 'v1' };
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}
