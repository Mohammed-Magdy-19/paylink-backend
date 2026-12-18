import type { TransactionContext } from '../../../../shared/db';

export const RETRY_ATTEMPT_REPOSITORY = Symbol('RETRY_ATTEMPT_REPOSITORY');

export interface RetryAttemptRecord {
  readonly id: string;
  readonly paymentId: string;
  readonly attemptNumber: number;
  readonly scheduledAt: Date;
  readonly executedAt: Date | null;
  readonly outcome: string | null;
}

export interface AdvisoryLockResult<T> {
  readonly ran: boolean;
  readonly value?: T;
}

export interface RetryAttemptRepository {
  scheduleAttempts(
    attempts: readonly RetryAttemptRecord[],
    tx: TransactionContext,
  ): Promise<void>;
  listByPaymentId(
    paymentId: string,
    tx?: TransactionContext,
  ): Promise<readonly RetryAttemptRecord[]>;
  findDueAttempts(
    now: Date,
    tx?: TransactionContext,
  ): Promise<readonly RetryAttemptRecord[]>;
  markExecuted(
    attemptId: string,
    executedAt: Date,
    outcome: string,
    tx: TransactionContext,
  ): Promise<void>;
  cancelPendingForPayment(
    paymentId: string,
    executedAt: Date,
    outcome: string,
    tx: TransactionContext,
  ): Promise<void>;
  runWithAdvisoryLock<T>(
    lockKey: string,
    work: () => Promise<T>,
  ): Promise<AdvisoryLockResult<T>>;
}
