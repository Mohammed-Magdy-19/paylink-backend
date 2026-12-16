import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Pool } from 'pg';
import { Test, TestingModule } from '@nestjs/testing';
import {
  AccountsService,
  AccountsWalletModule,
} from '../../../src/modules/accounts-wallet';
import {
  DatabaseModule,
} from '../../../src/shared/db';
import { deployPrismaMigrations } from '../../database/prisma-migration.helper';

jest.setTimeout(120_000);

describe('Accounts PostgreSQL integration', () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let moduleRef: TestingModule;
  let accounts: AccountsService;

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
      imports: [DatabaseModule, AccountsWalletModule],
    }).compile();
    await moduleRef.init();

    accounts = moduleRef.get(AccountsService);
    pool = new Pool({ connectionString: connectionUri });
  });

  afterAll(async () => {
    await moduleRef?.close();
    await pool?.end();
    if (container) {
      await container.stop();
    }
  });

  it('test_register_creates_basic_account_and_wallet', async () => {
    const result = await accounts.registerCustomer({
      name: 'Integration Customer',
      phoneNumber: '01000000101',
    });

    expect(result).toMatchObject({
      phoneNumber: '01000000101',
      role: 'customer',
      verificationLevel: 'BASIC',
      status: 'ACTIVE',
    });
    const [account] = (await pool.query(
      `SELECT role, verification_level, status FROM accounts WHERE id = $1`,
      [result.id],
    )).rows as Array<{
      role: string;
      verification_level: string;
      status: string;
    }>;
    const [wallet] = (await pool.query(
      `SELECT wallet_type, account_id FROM wallets WHERE account_id = $1`,
      [result.id],
    )).rows as Array<{ wallet_type: string; account_id: string }>;

    expect(account).toEqual({
      role: 'CUSTOMER',
      verification_level: 'BASIC',
      status: 'ACTIVE',
    });
    expect(wallet).toEqual({ wallet_type: 'CUSTOMER', account_id: result.id });
  });

  it('test_register_rejects_duplicate_phone_without_creating_another_account', async () => {
    await accounts.registerCustomer({
      name: 'Unique Customer',
      phoneNumber: '01000000102',
    });

    await expect(
      accounts.registerCustomer({
        name: 'Duplicate Customer',
        phoneNumber: '01000000102',
      }),
    ).rejects.toMatchObject({ code: 'ALREADY_REGISTERED' });

    const [counts] = (await pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM accounts WHERE phone_number = $1) AS accounts,
         (SELECT COUNT(*)::int FROM wallets w JOIN accounts a ON a.id = w.account_id WHERE a.phone_number = $1) AS wallets`,
      ['01000000102'],
    )).rows as Array<{ accounts: number; wallets: number }>;
    expect(counts).toEqual({ accounts: 1, wallets: 1 });
  });

  it('test_registration_rolls_back_account_when_wallet_provisioning_fails', async () => {
    await pool.query(`
      CREATE FUNCTION reject_a3_wallet_insert() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'injected wallet provisioning failure';
      END;
      $$ LANGUAGE plpgsql
    `);
    await pool.query(`
      CREATE TRIGGER reject_a3_wallet_insert
      BEFORE INSERT ON wallets
      FOR EACH ROW EXECUTE FUNCTION reject_a3_wallet_insert()
    `);

    try {
      await expect(
        accounts.registerCustomer({
          name: 'Rollback Customer',
          phoneNumber: '01000000103',
        }),
      ).rejects.toThrow(/injected wallet provisioning failure/);
    } finally {
      await pool.query('DROP TRIGGER reject_a3_wallet_insert ON wallets');
      await pool.query('DROP FUNCTION reject_a3_wallet_insert()');
    }

    const [count] = (await pool.query(
      `SELECT COUNT(*)::int AS count FROM accounts WHERE phone_number = $1`,
      ['01000000103'],
    )).rows as Array<{ count: number }>;
    expect(count.count).toBe(0);
  });

  it('test_upgrade_updates_level_and_appends_actor_reason_audit_atomically', async () => {
    const account = await accounts.registerCustomer({
      name: 'Upgrade Customer',
      phoneNumber: '01000000104',
    });
    const actorId = 'c95c1e16-a94c-4085-981b-693dd4318d6a';

    const upgraded = await accounts.upgrade(
      account.id,
      actorId,
      'Identity documents approved',
      'support',
    );

    expect(upgraded.verificationLevel).toBe('VERIFIED');
    const [audit] = (await pool.query(
      `SELECT who, action, reason, before_value, after_value
       FROM audit_records WHERE related_reference = $1`,
      [account.id],
    )).rows as Array<{
      who: string;
      action: string;
      reason: string;
      before_value: string;
      after_value: string;
    }>;
    expect(audit).toEqual({
      who: actorId,
      action: 'ACCOUNT_UPGRADED',
      reason: 'Identity documents approved',
      before_value: 'BASIC',
      after_value: 'VERIFIED',
    });
    await expect(
      accounts.upgrade(account.id, actorId, 'Duplicate approval', 'support'),
    ).rejects.toMatchObject({ code: 'ACCOUNT_CONFLICT' });
  });

  it('test_block_and_unblock_update_status_and_append_audit_records', async () => {
    const account = await accounts.registerCustomer({
      name: 'Blocked Customer',
      phoneNumber: '01000000105',
    });
    const actorId = 'c95c1e16-a94c-4085-981b-693dd4318d6a';

    expect(
      (await accounts.block(account.id, actorId, 'Fraud review', 'support')).status,
    ).toBe('BLOCKED');
    await expect(accounts.assertCanPay(account.id)).rejects.toMatchObject({
      code: 'ACCOUNT_BLOCKED',
    });
    expect(
      (await accounts.unblock(account.id, actorId, 'Review completed', 'support')).status,
    ).toBe('ACTIVE');
    await expect(accounts.assertCanPay(account.id)).resolves.toBeUndefined();

    const audits = (await pool.query(
      `SELECT action, reason, before_value, after_value
       FROM audit_records WHERE related_reference = $1 ORDER BY when_utc`,
      [account.id],
    )).rows as Array<{
      action: string;
      reason: string;
      before_value: string | null;
      after_value: string | null;
    }>;
    expect(audits).toEqual([
      {
        action: 'ACCOUNT_BLOCKED',
        reason: 'Fraud review',
        before_value: 'ACTIVE',
        after_value: 'BLOCKED',
      },
      {
        action: 'ACCOUNT_UNBLOCKED',
        reason: 'Review completed',
        before_value: 'BLOCKED',
        after_value: 'ACTIVE',
      },
    ]);
  });

  it('test_account_transition_rolls_back_when_audit_append_fails', async () => {
    const account = await accounts.registerCustomer({
      name: 'Audit Rollback Customer',
      phoneNumber: '01000000106',
    });
    const actorId = 'c95c1e16-a94c-4085-981b-693dd4318d6a';

    await pool.query(`
      CREATE FUNCTION reject_a3_account_audit() RETURNS trigger AS $$
      BEGIN
        IF NEW.action = 'ACCOUNT_BLOCKED' THEN
          RAISE EXCEPTION 'injected account audit failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await pool.query(`
      CREATE TRIGGER reject_a3_account_audit
      BEFORE INSERT ON audit_records
      FOR EACH ROW EXECUTE FUNCTION reject_a3_account_audit()
    `);

    try {
      await expect(
        accounts.block(account.id, actorId, 'Test audit rollback', 'support'),
      ).rejects.toThrow(/injected account audit failure/);
    } finally {
      await pool.query('DROP TRIGGER reject_a3_account_audit ON audit_records');
      await pool.query('DROP FUNCTION reject_a3_account_audit()');
    }

    const [row] = (await pool.query(
      `SELECT status FROM accounts WHERE id = $1`,
      [account.id],
    )).rows as Array<{ status: string }>;
    expect(row.status).toBe('ACTIVE');
  });
});
