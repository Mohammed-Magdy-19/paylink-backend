import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Pool } from 'pg';
import { PostgresConfigStore } from '../../src/shared';

describe('PostgresConfigStore', () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:18-alpine')
      .withDatabase('paylink_test')
      .withUsername('paylink_test')
      .withPassword('paylink_test')
      .start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    // replace with the A2 migration once A2 is merged
    await pool.query(`
      CREATE TABLE config_entry (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        value_type TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_by TEXT NOT NULL
      )
    `);
  }, 120_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  it('test_postgres_config_store_reads_and_writes_config_entry', async () => {
    const store = new PostgresConfigStore(pool);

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
