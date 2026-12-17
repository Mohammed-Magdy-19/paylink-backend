import { INestApplication } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  Account,
  ACCOUNTS_REPOSITORY,
  AccountsRepository,
  WALLET_REPOSITORY,
  WalletService,
  WalletTransaction,
} from '@modules/accounts-wallet';
import {
  Biller,
  BILLER_CATALOG_REPOSITORY,
  BillerCatalogRepository,
} from '@modules/biller-catalog';
import { FakeBillerAdapter } from '@modules/biller-integration';
import { FEE_CONFIG_PROVIDER, FeeConfigProvider } from '@modules/fees-commissions';
import { FRAUD_CONFIG_PROVIDER, FraudConfigProvider } from '@modules/fraud-checks';
import {
  InMemoryPaymentProcessingRepository,
  PaymentProcessingModule,
} from '@modules/payment-processing';
import { createValidationPipe, Money } from '../../../../src/shared';
import { AuditService, PrismaService, type TransactionContext } from '../../../../src/shared/db';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_CUSTOMER_ID = '22222222-2222-4222-8222-222222222222';
const CUSTOMER_WALLET_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SYSTEM_WALLET_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BILLER_PAYABLE_WALLET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ELECTROCO_BILLER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ELECTROCO_SERVICE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

describe('PaymentsController (HTTP / supertest)', () => {
  let app: INestApplication;
  let electrocoAdapter: FakeBillerAdapter;
  let currentUser: { accountId: string; role: string } | undefined;

  beforeEach(async () => {
    currentUser = { accountId: CUSTOMER_ID, role: 'customer' };
    electrocoAdapter = new FakeBillerAdapter('ELECTROCO', { supportsInquiry: true });

    type TestWalletRepo = ConstructorParameters<typeof WalletService>[0];
    type TestLedgerEntry = Awaited<ReturnType<TestWalletRepo['readEntries']>>[number];
    const ledgerEntries: TestLedgerEntry[] = [
      {
        id: 'seed-1',
        walletId: CUSTOMER_WALLET_ID,
        ledgerAccount: 'CUSTOMER_AVAILABLE',
        direction: 'CREDIT',
        amount: Money.fromString('1000.00'),
        actorId: 'seed',
        reason: 'Seed',
        paymentId: null,
        createdAt: '2026-12-17T00:00:00.000Z',
      },
    ];

    const fakeWalletRepo: TestWalletRepo = {
      transaction: async <T>(work: (tx: WalletTransaction) => Promise<T>): Promise<T> =>
        work({} as TransactionContext),
      findWalletByAccount: async (accountId: string) => ({
        id: CUSTOMER_WALLET_ID,
        accountId,
        billerId: null,
        walletType: 'CUSTOMER',
      }),
      findAgentWallet: async () => {
        throw new Error('not used');
      },
      findSystemWallet: async (billerId: string | null) => ({
        id: billerId ? BILLER_PAYABLE_WALLET_ID : SYSTEM_WALLET_ID,
        accountId: null,
        billerId,
        walletType: 'SYSTEM',
      }),
      lockWallet: async () => undefined,
      readEntries: async (walletId: string) =>
        ledgerEntries.filter((e) => e.walletId === walletId),
      append: async (postings: Parameters<TestWalletRepo['append']>[0]) => {
        for (const p of postings) {
          ledgerEntries.push({ ...p, id: `le-${ledgerEntries.length + 1}`, createdAt: new Date().toISOString() });
        }
      },
    };

    const electroco: Biller = {
      id: ELECTROCO_BILLER_ID,
      code: 'ELECTROCO',
      name: 'ElectroCo',
      protocol: 'REST_JSON',
      enabled: true,
      supportsLiveInquiry: true,
      services: [
        {
          id: ELECTROCO_SERVICE_ID,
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

    const fakeBillerRepo: BillerCatalogRepository = {
      findAllEnabled: async () => [electroco],
      findById: async (id: string) => (id === ELECTROCO_BILLER_ID ? electroco : null),
      findByCode: async (code: string) => (code === 'ELECTROCO' ? electroco : null),
      save: async (b) => b,
    };

    const fakeFeeConfig: FeeConfigProvider = {
      getFeeRule: async () => ({ strategyType: 'FIXED', parameters: { fixedAmount: '2.50' } }),
      getPromotion: async () => null,
      getAgentCommissionRate: async () => '0.40',
    };

    const customerAccount = Account.registerCustomer({
      id: CUSTOMER_ID,
      phoneNumber: '01012345678',
      name: 'Controller Customer',
      createdAt: new Date('2026-12-17T00:00:00.000Z'),
    });
    const fakeAccountsRepo: AccountsRepository = {
      transaction: async <T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> =>
        work({} as TransactionContext),
      createCustomer: async () => {
        throw new Error('not used');
      },
      findById: async (id: string) =>
        id === CUSTOMER_ID ? { account: customerAccount, walletId: CUSTOMER_WALLET_ID } : null,
      update: async () => {
        throw new Error('not used');
      },
    };
    const fakeFraudConfig: FraudConfigProvider = {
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

    const moduleRef = await Test.createTestingModule({
      imports: [
        EventEmitterModule.forRoot(),
        PaymentProcessingModule.register({
          repository: new InMemoryPaymentProcessingRepository(),
          billerAdapters: [electrocoAdapter],
        }),
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({ onModuleDestroy: async () => undefined })
      .overrideProvider(AuditService)
      .useValue({ append: async () => undefined })
      .overrideProvider(ACCOUNTS_REPOSITORY)
      .useValue(fakeAccountsRepo)
      .overrideProvider(WALLET_REPOSITORY)
      .useValue(fakeWalletRepo)
      .overrideProvider(BILLER_CATALOG_REPOSITORY)
      .useValue(fakeBillerRepo)
      .overrideProvider(FEE_CONFIG_PROVIDER)
      .useValue(fakeFeeConfig)
      .overrideProvider(FRAUD_CONFIG_PROVIDER)
      .useValue(fakeFraudConfig)
      .compile();

    app = moduleRef.createNestApplication();
    app.use((req: { user?: unknown }, _res: unknown, next: () => void) => {
      req.user = currentUser;
      next();
    });
    app.useGlobalPipes(createValidationPipe());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('POST /payments returns 201 on completed payment and GET /payments/:reference returns it', async () => {
    const res = await request(app.getHttpServer())
      .post('/payments')
      .send({
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440100',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '350.00',
      })
      .expect(201);

    expect(res.body.status).toBe('Completed');
    expect(res.body.reference).toBeDefined();
    expect(res.body.statusUrl).toBe(`/payments/${res.body.reference}`);

    const getRes = await request(app.getHttpServer())
      .get(`/payments/${res.body.reference}`)
      .expect(200);
    expect(getRes.body.status).toBe('Completed');
    expect(getRes.body.history).toHaveLength(4);
  });

  it('POST /payments returns 202 with statusUrl when outcome is Unknown', async () => {
    electrocoAdapter.willPay({ status: 'UNKNOWN' });

    const res = await request(app.getHttpServer())
      .post('/payments')
      .send({
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440101',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '350.00',
      })
      .expect(202);

    expect(res.body.status).toBe('Unknown');
    expect(res.body.statusUrl).toBe(`/payments/${res.body.reference}`);
  });

  it('POST /payments returns 422 on invalid DTO shape and 409 on idempotency conflict', async () => {
    await request(app.getHttpServer())
      .post('/payments')
      .send({
        idempotencyKey: 'not-a-uuid',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: 350,
      })
      .expect(422);

    const key = '550e8400-e29b-41d4-a716-446655440102';
    await request(app.getHttpServer())
      .post('/payments')
      .send({
        idempotencyKey: key,
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '100.00',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/payments')
      .send({
        idempotencyKey: key,
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '200.00',
      })
      .expect(409);
  });

  it('GET /payments/:reference returns 403 for another customer and 404 for unknown reference', async () => {
    const res = await request(app.getHttpServer())
      .post('/payments')
      .send({
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440103',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '100.00',
      })
      .expect(201);

    currentUser = { accountId: OTHER_CUSTOMER_ID, role: 'customer' };
    await request(app.getHttpServer())
      .get(`/payments/${res.body.reference}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/payments/PAY-MISSING')
      .expect(404);
  });
});
