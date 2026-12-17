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
  InMemoryRefundRequestRepository,
  PaymentProcessingModule,
  REFUND_REQUEST_REPOSITORY,
} from '@modules/payment-processing';
import { createValidationPipe, Money } from '../../../../src/shared';
import { AuditService, PrismaService, type TransactionContext } from '../../../../src/shared/db';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const SUPPORT_ID = '33333333-3333-4333-8333-333333333333';
const CUSTOMER_WALLET_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SYSTEM_WALLET_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BILLER_PAYABLE_WALLET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ELECTROCO_BILLER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ELECTROCO_SERVICE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

describe('SupportPaymentsController (B5 HTTP / supertest)', () => {
  let app: INestApplication;
  let currentUser: { accountId: string; role: string } | undefined;

  beforeEach(async () => {
    currentUser = { accountId: CUSTOMER_ID, role: 'customer' };
    const electrocoAdapter = new FakeBillerAdapter('ELECTROCO', { supportsInquiry: true });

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
          ledgerEntries.push({
            ...p,
            id: `le-${ledgerEntries.length + 1}`,
            createdAt: new Date().toISOString(),
          });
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
      name: 'B5 Customer',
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
      .useValue({
        append: async () => undefined,
        findByRelatedReference: async () => [],
      })
      .overrideProvider(REFUND_REQUEST_REPOSITORY)
      .useValue(new InMemoryRefundRequestRepository())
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

  it('GET /support/payments/:reference enforces support/admin role and returns full history', async () => {
    const payRes = await request(app.getHttpServer())
      .post('/payments')
      .send({
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440301',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '100.00',
      })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/support/payments/${payRes.body.reference}`)
      .expect(403);

    currentUser = { accountId: SUPPORT_ID, role: 'support' };
    const searchRes = await request(app.getHttpServer())
      .get(`/support/payments/${payRes.body.reference}`)
      .expect(200);

    expect(searchRes.body.payment.reference).toBe(payRes.body.reference);
    expect(searchRes.body.history).toHaveLength(4);
    expect(Array.isArray(searchRes.body.ledgerEntries)).toBe(true);
    expect(Array.isArray(searchRes.body.notifications)).toBe(true);

    await request(app.getHttpServer())
      .get('/support/payments/PAY-MISSING')
      .expect(404);
  });

  it('POST /payments/:reference/refund-requests and PATCH /refund-requests/:id/approve enforce roles and validation', async () => {
    const payRes = await request(app.getHttpServer())
      .post('/payments')
      .send({
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440302',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '100.00',
      })
      .expect(201);

    const refundReqRes = await request(app.getHttpServer())
      .post(`/payments/${payRes.body.reference}/refund-requests`)
      .send({ reason: 'Wrong meter' })
      .expect(201);
    expect(refundReqRes.body.status).toBe('PENDING');

    // Customer cannot approve refund
    await request(app.getHttpServer())
      .patch(`/refund-requests/${refundReqRes.body.id}/approve`)
      .send({ reason: 'Self approve' })
      .expect(403);

    // Support approves refund
    currentUser = { accountId: SUPPORT_ID, role: 'support' };
    const approveRes = await request(app.getHttpServer())
      .patch(`/refund-requests/${refundReqRes.body.id}/approve`)
      .send({ reason: 'Confirmed' })
      .expect(200);
    expect(approveRes.body.status).toBe('APPROVED');
  });
});
