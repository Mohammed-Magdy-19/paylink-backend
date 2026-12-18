import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Pool } from 'pg';
import { Test, TestingModule } from '@nestjs/testing';
import { AccountsService, WalletService } from '@modules/accounts-wallet';
import {
  PaymentProcessingModule,
  PaymentReconciliationService,
} from '@modules/payment-processing';
import {
  PrismaService,
} from '../../../../src/shared/db';
import { deployPrismaMigrations } from '../../../database/prisma-migration.helper';

jest.setTimeout(120_000);

describe('US-26 reconciliation resolution (state, ledger, and A6 audit atomicity)', () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let reconciliation: PaymentReconciliationService;
  let accounts: AccountsService;
  let wallet: WalletService;
  let unknownPaymentId: string;
  let customerWalletId: string;
  let fixtureNumber = 0;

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
    moduleRef = await Test.createTestingModule({
      imports: [PaymentProcessingModule.register()],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    await prisma.onModuleInit();
    pool = new Pool({ connectionString: connectionUri });
    reconciliation = moduleRef.get(PaymentReconciliationService);
    accounts = moduleRef.get(AccountsService);
    wallet = moduleRef.get(WalletService);
  });

  afterAll(async () => {
    await pool?.end();
    await moduleRef?.close();
    if (container) {
      await container.stop();
    }
  });

  beforeEach(async () => {
    fixtureNumber++;
    const customer = await accounts.registerCustomer({
      name: `A7 reconciliation customer ${fixtureNumber}`,
      phoneNumber: `01000000${String(700 + fixtureNumber).slice(-3)}`,
    });
    if (!customer.walletId) {
      throw new Error('A7 customer fixture is missing its wallet');
    }
    customerWalletId = customer.walletId;
    const [biller] = (
      await pool.query(
        `INSERT INTO billers (code, name, protocol, supports_live_inquiry)
         VALUES ($1, 'A7 reconciliation biller', 'CSV', true)
         RETURNING id`,
        [`A7_RECONCILIATION_${fixtureNumber}`],
      )
    ).rows as Array<{ id: string }>;
    const [service] = (
      await pool.query(
        `INSERT INTO biller_services
           (biller_id, code, name, service_type, min_amount, max_amount)
         VALUES ($1, 'A7_RECONCILIATION_SERVICE', 'A7 reconciliation', 'ELECTRICITY', 1.00, 1000.00)
         RETURNING id`,
        [biller.id],
      )
    ).rows as Array<{ id: string }>;
    await pool.query(
      `INSERT INTO wallets (biller_id, wallet_type, currency)
       VALUES ($1, 'BILLER_PAYABLE', 'EGP')`,
      [biller.id],
    );
    await pool.query(
      `INSERT INTO wallets (wallet_type, currency)
       VALUES ('SYSTEM', 'EGP')
       ON CONFLICT DO NOTHING`,
    );
    const [payment] = (
      await pool.query(
        `INSERT INTO payments
           (reference, idempotency_key, customer_account_id, biller_service_id,
            bill_amount, fee_amount, total_amount, status)
         VALUES ($1, $2, $3, $4, 10.00, 1.00, 11.00, 'Unknown')
         RETURNING id`,
        [
          `A7-UNKNOWN-${fixtureNumber}`,
          `A7-UNKNOWN-IDEM-${fixtureNumber}`,
          customer.id,
          service.id,
        ],
      )
    ).rows as Array<{ id: string }>;
    unknownPaymentId = payment.id;
    await wallet.hold({
      customerWalletId,
      amount: '11.00',
      actorId: customer.id,
      actorRole: 'system',
      paymentId: payment.id,
    });
  });

  it('test_retry_exhausted_unknown_missing_from_file_is_failed_then_refunded_atomically_with_audit', async () => {
    await reconciliation.resolve({
      paymentId: unknownPaymentId,
      outcome: 'NOT_SETTLED',
      actorId: 'A7_RECONCILIATION',
      reason: 'Absent from settlement after retry exhaustion',
    });

    const [payment] = (
      await pool.query(`SELECT status FROM payments WHERE id = $1`, [
        unknownPaymentId,
      ])
    ).rows as Array<{ status: string }>;
    const [counts] = (
      await pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM payment_state_history WHERE payment_id = $1) AS history_count,
           (SELECT COUNT(*)::int FROM ledger_entries WHERE payment_id = $1) AS ledger_count,
           (SELECT COUNT(*)::int FROM audit_records WHERE related_reference = $1) AS audit_count`,
        [unknownPaymentId],
      )
    ).rows as Array<{
      history_count: number;
      ledger_count: number;
      audit_count: number;
    }>;

    expect(payment.status).toBe('Refunded');
    expect(counts.history_count).toBe(2);
    expect(counts.ledger_count).toBe(4);
    expect(counts.audit_count).toBe(counts.ledger_count);
  });

  it('test_settlement_confirmation_completes_unknown_payment_with_ledger_and_audit_in_the_same_transaction', async () => {
    await reconciliation.resolve({
      paymentId: unknownPaymentId,
      outcome: 'SETTLED',
      actorId: 'A7_RECONCILIATION',
      reason: 'Confirmed in settlement file',
    });

    const [state] = (
      await pool.query(
        `SELECT status,
           (SELECT COUNT(*)::int FROM payment_state_history WHERE payment_id = $1) AS history_count,
           (SELECT COUNT(*)::int FROM ledger_entries WHERE payment_id = $1) AS ledger_count,
           (SELECT COUNT(*)::int FROM audit_records WHERE related_reference = $1) AS audit_count
         FROM payments WHERE id = $1`,
        [unknownPaymentId],
      )
    ).rows as Array<{
      status: string;
      history_count: number;
      ledger_count: number;
      audit_count: number;
    }>;

    expect(state.status).toBe('Completed');
    expect(state.history_count).toBe(1);
    expect(state.ledger_count).toBeGreaterThan(2);
    expect(state.audit_count).toBe(state.ledger_count);
  });

  it('test_a6_audit_failure_rolls_back_reconciliation_state_and_ledger_changes', async () => {
    await pool.query(`
      CREATE FUNCTION reject_a7_reconciliation_audit() RETURNS trigger AS $$
      BEGIN
        IF NEW.action LIKE 'LEDGER_%' OR NEW.action = 'PAYMENT_RECONCILED' THEN
          RAISE EXCEPTION 'injected A7 audit failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await pool.query(`
      CREATE TRIGGER reject_a7_reconciliation_audit
      BEFORE INSERT ON audit_records
      FOR EACH ROW EXECUTE FUNCTION reject_a7_reconciliation_audit()
    `);

    try {
      await expect(
        reconciliation.resolve({
          paymentId: unknownPaymentId,
          outcome: 'NOT_SETTLED',
          actorId: 'A7_RECONCILIATION',
          reason: 'Absent from settlement after retry exhaustion',
        }),
      ).rejects.toThrow(/injected A7 audit failure/);
    } finally {
      await pool.query(
        'DROP TRIGGER reject_a7_reconciliation_audit ON audit_records',
      );
      await pool.query('DROP FUNCTION reject_a7_reconciliation_audit()');
    }

    const [state] = (
      await pool.query(
        `SELECT status,
           (SELECT COUNT(*)::int FROM payment_state_history WHERE payment_id = $1) AS history_count,
           (SELECT COUNT(*)::int FROM ledger_entries WHERE payment_id = $1) AS ledger_count,
           (SELECT COUNT(*)::int FROM audit_records WHERE related_reference = $1) AS audit_count
         FROM payments WHERE id = $1`,
        [unknownPaymentId],
      )
    ).rows as Array<{
      status: string;
      history_count: number;
      ledger_count: number;
      audit_count: number;
    }>;

    expect(state.status).toBe('Unknown');
    expect(state.history_count).toBe(0);
    expect(state.ledger_count).toBe(2);
    expect(state.audit_count).toBe(2);
  });
});
