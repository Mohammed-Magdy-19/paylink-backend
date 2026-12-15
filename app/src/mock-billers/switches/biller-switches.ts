export const BILLER_MODES = ['NORMAL', 'DOWN', 'ERROR'] as const;

export type BillerMode = (typeof BILLER_MODES)[number];

// Letters, digits, underscore and hyphen, for example AQ-OVERPAY or EL_ALREADY_PAID.
export const ERROR_CODE_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export interface SwitchValues {
  // Milliseconds to wait before a business endpoint answers.
  delayMs: number;
  // NORMAL answers as the contract says, DOWN answers 503 everywhere,
  // ERROR makes the biller refuse payments with errorCode.
  mode: BillerMode;
  // Biller-specific refusal code used in ERROR mode (null means the biller's default).
  errorCode: string | null;
  // TopUpNet only: send every callback twice with the same callbackId.
  duplicateCallback: boolean;
  // TopUpNet only: send the callback by itself after "accepted".
  autoCallback: boolean;
}

export type SwitchUpdate = Partial<SwitchValues>;

// What a fresh mock biller does: instant, healthy, callback sent by itself.
export const DEFAULT_SWITCH_VALUES: Readonly<SwitchValues> = Object.freeze({
  delayMs: 0,
  mode: 'NORMAL',
  errorCode: null,
  duplicateCallback: false,
  autoCallback: true,
});

function parseWholeNumber(key: string, raw: string): number {
  if (!/^\d+$/.test(raw)) {
    throw new Error(`${key} must be a non-negative whole number, got "${raw}"`);
  }
  return Number(raw);
}

function parseBoolean(key: string, raw: string): boolean {
  if (raw !== 'true' && raw !== 'false') {
    throw new Error(`${key} must be "true" or "false", got "${raw}"`);
  }
  return raw === 'true';
}

function parseMode(key: string, raw: string): BillerMode {
  if (!(BILLER_MODES as readonly string[]).includes(raw)) {
    throw new Error(`${key} must be one of ${BILLER_MODES.join(', ')}, got "${raw}"`);
  }
  return raw as BillerMode;
}

function parseErrorCode(key: string, raw: string): string {
  if (!ERROR_CODE_PATTERN.test(raw)) {
    throw new Error(`${key} must match ${ERROR_CODE_PATTERN}, got "${raw}"`);
  }
  return raw;
}

// Runtime failure switches of one mock biller. State lives in memory only:
// it starts from environment values, changes through /_control/switches and
// goes back to the environment values on reset.
export class BillerSwitches {
  private values: SwitchValues;

  private constructor(private readonly defaults: SwitchValues) {
    this.values = { ...defaults };
  }

  static fromEnv(env: NodeJS.ProcessEnv): BillerSwitches {
    const defaults: SwitchValues = { ...DEFAULT_SWITCH_VALUES };

    if (env.MOCK_DELAY_MS !== undefined) {
      defaults.delayMs = parseWholeNumber('MOCK_DELAY_MS', env.MOCK_DELAY_MS);
    }
    if (env.MOCK_MODE !== undefined) {
      defaults.mode = parseMode('MOCK_MODE', env.MOCK_MODE);
    }
    if (env.MOCK_ERROR_CODE) {
      defaults.errorCode = parseErrorCode('MOCK_ERROR_CODE', env.MOCK_ERROR_CODE);
    }
    if (env.MOCK_DUPLICATE_CALLBACK !== undefined) {
      defaults.duplicateCallback = parseBoolean(
        'MOCK_DUPLICATE_CALLBACK',
        env.MOCK_DUPLICATE_CALLBACK,
      );
    }
    if (env.MOCK_AUTO_CALLBACK !== undefined) {
      defaults.autoCallback = parseBoolean('MOCK_AUTO_CALLBACK', env.MOCK_AUTO_CALLBACK);
    }

    return new BillerSwitches(defaults);
  }

  snapshot(): SwitchValues {
    return { ...this.values };
  }

  // The code a biller refuses with in ERROR mode: the configured one, or the
  // biller's own default when none is configured.
  refusalCode(billerDefault: string): string {
    return this.values.errorCode ?? billerDefault;
  }

  // Changes only the fields that are present. null is a real value for errorCode.
  update(change: SwitchUpdate): SwitchValues {
    const given = Object.fromEntries(
      Object.entries(change).filter(([, value]) => value !== undefined),
    ) as SwitchUpdate;
    this.values = { ...this.values, ...given };
    return this.snapshot();
  }

  reset(): SwitchValues {
    this.values = { ...this.defaults };
    return this.snapshot();
  }
}
