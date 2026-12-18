import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../../shared/db';
import {
  AdvisoryLockResult,
  RetryAttemptRecord,
  RetryAttemptRepository,
} from '../application/ports/retry-attempt.repository.port';

@Injectable()
export class InMemoryRetryAttemptRepository implements RetryAttemptRepository {
  private readonly attempts = new Map<string, RetryAttemptRecord>();
  private readonly activeLocks = new Set<string>();

  async scheduleAttempts(
    attempts: readonly RetryAttemptRecord[],
    tx: TransactionContext,
  ): Promise<void> {
    void tx;
    for (const attempt of attempts) {
      this.attempts.set(attempt.id, attempt);
    }
  }

  async listByPaymentId(
    paymentId: string,
    tx?: TransactionContext,
  ): Promise<readonly RetryAttemptRecord[]> {
    void tx;
    return [...this.attempts.values()]
      .filter((attempt) => attempt.paymentId === paymentId)
      .sort((a, b) => a.attemptNumber - b.attemptNumber);
  }

  async findDueAttempts(
    now: Date,
    tx?: TransactionContext,
  ): Promise<readonly RetryAttemptRecord[]> {
    void tx;
    const cutoff = now.getTime();
    return [...this.attempts.values()]
      .filter(
        (attempt) =>
          attempt.executedAt === null &&
          attempt.scheduledAt.getTime() <= cutoff,
      )
      .sort((a, b) => {
        const diff = a.scheduledAt.getTime() - b.scheduledAt.getTime();
        return diff !== 0 ? diff : a.attemptNumber - b.attemptNumber;
      });
  }

  async markExecuted(
    attemptId: string,
    executedAt: Date,
    outcome: string,
    tx: TransactionContext,
  ): Promise<void> {
    void tx;
    const existing = this.attempts.get(attemptId);
    if (!existing) {
      throw new Error(`Retry attempt not found: ${attemptId}`);
    }
    this.attempts.set(attemptId, {
      ...existing,
      executedAt,
      outcome,
    });
  }

  async cancelPendingForPayment(
    paymentId: string,
    executedAt: Date,
    outcome: string,
    tx: TransactionContext,
  ): Promise<void> {
    void tx;
    for (const [id, attempt] of this.attempts.entries()) {
      if (attempt.paymentId === paymentId && attempt.executedAt === null) {
        this.attempts.set(id, {
          ...attempt,
          executedAt,
          outcome,
        });
      }
    }
  }

  async runWithAdvisoryLock<T>(
    lockKey: string,
    work: () => Promise<T>,
  ): Promise<AdvisoryLockResult<T>> {
    if (this.activeLocks.has(lockKey)) {
      return { ran: false };
    }
    this.activeLocks.add(lockKey);
    try {
      const value = await work();
      return { ran: true, value };
    } finally {
      this.activeLocks.delete(lockKey);
    }
  }
}
