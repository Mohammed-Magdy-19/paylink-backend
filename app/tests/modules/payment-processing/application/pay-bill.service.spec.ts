import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  WalletService,
  WalletTransaction,
} from '@modules/accounts-wallet';
import {
  Biller,
  BillerCatalogRepository,
  BillerDisabledError,
  BillerNotFoundError,
  CatalogFieldValidator,
  CatalogValidationError,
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
  IdempotencyConflictError,
  InMemoryPaymentProcessingRepository,
  PayBillService,
  PaymentNotFoundError,
  PaymentStatus,
} from '@modules/payment-processing';
import { ForbiddenException } from '@nestjs/common';
import { ErrorCode, Money } from '../../../../src/shared';
import { AuditService, type AuditRecordInput, type TransactionContext } from '../../../../src/shared/db';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_CUSTOMER_ID = '22222222-2222-4222-8222-222222222222';
const AGENT_ID = '33333333-3333-4333-8333-333333333333';
const CUSTOMER_WALLET_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const AGENT_WALLET_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SYSTEM_WALLET_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BILLER_PAYABLE_WALLET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ELECTROCO_BILLER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ELECTROCO_SERVICE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const TOPUPNET_BILLER_ID = '99999999-9999-4999-8999-999999999999';
const TOPUPNET_SERVICE_ID = '88888888-8888-4888-8888-888888888888';

function createTestHarness(initialBalance = '1000.00') {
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
  const audits: AuditRecordInput[] = [];

  const walletRepo: TestWalletRepo = {
    transaction: async <T>(work: (tx: WalletTransaction) => Promise<T>): Promise<T> =>
      work({} as TransactionContext),
    findWalletByAccount: async (accountId: string) => {
      if (accountId === CUSTOMER_ID) {
        return { id: CUSTOMER_WALLET_ID, accountId: CUSTOMER_ID, billerId: null, walletType: 'CUSTOMER' };
      }
      if (accountId === AGENT_ID) {
        return { id: AGENT_WALLET_ID, accountId: AGENT_ID, billerId: null, walletType: 'AGENT' };
      }
      throw new Error(`No wallet for ${accountId}`);
    },
    findAgentWallet: async (accountId: string) => {
      if (accountId === AGENT_ID) {
        return { id: AGENT_WALLET_ID, accountId: AGENT_ID, billerId: null, walletType: 'AGENT' };
      }
      throw new Error(`No agent wallet for ${accountId}`);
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
      audits.push(record);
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
        name: 'Mobile Top-Up',
        serviceType: 'MOBILE',
        minAmount: '5.00',
        maxAmount: '10000.00',
        enabled: true,
        fields: [
          {
            key: 'phoneNumber',
            label: 'Phone Number',
            pattern: '^01[0125][0-9]{8}$',
            required: true,
          },
        ],
      },
    ],
  };

  const billers = new Map<string, Biller>([
    [electroco.id, electroco],
    [topupnet.id, topupnet],
  ]);

  const billerRepo: BillerCatalogRepository = {
    findAllEnabled: async () => [...billers.values()].filter((b) => b.enabled),
    findById: async (id: string) => billers.get(id) ?? null,
    findByCode: async (code: string) =>
      [...billers.values()].find((b) => b.code === code) ?? null,
    save: async (biller: Biller) => {
      billers.set(biller.id, biller);
      return biller;
    },
  };

  const feeConfigProvider: FeeConfigProvider = {
    getFeeRule: async (serviceType: string): Promise<FeeRuleConfig | null> => {
      if (serviceType === 'ELECTRICITY') {
        return { strategyType: 'FIXED', parameters: { amount: '2.50' } };
      }
      if (serviceType === 'MOBILE') {
        return { strategyType: 'PERCENTAGE', parameters: { rate: '0.015', min: '1.00' } };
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
      {
        type: 'PERCENTAGE',
        calculate: () => Money.fromString('1.50'),
      },
    ]),
  );

  const electrocoAdapter = new FakeBillerAdapter('ELECTROCO', { supportsInquiry: true });
  const topupnetAdapter = new FakeBillerAdapter('TOPUPNET', { supportsInquiry: false });
  const adapters = new Map<string, BillerAdapter>([
    ['ELECTROCO', electrocoAdapter],
    ['TOPUPNET', topupnetAdapter],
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
  );

  return {
    service,
    paymentRepo,
    walletService,
    electrocoAdapter,
    topupnetAdapter,
    billers,
    ledgerEntries,
    emittedEvents,
  };
}

