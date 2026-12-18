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
    const results = await Promise.all([
      repository.runWithAdvisoryLock('c4-retry-advisory-test', async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        return 'first';
      }),
      repository.runWithAdvisoryLock('c4-retry-advisory-test', async () => {
        return 'second';
      }),
    ]);

    expect(results.filter((result) => result.ran)).toHaveLength(1);
    expect(results.find((result) => result.ran)?.value).toBeDefined();
  });
});
