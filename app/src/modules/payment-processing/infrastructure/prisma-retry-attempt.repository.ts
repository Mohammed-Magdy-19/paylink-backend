import { Injectable } from '@nestjs/common';
import {
  getPrismaTransaction,
  PrismaService,
  type TransactionContext,
} from '../../../shared/db';
import {
  AdvisoryLockResult,
  RetryAttemptRecord,
  RetryAttemptRepository,
} from '../application/ports/retry-attempt.repository.port';

@Injectable()
export class PrismaRetryAttemptRepository implements RetryAttemptRepository {
  constructor(private readonly prisma: PrismaService) {}

  async scheduleAttempts(
    attempts: readonly RetryAttemptRecord[],
    tx: TransactionContext,
  ): Promise<void> {
    if (attempts.length === 0) {
      return;
    }
    const client = getPrismaTransaction(tx);
    await client.retryAttempt.createMany({
      data: attempts.map((attempt) => ({
        id: attempt.id,
        paymentId: attempt.paymentId,
        attemptNumber: attempt.attemptNumber,
        scheduledAt: attempt.scheduledAt,
        executedAt: attempt.executedAt,
        outcome: attempt.outcome,
      })),
      skipDuplicates: true,
    });
  }

  async listByPaymentId(
    paymentId: string,
    tx?: TransactionContext,
  ): Promise<readonly RetryAttemptRecord[]> {
    const client = tx ? getPrismaTransaction(tx) : this.prisma;
    const rows = await client.retryAttempt.findMany({
      where: { paymentId },
      orderBy: { attemptNumber: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      paymentId: row.paymentId,
      attemptNumber: row.attemptNumber,
      scheduledAt: row.scheduledAt,
      executedAt: row.executedAt,
      outcome: row.outcome,
    }));
  }

  async findDueAttempts(
    now: Date,
    tx?: TransactionContext,
  ): Promise<readonly RetryAttemptRecord[]> {
    const client = tx ? getPrismaTransaction(tx) : this.prisma;
    const rows = await client.retryAttempt.findMany({
      where: {
        executedAt: null,
        scheduledAt: { lte: now },
      },
      orderBy: [{ scheduledAt: 'asc' }, { attemptNumber: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      paymentId: row.paymentId,
      attemptNumber: row.attemptNumber,
      scheduledAt: row.scheduledAt,
      executedAt: row.executedAt,
      outcome: row.outcome,
    }));
  }

  async markExecuted(
    attemptId: string,
    executedAt: Date,
    outcome: string,
    tx: TransactionContext,
  ): Promise<void> {
    const client = getPrismaTransaction(tx);
    await client.retryAttempt.update({
      where: { id: attemptId },
      data: { executedAt, outcome },
    });
  }

  async cancelPendingForPayment(
    paymentId: string,
    executedAt: Date,
    outcome: string,
    tx: TransactionContext,
  ): Promise<void> {
    const client = getPrismaTransaction(tx);
    await client.retryAttempt.updateMany({
      where: {
        paymentId,
        executedAt: null,
      },
      data: {
        executedAt,
        outcome,
      },
    });
  }

  async runWithAdvisoryLock<T>(
    lockKey: string,
    work: () => Promise<T>,
  ): Promise<AdvisoryLockResult<T>> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ acquired: boolean }>>`
        SELECT pg_try_advisory_xact_lock(hashtext(${lockKey})::bigint) AS acquired
      `;
      if (!rows[0]?.acquired) {
        return { ran: false };
      }
      const value = await work();
      return { ran: true, value };
    });
  }
}
