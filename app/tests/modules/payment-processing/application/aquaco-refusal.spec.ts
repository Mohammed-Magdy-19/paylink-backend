import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import {
  type AccountsRepository,
  WalletService,
  WalletTransaction,
} from '@modules/accounts-wallet';
import {
  Biller,
  BillerCatalogRepository,
  CatalogFieldValidator,
} from '@modules/biller-catalog';
import { BillerAdapter, BillerAdapterFactory } from '@modules/biller-integration';
import {
  FeeCalculatorService,
  FeeConfigProvider,
  FeeRuleConfig,
  FeeStrategyResolver,
} from '@modules/fees-commissions';
import {
  NotificationsModule,
  type NotificationSenderPort,
} from '@modules/notifications';
import {
  InMemoryPaymentProcessingRepository,
  PayBillService,
  PaymentStatus,
} from '@modules/payment-processing';
import { AquaCoMockModule } from '../../../../src/mock-billers';
import { loadBillerIntegrationConfig } from '../../../../src/modules/biller-integration/application/biller-integration-config';
import { createBillerAdapters } from '../../../../src/modules/biller-integration/application/create-biller-adapters';
import { Money } from '../../../../src/shared';
import { ConfigService, InMemoryConfigStore } from '../../../../src/shared/config';
import { AuditService, type TransactionContext } from '../../../../src/shared/db';
import { billerEnv } from '../../../biller-integration/support/biller-env';
import {
  RunningMockBiller,
  startMockBiller,
} from '../../../biller-integration/support/mock-biller-server';

// C3 (Hard Case 3): AquaCo refuses a payment AFTER the hold was placed. The saga
// compensates: Failed -> hold released -> Refunded, and the customer gets one SMS
// with a clear reason. The real AquaCo adapter talks to the real AquaCo mock
// over HTTP; only the database and the SMS gateway are in-memory.
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const CUSTOMER_WALLET_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SYSTEM_WALLET_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BILLER_PAYABLE_WALLET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const AQUACO_BILLER_ID = '77777777-7777-4777-8777-777777777777';
const AQUACO_SERVICE_ID = '66666666-6666-4666-8666-666666666666';
const CUSTOMER_PHONE = '+201001234567';

type TestWalletRepo = ConstructorParameters<typeof WalletService>[0];

