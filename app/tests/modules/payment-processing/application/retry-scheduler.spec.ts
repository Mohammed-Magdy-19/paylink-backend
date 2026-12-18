import { EventEmitter2 } from '@nestjs/event-emitter';
import {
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
  InMemoryPaymentProcessingRepository,
  InMemoryRetryAttemptRepository,
  PayBillService,
  PaymentStateMachine,
  PaymentStatus,
  PaymentTransitionEvent,
  RetrySchedulerService,
} from '@modules/payment-processing';
import {
  ConfigService,
  ErrorCode,
  InMemoryConfigStore,
  Money,
} from '../../../../src/shared';
import {
  AuditService,
  type AuditRecordInput,
  type TransactionContext,
} from '../../../../src/shared/db';
import type { ConfigEntry } from '../../../../src/shared';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const CUSTOMER_WALLET_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SYSTEM_WALLET_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BILLER_PAYABLE_WALLET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ELECTROCO_BILLER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ELECTROCO_SERVICE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

const T0 = new Date('2026-12-18T10:00:00.000Z');

function atMinute(minute: number): Date {
  return new Date(T0.getTime() + minute * 60_000);
}

function defaultRetryConfig(): ConfigEntry[] {
  return [
    { key: 'biller.retry.first', value: '1', valueType: 'duration' },
    { key: 'biller.retry.second', value: '5', valueType: 'duration' },
    { key: 'biller.retry.third', value: '15', valueType: 'duration' },
  ];
}

