import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Pool } from 'pg';
import {
  AuditService,
  PrismaAuditRepository,
  PrismaService,
} from '../../../src/shared/db';
import { WalletService } from '../../../src/modules/accounts-wallet/application/wallet.service';
import { PrismaWalletRepository } from '../../../src/modules/accounts-wallet/infrastructure/prisma-wallet.repository';
import { deployPrismaMigrations } from '../../database/prisma-migration.helper';

jest.setTimeout(120_000);

describe('Accounts and Wallet PostgreSQL integration', () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let prisma: PrismaService;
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

    const connectionUri = container.getConnectionUri();
    deployPrismaMigrations(connectionUri);
    process.env.DATABASE_URL = connectionUri;
    prisma = new PrismaService();
    await prisma.$connect();
    pool = new Pool({ connectionString: connectionUri });
    service = new WalletService(
      new PrismaWalletRepository(prisma),
      new AuditService(new PrismaAuditRepository(prisma)),
    );

    const [account] = (await pool.query(
      `INSERT INTO accounts (phone_number, name, role) VALUES ('01000000031', 'A4 Customer', 'CUSTOMER') RETURNING id`,
    )).rows as Array<{ id: string }>;
    customerAccountId = account.id;
    const [wallet] = (await pool.query(
      `INSERT INTO wallets (account_id, wallet_type) VALUES ($1, 'CUSTOMER') RETURNING id`,
      [customerAccountId],
    )).rows as Array<{ id: string }>;
    customerWalletId = wallet.id;
  });

  afterAll(async () => {
    await prisma?.onModuleDestroy();
    await pool?.end();
    if (container) {
      await container.stop();
    }
  });

  it('US-04 test_topup_creates_ledger_credit_and_balance_reads_back', async () => {
    const result = await service.topUp(customerAccountId, {
      amount: '352.50',
      method: 'card',
      actorId: customerAccountId,
      actorRole: 'customer',
    });

    expect(result.available.toString()).toBe('352.50');
    expect(result.held.toString()).toBe('0.00');
    const rows = (await pool.query(
      `SELECT ledger_account, direction, amount FROM ledger_entries WHERE wallet_id = $1 ORDER BY created_at`,
      [customerWalletId],
    )).rows as Array<{ ledger_account: string; direction: string; amount: string }>;
    expect(rows.some((row) =>
      row.ledger_account === 'CUSTOMER_AVAILABLE' && row.direction === 'CREDIT' && row.amount === '352.50',
    )).toBe(true);
  });

  it('US-04 test_invalid_topup_amount_creates_no_ledger_entry', async () => {
    await expect(
      service.topUp(customerAccountId, {
        amount: '0.00',
        method: 'card',
        actorId: customerAccountId,
        actorRole: 'customer',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_AMOUNT' });

    const [row] = (await pool.query(
      `SELECT COUNT(*)::int AS count FROM ledger_entries WHERE wallet_id = $1`,
      [customerWalletId],
    )).rows as Array<{ count: number }>;
    expect(row.count).toBe(1);
  });

  it('Q27 test_wallet_operation_joins_caller_transaction_and_rolls_back', async () => {
    await expect(
      prisma.runInTransaction(async (transaction) => {
        await service.topUp(
          customerAccountId,
          {
            amount: '10.00',
            method: 'card',
            actorId: customerAccountId,
            actorRole: 'customer',
          },
          transaction,
        );
        throw new Error('roll back outer transaction');
      }),
    ).rejects.toThrow('roll back outer transaction');

    const [row] = (await pool.query(
      `SELECT COUNT(*)::int AS count FROM ledger_entries WHERE wallet_id = $1`,
      [customerWalletId],
    )).rows as Array<{ count: number }>;
    expect(row.count).toBe(1);
  });

  it('NFR-1 test_database_rejects_ledger_entry_updates_and_deletes', async () => {
    const [entry] = (await pool.query(
      `INSERT INTO ledger_entries (wallet_id, ledger_account, direction, amount, actor_id, reason)
       VALUES ($1, 'CUSTOMER_AVAILABLE', 'CREDIT', 1.00, $2, 'Append-only guard fixture')
       RETURNING id`,
      [customerWalletId, customerAccountId],
    )).rows as Array<{ id: string }>;

    await expect(
      pool.query(`UPDATE ledger_entries SET reason = 'tampered' WHERE id = $1`, [entry.id]),
    ).rejects.toThrow(/append-only/);
    await expect(
      pool.query(`DELETE FROM ledger_entries WHERE id = $1`, [entry.id]),
    ).rejects.toThrow(/append-only/);
  });

  it('US-03 test_wallet_history_is_newest_first', async () => {
    await pool.query(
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
