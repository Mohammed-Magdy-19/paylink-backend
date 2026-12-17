import { ErrorCode, Money } from '../../../shared';

export type FraudRuleName =
  | 'MINIMUM_AMOUNT'
  | 'MAXIMUM_AMOUNT'
  | 'DAILY_LIMIT'
  | 'VELOCITY'
  | 'BLOCKED_ACCOUNT';

export type AccountVerificationLevel = 'BASIC' | 'VERIFIED';
export type FraudAccountStatus = 'ACTIVE' | 'BLOCKED';

export interface FraudLimitsConfig {
  readonly singleMin: Money;
  readonly singleMax: Money;
  readonly dailyLimitBasic: Money;
  readonly dailyLimitVerified: Money;
  readonly velocityMaxAttempts: number;
  readonly velocityWindowSeconds: number;
  readonly velocityBlockSeconds: number;
}

export interface FraudCheckInput {
  readonly accountId: string;
  readonly billAmount: Money;
  readonly at: Date;
  readonly verificationLevel: AccountVerificationLevel;
  readonly accountStatus: FraudAccountStatus;
  readonly dailyTotal: Money;
  readonly recentAttemptCount: number;
  readonly velocityBlockedUntil?: Date | null;
}

export interface FraudCheckContext {
  readonly input: FraudCheckInput;
  readonly config: FraudLimitsConfig;
}

export type FraudCheckDecision =
  | { readonly passed: true }
  | {
      readonly passed: false;
      readonly code: ErrorCode;
      readonly rule: FraudRuleName;
      readonly reason: string;
      readonly blockDurationSeconds?: number;
    };