describe('PayBillService (B4a Orchestration & Idempotency)', () => {
  it('completes a confirmed payment: calculates fee, holds funds, calls biller, settles ledger, emits event, returns 201', async () => {
    const h = createTestHarness('500.00');

    const result = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440010',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '350.00',
      },
    );

    expect(result.httpStatus).toBe(201);
    expect(result.payment.status).toBe(PaymentStatus.Completed);
    expect(result.payment.billAmount).toBe('350.00');
    expect(result.payment.feeAmount).toBe('2.50');
    expect(result.payment.totalAmount).toBe('352.50');
    expect(result.statusUrl).toBe(`/payments/${result.payment.reference}`);

    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('147.50');
    expect(balance.held.toString()).toBe('0.00');

    expect(h.electrocoAdapter.payRequests).toHaveLength(1);
    expect(h.emittedEvents.some((e) => e.name === 'payment.completed')).toBe(true);

    const history = await h.service.getPaymentByReference(
      { accountId: CUSTOMER_ID, role: 'customer' },
      result.payment.reference,
    );
    expect(history.history.map((entry: (typeof history.history)[number]) => entry.toState)).toEqual([
      PaymentStatus.Initiated,
      PaymentStatus.FundsHeld,
      PaymentStatus.SentToBiller,
      PaymentStatus.Completed,
    ]);
  });

  it('computes and settles agent commission when submitted by an agent', async () => {
    const h = createTestHarness('500.00');

    const result = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'agent', agentAccountId: AGENT_ID },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440011',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '350.00',
      },
    );

    expect(result.httpStatus).toBe(201);
    expect(result.payment.status).toBe(PaymentStatus.Completed);
    const agentCredit = h.ledgerEntries.find(
      (e) => e.walletId === AGENT_WALLET_ID && e.ledgerAccount === 'AGENT_WALLET',
    );
    expect(agentCredit?.amount.toString()).toBe('1.00');
  });

  it('returns 202 with statusUrl and keeps funds held when biller returns ACCEPTED', async () => {
    const h = createTestHarness('500.00');
    h.topupnetAdapter.willPay({ status: 'ACCEPTED', billerTransactionId: 'TN-ACC-1' });

    const result = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440012',
        walletId: CUSTOMER_WALLET_ID,
        billerId: TOPUPNET_BILLER_ID,
        fields: { phoneNumber: '01012345678' },
        amount: '100.00',
      },
    );

    expect(result.httpStatus).toBe(202);
    expect(result.payment.status).toBe(PaymentStatus.SentToBiller);
    expect(result.statusUrl).toBe(`/payments/${result.payment.reference}`);

    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('398.50');
    expect(balance.held.toString()).toBe('101.50');
  });

  it('releases hold and transitions Failed -> Refunded when biller REFUSED', async () => {
    const h = createTestHarness('500.00');
    h.electrocoAdapter.willPay({ status: 'REFUSED', reason: 'INVALID_ACCOUNT' });

    const result = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440013',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '350.00',
      },
    );

    expect(result.httpStatus).toBe(201);
    expect(result.payment.status).toBe(PaymentStatus.Refunded);

    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('500.00');
    expect(balance.held.toString()).toBe('0.00');

    const history = await h.service.getPaymentByReference(
      { accountId: CUSTOMER_ID, role: 'customer' },
      result.payment.reference,
    );
    expect(history.history.map((e: (typeof history.history)[number]) => e.toState)).toEqual([
      PaymentStatus.Initiated,
      PaymentStatus.FundsHeld,
      PaymentStatus.SentToBiller,
      PaymentStatus.Failed,
      PaymentStatus.Refunded,
    ]);
    expect(h.emittedEvents.some((e) => e.name === 'payment.refunded')).toBe(true);
  });

  it('releases hold when biller returns UNAVAILABLE', async () => {
    const h = createTestHarness('500.00');
    h.electrocoAdapter.willPay({ status: 'UNAVAILABLE' });

    const result = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440014',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '350.00',
      },
    );

    expect(result.httpStatus).toBe(201);
    expect(result.payment.status).toBe(PaymentStatus.Refunded);
    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('500.00');
    expect(balance.held.toString()).toBe('0.00');
  });

  it('moves to Unknown, keeps funds held, never auto-refunds, never retries, returns 202', async () => {
    const h = createTestHarness('500.00');
    h.electrocoAdapter.willPay({ status: 'UNKNOWN' });

    const result = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440015',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '350.00',
      },
    );

    expect(result.httpStatus).toBe(202);
    expect(result.payment.status).toBe(PaymentStatus.Unknown);
    expect(result.statusUrl).toBe(`/payments/${result.payment.reference}`);
    expect(h.electrocoAdapter.payRequests).toHaveLength(1);

    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('147.50');
    expect(balance.held.toString()).toBe('352.50');
  });

  it('marks payment Rejected with INSUFFICIENT_FUNDS and never calls biller', async () => {
    const h = createTestHarness('100.00');

    const result = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440016',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '350.00',
      },
    );

    expect(result.httpStatus).toBe(201);
    expect(result.payment.status).toBe(PaymentStatus.Rejected);
    expect(h.electrocoAdapter.payRequests).toHaveLength(0);
    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('100.00');
  });

  it('rejects disabled biller, missing biller, and invalid catalog fields before hold', async () => {
    const h = createTestHarness('500.00');

    await expect(
      h.service.payBill(
        { accountId: CUSTOMER_ID, role: 'customer' },
        {
          idempotencyKey: '550e8400-e29b-41d4-a716-446655440017',
          walletId: CUSTOMER_WALLET_ID,
          billerId: '00000000-0000-4000-8000-000000000000',
          fields: { meterNumber: '1234567890' },
          amount: '100.00',
        },
      ),
    ).rejects.toThrow(BillerNotFoundError);

    await expect(
      h.service.payBill(
        { accountId: CUSTOMER_ID, role: 'customer' },
        {
          idempotencyKey: '550e8400-e29b-41d4-a716-446655440018',
          walletId: CUSTOMER_WALLET_ID,
          billerId: ELECTROCO_BILLER_ID,
          fields: { meterNumber: 'bad' },
          amount: '100.00',
        },
      ),
    ).rejects.toThrow(CatalogValidationError);

    const existing = h.billers.get(ELECTROCO_BILLER_ID)!;
    h.billers.set(ELECTROCO_BILLER_ID, { ...existing, enabled: false });
    await expect(
      h.service.payBill(
        { accountId: CUSTOMER_ID, role: 'customer' },
        {
          idempotencyKey: '550e8400-e29b-41d4-a716-446655440019',
          walletId: CUSTOMER_WALLET_ID,
          billerId: ELECTROCO_BILLER_ID,
          fields: { meterNumber: '1234567890' },
          amount: '100.00',
        },
      ),
    ).rejects.toThrow(BillerDisabledError);
  });

  it('enforces idempotency: replays identical request, throws 409 on conflict, expires after 24h', async () => {
    const h = createTestHarness('1000.00');
    const key = '550e8400-e29b-41d4-a716-446655440020';
    const t0 = new Date('2026-12-17T10:00:00.000Z');

    const first = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: key,
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '100.00',
      },
      t0,
    );

    // Replay within 24h with same payload
    const replay = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: key,
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '100.00',
      },
      new Date('2026-12-17T12:00:00.000Z'),
    );
    expect(replay.payment.id).toBe(first.payment.id);
    expect(h.electrocoAdapter.payRequests).toHaveLength(1);

    // Different payload within 24h -> 409 IDEMPOTENCY_CONFLICT
    await expect(
      h.service.payBill(
        { accountId: CUSTOMER_ID, role: 'customer' },
        {
          idempotencyKey: key,
          walletId: CUSTOMER_WALLET_ID,
          billerId: ELECTROCO_BILLER_ID,
          fields: { meterNumber: '1234567890' },
          amount: '200.00',
        },
        new Date('2026-12-17T12:05:00.000Z'),
      ),
    ).rejects.toThrow(IdempotencyConflictError);

    // After 24h -> treated as a new request
    const afterExpiry = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: key,
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '100.00',
      },
      new Date('2026-12-18T10:00:01.000Z'),
    );
    expect(afterExpiry.payment.id).not.toBe(first.payment.id);
    expect(h.electrocoAdapter.payRequests).toHaveLength(2);
  });

  it('handles concurrent identical requests safely without duplicate payments or holds', async () => {
    const h = createTestHarness('500.00');
    const key = '550e8400-e29b-41d4-a716-446655440021';
    const payload = {
      idempotencyKey: key,
      walletId: CUSTOMER_WALLET_ID,
      billerId: ELECTROCO_BILLER_ID,
      fields: { meterNumber: '1234567890' },
      amount: '100.00',
    };

    const [r1, r2] = await Promise.all([
      h.service.payBill({ accountId: CUSTOMER_ID, role: 'customer' }, payload),
      h.service.payBill({ accountId: CUSTOMER_ID, role: 'customer' }, payload),
    ]);

    expect(r1.payment.id).toBe(r2.payment.id);
    expect(h.electrocoAdapter.payRequests).toHaveLength(1);
    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('397.50');
  });

  it('enforces ownership and not-found rules on getPaymentByReference', async () => {
    const h = createTestHarness('500.00');
    const created = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-446655440022',
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        fields: { meterNumber: '1234567890' },
        amount: '100.00',
      },
    );

    await expect(
      h.service.getPaymentByReference(
        { accountId: OTHER_CUSTOMER_ID, role: 'customer' },
        created.payment.reference,
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      h.service.getPaymentByReference(
        { accountId: CUSTOMER_ID, role: 'customer' },
        'PAY-DOES-NOT-EXIST',
      ),
    ).rejects.toThrow(PaymentNotFoundError);
  });
});
