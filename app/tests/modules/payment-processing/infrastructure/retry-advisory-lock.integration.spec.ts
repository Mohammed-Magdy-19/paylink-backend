import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { PrismaRetryAttemptRepository } from '@modules/payment-processing';
import { PrismaService } from '../../../../src/shared/db';
import { deployPrismaMigrations } from '../../../database/prisma-migration.helper';

jest.setTimeout(120_000);

describe('PrismaRetryAttemptRepository advisory lock (C4 / PostgreSQL)', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaService;
  let repository: PrismaRetryAttemptRepository;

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
    prisma = new PrismaService();
    await prisma.onModuleInit();
    repository = new PrismaRetryAttemptRepository(prisma);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.onModuleDestroy();
    }
    if (container) {
      await container.stop();
    }
  });

  it('test_two_instances_retry_scheduler_runs_once: only one caller holds the PostgreSQL advisory lock', async () => {
    let signalAcquired!: () => void;
    const firstAcquired = new Promise<void>((resolve) => {
      signalAcquired = resolve;
    });
    let releaseFirst!: () => void;
    const holdFirst = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const firstPromise = repository.runWithAdvisoryLock(
      'c4-retry-advisory-test',
      async () => {
        signalAcquired();
        await holdFirst;
        return 'first';
      },
    );

    await firstAcquired;
    const secondResult = await repository.runWithAdvisoryLock(
      'c4-retry-advisory-test',
      async () => 'second',
    );
    releaseFirst();
    const firstResult = await firstPromise;

    const results = [firstResult, secondResult];
    expect(results.filter((result) => result.ran)).toHaveLength(1);
    expect(firstResult).toEqual({ ran: true, value: 'first' });
    expect(secondResult).toEqual({ ran: false });
  });
});
