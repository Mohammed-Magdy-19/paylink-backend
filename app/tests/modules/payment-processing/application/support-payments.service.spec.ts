import { ConflictException, ForbiddenException } from '@nestjs/common';
import {
  WalletService,
  WalletTransaction,
} from '@modules/accounts-wallet';
import {
  Biller,
  BillerCatalogRepository,
} from '@modules/biller-catalog';
import {
  InMemoryPaymentProcessingRepository,
  InMemoryRefundRequestRepository,
  PaymentNotFoundError,
  type PaymentProcessingRepository,
  PaymentStateHistoryEntry,
  PaymentStatus,
  PaymentTransitionEvent,
  RefundRequestNotFoundError,
  SupportPaymentsService,
} from '@modules/payment-processing';
import { Money } from '../../../../src/shared';
import {
  AuditService,
  type AuditRecordInput,
  type TransactionContext,
} from '../../../../src/shared/db';

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_CUSTOMER_ID = '22222222-2222-4222-8222-222222222222';
const SUPPORT_ID = '33333333-3333-4333-8333-333333333333';
const CUSTOMER_WALLET_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SYSTEM_WALLET_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BILLER_PAYABLE_WALLET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ELECTROCO_BILLER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ELECTROCO_SERVICE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

function createB5Harness() {
  type TestWalletRepo = ConstructorParameters<typeof WalletService>[0];
  type TestLedgerEntry = Awaited<ReturnType<TestWalletRepo['readEntries']>>[number];

  const ledgerEntries: TestLedgerEntry[] = [
    {
      id: 'seed-1',
      walletId: CUSTOMER_WALLET_ID,
      ledgerAccount: 'CUSTOMER_AVAILABLE',
      direction: 'CREDIT',
      amount: Money.fromString('147.50'),
      actorId: CUSTOMER_ID,
      reason: 'Remaining available after payment',
      paymentId: null,
      createdAt: '2026-12-17T09:00:00.000Z',
    },
    {
      id: 'hold-1',
      walletId: CUSTOMER_WALLET_ID,
      ledgerAccount: 'CUSTOMER_HELD',
      direction: 'CREDIT',
      amount: Money.fromString('352.50'),
      actorId: CUSTOMER_ID,
      reason: 'Hold funds',
      paymentId: 'pay-completed-1',
      createdAt: '2026-12-17T09:00:30.000Z',
    },
    {
      id: 'charge-1',
      walletId: CUSTOMER_WALLET_ID,
      ledgerAccount: 'CUSTOMER_HELD',
      direction: 'DEBIT',
      amount: Money.fromString('352.50'),
      actorId: CUSTOMER_ID,
      reason: 'Settlement',
      paymentId: 'pay-completed-1',
      createdAt: '2026-12-17T09:01:00.000Z',
    },
    {
      id: 'charge-2',
      walletId: BILLER_PAYABLE_WALLET_ID,
      ledgerAccount: 'BILLER_PAYABLE',
      direction: 'CREDIT',
      amount: Money.fromString('350.00'),
      actorId: CUSTOMER_ID,
      reason: 'Biller payable',
      paymentId: 'pay-completed-1',
      createdAt: '2026-12-17T09:01:00.000Z',
    },
    {
      id: 'charge-3',
      walletId: SYSTEM_WALLET_ID,
      ledgerAccount: 'PAYLINK_FEE_INCOME',
      direction: 'CREDIT',
      amount: Money.fromString('2.50'),
      actorId: CUSTOMER_ID,
      reason: 'Payment fee income',
      paymentId: 'pay-completed-1',
      createdAt: '2026-12-17T09:01:00.000Z',
    },
  ];
  const audits: Array<AuditRecordInput & { createdAt: string }> = [];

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

  const auditService = {
    append: async (record: AuditRecordInput) => {
      audits.push({ ...record, createdAt: new Date().toISOString() });
    },
    findByRelatedReference: async (relatedReference: string) =>
      audits.filter((a) => a.relatedReference === relatedReference),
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
        fields: [],
      },
    ],
  };

  const billerRepo: BillerCatalogRepository = {
    findAllEnabled: async () => [electroco],
    findById: async (id: string) => (id === ELECTROCO_BILLER_ID ? electroco : null),
    findByCode: async (code: string) => (code === 'ELECTROCO' ? electroco : null),
    save: async (b) => b,
  };

  const paymentRepo: PaymentProcessingRepository =
    new InMemoryPaymentProcessingRepository();
  const refundRepo = new InMemoryRefundRequestRepository();

  const service = new SupportPaymentsService(
    paymentRepo,
    refundRepo,
    walletService,
    walletRepo,
    billerRepo,
    auditService,
  );

  async function seedPayment(
    id: string,
    reference: string,
    status: PaymentStatus,
  ) {
    const t0 = new Date('2026-12-17T09:00:00.000Z');
    await paymentRepo.transaction(async (tx) => {
      await paymentRepo.createPayment(
        {
          id,
          reference,
          idempotencyKey: `idem-${id}`,
          customerAccountId: CUSTOMER_ID,
          agentAccountId: null,
          billerServiceId: ELECTROCO_SERVICE_ID,
          billAmount: '350.00',
          feeAmount: '2.50',
          totalAmount: '352.50',
          status: PaymentStatus.Initiated,
          createdAt: t0,
        },
        PaymentStateHistoryEntry.create({
          id: `hist-init-${id}`,
          paymentId: id,
          fromState: null,
          toState: PaymentStatus.Initiated,
          event: PaymentTransitionEvent.PAYMENT_CREATED,
          reason: null,
          changedAt: t0,
        }),
        tx,
      );
      if (status === PaymentStatus.Completed) {
        await paymentRepo.appendTransition(
          id,
          PaymentStatus.Completed,
          PaymentStateHistoryEntry.create({
            id: `hist-comp-${id}`,
            paymentId: id,
            fromState: PaymentStatus.SentToBiller,
            toState: PaymentStatus.Completed,
            event: PaymentTransitionEvent.BILLER_CONFIRMED,
            reason: 'FAKE-TX-1',
            changedAt: new Date('2026-12-17T09:01:00.000Z'),
          }),
          tx,
        );
      } else if (status === PaymentStatus.Failed) {
        await paymentRepo.appendTransition(
          id,
          PaymentStatus.Failed,
          PaymentStateHistoryEntry.create({
            id: `hist-fail-${id}`,
            paymentId: id,
            fromState: PaymentStatus.SentToBiller,
            toState: PaymentStatus.Failed,
            event: PaymentTransitionEvent.BILLER_REFUSED,
            reason: 'BILLER_REFUSED',
            changedAt: new Date('2026-12-17T09:01:00.000Z'),
          }),
          tx,
        );
      }
    });
  }

  return {
    service,
    seedPayment,
    walletService,
    ledgerEntries,
    audits,
  };
}

