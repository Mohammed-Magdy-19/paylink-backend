import { INestApplication } from '@nestjs/common';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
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
  NotificationsModule,
  type NotificationSenderPort,
} from '@modules/notifications';
import {
  InMemoryPaymentProcessingRepository,
  PaymentProcessingModule,
  PaymentStatus,
} from '@modules/payment-processing';
import { createValidationPipe, Money } from '../../../../src/shared';
import { ConfigService, InMemoryConfigStore } from '../../../../src/shared/config';
import { AuditService, PrismaService, type TransactionContext } from '../../../../src/shared/db';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const SUPPORT_ID = '33333333-3333-4333-8333-333333333333';
const CUSTOMER_WALLET_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SYSTEM_WALLET_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BILLER_PAYABLE_WALLET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const TOPUPNET_BILLER_ID = '99999999-9999-4999-8999-999999999999';
const TOPUPNET_SERVICE_ID = '88888888-8888-4888-8888-888888888888';
const CUSTOMER_PHONE = '01012345678';

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe('TopUpNet callbacks (C5 / US-14 / Hard Case 6)', () => {
  let app: INestApplication;
  let topupAdapter: FakeBillerAdapter;
  let sender: jest.Mocked<NotificationSenderPort>;
  let emitted: Array<{ event: string; payload: Record<string, unknown> }>;
  let currentUser: { accountId: string; role: string };

  beforeEach(async () => {
    currentUser = { accountId: CUSTOMER_ID, role: 'customer' };
    emitted = [];
    sender = { send: jest.fn().mockResolvedValue(undefined) };
    topupAdapter = new FakeBillerAdapter('TOPUPNET', { supportsInquiry: false });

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
        ledgerEntries.filter((entry) => entry.walletId === walletId),
      append: async (postings: Parameters<TestWalletRepo['append']>[0]) => {
        for (const posting of postings) {
          ledgerEntries.push({
            ...posting,
            id: `le-${ledgerEntries.length + 1}`,
            createdAt: new Date().toISOString(),
          });
        }
      },
    };

    const topupnet: Biller = {
      id: TOPUPNET_BILLER_ID,
      code: 'TOPUPNET',
      name: 'TopUpNet',
      protocol: 'REST_JSON',
      enabled: true,
      supportsLiveInquiry: false,
      services: [
        {
          id: TOPUPNET_SERVICE_ID,
          code: 'MOBILE_TOPUP',
          name: 'Mobile Top-up',
          serviceType: 'TOPUP',
          minAmount: '5.00',
          maxAmount: '10000.00',
          enabled: true,
          fields: [
            {
              key: 'phoneNumber',
              label: 'Phone Number',
              pattern: '^01[0-9]{9}$',
              minLength: 11,
              maxLength: 11,
              required: true,
            },
          ],
        },
      ],
    };

    const fakeBillerRepo: BillerCatalogRepository = {
      findAllEnabled: async () => [topupnet],
      findById: async (id: string) => (id === TOPUPNET_BILLER_ID ? topupnet : null),
      findByCode: async (code: string) => (code === 'TOPUPNET' ? topupnet : null),
      save: async (biller: Biller) => biller,
    };

    // TopUpNet fee contract example: 1.5% of 120.00 = 1.80.
    const fakeFeeConfig: FeeConfigProvider = {
      getFeeRule: async () => ({
        strategyType: 'FIXED',
        parameters: { fixedAmount: '1.80' },
      }),
      getPromotion: async () => null,
      getAgentCommissionRate: async () => '0.40',
    };

    const customerAccount = Account.registerCustomer({
      id: CUSTOMER_ID,
      phoneNumber: CUSTOMER_PHONE,
      name: 'Callback Customer',
      createdAt: new Date('2026-12-17T00:00:00.000Z'),
    });
    const fakeAccountsRepo: AccountsRepository = {
      transaction: async <T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> =>
        work({} as TransactionContext),
      createCustomer: async () => {
        throw new Error('not used');
      },
      findById: async (id: string) =>
        id === CUSTOMER_ID
          ? { account: customerAccount, walletId: CUSTOMER_WALLET_ID }
          : null,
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
        NotificationsModule.register({
          configService: new ConfigService(
            new InMemoryConfigStore([
              { key: 'notification.retries', value: '3', valueType: 'integer' },
            ]),
          ),
          sender,
        }),
        PaymentProcessingModule.register({
          repository: new InMemoryPaymentProcessingRepository(),
          useInMemory: true,
          billerAdapters: [topupAdapter],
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

    const eventEmitter = moduleRef.get(EventEmitter2);
    eventEmitter.onAny((event, payload) => {
      emitted.push({
        event: String(event),
        payload: (payload ?? {}) as Record<string, unknown>,
      });
    });
  });

  afterEach(async () => {
    await app.close();
  });

  async function payAccepted(amount = '120.00', suffix = '01'): Promise<string> {
    topupAdapter.willPay({
      status: 'ACCEPTED',
      billerTransactionId: `TN-REQ-${suffix}`,
    });
    const res = await request(app.getHttpServer())
      .post('/payments')
      .send({
        idempotencyKey: `550e8400-e29b-41d4-a716-44665544${suffix}00`.slice(0, 36),
        walletId: CUSTOMER_WALLET_ID,
        billerId: TOPUPNET_BILLER_ID,
        fields: { phoneNumber: CUSTOMER_PHONE },
        amount,
      })
      .expect(202);
    expect(res.body.status).toBe(PaymentStatus.SentToBiller);
    return res.body.reference as string;
  }

  async function payUnknown(suffix = '99'): Promise<string> {
    topupAdapter.willPay({ status: 'UNKNOWN' });
    const res = await request(app.getHttpServer())
      .post('/payments')
      .send({
        idempotencyKey: `550e8400-e29b-41d4-a716-44665544${suffix}00`.slice(0, 36),
        walletId: CUSTOMER_WALLET_ID,
        billerId: TOPUPNET_BILLER_ID,
        fields: { phoneNumber: CUSTOMER_PHONE },
        amount: '120.00',
      })
      .expect(202);
    expect(res.body.status).toBe(PaymentStatus.Unknown);
    return res.body.reference as string;
  }

  function callbackBody(
    paymentReference: string,
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      callbackId: 'TN-CB-991024',
      paymentReference,
      billerTxId: 'TN-REQ-01',
      amount: '120.00',
      currency: 'EGP',
      status: 'success',
      reasonCode: null,
      completedAtUtc: '2026-11-25T16:04:10Z',
      ...overrides,
    };
  }

  async function postCallback(body: Record<string, unknown>) {
    return request(app.getHttpServer())
      .post('/callbacks/billers/topupnet')
      .send(body);
  }

  async function supportView(reference: string) {
    const previous = currentUser;
    currentUser = { accountId: SUPPORT_ID, role: 'support' };
    const res = await request(app.getHttpServer())
      .get(`/support/payments/${reference}`)
      .expect(200);
    currentUser = previous;
    return res.body as {
      payment: { status: PaymentStatus };
      history: Array<{ toState: PaymentStatus; event: string; reason: string | null }>;
      ledgerEntries: Array<{
        paymentId: string | null;
        walletId: string;
        ledgerAccount: string;
        direction: string;
      }>;
      callbacks: Array<{
        billerReference: string;
        externalStatus: string;
        processed: boolean;
      }>;
    };
  }

  it('test_duplicate_callback_ignored: same callbackId is logged, returns 200 and adds no state transition or ledger entry', async () => {
    const reference = await payAccepted();
    const body = callbackBody(reference);

    await postCallback(body).expect(200);
    await settle();

    const afterFirst = await supportView(reference);
    expect(afterFirst.payment.status).toBe(PaymentStatus.Completed);
    expect(afterFirst.history.map((entry) => entry.toState)).toEqual([
      PaymentStatus.Initiated,
      PaymentStatus.FundsHeld,
      PaymentStatus.SentToBiller,
      PaymentStatus.Completed,
    ]);
    expect(afterFirst.history[3]?.event).toBe('BILLER_CONFIRMED');
    expect(afterFirst.history[3]?.reason).toBe('TN-REQ-01');
    expect(afterFirst.ledgerEntries.length).toBeGreaterThan(2);
    expect(
      afterFirst.ledgerEntries.filter(
        (entry) => entry.ledgerAccount === 'BILLER_PAYABLE',
      ),
    ).toHaveLength(1);
    expect(afterFirst.callbacks).toHaveLength(1);
    expect(afterFirst.callbacks[0]).toMatchObject({
      billerReference: 'TN-REQ-01',
      externalStatus: 'success',
      processed: true,
    });
    const smsAfterFirst = sender.send.mock.calls.length;
    const completedEventsAfterFirst = emitted.filter(
      (event) => event.event === 'payment.completed',
    ).length;
    expect(completedEventsAfterFirst).toBe(1);

    // Hard Case 6: the exact same callback arrives a second time.
    await postCallback(body).expect(200);
    await settle();

    const afterDuplicate = await supportView(reference);
    expect(afterDuplicate.payment.status).toBe(PaymentStatus.Completed);
    expect(afterDuplicate.history).toHaveLength(4);
    expect(afterDuplicate.ledgerEntries).toHaveLength(
      afterFirst.ledgerEntries.length,
    );
    expect(afterDuplicate.callbacks).toHaveLength(2);
    expect(afterDuplicate.callbacks[1]).toMatchObject({
      billerReference: 'TN-REQ-01',
      externalStatus: 'success',
      processed: false,
    });
    expect(sender.send.mock.calls.length).toBe(smsAfterFirst);
    expect(
      emitted.filter((event) => event.event === 'payment.completed').length,
    ).toBe(completedEventsAfterFirst);

    // A different callbackId after the payment is already final is also ignored.
    await postCallback(
      callbackBody(reference, { callbackId: 'TN-CB-991025' }),
    ).expect(200);

    const afterFinal = await supportView(reference);
    expect(afterFinal.payment.status).toBe(PaymentStatus.Completed);
    expect(afterFinal.history).toHaveLength(4);
    expect(afterFinal.ledgerEntries).toHaveLength(
      afterFirst.ledgerEntries.length,
    );
    expect(afterFinal.callbacks).toHaveLength(3);
    expect(afterFinal.callbacks[2]?.processed).toBe(false);
  });

  it('test_topupnet_callback_correlated_by_reference: only the payment with that reference completes', async () => {
    const reference1 = await payAccepted('120.00', '01');
    const reference2 = await payAccepted('120.00', '02');
    expect(reference1).not.toBe(reference2);

    await postCallback(
      callbackBody(reference2, {
        callbackId: 'TN-CB-REF-2',
        billerTxId: 'TN-REQ-02',
      }),
    ).expect(200);

    const second = await supportView(reference2);
    expect(second.payment.status).toBe(PaymentStatus.Completed);
    expect(second.history[second.history.length - 1]?.reason).toBe('TN-REQ-02');
    expect(second.callbacks).toHaveLength(1);

    const first = await supportView(reference1);
    expect(first.payment.status).toBe(PaymentStatus.SentToBiller);
    expect(first.history).toHaveLength(3);
    expect(first.callbacks).toEqual([]);
    expect(
      first.ledgerEntries.filter(
        (entry) => entry.ledgerAccount === 'BILLER_PAYABLE',
      ),
    ).toEqual([]);

    await postCallback(
      callbackBody(reference1, {
        callbackId: 'TN-CB-REF-1',
        billerTxId: 'TN-REQ-01',
      }),
    ).expect(200);

    const firstAfter = await supportView(reference1);
    expect(firstAfter.payment.status).toBe(PaymentStatus.Completed);
    expect(
      firstAfter.ledgerEntries.filter(
        (entry) => entry.ledgerAccount === 'BILLER_PAYABLE',
      ),
    ).toHaveLength(1);
  });

  it('failed callback moves SentToBiller to Failed then Refunded, releases the hold and sends one SMS', async () => {
    const reference = await payAccepted();

    await postCallback(
      callbackBody(reference, {
        callbackId: 'TN-CB-FAIL-1',
        status: 'failed',
        reasonCode: 'TN_INVALID_MSISDN',
      }),
    ).expect(200);
    await settle();

    const view = await supportView(reference);
    expect(view.payment.status).toBe(PaymentStatus.Refunded);
    expect(view.history.map((entry) => entry.toState)).toEqual([
      PaymentStatus.Initiated,
      PaymentStatus.FundsHeld,
      PaymentStatus.SentToBiller,
      PaymentStatus.Failed,
      PaymentStatus.Refunded,
    ]);
    expect(view.history[3]?.event).toBe('BILLER_REFUSED');
    expect(view.history[4]?.event).toBe('HOLD_RELEASED');
    expect(view.history[3]?.reason).toBe('TN_INVALID_MSISDN');
    expect(view.history[4]?.reason).toBe('TN_INVALID_MSISDN');

    // Only the hold and its release touched the ledger; nothing was charged.
    expect(
      view.ledgerEntries.some((entry) =>
        ['BILLER_PAYABLE', 'PAYLINK_FEE_INCOME'].includes(entry.ledgerAccount),
      ),
    ).toBe(false);
    expect(
      view.ledgerEntries.filter(
        (entry) => entry.ledgerAccount === 'CUSTOMER_HELD',
      ),
    ).toHaveLength(2);

    expect(sender.send).toHaveBeenCalledTimes(1);
    const sms = sender.send.mock.calls[0]![0];
    expect(sms.recipient).toBe(CUSTOMER_PHONE);
    expect(sms.body).toContain(reference);
    expect(sms.body).toContain('121.80');
    expect(sms.body).toContain('the biller refused the payment');
    expect(sms.body).not.toMatch(/TN_INVALID_MSISDN|TN_/);

    const eventNames = emitted.map((event) => event.event);
    expect(eventNames.filter((name) => name === 'payment.failed')).toHaveLength(1);
    expect(eventNames.filter((name) => name === 'payment.refunded')).toHaveLength(1);
    expect(eventNames).not.toContain('payment.completed');
  });

  it('success callback on an Unknown payment completes it once', async () => {
    const reference = await payUnknown('99');
    expect((await supportView(reference)).payment.status).toBe(
      PaymentStatus.Unknown,
    );

    await postCallback(
      callbackBody(reference, {
        callbackId: 'TN-CB-UNKNOWN-1',
        billerTxId: 'TN-REQ-99',
      }),
    ).expect(200);
    await settle();

    const view = await supportView(reference);
    expect(view.payment.status).toBe(PaymentStatus.Completed);
    expect(view.history.map((entry) => entry.toState)).toEqual([
      PaymentStatus.Initiated,
      PaymentStatus.FundsHeld,
      PaymentStatus.SentToBiller,
      PaymentStatus.Unknown,
      PaymentStatus.Completed,
    ]);
    expect(
      view.ledgerEntries.filter(
        (entry) => entry.ledgerAccount === 'BILLER_PAYABLE',
      ),
    ).toHaveLength(1);
  });

  it('concurrent duplicate callbacks complete the payment once and log both', async () => {
    const reference = await payAccepted();
    const body = callbackBody(reference, { callbackId: 'TN-CB-CONCURRENT' });

    const [first, second] = await Promise.all([
      postCallback(body),
      postCallback(body),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    await settle();

    const view = await supportView(reference);
    expect(view.payment.status).toBe(PaymentStatus.Completed);
    expect(view.history).toHaveLength(4);
    expect(
      view.ledgerEntries.filter(
        (entry) => entry.ledgerAccount === 'BILLER_PAYABLE',
      ),
    ).toHaveLength(1);
    expect(view.callbacks).toHaveLength(2);
    expect(view.callbacks.filter((callback) => callback.processed)).toHaveLength(1);
    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it('returns 404 for an unknown payment reference and 422 for an invalid body', async () => {
    await postCallback(callbackBody('PAY-MISSING')).expect(404);

    await request(app.getHttpServer())
      .post('/callbacks/billers/topupnet')
      .send({
        ...callbackBody('PAY-ANY'),
        amount: 120,
        extraField: 'nope',
      })
      .expect(422)
      .expect((res) => {
        expect(res.body.statusCode).toBe(422);
        expect(res.body.errors).toHaveProperty('amount');
        expect(res.body.errors).toHaveProperty('extraField');
      });
  });
});
