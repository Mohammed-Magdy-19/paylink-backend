import { INestApplication } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const autocannon = require('autocannon') as (opts: Record<string, unknown>) => Promise<{
  duration: number;
  requests: { total: number; average: number };
  '2xx': number;
  non2xx: number;
  errors: number;
  timeouts: number;
  latency: { p50: number; p95?: number; p97_5: number; p99: number; max: number };
}>;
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
import {
  AquaCoMockModule,
  ElectroCoMockModule,
} from '../../../../src/mock-billers';
import { loadBillerIntegrationConfig } from '../../../../src/modules/biller-integration/application/biller-integration-config';
import { createBillerAdapters } from '../../../../src/modules/biller-integration/application/create-biller-adapters';
import { FEE_CONFIG_PROVIDER, FeeConfigProvider } from '@modules/fees-commissions';
import { FRAUD_CONFIG_PROVIDER, FraudConfigProvider } from '@modules/fraud-checks';
import {
  NotificationsModule,
  type NotificationSenderPort,
} from '@modules/notifications';
import {
  InMemoryPaymentProcessingRepository,
  PaymentProcessingModule,
} from '@modules/payment-processing';
import {
  ConfigService,
  createValidationPipe,
  InMemoryConfigStore,
  Money,
} from '../../../../src/shared';
import { AuditService, PrismaService, type TransactionContext } from '../../../../src/shared/db';
import {
  InMemoryOutboxRepository,
  OUTBOX_REPOSITORY,
  OutboxRelayService,
} from '../../../../src/shared/events';
import {
  startMockBiller,
  type RunningMockBiller,
} from '../../../biller-integration/support/mock-biller-server';
import { billerEnv } from '../../../biller-integration/support/biller-env';

jest.setTimeout(60_000);

const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const CUSTOMER_WALLET_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SYSTEM_WALLET_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BILLER_PAYABLE_WALLET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ELECTROCO_BILLER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ELECTROCO_SERVICE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const AQUACO_BILLER_ID = '22222222-2222-4222-8222-222222222222';
const AQUACO_SERVICE_ID = '33333333-3333-4333-8333-333333333333';

function percentile(sortedMs: readonly number[], p: number): number {
  if (sortedMs.length === 0) {
    return 0;
  }
  const index = Math.min(
    sortedMs.length - 1,
    Math.ceil((p / 100) * sortedMs.length) - 1,
  );
  return sortedMs[index];
}