function createHarness(
  initialBalance = '500.00',
  configEntries: readonly ConfigEntry[] = defaultRetryConfig(),
) {
  type TestWalletRepo = ConstructorParameters<typeof WalletService>[0];
  type TestLedgerEntry = Awaited<
    ReturnType<TestWalletRepo['readEntries']>
  >[number];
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
      createdAt: '2026-12-18T00:00:00.000Z',
    },
  ];

  const walletRepo: TestWalletRepo = {
    transaction: async <T>(
      work: (tx: WalletTransaction) => Promise<T>,
    ): Promise<T> => work({} as TransactionContext),
    findWalletByAccount: async (accountId: string) => {
      if (accountId === CUSTOMER_ID) {
        return {
          id: CUSTOMER_WALLET_ID,
          accountId: CUSTOMER_ID,
          billerId: null,
          walletType: 'CUSTOMER',
        };
      }
      throw new Error(`No wallet for ${accountId}`);
    },
    findAgentWallet: async () => {
      throw new Error('No agent in this harness');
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

  const auditService = {
    append: async (record: AuditRecordInput) => {
      void record;
    },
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
    findById: async (id: string) =>
      id === ELECTROCO_BILLER_ID ? electroco : null,
    findByCode: async (code: string) =>
      code === 'ELECTROCO' ? electroco : null,
    save: async (biller: Biller) => biller,
  };

  const feeConfigProvider: FeeConfigProvider = {
    getFeeRule: async (serviceType: string): Promise<FeeRuleConfig | null> => {
      if (serviceType === 'ELECTRICITY') {
        return { strategyType: 'FIXED', parameters: { amount: '2.50' } };
      }
      return null;
    },
    getPromotion: async () => null,
    getAgentCommissionRate: async () => '0.40',
  };

  const feeCalculator = new FeeCalculatorService(
    feeConfigProvider,
    new FeeStrategyResolver([
      {
        type: 'FIXED',
        calculate: ({ parameters }) =>
          Money.fromString(String(parameters.amount ?? '2.50')),
      },
    ]),
  );

  const electrocoAdapter = new FakeBillerAdapter('ELECTROCO', {
    supportsInquiry: true,
  });
  const adapters = new Map<string, BillerAdapter>([
    ['ELECTROCO', electrocoAdapter],
  ]);
  const adapterFactory: BillerAdapterFactory = {
    resolve: (code: string) => {
      const adapter = adapters.get(code);
      if (!adapter) {
        throw new BillerError(ErrorCode.BILLER_UNAVAILABLE, {
          billerCode: code,
          operation: 'resolve',
        });
      }
      return adapter;
    },
  };

  const paymentRepo = new InMemoryPaymentProcessingRepository();
  const retryRepo = new InMemoryRetryAttemptRepository();
  const configService = new ConfigService(
    new InMemoryConfigStore([...configEntries]),
  );
  const eventEmitter = new EventEmitter2();
  const emittedEvents: Array<{ name: string; payload: unknown }> = [];
  eventEmitter.onAny((event, payload) => {
    emittedEvents.push({ name: String(event), payload });
  });

  const service = new PayBillService(
    paymentRepo,
    billerRepo,
    new CatalogFieldValidator(),
    feeCalculator,
    walletService,
    walletRepo,
    adapterFactory,
    eventEmitter,
    undefined,
    undefined,
    undefined,
    retryRepo,
    configService,
  );

  const createScheduler = (): RetrySchedulerService =>
    new RetrySchedulerService(
      paymentRepo,
      retryRepo,
      billerRepo,
      feeCalculator,
      walletService,
      walletRepo,
      adapterFactory,
      configService,
      eventEmitter,
    );

  return {
    service,
    scheduler: createScheduler(),
    createScheduler,
    paymentRepo,
    retryRepo,
    walletService,
    electrocoAdapter,
    ledgerEntries,
    emittedEvents,
  };
}

type Harness = ReturnType<typeof createHarness>;

async function payUnknown(h: Harness, now: Date = T0) {
  h.electrocoAdapter.willPay({ status: 'UNKNOWN' });
  return h.service.payBill(
    { accountId: CUSTOMER_ID, role: 'customer' },
    {
      idempotencyKey: globalThis.crypto.randomUUID(),
      walletId: CUSTOMER_WALLET_ID,
      billerId: ELECTROCO_BILLER_ID,
      fields: { meterNumber: '1234567890' },
      amount: '350.00',
    },
    now,
  );
}

describe('C4 timeout Unknown + retry scheduler/supervisor (US-13 / HC 2)', () => {
  it('test_timeout_becomes_unknown_money_held', async () => {
    const h = createHarness('500.00');
    const result = await payUnknown(h);

    expect(result.httpStatus).toBe(202);
    expect(result.payment.status).toBe(PaymentStatus.Unknown);
    expect(h.electrocoAdapter.payRequests).toHaveLength(1);

    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('147.50');
    expect(balance.held.toString()).toBe('352.50');
  });

  it('test_pay_returns_202_with_status_url_when_unknown', async () => {
    const h = createHarness('500.00');
    const result = await payUnknown(h);

    expect(result.httpStatus).toBe(202);
    expect(result.statusUrl).toBe(`/payments/${result.payment.reference}`);
    expect(result.payment.status).toBe(PaymentStatus.Unknown);
  });

  it('test_retry_schedule_1_5_15', async () => {
    const h = createHarness('500.00');
    const result = await payUnknown(h);

    const attempts = await h.retryRepo.listByPaymentId(result.payment.id);
    expect(
      attempts.map((attempt) => ({
        attemptNumber: attempt.attemptNumber,
        scheduledAt: attempt.scheduledAt.toISOString(),
        executedAt: attempt.executedAt,
        outcome: attempt.outcome,
      })),
    ).toEqual([
      {
        attemptNumber: 1,
        scheduledAt: atMinute(1).toISOString(),
        executedAt: null,
        outcome: null,
      },
      {
        attemptNumber: 2,
        scheduledAt: atMinute(5).toISOString(),
        executedAt: null,
        outcome: null,
      },
      {
        attemptNumber: 3,
        scheduledAt: atMinute(15).toISOString(),
        executedAt: null,
        outcome: null,
      },
    ]);
  });

  it('schedules retries from configuration, not hard-coded delays', async () => {
    const h = createHarness('500.00', [
      { key: 'biller.retry.first', value: '2', valueType: 'duration' },
      { key: 'biller.retry.second', value: '7', valueType: 'duration' },
      { key: 'biller.retry.third', value: '20', valueType: 'duration' },
    ]);
    const result = await payUnknown(h);

    const attempts = await h.retryRepo.listByPaymentId(result.payment.id);
    expect(attempts.map((attempt) => attempt.scheduledAt.toISOString())).toEqual(
      [atMinute(2), atMinute(7), atMinute(20)].map((date) =>
        date.toISOString(),
      ),
    );
  });

  it('test_unknown_requeried_at_1_5_15_minutes', async () => {
    const h = createHarness('500.00');
    const result = await payUnknown(h);
    const querySpy = jest.spyOn(h.electrocoAdapter, 'queryStatus');

    const early = await h.scheduler.runDue(T0);
    expect(early.processed).toBe(0);
    expect(querySpy).not.toHaveBeenCalled();

    const first = await h.scheduler.runDue(atMinute(1));
    expect(first.processed).toBe(1);
    expect(querySpy).toHaveBeenCalledTimes(1);
    expect(querySpy).toHaveBeenCalledWith({
      billerCode: 'ELECTROCO',
      paymentReference: result.payment.reference,
    });

    const beforeSecond = await h.scheduler.runDue(atMinute(4));
    expect(beforeSecond.processed).toBe(0);
    expect(querySpy).toHaveBeenCalledTimes(1);

    const second = await h.scheduler.runDue(atMinute(5));
    expect(second.processed).toBe(1);
    expect(querySpy).toHaveBeenCalledTimes(2);

    const beforeThird = await h.scheduler.runDue(atMinute(14));
    expect(beforeThird.processed).toBe(0);
    expect(querySpy).toHaveBeenCalledTimes(2);

    const third = await h.scheduler.runDue(atMinute(15));
    expect(third.processed).toBe(1);
    expect(querySpy).toHaveBeenCalledTimes(3);

    const attempts = await h.retryRepo.listByPaymentId(result.payment.id);
    expect(
      attempts.map((attempt) => ({
        number: attempt.attemptNumber,
        executedAt: attempt.executedAt?.toISOString(),
        outcome: attempt.outcome,
      })),
    ).toEqual([
      {
        number: 1,
        executedAt: atMinute(1).toISOString(),
        outcome: 'PENDING',
      },
      {
        number: 2,
        executedAt: atMinute(5).toISOString(),
        outcome: 'PENDING',
      },
      {
        number: 3,
        executedAt: atMinute(15).toISOString(),
        outcome: 'PENDING',
      },
    ]);

    const found = await h.paymentRepo.findById(result.payment.id);
    const retryHistory = found!.history.filter(
      (entry) => entry.event === PaymentTransitionEvent.RETRY_ATTEMPT,
    );
    expect(retryHistory).toHaveLength(3);
    expect(retryHistory.map((entry) => entry.changedAt.toISOString())).toEqual(
      [atMinute(1), atMinute(5), atMinute(15)].map((date) =>
        date.toISOString(),
      ),
    );
    expect(retryHistory.every((entry) => entry.reason?.includes('PENDING'))).toBe(
      true,
    );
    expect(found!.payment.status).toBe(PaymentStatus.Unknown);
  });

  it('test_unknown_never_compensated_automatically', async () => {
    const h = createHarness('500.00');
    const result = await payUnknown(h);
    const ledgerAfterTimeout = h.ledgerEntries.length;

    await h.scheduler.runDue(atMinute(1));
    await h.scheduler.runDue(atMinute(5));
    await h.scheduler.runDue(atMinute(15));
    await h.scheduler.runDue(atMinute(30));

    const found = await h.paymentRepo.findById(result.payment.id);
    expect(found!.payment.status).toBe(PaymentStatus.Unknown);
    expect(h.ledgerEntries).toHaveLength(ledgerAfterTimeout);

    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('147.50');
    expect(balance.held.toString()).toBe('352.50');
    expect(() =>
      PaymentStateMachine.assertTransition(
        PaymentStatus.Unknown,
        PaymentStatus.Refunded,
        PaymentTransitionEvent.HOLD_RELEASED,
      ),
    ).toThrow();
  });

  it('test_supervisor_marks_awaiting_reconciliation_after_3_failures', async () => {
    const h = createHarness('500.00');
    const result = await payUnknown(h);
    h.electrocoAdapter.setAvailable(false);
    const querySpy = jest.spyOn(h.electrocoAdapter, 'queryStatus');

    const r1 = await h.scheduler.runDue(atMinute(1));
    expect(r1.processed).toBe(1);
    const r2 = await h.scheduler.runDue(atMinute(5));
    expect(r2.processed).toBe(1);
    expect(await h.scheduler.listAwaitingReconciliation()).toEqual([]);

    const r3 = await h.scheduler.runDue(atMinute(15));
    expect(r3.processed).toBe(1);
    expect(r3.results[0]?.awaitingReconciliation).toBe(true);
    expect(querySpy).toHaveBeenCalledTimes(3);

    const attempts = await h.retryRepo.listByPaymentId(result.payment.id);
    expect(attempts.map((attempt) => attempt.outcome)).toEqual([
      'BILLER_UNAVAILABLE',
      'BILLER_UNAVAILABLE',
      'BILLER_UNAVAILABLE',
    ]);
    expect(attempts.every((attempt) => attempt.executedAt !== null)).toBe(true);

    const found = await h.paymentRepo.findById(result.payment.id);
    expect(found!.payment.status).toBe(PaymentStatus.Unknown);
    const supervisorEntry = found!.history.find(
      (entry) =>
        entry.event === PaymentTransitionEvent.AWAITING_RECONCILIATION,
    );
    expect(supervisorEntry).toBeDefined();
    expect(supervisorEntry!.changedAt.toISOString()).toBe(
      atMinute(15).toISOString(),
    );

    const awaiting = await h.scheduler.listAwaitingReconciliation();
    expect(awaiting.map((payment) => payment.reference)).toContain(
      result.payment.reference,
    );

    const after = await h.scheduler.runDue(atMinute(30));
    expect(after.processed).toBe(0);
    expect(querySpy).toHaveBeenCalledTimes(3);

    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('147.50');
    expect(balance.held.toString()).toBe('352.50');
  });

  it('test_two_instances_retry_scheduler_runs_once', async () => {
    const h = createHarness('500.00');
    await payUnknown(h);
    const querySpy = jest.spyOn(h.electrocoAdapter, 'queryStatus');
    const firstInstance = h.createScheduler();
    const secondInstance = h.createScheduler();

    const results = await Promise.all([
      firstInstance.runDue(atMinute(1)),
      secondInstance.runDue(atMinute(1)),
    ]);

    expect(results.filter((result) => result.acquired)).toHaveLength(1);
    expect(querySpy).toHaveBeenCalledTimes(1);
  });

  it('keeps the payment Unknown when a retry query is unavailable and resolves on a later attempt', async () => {
    const h = createHarness('500.00');
    const result = await payUnknown(h);
    h.electrocoAdapter.setAvailable(false);

    const outage = await h.scheduler.runDue(atMinute(1));
    expect(outage.processed).toBe(1);
    let found = await h.paymentRepo.findById(result.payment.id);
    expect(found!.payment.status).toBe(PaymentStatus.Unknown);

    h.electrocoAdapter.setAvailable(true);
    h.electrocoAdapter.setStatus(result.payment.reference, {
      status: 'CONFIRMED',
      billerTransactionId: 'EL-TX-RETRY-2',
    });

    const second = await h.scheduler.runDue(atMinute(5));
    expect(second.processed).toBe(1);
    found = await h.paymentRepo.findById(result.payment.id);
    expect(found!.payment.status).toBe(PaymentStatus.Completed);

    const attempts = await h.retryRepo.listByPaymentId(result.payment.id);
    expect(attempts.map((attempt) => attempt.outcome)).toEqual([
      'BILLER_UNAVAILABLE',
      'CONFIRMED',
      'CANCELLED',
    ]);
  });

  it('completes an Unknown payment when a retry confirms it and cancels later attempts', async () => {
    const h = createHarness('500.00');
    const result = await payUnknown(h);
    h.electrocoAdapter.setStatus(result.payment.reference, {
      status: 'CONFIRMED',
      billerTransactionId: 'EL-TX-RETRY-1',
    });

    await h.scheduler.runDue(atMinute(1));

    const found = await h.paymentRepo.findById(result.payment.id);
    expect(found!.payment.status).toBe(PaymentStatus.Completed);
    expect(
      found!.history.some(
        (entry) => entry.event === PaymentTransitionEvent.BILLER_CONFIRMED,
      ),
    ).toBe(true);
    expect(
      found!.history.some(
        (entry) =>
          entry.event === PaymentTransitionEvent.RETRY_ATTEMPT &&
          entry.reason?.includes('CONFIRMED'),
      ),
    ).toBe(true);

    const attempts = await h.retryRepo.listByPaymentId(result.payment.id);
    expect(attempts.map((attempt) => attempt.outcome)).toEqual([
      'CONFIRMED',
      'CANCELLED',
      'CANCELLED',
    ]);

    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('147.50');
    expect(balance.held.toString()).toBe('0.00');
    expect(
      h.emittedEvents.some((event) => event.name === 'payment.completed'),
    ).toBe(true);

    await h.scheduler.runDue(atMinute(5));
    await h.scheduler.runDue(atMinute(15));
    expect(found!.payment.status).toBe(PaymentStatus.Completed);
  });

  it('fails and refunds an Unknown payment when a retry is refused', async () => {
    const h = createHarness('500.00');
    const result = await payUnknown(h);
    h.electrocoAdapter.setStatus(result.payment.reference, {
      status: 'REFUSED',
      reason: 'INVALID_ACCOUNT',
    });

    await h.scheduler.runDue(atMinute(1));

    const found = await h.paymentRepo.findById(result.payment.id);
    expect(found!.payment.status).toBe(PaymentStatus.Refunded);
    expect(found!.history.map((entry) => entry.toState)).toEqual([
      PaymentStatus.Initiated,
      PaymentStatus.FundsHeld,
      PaymentStatus.SentToBiller,
      PaymentStatus.Unknown,
      PaymentStatus.Unknown,
      PaymentStatus.Failed,
      PaymentStatus.Refunded,
    ]);

    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('500.00');
    expect(balance.held.toString()).toBe('0.00');

    const attempts = await h.retryRepo.listByPaymentId(result.payment.id);
    expect(attempts.map((attempt) => attempt.outcome)).toEqual([
      'REFUSED',
      'CANCELLED',
      'CANCELLED',
    ]);
    expect(
      h.emittedEvents.some((event) => event.name === 'payment.refunded'),
    ).toBe(true);
  });
});