describe('SupportPaymentsService (B5: US-20 & US-27)', () => {
  it('test_support_search_by_reference returns full payment history and throws PaymentNotFoundError when missing', async () => {
    const h = createB5Harness();
    await h.seedPayment('pay-completed-1', 'PAY-COMP1', PaymentStatus.Completed);

    const found = await h.service.searchByReference('PAY-COMP1');
    expect(found.payment.reference).toBe('PAY-COMP1');
    expect(found.history).toHaveLength(2);
    expect(found.ledgerEntries.length).toBeGreaterThanOrEqual(1);
    expect(found.notifications).toEqual([]);
    expect(found.callbacks).toEqual([]);
    expect(found.retryAttempts).toEqual([]);

    await expect(h.service.searchByReference('PAY-MISSING')).rejects.toThrow(
      PaymentNotFoundError,
    );
  });

  it('test_refund_request_approval_flow: creates PENDING request, approves atomically with ledger credit and audit, keeps payment Completed', async () => {
    const h = createB5Harness();
    await h.seedPayment('pay-completed-1', 'PAY-COMP1', PaymentStatus.Completed);

    const request = await h.service.requestRefund(
      { accountId: CUSTOMER_ID, role: 'customer' },
      'PAY-COMP1',
      'Duplicate meter charge',
    );
    expect(request.status).toBe('PENDING');
    expect(request.paymentId).toBe('pay-completed-1');

    // Duplicate refund request is rejected with 409 Conflict
    await expect(
      h.service.requestRefund(
        { accountId: CUSTOMER_ID, role: 'customer' },
        'PAY-COMP1',
        'Second request',
      ),
    ).rejects.toThrow(ConflictException);

    const approved = await h.service.approveRefund(
      { accountId: SUPPORT_ID, role: 'support' },
      request.id,
      'Verified with biller',
    );
    expect(approved.status).toBe('APPROVED');
    expect(approved.reviewedBy).toBe(SUPPORT_ID);

    // Wallet balance credited back 352.50 (147.50 + 352.50 = 500.00)
    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('500.00');
    expect(balance.held.toString()).toBe('0.00');

    // Balanced ledger entries for the refund (BILLER_PAYABLE -350.00, PAYLINK_FEE_INCOME -2.50, CUSTOMER_AVAILABLE +352.50)
    const refundEntries = h.ledgerEntries.filter(
      (e) => e.paymentId === 'pay-completed-1' && e.id.startsWith('le-'),
    );
    expect(refundEntries).toHaveLength(3);

    // Audit records created via A6
    expect(h.audits.some((a) => a.action === 'REFUND_APPROVED')).toBe(true);
    expect(h.audits.some((a) => a.action.startsWith('LEDGER_REFUND_'))).toBe(
      true,
    );

    // Original payment stays Completed
    const after = await h.service.searchByReference('PAY-COMP1');
    expect(after.payment.status).toBe(PaymentStatus.Completed);

    // Repeated approval is rejected with 409 Conflict and does not double-credit
    await expect(
      h.service.approveRefund(
        { accountId: SUPPORT_ID, role: 'support' },
        request.id,
        'Second approval',
      ),
    ).rejects.toThrow(ConflictException);
    const balanceAfter = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balanceAfter.available.toString()).toBe('500.00');
  });

  it('rejects refund request for non-Completed payment and non-owner customer', async () => {
    const h = createB5Harness();
    await h.seedPayment('pay-failed-1', 'PAY-FAIL1', PaymentStatus.Failed);
    await h.seedPayment('pay-completed-1', 'PAY-COMP1', PaymentStatus.Completed);

    await expect(
      h.service.requestRefund(
        { accountId: CUSTOMER_ID, role: 'customer' },
        'PAY-FAIL1',
        'Please refund',
      ),
    ).rejects.toThrow();

    await expect(
      h.service.requestRefund(
        { accountId: OTHER_CUSTOMER_ID, role: 'customer' },
        'PAY-COMP1',
        'Not mine',
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejectRefund marks request REJECTED, creates audit record, and moves no funds', async () => {
    const h = createB5Harness();
    await h.seedPayment('pay-completed-1', 'PAY-COMP1', PaymentStatus.Completed);

    const request = await h.service.requestRefund(
      { accountId: CUSTOMER_ID, role: 'customer' },
      'PAY-COMP1',
      'Changed my mind',
    );

    const rejected = await h.service.rejectRefund(
      { accountId: SUPPORT_ID, role: 'support' },
      request.id,
      'Service already consumed',
    );
    expect(rejected.status).toBe('REJECTED');
    expect(rejected.reason).toBe('Service already consumed');

    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('147.50');
    expect(h.audits.some((a) => a.action === 'REFUND_REJECTED')).toBe(true);

    await expect(
      h.service.rejectRefund(
        { accountId: SUPPORT_ID, role: 'support' },
        'missing-refund-id',
        'Missing',
      ),
    ).rejects.toThrow(RefundRequestNotFoundError);
  });
});