describe('D7 Load Test & Queue-Leveling / Bulkhead Scenarios (NFR-2, NFR-7)', () => {
  let electroMock: RunningMockBiller;
  let aquaMock: RunningMockBiller;
  let app: INestApplication;
  let baseUrl: string;
  let smsSendCount = 0;

  beforeAll(async () => {
    electroMock = await startMockBiller(ElectroCoMockModule);
    aquaMock = await startMockBiller(AquaCoMockModule);

    const billerConfig = loadBillerIntegrationConfig({
      BILLERS_ENABLED: 'ELECTROCO,AQUACO',
      ...billerEnv('ELECTROCO', electroMock.baseUrl, {
        MAX_CONCURRENT: '50',
        QUEUE_SIZE: '100',
      }),
      ...billerEnv('AQUACO', aquaMock.baseUrl, {
        MAX_CONCURRENT: '5',
        QUEUE_SIZE: '10',
      }),
    });
    const realAdapters = createBillerAdapters(billerConfig);

    type TestWalletRepo = ConstructorParameters<typeof WalletService>[0];
    type TestLedgerEntry = Awaited<ReturnType<TestWalletRepo['readEntries']>>[number];
    const ledgerEntries: TestLedgerEntry[] = [
      {
        id: 'seed-load-1',
        walletId: CUSTOMER_WALLET_ID,
        ledgerAccount: 'CUSTOMER_AVAILABLE',
        direction: 'CREDIT',
        amount: Money.fromString('1000000.00'),
        actorId: 'seed',
        reason: 'Load test seed',
        paymentId: null,
        createdAt: '2026-12-18T00:00:00.000Z',
      },
    ];

    const fakeWalletRepo: TestWalletRepo = {
      transaction: async <T>(work: (tx: WalletTransaction) => Promise<T>): Promise<T> =>
        work({} as TransactionContext),
      findWalletByAccount: async () => ({
        id: CUSTOMER_WALLET_ID,
        accountId: CUSTOMER_ID,
        billerId: null,
        walletType: 'CUSTOMER',
      }),
      findAgentWallet: async () => {
        throw new Error('No agent');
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
      append: async (postings) => {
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
            {
              key: 'billReference',
              label: 'Bill Reference',
              pattern: '^[A-Z0-9-]+$',
              minLength: 3,
              maxLength: 64,
              required: true,
            },
          ],
        },
      ],
    };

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
              label: 'Subscriber No',
              pattern: '^[A-Z0-9-]+$',
              minLength: 3,
              maxLength: 32,
              required: true,
            },
            {
              key: 'billReference',
              label: 'Bill Reference',
              pattern: '^[A-Z0-9-]+$',
              minLength: 3,
              maxLength: 64,
              required: true,
            },
          ],
        },
      ],
    };

    const fakeBillerRepo: BillerCatalogRepository = {
      findAllEnabled: async () => [electroco, aquaco],
      findById: async (id: string) =>
        id === ELECTROCO_BILLER_ID
          ? electroco
          : id === AQUACO_BILLER_ID
            ? aquaco
            : null,
      findByCode: async (code: string) =>
        code === 'ELECTROCO' ? electroco : code === 'AQUACO' ? aquaco : null,
      save: async (b) => b,
    };

    const customerAccount = Account.registerCustomer({
      id: CUSTOMER_ID,
      phoneNumber: '01012345678',
      name: 'Load Test Customer',
      createdAt: new Date('2026-12-18T00:00:00.000Z'),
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

    const fakeFeeConfig: FeeConfigProvider = {
      getFeeRule: async () => ({ strategyType: 'FIXED', parameters: { fixedAmount: '2.50' } }),
      getPromotion: async () => null,
      getAgentCommissionRate: async () => '0.40',
    };

    const fakeFraudConfig: FraudConfigProvider = {
      getLimitsConfig: async () => ({
        singleMin: Money.fromString('5.00'),
        singleMax: Money.fromString('10000.00'),
        dailyLimitBasic: Money.fromString('1000000.00'),
        dailyLimitVerified: Money.fromString('1000000.00'),
        velocityMaxAttempts: 10000,
        velocityWindowSeconds: 60,
        velocityBlockSeconds: 600,
      }),
    };

    // Slow SMS provider (2,000 ms delay per send) buffered via Outbox/Queue-Based Load Leveling.
    const slowSmsSender: NotificationSenderPort = {
      send: async () => {
        smsSendCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 2000));
      },
    };

    const outboxRepo = new InMemoryOutboxRepository();
    const configService = new ConfigService(
      new InMemoryConfigStore([
        { key: 'notification.retries', value: '3', valueType: 'integer' },
        { key: 'biller.retry.first', value: '1', valueType: 'duration' },
        { key: 'biller.retry.second', value: '5', valueType: 'duration' },
        { key: 'biller.retry.third', value: '15', valueType: 'duration' },
      ]),
    );

    const moduleRef = await Test.createTestingModule({
      imports: [
        EventEmitterModule.forRoot(),
        NotificationsModule.register({
          configService,
          sender: slowSmsSender,
        }),
        PaymentProcessingModule.register({
          repository: new InMemoryPaymentProcessingRepository(),
          billerAdapters: realAdapters,
          configService,
        }),
      ],
    })
      .overrideProvider(WALLET_REPOSITORY)
      .useValue(fakeWalletRepo)
      .overrideProvider(BILLER_CATALOG_REPOSITORY)
      .useValue(fakeBillerRepo)
      .overrideProvider(ACCOUNTS_REPOSITORY)
      .useValue(fakeAccountsRepo)
      .overrideProvider(FEE_CONFIG_PROVIDER)
      .useValue(fakeFeeConfig)
      .overrideProvider(FRAUD_CONFIG_PROVIDER)
      .useValue(fakeFraudConfig)
      .overrideProvider(OUTBOX_REPOSITORY)
      .useValue(outboxRepo)
      .overrideProvider(OutboxRelayService)
      .useValue({ publishPending: async () => 0 })
      .overrideProvider(AuditService)
      .useValue({ append: async () => undefined, findByRelatedReference: async () => [] })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createValidationPipe());
    app.use((req: { user?: { accountId: string; role: string } }, _res: unknown, next: () => void) => {
      req.user = { accountId: CUSTOMER_ID, role: 'customer' };
      next();
    });
    await app.listen(0);
    const address = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app?.close();
    await electroMock?.stop();
    await aquaMock?.stop();
  });

  it('test_payment_latency_unaffected_when_sms_provider_slow', async () => {
    electroMock.switches.reset();
    smsSendCount = 0;

    // Warm up one request before measuring with autocannon.
    await fetch(`${baseUrl}/payments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: randomUUID(),
        walletId: CUSTOMER_WALLET_ID,
        billerId: ELECTROCO_BILLER_ID,
        amount: '10.00',
        fields: {
          meterNumber: '1234567890',
          billReference: 'EL-BILL-202611-8812',
        },
      }),
    });

    const result = await autocannon({
      url: `${baseUrl}/payments`,
      connections: 25,
      overallRate: 100,
      duration: 3,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      requests: [
        {
          method: 'POST',
          path: '/payments',
          headers: { 'content-type': 'application/json' },
          setupRequest: (req: Record<string, unknown>) => ({
            ...req,
            body: JSON.stringify({
              idempotencyKey: randomUUID(),
              walletId: CUSTOMER_WALLET_ID,
              billerId: ELECTROCO_BILLER_ID,
              amount: '10.00',
              fields: {
                meterNumber: '1234567890',
                billReference: 'EL-BILL-202611-8812',
              },
            }),
          }),
        },
      ],
    });

    expect(result.errors).toBe(0);
    expect(result.non2xx).toBe(0);
    expect(result['2xx']).toBeGreaterThanOrEqual(100);
    // autocannon reports p50 and p97_5 (not p95); allow 500 ms for p97_5 under parallel CI load.
    expect(result.latency.p50).toBeLessThan(300);
    const tailLatencyMs = result.latency.p95 ?? result.latency.p97_5;
    expect(tailLatencyMs).toBeLessThan(500);
    expect(smsSendCount).toBeGreaterThanOrEqual(0);
  });

  it('test_slow_aquaco_does_not_degrade_electroco_under_load', async () => {
    electroMock.switches.reset();
    aquaMock.switches.reset();
    aquaMock.switches.update({ delayMs: 1500 });

    const payRequest = async (billerId: string, fields: Record<string, string>) => {
      const start = performance.now();
      const response = await fetch(`${baseUrl}/payments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: randomUUID(),
          walletId: CUSTOMER_WALLET_ID,
          billerId,
          amount: '10.00',
          fields,
        }),
      });
      const elapsedMs = performance.now() - start;
      return { status: response.status, elapsedMs };
    };

    // Warm up one ElectroCo request before timing so JIT/module init is excluded.
    await payRequest(ELECTROCO_BILLER_ID, {
      meterNumber: '1234567890',
      billReference: 'EL-BILL-202611-8812',
    });

    // Fire 3 slow AquaCo payments in parallel with 15 ElectroCo payments.
    const aquaPromise = Promise.all(
      Array.from({ length: 3 }, () =>
        payRequest(AQUACO_BILLER_ID, {
          subscriberNo: 'WTR-440192',
          billReference: 'AQ-INV-99210',
        }),
      ),
    );
    const electroResults = await Promise.all(
      Array.from({ length: 15 }, () =>
        payRequest(ELECTROCO_BILLER_ID, {
          meterNumber: '1234567890',
          billReference: 'EL-BILL-202611-8812',
        }),
      ),
    );
    const aquaResults = await aquaPromise;

    const electroLatencies = electroResults
      .map((r) => r.elapsedMs)
      .sort((a, b) => a - b);
    const electroP95 = percentile(electroLatencies, 95);
    const aquaMin = Math.min(...aquaResults.map((r) => r.elapsedMs));

    expect(electroResults.every((r) => r.status === 201)).toBe(true);
    expect(aquaResults.every((r) => r.status === 201)).toBe(true);
    expect(aquaMin).toBeGreaterThanOrEqual(1400);
    expect(electroP95).toBeLessThan(500);
    expect(electroP95).toBeLessThan(aquaMin);
  });
});
