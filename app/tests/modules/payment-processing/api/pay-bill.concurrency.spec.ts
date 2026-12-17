import { randomUUID } from 'node:crypto';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Pool } from 'pg';
import {
  Biller,
  BILLER_CATALOG_REPOSITORY,
  BillerCatalogRepository,
} from '@modules/biller-catalog';
import { FakeBillerAdapter } from '@modules/biller-integration';
import {
  FEE_CONFIG_PROVIDER,
  FeeConfigProvider,
} from '@modules/fees-commissions';
import {
  FRAUD_CONFIG_PROVIDER,
  FraudConfigProvider,
} from '@modules/fraud-checks';
import {
  PayBillService,
  PaymentProcessingModule,
  PaymentStatus,
} from '@modules/payment-processing';
import { Money } from '../../../../src/shared';
import { PrismaService } from '../../../../src/shared/db';
import { deployPrismaMigrations } from '../../../database/prisma-migration.helper';

jest.setTimeout(120_000);

describe('PayBill B4b concurrency (PostgreSQL / HC 4)', () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;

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
    pool = new Pool({ connectionString: connectionUri });

    // Force concurrent transactions to overlap after reading/before debiting
    // so SELECT ... FOR UPDATE on wallets is genuinely exercised.
    await pool.query(`
      CREATE FUNCTION delay_b4b_customer_wallet_debit() RETURNS trigger AS $$
      BEGIN
        IF NEW.ledger_account = 'CUSTOMER_AVAILABLE' AND NEW.direction = 'DEBIT' THEN
          PERFORM pg_sleep(0.25);
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await pool.query(`
      CREATE TRIGGER delay_b4b_customer_wallet_debit
      BEFORE INSERT ON ledger_entries
      FOR EACH ROW EXECUTE FUNCTION delay_b4b_customer_wallet_debit()
    `);
  });

  afterAll(async () => {
    if (pool) {
      await pool.query(
        'DROP TRIGGER IF EXISTS delay_b4b_customer_wallet_debit ON ledger_entries',
      );
      await pool.query('DROP FUNCTION IF EXISTS delay_b4b_customer_wallet_debit()');
      await pool.end();
    }
    if (container) {
      await container.stop();
    }
  });

  it('test_concurrent_payments_one_rejected (HC 4, US-30)', async () => {
    const suffix = randomUUID();
    const [account] = (
      await pool.query(
        `INSERT INTO accounts (phone_number, name, role, verification_level, status)
         VALUES ($1, 'B4b Concurrency Customer', 'CUSTOMER', 'VERIFIED', 'ACTIVE')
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

    const [billerRow] = (
      await pool.query(
        `INSERT INTO billers (code, name, protocol, supports_live_inquiry, enabled)
         VALUES ($1, 'ElectroCo', 'REST_JSON', true, true)
         RETURNING id`,
        [`ELECTROCO_${suffix.slice(0, 8)}`],
      )
    ).rows as Array<{ id: string }>;

    const [serviceRow] = (
      await pool.query(
        `INSERT INTO biller_services (biller_id, code, name, service_type, min_amount, max_amount, enabled)
         VALUES ($1, 'ELEC_BILL', 'Electricity Bill', 'ELECTRICITY', 5.00, 10000.00, true)
         RETURNING id`,
        [billerRow.id],
      )
    ).rows as Array<{ id: string }>;

    await pool.query(
      `INSERT INTO wallets (biller_id, wallet_type) VALUES ($1, 'SYSTEM')`,
      [billerRow.id],
    );
    const existingSystem = await pool.query(
      `SELECT id FROM wallets WHERE wallet_type = 'SYSTEM' AND account_id IS NULL AND biller_id IS NULL`,
    );
    if (existingSystem.rows.length === 0) {
      await pool.query(
        `INSERT INTO wallets (wallet_type) VALUES ('SYSTEM')`,
      );
    }

    await pool.query(
      `INSERT INTO ledger_entries (wallet_id, ledger_account, direction, amount, actor_id, reason)
       VALUES ($1, 'CUSTOMER_AVAILABLE', 'CREDIT', 400.00, $2, 'Initial funding')`,
      [wallet.id, account.id],
    );

    const biller: Biller = {
      id: billerRow.id,
      code: 'ELECTROCO',
      name: 'ElectroCo',
      protocol: 'REST_JSON',
      enabled: true,
      supportsLiveInquiry: true,
      services: [
        {
          id: serviceRow.id,
          code: 'ELEC_BILL',
          name: 'Electricity Bill',
          serviceType: 'ELECTRICITY',
          minAmount: '5.00',
          maxAmount: '10000.00',
          enabled: true,
          fields: [
            {
              key: 'meterNumber',
              label: 'Meter Number',
              pattern: '^[0-9]{10}$',
              minLength: 10,
              maxLength: 10,
              required: true,
            },
          ],
        },
      ],
    };

    const billerRepo: BillerCatalogRepository = {
      findAllEnabled: async () => [biller],
      findById: async (id: string) => (id === biller.id ? biller : null),
      findByCode: async (code: string) => (code === biller.code ? biller : null),
      save: async (b) => b,
    };

    const feeConfig: FeeConfigProvider = {
      getFeeRule: async () => ({
        strategyType: 'FIXED',
        parameters: { fixedAmount: '2.50' },
      }),
      getPromotion: async () => null,
      getAgentCommissionRate: async () => '0.40',
    };

    const fraudConfig: FraudConfigProvider = {
      getLimitsConfig: async () => ({
        singleMin: Money.fromString('5.00'),
        singleMax: Money.fromString('10000.00'),
        dailyLimitBasic: Money.fromString('5000.00'),
        dailyLimitVerified: Money.fromString('30000.00'),
        velocityMaxAttempts: 5,
        velocityWindowSeconds: 60,
        velocityBlockSeconds: 600,
      }),
    };

    const fakeAdapter = new FakeBillerAdapter('ELECTROCO', {
      supportsInquiry: true,
    });

    const moduleRef = await Test.createTestingModule({
      imports: [
        EventEmitterModule.forRoot(),
        PaymentProcessingModule.register({
          billerAdapters: [fakeAdapter],
        }),
      ],
    })
      .overrideProvider(BILLER_CATALOG_REPOSITORY)
      .useValue(billerRepo)
      .overrideProvider(FEE_CONFIG_PROVIDER)
      .useValue(feeConfig)
      .overrideProvider(FRAUD_CONFIG_PROVIDER)
      .useValue(fraudConfig)
      .compile();

    const payBillService = moduleRef.get(PayBillService);
    const prisma = moduleRef.get(PrismaService);
    await prisma.onModuleInit();

    const [r1, r2] = await Promise.all([
      payBillService.payBill(
        { accountId: account.id, role: 'customer' },
        {
          idempotencyKey: randomUUID(),
          walletId: wallet.id,
          billerId: biller.id,
          fields: { meterNumber: '1234567890' },
          amount: '350.00',
        },
      ),
      payBillService.payBill(
        { accountId: account.id, role: 'customer' },
        {
          idempotencyKey: randomUUID(),
          walletId: wallet.id,
          billerId: biller.id,
          fields: { meterNumber: '1234567890' },
          amount: '350.00',
        },
      ),
    ]);

    const statuses = [r1.payment.status, r2.payment.status].sort();
    expect(statuses).toEqual([PaymentStatus.Completed, PaymentStatus.Rejected]);

    const balanceRows = (
      await pool.query(
        `SELECT
           COALESCE(SUM(CASE WHEN ledger_account = 'CUSTOMER_AVAILABLE' AND direction = 'CREDIT' THEN amount ELSE 0 END), 0)
           - COALESCE(SUM(CASE WHEN ledger_account = 'CUSTOMER_AVAILABLE' AND direction = 'DEBIT' THEN amount ELSE 0 END), 0) AS available,
           COALESCE(SUM(CASE WHEN ledger_account = 'CUSTOMER_HELD' AND direction = 'CREDIT' THEN amount ELSE 0 END), 0)
           - COALESCE(SUM(CASE WHEN ledger_account = 'CUSTOMER_HELD' AND direction = 'DEBIT' THEN amount ELSE 0 END), 0) AS held
         FROM ledger_entries
         WHERE wallet_id = $1`,
        [wallet.id],
      )
    ).rows as Array<{ available: string; held: string }>;

    expect(Number(balanceRows[0].available)).toBeCloseTo(47.5, 2);
    expect(Number(balanceRows[0].held)).toBeCloseTo(0, 2);

    await moduleRef.close();
  });
});
