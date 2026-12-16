import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Pool } from 'pg';
import {
  AccountsService,
  PrismaAccountsRepository,
} from '../../../src/modules/accounts-wallet';
import { PrismaWalletRepository } from '../../../src/modules/accounts-wallet/infrastructure/prisma-wallet.repository';
import { WalletService } from '../../../src/modules/accounts-wallet/application/wallet.service';
import {
  AuditService,
  PrismaAuditRepository,
  PrismaService,
} from '../../../src/shared/db';
import { deployPrismaMigrations } from '../../database/prisma-migration.helper';

jest.setTimeout(120_000);

describe('A6 append-only audit log PostgreSQL integration', () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let prisma: PrismaService;
  let wallet: WalletService;
  let accounts: AccountsService;
  let audit: AuditService;
  let auditRepository: PrismaAuditRepository;
  let actorAccountId: string;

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
    pool.on('error', () => {});
    auditRepository = new PrismaAuditRepository(prisma);
    audit = new AuditService(auditRepository);
    wallet = new WalletService(new PrismaWalletRepository(prisma), audit);
    accounts = new AccountsService(
      new PrismaAccountsRepository(prisma),
      audit,
    );

    const actor = await accounts.registerCustomer({
      name: 'A6 audit actor',
      phoneNumber: '01000000801',
    });
    actorAccountId = actor.id;
  });

  afterAll(async () => {
    await pool?.end();
    await prisma?.onModuleDestroy();
    if (container) {
      await container.stop();
    }
  });

  it('test_every_wallet_ledger_posting_has_an_audit_record', async () => {
    const customer = await accounts.registerCustomer({
      name: 'A6 wallet customer',
      phoneNumber: '01000000802',
    });
    const customerWalletId = customer.walletId;
    if (!customerWalletId) {
      throw new Error('Registered customer is missing a wallet');
    }
    const [systemWallet] = (await pool.query(
      `SELECT id FROM wallets WHERE wallet_type = 'SYSTEM' AND biller_id IS NULL`,
    )).rows as Array<{ id: string }>;
    const [biller] = (await pool.query(
      `INSERT INTO billers (code, name, protocol, supports_live_inquiry)
       VALUES ('A6_AUDIT_BILLER', 'A6 audit biller', 'TEST', true)
       RETURNING id`,
    )).rows as Array<{ id: string }>;
    const [billerService] = (await pool.query(
      `INSERT INTO biller_services
         (biller_id, code, name, service_type, min_amount, max_amount)
       VALUES ($1, 'A6_AUDIT_SERVICE', 'A6 audit service', 'ELECTRICITY', 1.00, 1000.00)
       RETURNING id`,
      [biller.id],
    )).rows as Array<{ id: string }>;
    const [billerWallet] = (await pool.query(
      `INSERT INTO wallets (biller_id, wallet_type) VALUES ($1, 'SYSTEM') RETURNING id`,
      [biller.id],
    )).rows as Array<{ id: string }>;
    const createPayment = async (
      reference: string,
      billAmount: string,
      feeAmount: string,
    ): Promise<string> => {
      const [payment] = (await pool.query(
        `INSERT INTO payments
           (reference, idempotency_key, customer_account_id, biller_service_id,
            bill_amount, fee_amount, total_amount)
         VALUES ($1, $1, $2, $3, $4, $5, $4::numeric + $5::numeric)
         RETURNING id`,
        [reference, customer.id, billerService.id, billAmount, feeAmount],
      )).rows as Array<{ id: string }>;
      return payment.id;
    };

    await wallet.topUp(customer.id, {
      amount: '100.00',
      method: 'card',
      actorId: customer.id,
      actorRole: 'customer',
    });

    const chargePaymentId = await createPayment('A6-CHARGE', '15.00', '5.00');
    await wallet.hold({
      customerWalletId,
      amount: '20.00',
      actorId: customer.id,
      actorRole: 'customer',
      paymentId: chargePaymentId,
    });
    await wallet.charge({
      customerWalletId,
      billerPayableWalletId: billerWallet.id,
      systemWalletId: systemWallet.id,
      totalAmount: '20.00',
      billAmount: '15.00',
      feeAmount: '5.00',
      actorId: customer.id,
      actorRole: 'customer',
      paymentId: chargePaymentId,
    });

    const releasePaymentId = await createPayment('A6-RELEASE', '5.00', '0.00');
    await wallet.hold({
      customerWalletId,
      amount: '5.00',
      actorId: customer.id,
      actorRole: 'customer',
      paymentId: releasePaymentId,
    });
    await wallet.release({
      customerWalletId,
      amount: '5.00',
      actorId: customer.id,
      actorRole: 'customer',
      paymentId: releasePaymentId,
    });

    const refundPaymentId = await createPayment('A6-REFUND', '5.00', '0.00');
    await wallet.hold({
      customerWalletId,
      amount: '5.00',
      actorId: customer.id,
      actorRole: 'customer',
      paymentId: refundPaymentId,
    });
    await wallet.refund({
      customerWalletId,
      amount: '5.00',
      actorId: customer.id,
      actorRole: 'customer',
      paymentId: refundPaymentId,
    });

    const [counts] = (await pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM ledger_entries) AS ledger_entries,
         (SELECT COUNT(*)::int FROM audit_records WHERE action LIKE 'LEDGER_%') AS audit_records`,
    )).rows as Array<{ ledger_entries: number; audit_records: number }>;
    expect(counts.audit_records).toBe(counts.ledger_entries);

    const auditRows = (await pool.query(
      `SELECT who, actor_role, action, entity_type, entity_id, correlation_id,
              reason, related_reference, before_value, after_value
       FROM audit_records WHERE action LIKE 'LEDGER_%'`,
    )).rows as Array<{
      who: string;
      actor_role: string;
      action: string;
      entity_type: string;
      entity_id: string;
      correlation_id: string | null;
      reason: string;
      related_reference: string;
      before_value: string | null;
      after_value: string | null;
    }>;
    expect(auditRows).toHaveLength(counts.ledger_entries);
    expect(auditRows.every((row) =>
      row.who === customer.id &&
      row.actor_role === 'customer' &&
      row.entity_type === 'wallet' &&
      row.entity_id.length > 0 &&
      row.reason.length > 0 &&
      row.related_reference.length > 0 &&
      row.after_value !== null,
    )).toBe(true);

    const chargeAudit = await audit.findByRelatedReference(chargePaymentId);
    expect(chargeAudit).toHaveLength(5);
    expect(chargeAudit.every((record) =>
      record.actorId === customer.id &&
      record.actorRole === 'customer' &&
      record.entityType === 'wallet',
    )).toBe(true);
  });

  it('test_wallet_movement_audit_failure_rolls_back_ledger_entries', async () => {
    const customer = await accounts.registerCustomer({
      name: 'A6 rollback customer',
      phoneNumber: '01000000803',
    });
    const customerWalletId = customer.walletId;
    if (!customerWalletId) {
      throw new Error('Registered customer is missing a wallet');
    }
    await pool.query(`
      CREATE FUNCTION reject_a6_wallet_audit() RETURNS trigger AS $$
      BEGIN
        IF NEW.action LIKE 'LEDGER_%' THEN
          RAISE EXCEPTION 'injected A6 audit failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await pool.query(`
      CREATE TRIGGER reject_a6_wallet_audit
      BEFORE INSERT ON audit_records
      FOR EACH ROW EXECUTE FUNCTION reject_a6_wallet_audit()
    `);

    try {
      await expect(
        wallet.topUp(customer.id, {
          amount: '10.00',
          method: 'card',
          actorId: customer.id,
          actorRole: 'customer',
        }),
      ).rejects.toThrow(/injected A6 audit failure/);
    } finally {
      await pool.query('DROP TRIGGER reject_a6_wallet_audit ON audit_records');
      await pool.query('DROP FUNCTION reject_a6_wallet_audit()');
    }

    await expect(
      prisma.runInTransaction(async (transaction) => {
        await wallet.topUp(
          customer.id,
          {
            amount: '10.00',
            method: 'card',
            actorId: customer.id,
            actorRole: 'customer',
          },
          transaction,
        );
        throw new Error('injected outer transaction failure');
      }),
    ).rejects.toThrow('injected outer transaction failure');

    const [counts] = (await pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM ledger_entries WHERE wallet_id = $1) AS ledger_entries,
         (SELECT COUNT(*)::int FROM audit_records WHERE who = $2 AND action LIKE 'LEDGER_%') AS audit_records`,
      [customerWalletId, customer.id],
    )).rows as Array<{ ledger_entries: number; audit_records: number }>;
    expect(counts.ledger_entries).toBe(0);
    expect(counts.audit_records).toBe(0);
  });

  it('test_account_admin_actions_store_actor_and_state_details_atomically', async () => {
    const customer = await accounts.registerCustomer({
      name: 'A6 admin target',
      phoneNumber: '01000000804',
    });

    await accounts.upgrade(
      customer.id,
      actorAccountId,
      'Identity documents approved',
      'support',
    );
    await accounts.block(
      customer.id,
      actorAccountId,
      'Fraud review',
      'support',
    );
    await accounts.unblock(
      customer.id,
      actorAccountId,
      'Review completed',
      'support',
    );

    const audits = (await pool.query(
      `SELECT who, actor_role, action, entity_type, entity_id, reason,
              related_reference, before_value, after_value
       FROM audit_records WHERE related_reference = $1 ORDER BY when_utc`,
      [customer.id],
    )).rows as Array<{
      who: string;
      actor_role: string;
      action: string;
      entity_type: string;
      entity_id: string;
      reason: string;
      related_reference: string;
      before_value: string | null;
      after_value: string | null;
    }>;
    expect(audits.map((audit) => [audit.who, audit.action, audit.reason])).toEqual([
      [actorAccountId, 'ACCOUNT_UPGRADED', 'Identity documents approved'],
      [actorAccountId, 'ACCOUNT_BLOCKED', 'Fraud review'],
      [actorAccountId, 'ACCOUNT_UNBLOCKED', 'Review completed'],
    ]);
    expect(audits.every((audit) =>
      audit.actor_role === 'support' &&
      audit.entity_type === 'account' &&
      audit.entity_id === customer.id &&
      audit.before_value !== null &&
      audit.after_value !== null,
    )).toBe(true);
  });

  it('test_database_rejects_audit_record_updates_and_deletes', async () => {
    const [record] = (await pool.query(
      `INSERT INTO audit_records (who, action, reason, related_reference)
       VALUES ($1, 'A6_APPEND_ONLY_TEST', 'Append-only fixture', 'A6-APPEND-ONLY')
       RETURNING id`,
      [actorAccountId],
    )).rows as Array<{ id: string }>;

    await expect(
      pool.query(`UPDATE audit_records SET reason = 'tampered' WHERE id = $1`, [
        record.id,
      ]),
    ).rejects.toThrow(/append-only/);
    await expect(
      pool.query(`DELETE FROM audit_records WHERE id = $1`, [record.id]),
    ).rejects.toThrow(/append-only/);
  });
});
