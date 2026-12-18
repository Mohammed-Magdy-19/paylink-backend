import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import {
  PrismaReconciliationLockRepository,
  RECONCILIATION_ADVISORY_LOCK_KEY,
} from '../../../../src/modules/reconciliation';
import {
  PrismaRetryAttemptRepository,
  RETRY_SCHEDULER_LOCK_KEY,
} from '@modules/payment-processing';
import { PrismaService } from '../../../../src/shared/db';
import { deployPrismaMigrations } from '../../../database/prisma-migration.helper';

jest.setTimeout(120_000);

describe('A7 reconciliation advisory lock (two PostgreSQL clients)', () => {
  let container: StartedPostgreSqlContainer;
  let firstPrisma: PrismaService;
  let secondPrisma: PrismaService;
  let firstRepository: PrismaReconciliationLockRepository;
  let secondRepository: PrismaReconciliationLockRepository;
  let c4Repository: PrismaRetryAttemptRepository;

  beforeAll(async () => {
    try {
      container = await new PostgreSqlContainer('postgres:18-alpine').start();
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(
        `PostgreSQL testcontainer failed to start (ensure Docker is running): ${detail}`,
      );
    }
    const connectionUri = container.getConnectionUri();
    deployPrismaMigrations(connectionUri);
    process.env.DATABASE_URL = connectionUri;

    firstPrisma = new PrismaService();
    secondPrisma = new PrismaService();
    await firstPrisma.onModuleInit();
    await secondPrisma.onModuleInit();
    firstRepository = new PrismaReconciliationLockRepository(firstPrisma);
    secondRepository = new PrismaReconciliationLockRepository(secondPrisma);
    c4Repository = new PrismaRetryAttemptRepository(secondPrisma);
  });

  afterAll(async () => {
    await firstPrisma?.onModuleDestroy();
    await secondPrisma?.onModuleDestroy();
    if (container) {
      await container.stop();
    }
  });

  it('test_two_reconciliation_instances_exclude_then_reacquire_the_lock_after_release', async () => {
    expect(RECONCILIATION_ADVISORY_LOCK_KEY).toEqual([167, 1]);

    let firstAcquired!: () => void;
    const acquiredSignal = new Promise<void>((resolve) => {
      firstAcquired = resolve;
    });
    let releaseFirst!: () => void;
    const holdFirst = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const firstRun = firstRepository.runWithAdvisoryLock(async () => {
      firstAcquired();
      await holdFirst;
      return 'first';
    });

    await acquiredSignal;
    const skippedRun = await secondRepository.runWithAdvisoryLock(async () => {
      throw new Error('second instance must not run while the lock is held');
    });
    expect(skippedRun).toEqual({ acquired: false });

    releaseFirst();
    await expect(firstRun).resolves.toEqual({ acquired: true, value: 'first' });

    const reacquiredRun = await secondRepository.runWithAdvisoryLock(
      async () => 'second-after-release',
    );
    expect(reacquiredRun).toEqual({
      acquired: true,
      value: 'second-after-release',
    });
  });

  it('releases the same session-pinned lock in finally when work rejects', async () => {
    await expect(
      firstRepository.runWithAdvisoryLock(async () => {
        throw new Error('injected reconciliation failure');
      }),
    ).rejects.toThrow('injected reconciliation failure');

    await expect(
      secondRepository.runWithAdvisoryLock(async () => 'released'),
    ).resolves.toEqual({ acquired: true, value: 'released' });
  });

  it('does not collide with C4 retry scheduler advisory lock', async () => {
    const c4Result = await firstRepository.runWithAdvisoryLock(async () =>
      c4Repository.runWithAdvisoryLock(RETRY_SCHEDULER_LOCK_KEY, async () => {
        return 'c4-ran';
      }),
    );

    expect(c4Result).toEqual({
      acquired: true,
      value: { ran: true, value: 'c4-ran' },
    });
  });
});
