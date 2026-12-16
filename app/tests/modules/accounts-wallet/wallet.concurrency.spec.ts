import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Pool } from 'pg';
import { DomainError } from '../../../src/shared';
import {
  AuditService,
  PrismaAuditRepository,
  PrismaService,
} from '../../../src/shared/db';
import { WalletService } from '../../../src/modules/accounts-wallet/application/wallet.service';
import { PrismaWalletRepository } from '../../../src/modules/accounts-wallet/infrastructure/prisma-wallet.repository';
import { deployPrismaMigrations } from '../../database/prisma-migration.helper';

jest.setTimeout(120_000);

describe('Accounts and Wallet concurrency (PostgreSQL)', () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let prisma: PrismaService;
  let service: WalletService;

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

    await pool.query(`
      CREATE FUNCTION delay_customer_wallet_debit() RETURNS trigger AS $$
      BEGIN
        IF NEW.ledger_account = 'CUSTOMER_AVAILABLE' AND NEW.direction = 'DEBIT' THEN
          PERFORM pg_sleep(0.25);
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await pool.query(`
      CREATE TRIGGER delay_customer_wallet_debit
      BEFORE INSERT ON ledger_entries
      FOR EACH ROW EXECUTE FUNCTION delay_customer_wallet_debit()
    `);
  });

  afterAll(async () => {
    if (pool) {
      await pool.query('DROP TRIGGER IF EXISTS delay_customer_wallet_debit ON ledger_entries');
      await pool.query('DROP FUNCTION IF EXISTS delay_customer_wallet_debit()');
      await pool.end();
    }
    await prisma?.onModuleDestroy();
    if (container) {
      await container.stop();
    }
  });

  it('test_concurrent_payments_one_rejected (US-30, HC 4)', async () => {
    const { accountId, walletId } = await createFundedWallet();
    const paymentIds = await createPayments(accountId, 2);

    const results = await holdPaymentsConcurrently(accountId, walletId, paymentIds);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({
      reason: { code: 'INSUFFICIENT_FUNDS' },
    });

    await expectBalances(accountId, walletId, '0.00', '352.50');
  });

  it('test_concurrent_payment_burst_keeps_wallet_balance_non_negative (HC 4, 100 requests)', async () => {
    const { accountId, walletId } = await createFundedWallet();
    const paymentIds = await createPayments(accountId, 100);

    const results = await holdPaymentsConcurrently(accountId, walletId, paymentIds);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(
      results.filter(
        (result) =>
          result.status === 'rejected' &&
          result.reason instanceof DomainError &&
          result.reason.code === 'INSUFFICIENT_FUNDS',
      ),
    ).toHaveLength(99);

    await expectBalances(accountId, walletId, '0.00', '352.50');
  });

  async function createFundedWallet(): Promise<{ accountId: string; walletId: string }> {
    const suffix = randomUUID();
    const [account] = (
      await pool.query(
        `INSERT INTO accounts (phone_number, name, role)
         VALUES ($1, 'A5 concurrency customer', 'CUSTOMER')
         RETURNING id`,
        [`010${suffix.replace(/-/g, '').slice(0, 10)}`],
      )
    ).rows as Array<{ id: string }>;
    const [wallet] = (
      await pool.query(
        `INSERT INTO wallets (account_id, wallet_type) VALUES ($1, 'CUSTOMER') RETURNING id`,
        [account.id],
      )
    ).rows as Array<{ id: string }>;
    await pool.query(
      `INSERT INTO ledger_entries (wallet_id, ledger_account, direction, amount, actor_id, reason)
       VALUES ($1, 'CUSTOMER_AVAILABLE', 'CREDIT', 352.50, $2, 'A5 concurrency fixture')`,
      [wallet.id, account.id],
    );
    return { accountId: account.id, walletId: wallet.id };
  }

  function holdPaymentsConcurrently(
    accountId: string,
    walletId: string,
    paymentIds: string[],
  ): Promise<PromiseSettledResult<void>[]> {
    return Promise.allSettled(
      paymentIds.map((paymentId) =>
        service.hold({
          customerWalletId: walletId,
          amount: '352.50',
          actorId: accountId,
          actorRole: 'customer',
          paymentId,
        }),
      ),
    );
  }

  async function createPayments(accountId: string, count: number): Promise<string[]> {
    const suffix = randomUUID();
    const [biller] = (
      await pool.query(
        `INSERT INTO billers (code, name, protocol, supports_live_inquiry)
         VALUES ($1, 'A5 test biller', 'test', true)
         RETURNING id`,
        [`A5-${suffix}`],
      )
    ).rows as Array<{ id: string }>;
    const [billerService] = (
      await pool.query(
        `INSERT INTO biller_services (biller_id, code, name, service_type, min_amount, max_amount)
         VALUES ($1, $2, 'A5 test service', 'test', 1.00, 1000.00)
         RETURNING id`,
        [biller.id, `A5-${suffix}`],
      )
    ).rows as Array<{ id: string }>;
    const paymentIds: string[] = [];

    for (let index = 0; index < count; index += 1) {
      const [payment] = (
        await pool.query(
          `INSERT INTO payments
             (reference, idempotency_key, customer_account_id, biller_service_id,
              bill_amount, fee_amount, total_amount)
           VALUES ($1, $2, $3, $4, 352.50, 0.00, 352.50)
           RETURNING id`,
          [`A5-${suffix}-${index}`, `A5-${suffix}-${index}`, accountId, billerService.id],
        )
      ).rows as Array<{ id: string }>;
      paymentIds.push(payment.id);
    }

    return paymentIds;
  }

  async function expectBalances(
    accountId: string,
    walletId: string,
    expectedAvailable: string,
    expectedHeld: string,
  ): Promise<void> {
    const [ledger] = (
      await pool.query(
        `SELECT
           COALESCE(SUM(CASE
             WHEN ledger_account = 'CUSTOMER_AVAILABLE' AND direction = 'CREDIT' THEN amount
             WHEN ledger_account = 'CUSTOMER_AVAILABLE' AND direction = 'DEBIT' THEN -amount
             ELSE 0
           END), 0)::numeric(18, 2)::text AS available,
           COALESCE(SUM(CASE
             WHEN ledger_account = 'CUSTOMER_HELD' AND direction = 'CREDIT' THEN amount
             WHEN ledger_account = 'CUSTOMER_HELD' AND direction = 'DEBIT' THEN -amount
             ELSE 0
           END), 0)::numeric(18, 2)::text AS held
         FROM ledger_entries
         WHERE wallet_id = $1`,
        [walletId],
      )
    ).rows as Array<{ available: string; held: string }>;
    const balances = await service.getBalance(accountId);

    expect(ledger.available).toBe(expectedAvailable);
    expect(ledger.held).toBe(expectedHeld);
    expect(ledger.available).toBe(balances.available.toString());
    expect(ledger.held).toBe(balances.held.toString());
    expect(ledger.available).not.toMatch(/^-/);
  }
});
