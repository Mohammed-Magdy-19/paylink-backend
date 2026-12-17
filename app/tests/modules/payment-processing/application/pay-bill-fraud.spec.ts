import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  Account,
  AccountNotFoundError,
  AccountsRepository,
  WalletService,
  WalletTransaction,
} from '@modules/accounts-wallet';
import {
  Biller,
  BillerCatalogRepository,
  CatalogFieldValidator,
} from '@modules/biller-catalog';
import {
  BillerAdapter,
  BillerAdapterFactory,
  BillerError,
  FakeBillerAdapter,
} from '@modules/biller-integration';
import {
  FeeCalculatorService,
  FeeConfigProvider,
  FeeRuleConfig,
  FeeStrategyResolver,
} from '@modules/fees-commissions';
import {
  BlockedAccountHandler,
  DailyLimitHandler,
  FraudAccountReader,
  FraudChecksService,
  FraudConfigProvider,
  FraudLimitsConfig,
  MaximumAmountHandler,
  MinimumAmountHandler,
  VelocityHandler,
} from '@modules/fraud-checks';
import {
  InMemoryPaymentProcessingRepository,
  PayBillService,
  PaymentStatus,
} from '@modules/payment-processing';
import { ErrorCode, Money } from '../../../../src/shared';
import { AuditService, type TransactionContext } from '../../../../src/shared/db';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const CUSTOMER_WALLET_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SYSTEM_WALLET_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BILLER_PAYABLE_WALLET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ELECTROCO_BILLER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ELECTROCO_SERVICE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

