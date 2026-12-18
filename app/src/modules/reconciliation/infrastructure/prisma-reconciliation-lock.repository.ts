import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/db';
import type {
  ReconciliationLockRepository,
  ReconciliationLockResult,
} from '../application/ports/reconciliation-lock.repository.port';

export const RECONCILIATION_ADVISORY_LOCK_KEY = [167, 1] as const;

@Injectable()
export class PrismaReconciliationLockRepository
  implements ReconciliationLockRepository
{
  constructor(private readonly prisma: PrismaService) {}

  runWithAdvisoryLock<T>(
    work: () => Promise<T>,
  ): Promise<ReconciliationLockResult<T>> {
    const [namespace, key] = RECONCILIATION_ADVISORY_LOCK_KEY;
    return this.prisma.withPinnedConnection(async (client, discard) => {
      let acquired: boolean;
      try {
        const result = await client.query<{ acquired: boolean }>(
          'SELECT pg_try_advisory_lock($1, $2) AS acquired',
          [namespace, key],
        );
        acquired = result.rows[0]?.acquired === true;
      } catch (error: unknown) {
        discard(toError(error));
        throw error;
      }
      if (!acquired) {
        return { acquired: false };
      }

      let value!: T;
      let workFailed = false;
      let workError: unknown;
      try {
        value = await work();
      } catch (error: unknown) {
        workFailed = true;
        workError = error;
      }

      try {
        const result = await client.query<{ unlocked: boolean }>(
          'SELECT pg_advisory_unlock($1, $2) AS unlocked',
          [namespace, key],
        );
        if (result.rows[0]?.unlocked !== true) {
          throw new Error(
            `PostgreSQL did not release reconciliation advisory lock (${namespace}, ${key})`,
          );
        }
      } catch (unlockError: unknown) {
        discard(toError(unlockError));
        if (workFailed) {
          throw new AggregateError(
            [workError, unlockError],
            'Reconciliation work and advisory lock release both failed',
          );
        }
        throw unlockError;
      }

      if (workFailed) {
        throw workError;
      }
      return { acquired: true, value };
    });
  }
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
