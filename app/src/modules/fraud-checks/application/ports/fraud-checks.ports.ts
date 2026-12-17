import { Money } from '../../../../shared';
import {
  AccountVerificationLevel,
  FraudAccountStatus,
  FraudLimitsConfig,
} from '../../domain/fraud-check.types';

export const FRAUD_CONFIG_PROVIDER = Symbol('FRAUD_CONFIG_PROVIDER');
export const FRAUD_ACCOUNT_READER = Symbol('FRAUD_ACCOUNT_READER');
export const PAYMENT_ACTIVITY_READER = Symbol('PAYMENT_ACTIVITY_READER');
export const VELOCITY_BLOCK_STORE = Symbol('VELOCITY_BLOCK_STORE');
export const FRAUD_HANDLERS = Symbol('FRAUD_HANDLERS');

export interface FraudAccountSnapshot {
  readonly accountId: string;
  readonly verificationLevel: AccountVerificationLevel;
  readonly status: FraudAccountStatus;
}

export interface FraudConfigProvider {
  getLimitsConfig(): Promise<FraudLimitsConfig>;
}

export interface FraudAccountReader {
  getAccountForFraudCheck(accountId: string): Promise<FraudAccountSnapshot>;
}

export interface PaymentActivityReader {
  getDailyBillTotal(
    accountId: string,
    dayStartUtc: Date,
    dayEndUtc: Date,
  ): Promise<Money>;
  countRecentAttempts(
    accountId: string,
    windowStartUtc: Date,
    atUtc: Date,
  ): Promise<number>;
}

export interface VelocityBlockStore {
  getBlockedUntil(accountId: string): Promise<Date | null>;
  recordBlock(accountId: string, blockedUntil: Date): Promise<void>;
}