function createB4bHarness(options?: {
  initialBalance?: string;
  verificationLevel?: 'BASIC' | 'VERIFIED';
  accountStatus?: 'ACTIVE' | 'BLOCKED';
  limits?: Partial<FraudLimitsConfig>;
}) {
  const initialBalance = options?.initialBalance ?? '50000.00';
  type TestWalletRepo = ConstructorParameters<typeof WalletService>[0];
  type TestLedgerEntry = Awaited<ReturnType<TestWalletRepo['readEntries']>>[number];

  const ledgerEntries: TestLedgerEntry[] = [
    {
      id: 'seed-1',
      walletId: CUSTOMER_WALLET_ID,
      ledgerAccount: 'CUSTOMER_AVAILABLE',
      direction: 'CREDIT',
      amount: Money.fromString(initialBalance),
      actorId: 'seed',
      reason: 'Seed balance',
      paymentId: null,
      createdAt: '2026-12-17T00:00:00.000Z',
    },
  ];
  const lockCalls: string[] = [];

  const walletRepo: TestWalletRepo = {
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
    lockWallet: async (walletId: string) => {
      lockCalls.push(walletId);
    },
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

  const auditService = {
    append: async () => undefined,
    findByRelatedReference: async () => [],
  } as unknown as AuditService;

  const walletService = new WalletService(walletRepo, auditService);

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

  const billerRepo: BillerCatalogRepository = {
    findAllEnabled: async () => [electroco],
    findById: async (id: string) => (id === ELECTROCO_BILLER_ID ? electroco : null),
    findByCode: async (code: string) => (code === 'ELECTROCO' ? electroco : null),
    save: async (b) => b,
  };

  const feeConfigProvider: FeeConfigProvider = {
    getFeeRule: async (): Promise<FeeRuleConfig> => ({
      strategyType: 'FIXED',
      parameters: { fixedAmount: '2.50' },
    }),
    getPromotion: async () => null,
    getAgentCommissionRate: async () => '0.40',
  };

  const feeCalculator = new FeeCalculatorService(
    feeConfigProvider,
    new FeeStrategyResolver([
      {
        type: 'FIXED',
        calculate: ({ parameters }) =>
          Money.fromString(String(parameters.fixedAmount ?? '2.50')),
      },
    ]),
  );

  const electrocoAdapter = new FakeBillerAdapter('ELECTROCO', {
    supportsInquiry: true,
  });
  const adapterFactory: BillerAdapterFactory = {
    resolve: (code: string): BillerAdapter => {
      if (code === 'ELECTROCO') {
        return electrocoAdapter;
      }
      throw new BillerError(ErrorCode.BILLER_UNAVAILABLE, {
        billerCode: code,
        operation: 'resolve',
      });
    },
  };

  const paymentRepo = new InMemoryPaymentProcessingRepository();

  let account = Account.registerCustomer({
    id: CUSTOMER_ID,
    phoneNumber: '01012345678',
    name: 'Fraud Test Customer',
    createdAt: new Date('2026-12-17T00:00:00.000Z'),
  });
  if (options?.verificationLevel === 'VERIFIED') {
    account = account.upgradeToVerified();
  }
  if (options?.accountStatus === 'BLOCKED') {
    account = account.block();
  }

  const accountsRepo: AccountsRepository = {
    transaction: async <T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> =>
      work({} as TransactionContext),
    createCustomer: async () => {
      throw new Error('not used');
    },
    findById: async (id: string) =>
      id === CUSTOMER_ID ? { account, walletId: CUSTOMER_WALLET_ID } : null,
    update: async () => {
      throw new Error('not used');
    },
  };

  const accountReader: FraudAccountReader = {
    getAccountForFraudCheck: async (accountId: string) => {
      const found = await accountsRepo.findById(
        accountId,
        {} as TransactionContext,
      );
      if (!found) {
        throw new AccountNotFoundError(accountId);
      }
      return {
        accountId: found.account.id,
        verificationLevel: found.account.verificationLevel,
        status: found.account.status,
      };
    },
  };

  const limitsConfig: FraudLimitsConfig = {
    singleMin: Money.fromString('5.00'),
    singleMax: Money.fromString('10000.00'),
    dailyLimitBasic: Money.fromString('5000.00'),
    dailyLimitVerified: Money.fromString('30000.00'),
    velocityMaxAttempts: 5,
    velocityWindowSeconds: 60,
    velocityBlockSeconds: 600,
    ...options?.limits,
  };

  const fraudConfigProvider: FraudConfigProvider = {
    getLimitsConfig: async () => limitsConfig,
  };

  const velocityBlocks = new Map<string, Date>();
  const velocityBlockStore = {
    getBlockedUntil: async (accountId: string) =>
      velocityBlocks.get(accountId) ?? null,
    recordBlock: async (accountId: string, blockedUntil: Date) => {
      velocityBlocks.set(accountId, blockedUntil);
    },
  };

  const activityReader = {
    getDailyBillTotal: async (
      accountId: string,
      dayStartUtc: Date,
      dayEndUtc: Date,
    ) => paymentRepo.getDailyBillTotal(accountId, dayStartUtc, dayEndUtc),
    countRecentAttempts: async (
      accountId: string,
      windowStartUtc: Date,
      atUtc: Date,
    ) => paymentRepo.countRecentAttempts(accountId, windowStartUtc, atUtc),
  };

  const fraudChecks = new FraudChecksService(
    fraudConfigProvider,
    accountReader,
    activityReader,
    velocityBlockStore,
    [
      new MinimumAmountHandler(),
      new MaximumAmountHandler(),
      new DailyLimitHandler(),
      new VelocityHandler(),
      new BlockedAccountHandler(),
    ],
  );

  const service = new PayBillService(
    paymentRepo,
    billerRepo,
    new CatalogFieldValidator(),
    feeCalculator,
    walletService,
    walletRepo,
    adapterFactory,
    new EventEmitter2(),
    fraudChecks,
  );

  return {
    service,
    walletService,
    electrocoAdapter,
    lockCalls,
    ledgerEntries,
  };
}

describe('PayBillService + FraudChecksService + Wallet Lock (B4b)', () => {
  it('rejects below minimum amount as Rejected (BELOW_MIN_SINGLE) without holding funds or calling biller', async () => {
    const h = createB4bHarness();

    const result = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440201',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '4.99',
      },
      new Date('2026-12-17T10:00:00.000Z'),
    );

    expect(result.httpStatus).toBe(201);
    expect(result.payment.status).toBe(PaymentStatus.Rejected);
    expect(result.history[result.history.length - 1]?.reason).toContain(
      ErrorCode.BELOW_MIN_SINGLE,
    );
    expect(h.electrocoAdapter.payRequests).toHaveLength(0);
    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('50000.00');
    expect(balance.held.toString()).toBe('0.00');
    expect(h.lockCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('rejects above maximum amount as Rejected (ABOVE_MAX_SINGLE) without holding funds or calling biller', async () => {
    const h = createB4bHarness();

    const result = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440202',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '10000.01',
      },
      new Date('2026-12-17T10:00:00.000Z'),
    );

    expect(result.httpStatus).toBe(201);
    expect(result.payment.status).toBe(PaymentStatus.Rejected);
    expect(result.history[result.history.length - 1]?.reason).toContain(
      ErrorCode.ABOVE_MAX_SINGLE,
    );
    expect(h.electrocoAdapter.payRequests).toHaveLength(0);
  });

  it('enforces daily limit across multiple payments and rejects excess with DAILY_LIMIT_EXCEEDED', async () => {
    const h = createB4bHarness({ verificationLevel: 'BASIC' });
    const dayTime = new Date('2026-12-17T10:00:00.000Z');

    const first = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440203',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '4500.00',
      },
      dayTime,
    );
    expect(first.payment.status).toBe(PaymentStatus.Completed);

    const second = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440204',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '500.01',
      },
      new Date('2026-12-17T10:01:00.000Z'),
    );
    expect(second.payment.status).toBe(PaymentStatus.Rejected);
    expect(second.history[second.history.length - 1]?.reason).toContain(
      ErrorCode.DAILY_LIMIT_EXCEEDED,
    );
    expect(h.electrocoAdapter.payRequests).toHaveLength(1);
  });

  it('enforces velocity limit on 6th attempt within 60 seconds (VELOCITY_BLOCKED)', async () => {
    const h = createB4bHarness();
    const t0 = new Date('2026-12-17T10:00:00.000Z').getTime();

    for (let i = 0; i < 5; i += 1) {
      const ok = await h.service.payBill(
        { accountId: CUSTOMER_ID, role: 'customer' },
        {
          idempotencyKey: `550e8400-e29b-41d4-a716-44665544021${i}`,
          walletId: CUSTOMER_WALLET_ID,
          billerId: ELECTROCO_BILLER_ID,
          fields: { meterNumber: '1234567890' },
          amount: '10.00',
        },
        new Date(t0 + i * 1000),
      );
      expect(ok.payment.status).toBe(PaymentStatus.Completed);
    }

    const sixth = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440215',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '10.00',
      },
      new Date(t0 + 10_000),
    );
    expect(sixth.payment.status).toBe(PaymentStatus.Rejected);
    expect(sixth.history[sixth.history.length - 1]?.reason).toContain(
      ErrorCode.VELOCITY_BLOCKED,
    );
    expect(h.electrocoAdapter.payRequests).toHaveLength(5);
  });

  it('rejects blocked account with ACCOUNT_BLOCKED without calling biller', async () => {
    const h = createB4bHarness({ accountStatus: 'BLOCKED' });

    const result = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440220',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '100.00',
      },
      new Date('2026-12-17T10:00:00.000Z'),
    );

    expect(result.payment.status).toBe(PaymentStatus.Rejected);
    expect(result.history[result.history.length - 1]?.reason).toContain(
      ErrorCode.ACCOUNT_BLOCKED,
    );
    expect(h.electrocoAdapter.payRequests).toHaveLength(0);
  });

  it('prevents concurrent requests from bypassing daily limit', async () => {
    const h = createB4bHarness({ verificationLevel: 'BASIC' });
    const at = new Date('2026-12-17T10:00:00.000Z');

    const [r1, r2] = await Promise.all([
      h.service.payBill(
        { accountId: CUSTOMER_ID, role: 'customer' },
        {
          idempotencyKey: '550e8400-e29b-41d4-a716-446655440230',
          walletId: CUSTOMER_WALLET_ID,
          billerId: ELECTROCO_BILLER_ID,
          fields: { meterNumber: '1234567890' },
          amount: '3000.00',
        },
        at,
      ),
      h.service.payBill(
        { accountId: CUSTOMER_ID, role: 'customer' },
        {
          idempotencyKey: '550e8400-e29b-41d4-a716-446655440231',
          walletId: CUSTOMER_WALLET_ID,
          billerId: ELECTROCO_BILLER_ID,
          fields: { meterNumber: '1234567890' },
          amount: '3000.00',
        },
        at,
      ),
    ]);

    const statuses = [r1.payment.status, r2.payment.status].sort();
    expect(statuses).toEqual([PaymentStatus.Completed, PaymentStatus.Rejected]);
  });
});
