import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../../../src/database/data-source';
import { AddAppendOnlyGuards1700000000002 } from '../../../src/database/migrations/1700000000002-AddAppendOnlyGuards';
import { CreateIndexes1700000000001 } from '../../../src/database/migrations/1700000000001-CreateIndexes';
import { CreateInitialTables1700000000000 } from '../../../src/database/migrations/1700000000000-CreateInitialTables';
import { WalletService } from '../../../src/modules/accounts-wallet/application/wallet.service';
import { TypeOrmWalletRepository } from '../../../src/modules/accounts-wallet/infrastructure/typeorm-wallet.repository';

jest.setTimeout(120_000);

const MIGRATIONS = [
  CreateInitialTables1700000000000,
  CreateIndexes1700000000001,
  AddAppendOnlyGuards1700000000002,
];

describe('Accounts and Wallet PostgreSQL integration', () => {
  let container: StartedPostgreSqlContainer;
  let dataSource: DataSource;
  let service: WalletService;
  let customerAccountId: string;
  let customerWalletId: string;

  beforeAll(async () => {
    try {
      container = await new PostgreSqlContainer('postgres:18-alpine').start();
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`PostgreSQL testcontainer failed to start: ${detail}`);
    }

    dataSource = new DataSource({
      ...buildDataSourceOptions(container.getConnectionUri()),
      migrations: MIGRATIONS,
    });
    await dataSource.initialize();
    await dataSource.runMigrations();
    service = new WalletService(new TypeOrmWalletRepository(dataSource));

    const [account] = (await dataSource.query(
      `INSERT INTO accounts (phone_number, name, role) VALUES ('01000000031', 'A4 Customer', 'CUSTOMER') RETURNING id`,
    )) as Array<{ id: string }>;
    customerAccountId = account.id;
    const [wallet] = (await dataSource.query(
      `INSERT INTO wallets (account_id, wallet_type) VALUES ($1, 'CUSTOMER') RETURNING id`,
      [customerAccountId],
    )) as Array<{ id: string }>;
    customerWalletId = wallet.id;
    await dataSource.query(`INSERT INTO wallets (wallet_type) VALUES ('SYSTEM')`);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    if (container) {
      await container.stop();
    }
  });

  it('test_topup_creates_ledger_credit_and_balance_reads_back', async () => {
    const result = await service.topUp(customerAccountId, {
      amount: '352.50',
      method: 'card',
      actorId: customerAccountId,
    });

    expect(result.available.toString()).toBe('352.50');
    expect(result.held.toString()).toBe('0.00');
    const rows = (await dataSource.query(
      `SELECT ledger_account, direction, amount FROM ledger_entries WHERE wallet_id = $1 ORDER BY created_at`,
      [customerWalletId],
    )) as Array<{ ledger_account: string; direction: string; amount: string }>;
    expect(rows.some((row) =>
      row.ledger_account === 'CUSTOMER_AVAILABLE' && row.direction === 'CREDIT' && row.amount === '352.50',
    )).toBe(true);
  });

  it('test_invalid_topup_amount_creates_no_ledger_entry', async () => {
    await expect(
      service.topUp(customerAccountId, {
        amount: '0.00',
        method: 'card',
        actorId: customerAccountId,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });

    const [row] = (await dataSource.query(
      `SELECT COUNT(*)::int AS count FROM ledger_entries WHERE wallet_id = $1`,
      [customerWalletId],
    )) as Array<{ count: number }>;
    expect(row.count).toBe(1);
  });

  it('test_wallet_operation_joins_caller_transaction_and_rolls_back', async () => {
    await expect(
      dataSource.transaction(async (manager) => {
        await service.topUp(
          customerAccountId,
          { amount: '10.00', method: 'card', actorId: customerAccountId },
          manager,
        );
        throw new Error('roll back outer transaction');
      }),
    ).rejects.toThrow('roll back outer transaction');

    const [row] = (await dataSource.query(
      `SELECT COUNT(*)::int AS count FROM ledger_entries WHERE wallet_id = $1`,
      [customerWalletId],
    )) as Array<{ count: number }>;
    expect(row.count).toBe(1);
  });

  it('test_database_rejects_ledger_entry_updates_and_deletes', async () => {
    const [entry] = (await dataSource.query(
      `INSERT INTO ledger_entries (wallet_id, ledger_account, direction, amount, actor_id, reason)
       VALUES ($1, 'CUSTOMER_AVAILABLE', 'CREDIT', 1.00, $2, 'Append-only guard fixture')
       RETURNING id`,
      [customerWalletId, customerAccountId],
    )) as Array<{ id: string }>;

    await expect(
      dataSource.query(`UPDATE ledger_entries SET reason = 'tampered' WHERE id = $1`, [entry.id]),
    ).rejects.toThrow(/append-only/);
    await expect(
      dataSource.query(`DELETE FROM ledger_entries WHERE id = $1`, [entry.id]),
    ).rejects.toThrow(/append-only/);
  });

  it('test_wallet_history_is_newest_first', async () => {
    await dataSource.query(
      `INSERT INTO ledger_entries (wallet_id, ledger_account, direction, amount, actor_id, reason, created_at)
       VALUES
         ($1, 'CUSTOMER_AVAILABLE', 'CREDIT', 1.00, $2, 'Older history fixture', '2098-01-01T00:00:00Z'),
         ($1, 'CUSTOMER_AVAILABLE', 'CREDIT', 2.00, $2, 'Newer history fixture', '2099-01-01T00:00:00Z')`,
      [customerWalletId, customerAccountId],
    );
    const history = await service.getHistory(customerAccountId);
    expect(history[0].amount.toString()).toBe('2.00');
    expect(history[1].amount.toString()).toBe('1.00');
    expect(new Date(history[0].createdAt).getTime()).toBeGreaterThan(
      new Date(history[1].createdAt).getTime(),
    );
  });
});
