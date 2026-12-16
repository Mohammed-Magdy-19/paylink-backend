import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { PrismaService } from '../../src/shared/db';
import { PostgresConfigStore } from '../../src/shared';
import { deployPrismaMigrations } from '../database/prisma-migration.helper';

describe('PostgresConfigStore', () => {
  let container: StartedPostgreSqlContainer;
  let prisma: PrismaService;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine')
      .withDatabase('paylink_test')
      .withUsername('paylink_test')
      .withPassword('paylink_test')
      .start();
    const connectionUri = container.getConnectionUri();
    deployPrismaMigrations(connectionUri);
    process.env.DATABASE_URL = connectionUri;
    prisma = new PrismaService();
    await prisma.$connect();
  }, 120_000);

  afterAll(async () => {
    await prisma?.onModuleDestroy();
    await container?.stop();
  });

  it('test_postgres_config_store_reads_and_writes_config_entries', async () => {
    const store = new PostgresConfigStore(prisma);

    await store.set('payment.single.min', '5.00', 'money', 'test-user');
    await expect(store.get('payment.single.min')).resolves.toEqual({
      key: 'payment.single.min',
      value: '5.00',
      valueType: 'money',
    });

    await store.set('payment.single.min', '6.00', 'money', 'test-user');
    await expect(store.get('payment.single.min')).resolves.toEqual({
      key: 'payment.single.min',
      value: '6.00',
      valueType: 'money',
    });
  }, 30_000);
});