async function createHarness(
  aquaBaseUrl: string,
  options: { initialBalance?: string; accountsLookupFails?: boolean } = {},
) {
  const initialBalance = options.initialBalance ?? '500.00';
  const ledgerEntries: Array<Parameters<TestWalletRepo['append']>[0][number] & {
    id: string;
    createdAt: string;
  }> = [
    {
      id: 'le-1',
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

  const customerWallet = {
    id: CUSTOMER_WALLET_ID,
    accountId: CUSTOMER_ID,
    billerId: null,
    walletType: 'CUSTOMER' as const,
  };
  const walletRepo: TestWalletRepo = {
    transaction: async <T>(work: (tx: WalletTransaction) => Promise<T>): Promise<T> =>
      work({} as TransactionContext),
    findWalletByAccount: async () => customerWallet,
    findAgentWallet: async () => {
      throw new Error('no agent in this scenario');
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
    append: async () => undefined,
    findByRelatedReference: async () => [],
  } as unknown as AuditService;
  const walletService = new WalletService(walletRepo, auditService);

  const aquaco: Biller = {
    id: AQUACO_BILLER_ID,
    code: 'AQUACO',
    name: 'AquaCo',
    protocol: 'SOAP_XML',
    enabled: true,
    supportsLiveInquiry: true,
    services: [
      {
        id: AQUACO_SERVICE_ID,
        code: 'WATER_BILL',
        name: 'Water Bill',
        serviceType: 'WATER',
        minAmount: '5.00',
        maxAmount: '10000.00',
        enabled: true,
        fields: [
          {
            key: 'subscriberNo',
            label: 'Subscriber Number',
            pattern: '^WTR-[0-9]{6}$',
            required: true,
          },
          {
            key: 'billReference',
            label: 'Bill Reference',
            pattern: '^AQ-INV-[0-9]+$',
            required: true,
          },
        ],
      },
    ],
  } as Biller;
  const billerRepo: BillerCatalogRepository = {
    findAllEnabled: async () => [aquaco],
    findById: async (id: string) => (id === aquaco.id ? aquaco : null),
    findByCode: async (code: string) => (code === aquaco.code ? aquaco : null),
    save: async (biller: Biller) => biller,
  };

  const feeConfigProvider: FeeConfigProvider = {
    getFeeRule: async (): Promise<FeeRuleConfig | null> => ({
      strategyType: 'FIXED',
      parameters: { amount: '2.00' },
    }),
    getPromotion: async () => null,
    getAgentCommissionRate: async () => '0.40',
  };
  const feeCalculator = new FeeCalculatorService(
    feeConfigProvider,
    new FeeStrategyResolver([
      {
        type: 'FIXED',
        calculate: ({ parameters }) => Money.fromString(String(parameters.amount)),
      },
    ]),
  );

  // The REAL AquaCo adapter (SOAP over HTTP) pointed at the running mock.
  const [aquaAdapter] = createBillerAdapters(
    loadBillerIntegrationConfig({
      BILLERS_ENABLED: 'AQUACO',
      ...billerEnv('AQUACO', aquaBaseUrl),
    }),
  );
  const adapterFactory: BillerAdapterFactory = {
    resolve: (code: string): BillerAdapter => {
      if (code !== 'AQUACO') {
        throw new Error(`unexpected biller ${code}`);
      }
      return aquaAdapter;
    },
  };

  // The accounts module owns the phone number; payments reads it only through
  // the module's public entry.
  const accountsRepo = {
    transaction: async <T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> =>
      work({} as TransactionContext),
    findById: async (accountId: string) => {
      if (options.accountsLookupFails) {
        throw new Error('accounts database unavailable');
      }
      return accountId === CUSTOMER_ID
        ? { account: { id: CUSTOMER_ID, phoneNumber: CUSTOMER_PHONE }, walletId: CUSTOMER_WALLET_ID }
        : null;
    },
  } as unknown as AccountsRepository;

  // Real notifications module on the same event bus; only the SMS gateway is a spy.
  const sender: jest.Mocked<NotificationSenderPort> = {
    send: jest.fn().mockResolvedValue(undefined),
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
    ],
  }).compile();
  await moduleRef.init();
  const eventEmitter = moduleRef.get(EventEmitter2);
  const emittedEvents: string[] = [];
  eventEmitter.onAny((event) => emittedEvents.push(String(event)));

  const service = new PayBillService(
    new InMemoryPaymentProcessingRepository(),
    billerRepo,
    new CatalogFieldValidator(),
    feeCalculator,
    walletService,
    walletRepo,
    adapterFactory,
    eventEmitter,
    undefined,
    undefined,
    accountsRepo,
  );

  return { service, walletService, ledgerEntries, sender, emittedEvents, close: () => moduleRef.close() };
}

// Event listeners run after the payment commits and are not awaited by payBill.
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe('C3 AquaCo refusal compensates the hold (Hard Case 3)', () => {
  let aquaMock: RunningMockBiller;

  beforeAll(async () => {
    aquaMock = await startMockBiller(AquaCoMockModule);
  });
  afterAll(() => aquaMock.stop());

  async function payAndRefuse(errorCode: string, accountsLookupFails = false) {
    aquaMock.switches.reset();
    aquaMock.switches.update({ mode: 'ERROR', errorCode });
    const h = await createHarness(aquaMock.baseUrl, { accountsLookupFails });
    const result = await h.service.payBill(
      { accountId: CUSTOMER_ID, role: 'customer' },
      {
        idempotencyKey: '550e8400-e29b-41d4-a716-4466554400c3',
        walletId: CUSTOMER_WALLET_ID,
        billerId: AQUACO_BILLER_ID,
        fields: { subscriberNo: 'WTR-440192', billReference: 'AQ-INV-99210' },
        amount: '120.00',
      },
    );
    await settle();
    return { h, result };
  }

  it('test_hold_compensated_by_release_on_failure', async () => {
    const { h, result } = await payAndRefuse('AQ-ALREADY-PAID');

    // Failed -> Refunded, in that order, after the hold and the send.
    expect(result.httpStatus).toBe(201);
    expect(result.payment.status).toBe(PaymentStatus.Refunded);
    const history = await h.service.getPaymentByReference(
      { accountId: CUSTOMER_ID, role: 'customer' },
      result.payment.reference,
    );
    expect(history.history.map((entry) => entry.toState)).toEqual([
      PaymentStatus.Initiated,
      PaymentStatus.FundsHeld,
      PaymentStatus.SentToBiller,
      PaymentStatus.Failed,
      PaymentStatus.Refunded,
    ]);
    // The raw biller reason stays in the history for support.
    expect(history.history[history.history.length - 1]?.reason).toBe('ALREADY_PAID');

    // The hold is released in full: nothing charged, no fee kept.
    const balance = await h.walletService.getBalance(CUSTOMER_ID);
    expect(balance.available.toString()).toBe('500.00');
    expect(balance.held.toString()).toBe('0.00');
    expect(
      h.ledgerEntries.filter((entry) => entry.walletId !== CUSTOMER_WALLET_ID),
    ).toEqual([]);

    // Exactly one SMS for one failed payment, with a clear reason and no raw code.
    expect(h.sender.send).toHaveBeenCalledTimes(1);
    const sms = h.sender.send.mock.calls[0]![0];
    expect(sms.channel).toBe('SMS');
    expect(sms.recipient).toBe(CUSTOMER_PHONE);
    expect(sms.body).toContain(result.payment.reference);
    expect(sms.body).toContain('122.00');
    expect(sms.body).toContain('the bill was already paid');
    expect(sms.body).not.toMatch(/ALREADY_PAID|AQ-/);
    await h.close();
  });

  // Domain rule 6: a notification problem never changes a payment's state.
  it('test_notification_failure_never_changes_payment_state_when_phone_lookup_fails', async () => {
    const { h, result } = await payAndRefuse('AQ-ALREADY-PAID', true);

    expect(result.httpStatus).toBe(201);
    expect(result.payment.status).toBe(PaymentStatus.Refunded);
    expect((await h.walletService.getBalance(CUSTOMER_ID)).available.toString()).toBe('500.00');
    expect(h.sender.send).not.toHaveBeenCalled();
    await h.close();
  });

  it.each([
    ['AQ-INVALID-SUB', 'the account number was not recognised'],
    ['AQ-OVERPAY', 'the amount does not match the bill'],
    ['AQ-SOMETHING-NEW', 'the biller refused the payment'],
  ])('test_aquaco_refusal_%s_tells_the_customer_why', async (errorCode, readableReason) => {
    const { h, result } = await payAndRefuse(errorCode);

    expect(result.payment.status).toBe(PaymentStatus.Refunded);
    expect(h.sender.send).toHaveBeenCalledTimes(1);
    expect(h.sender.send.mock.calls[0]![0].body).toContain(readableReason);
    await h.close();
  });
});
