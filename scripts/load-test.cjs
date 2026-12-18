#!/usr/bin/env node
'use strict';

/**
 * PayLink D7 Load Test (NFR-2, NFR-7)
 *
 * Usage:
 *   node scripts/load-test.cjs [--duration 60] [--rate 100] [--target http://localhost:3000]
 *
 * When --target is omitted, boots an in-process NestJS PaymentProcessingModule +
 * NotificationsModule HTTP server wired to real ElectroCo & AquaCo mock servers
 * (via dist/ after `npm run build` in app/), then runs three autocannon scenarios:
 *   1. baseline    : 100 payments/s for 60 s (NFR-2 & NFR-7)
 *   2. slow-sms    : 100 payments/s with 2,000 ms SMS provider delay (Queue-Based Load Leveling)
 *   3. slow-aquaco : ElectroCo 100 payments/s while AquaCo has 3,000 ms delay (Bulkhead)
 */

const path = require('node:path');
const Module = require('node:module');
const { randomUUID } = require('node:crypto');
const autocannon = require(path.join(__dirname, '../app/node_modules/autocannon'));

const originalResolveFilename = Module._resolveFilename;
const modulesRoot = path.join(__dirname, '../app/dist/src/modules');
Module._resolveFilename = function resolveAlias(request, parent, isMain, options) {
  if (request.startsWith('@modules/')) {
    const mapped = path.join(modulesRoot, request.slice('@modules/'.length));
    return originalResolveFilename.call(this, mapped, parent, isMain, options);
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

function parseArgs(argv) {
  const args = {
    duration: 60,
    rate: 100,
    connections: 20,
    target: process.env.TARGET_URL || null,
    scenarioDuration: 15,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const val = argv[i + 1];
    if (key === '--duration' && val) args.duration = Number(val);
    if (key === '--rate' && val) args.rate = Number(val);
    if (key === '--connections' && val) args.connections = Number(val);
    if (key === '--target' && val) args.target = val;
    if (key === '--scenario-duration' && val) args.scenarioDuration = Number(val);
  }
  return args;
}

function runAutocannon({ url, duration, rate, connections, bodyFactory }) {
  return autocannon({
    url,
    connections,
    overallRate: rate,
    duration,
    requests: [
      {
        method: 'POST',
        path: '/payments',
        headers: { 'content-type': 'application/json' },
        setupRequest: (req) => ({
          ...req,
          body: JSON.stringify(bodyFactory()),
        }),
      },
    ],
  });
}

function summarize(name, res) {
  return {
    scenario: name,
    durationSec: res.duration,
    requestsTotal: res.requests.total,
    throughputAvgReqPerSec: Number(res.requests.average.toFixed(2)),
    status2xx: res['2xx'],
    non2xx: res.non2xx,
    errors: res.errors,
    timeouts: res.timeouts,
    latencyMs: {
      p50: res.latency.p50,
      p90: res.latency.p90,
      p95: res.latency.p95 ?? res.latency.p97_5,
      p97_5: res.latency.p97_5,
      p99: res.latency.p99,
      max: res.latency.max,
    },
    nfr2Pass: res.requests.average >= 95 && res.non2xx === 0 && res.errors === 0,
    nfr7Pass: (res.latency.p95 ?? res.latency.p97_5) < 300,
  };
}

async function bootSelfContained() {
  const { Test } = require(path.join(__dirname, '../app/node_modules/@nestjs/testing'));
  const { EventEmitterModule } = require(path.join(__dirname, '../app/node_modules/@nestjs/event-emitter'));
  const {
    ElectroCoMockModule,
    AquaCoMockModule,
  } = require(path.join(__dirname, '../app/dist/src/mock-billers'));
  const { BILLER_SWITCHES } = require(path.join(__dirname, '../app/dist/src/mock-billers/tokens'));
  const {
    WALLET_REPOSITORY,
    ACCOUNTS_REPOSITORY,
    Account,
    WalletService,
  } = require(path.join(__dirname, '../app/dist/src/modules/accounts-wallet'));
  const { BILLER_CATALOG_REPOSITORY } = require(path.join(__dirname, '../app/dist/src/modules/biller-catalog'));
  const { loadBillerIntegrationConfig } = require(
    path.join(__dirname, '../app/dist/src/modules/biller-integration/application/biller-integration-config'),
  );
  const { createBillerAdapters } = require(
    path.join(__dirname, '../app/dist/src/modules/biller-integration/application/create-biller-adapters'),
  );
  const { FEE_CONFIG_PROVIDER } = require(path.join(__dirname, '../app/dist/src/modules/fees-commissions'));
  const { FRAUD_CONFIG_PROVIDER } = require(path.join(__dirname, '../app/dist/src/modules/fraud-checks'));
  const { NotificationsModule } = require(path.join(__dirname, '../app/dist/src/modules/notifications'));
  const {
    PaymentProcessingModule,
    InMemoryPaymentProcessingRepository,
  } = require(path.join(__dirname, '../app/dist/src/modules/payment-processing'));
  const {
    ConfigService,
    InMemoryConfigStore,
    Money,
    createValidationPipe,
  } = require(path.join(__dirname, '../app/dist/src/shared'));
  const { AuditService, PrismaService } = require(path.join(__dirname, '../app/dist/src/shared/db'));
  const {
    InMemoryOutboxRepository,
    OUTBOX_REPOSITORY,
    OutboxRelayService,
  } = require(path.join(__dirname, '../app/dist/src/shared/events'));

  async function startMock(mod) {
    const ref = await Test.createTestingModule({ imports: [mod] }).compile();
    const app = ref.createNestApplication();
    await app.listen(0);
    const port = app.getHttpServer().address().port;
    return {
      app,
      baseUrl: `http://127.0.0.1:${port}`,
      switches: app.get(BILLER_SWITCHES),
    };
  }

  const electroMock = await startMock(ElectroCoMockModule);
  const aquaMock = await startMock(AquaCoMockModule);

  const billerConfig = loadBillerIntegrationConfig({
    BILLERS_ENABLED: 'ELECTROCO,AQUACO',
    BILLER_ELECTROCO_BASE_URL: electroMock.baseUrl,
    BILLER_ELECTROCO_TIMEOUT_MS: '3000',
    BILLER_ELECTROCO_MAX_CONCURRENT: '50',
    BILLER_ELECTROCO_QUEUE_SIZE: '100',
    BILLER_ELECTROCO_BREAKER_FAILURE_THRESHOLD: '5',
    BILLER_ELECTROCO_BREAKER_HALF_OPEN_AFTER_MS: '30000',
    BILLER_ELECTROCO_RETRY_ATTEMPTS: '2',
    BILLER_ELECTROCO_RETRY_BASE_DELAY_MS: '200',
    BILLER_AQUACO_BASE_URL: aquaMock.baseUrl,
    BILLER_AQUACO_TIMEOUT_MS: '5000',
    BILLER_AQUACO_MAX_CONCURRENT: '5',
    BILLER_AQUACO_QUEUE_SIZE: '10',
    BILLER_AQUACO_BREAKER_FAILURE_THRESHOLD: '5',
    BILLER_AQUACO_BREAKER_HALF_OPEN_AFTER_MS: '30000',
    BILLER_AQUACO_RETRY_ATTEMPTS: '2',
    BILLER_AQUACO_RETRY_BASE_DELAY_MS: '200',
  });
  const realAdapters = createBillerAdapters(billerConfig);

  const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
  const CUSTOMER_WALLET_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const SYSTEM_WALLET_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const BILLER_PAYABLE_WALLET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const ELECTROCO_BILLER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const ELECTROCO_SERVICE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  const AQUACO_BILLER_ID = '22222222-2222-4222-8222-222222222222';
  const AQUACO_SERVICE_ID = '33333333-3333-4333-8333-333333333333';

  let availableCents = 1_000_000_000; // 10,000,000.00 EGP
  let heldCents = 0;
  const toMoneyFromCents = (cents) => {
    const whole = Math.floor(cents / 100);
    const frac = String(cents % 100).padStart(2, '0');
    return Money.fromString(`${whole}.${frac}`);
  };
  const fakeWalletRepo = {
    transaction: async (work) => work({}),
    findWalletByAccount: async () => ({
      id: CUSTOMER_WALLET_ID,
      accountId: CUSTOMER_ID,
      billerId: null,
      walletType: 'CUSTOMER',
    }),
    findAgentWallet: async () => { throw new Error('No agent'); },
    findSystemWallet: async (billerId) => ({
      id: billerId ? BILLER_PAYABLE_WALLET_ID : SYSTEM_WALLET_ID,
      accountId: null,
      billerId,
      walletType: 'SYSTEM',
    }),
    lockWallet: async () => undefined,
    readEntries: async (walletId) => {
      if (walletId !== CUSTOMER_WALLET_ID) return [];
      const entries = [
        {
          id: 'seed-avail',
          walletId: CUSTOMER_WALLET_ID,
          ledgerAccount: 'CUSTOMER_AVAILABLE',
          direction: 'CREDIT',
          amount: toMoneyFromCents(availableCents),
          actorId: 'seed',
          reason: 'Load test available',
          paymentId: null,
          createdAt: '2026-12-18T00:00:00.000Z',
        },
      ];
      if (heldCents > 0) {
        entries.push({
          id: 'seed-held',
          walletId: CUSTOMER_WALLET_ID,
          ledgerAccount: 'CUSTOMER_HELD',
          direction: 'CREDIT',
          amount: toMoneyFromCents(heldCents),
          actorId: 'seed',
          reason: 'Load test held',
          paymentId: null,
          createdAt: '2026-12-18T00:00:00.000Z',
        });
      }
      return entries;
    },
    append: async (postings) => {
      for (const p of postings) {
        if (p.walletId !== CUSTOMER_WALLET_ID) continue;
        const cents = Number(p.amount.toString().replace('.', ''));
        const delta = p.direction === 'CREDIT' ? cents : -cents;
        if (p.ledgerAccount === 'CUSTOMER_AVAILABLE') availableCents += delta;
        if (p.ledgerAccount === 'CUSTOMER_HELD') heldCents += delta;
      }
    },
  };

  const electroco = {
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
          { key: 'meterNumber', label: 'Meter Number', pattern: '^[0-9]{10}$', minLength: 10, maxLength: 10, required: true },
          { key: 'billReference', label: 'Bill Reference', pattern: '^[A-Z0-9-]+$', minLength: 3, maxLength: 64, required: true },
        ],
      },
    ],
  };
  const aquaco = {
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
          { key: 'subscriberNo', label: 'Subscriber No', pattern: '^[A-Z0-9-]+$', minLength: 3, maxLength: 32, required: true },
          { key: 'billReference', label: 'Bill Reference', pattern: '^[A-Z0-9-]+$', minLength: 3, maxLength: 64, required: true },
        ],
      },
    ],
  };

  const fakeBillerRepo = {
    findAllEnabled: async () => [electroco, aquaco],
    findById: async (id) => (id === ELECTROCO_BILLER_ID ? electroco : id === AQUACO_BILLER_ID ? aquaco : null),
    findByCode: async (code) => (code === 'ELECTROCO' ? electroco : code === 'AQUACO' ? aquaco : null),
    save: async (b) => b,
  };

  const customerAccount = Account.registerCustomer({
    id: CUSTOMER_ID,
    phoneNumber: '01012345678',
    name: 'Load Test Customer',
    createdAt: new Date('2026-12-18T00:00:00.000Z'),
  });
  const fakeAccountsRepo = {
    transaction: async (work) => work({}),
    findById: async (id) => (id === CUSTOMER_ID ? { account: customerAccount, walletId: CUSTOMER_WALLET_ID } : null),
  };

  const smsState = { delayMs: 0 };
  const configurableSmsSender = {
    send: async () => {
      if (smsState.delayMs > 0) {
        await new Promise((r) => setTimeout(r, smsState.delayMs));
      }
    },
  };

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
      NotificationsModule.register({ configService, sender: configurableSmsSender }),
      PaymentProcessingModule.register({
        repository: new InMemoryPaymentProcessingRepository(),
        billerAdapters: realAdapters,
        configService,
      }),
    ],
  })
    .overrideProvider(WALLET_REPOSITORY).useValue(fakeWalletRepo)
    .overrideProvider(BILLER_CATALOG_REPOSITORY).useValue(fakeBillerRepo)
    .overrideProvider(ACCOUNTS_REPOSITORY).useValue(fakeAccountsRepo)
    .overrideProvider(FEE_CONFIG_PROVIDER).useValue({
      getFeeRule: async () => ({ strategyType: 'FIXED', parameters: { fixedAmount: '2.50' } }),
      getPromotion: async () => null,
      getAgentCommissionRate: async () => '0.40',
    })
    .overrideProvider(FRAUD_CONFIG_PROVIDER).useValue({
      getLimitsConfig: async () => ({
        singleMin: Money.fromString('5.00'),
        singleMax: Money.fromString('10000.00'),
        dailyLimitBasic: Money.fromString('10000000.00'),
        dailyLimitVerified: Money.fromString('10000000.00'),
        velocityMaxAttempts: 100000,
        velocityWindowSeconds: 60,
        velocityBlockSeconds: 600,
      }),
    })
    .overrideProvider(OUTBOX_REPOSITORY).useValue(new InMemoryOutboxRepository())
    .overrideProvider(OutboxRelayService).useValue({ publishPending: async () => 0 })
    .overrideProvider(AuditService).useValue({ append: async () => undefined, findByRelatedReference: async () => [] })
    .overrideProvider(PrismaService).useValue({})
    .compile();

  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(createValidationPipe());
  app.use((req, _res, next) => {
    req.user = { accountId: CUSTOMER_ID, role: 'customer' };
    next();
  });
  await app.listen(0);
  const port = app.getHttpServer().address().port;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    electroMock,
    aquaMock,
    smsState,
    ids: { CUSTOMER_WALLET_ID, ELECTROCO_BILLER_ID, AQUACO_BILLER_ID },
    stop: async () => {
      await app.close();
      await electroMock.app.close();
      await aquaMock.app.close();
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const ctx = args.target ? null : await bootSelfContained();
  const baseUrl = args.target || ctx.baseUrl;
  const ids = ctx
    ? ctx.ids
    : {
        CUSTOMER_WALLET_ID: process.env.LOAD_WALLET_ID || 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        ELECTROCO_BILLER_ID: process.env.LOAD_ELECTROCO_ID || 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        AQUACO_BILLER_ID: process.env.LOAD_AQUACO_ID || '22222222-2222-4222-8222-222222222222',
      };

  const electroBody = () => ({
    idempotencyKey: randomUUID(),
    walletId: ids.CUSTOMER_WALLET_ID,
    billerId: ids.ELECTROCO_BILLER_ID,
    amount: '10.00',
    fields: { meterNumber: '1234567890', billReference: 'EL-BILL-202611-8812' },
  });

  const results = [];
  try {
    const warmup = await fetch(`${baseUrl}/payments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(electroBody()),
    });
    if (!warmup.ok) {
      const errText = await warmup.text();
      throw new Error(`Warmup POST /payments failed (${warmup.status}): ${errText}`);
    }
    console.error(`Running scenario 1 (baseline): ${args.rate} req/s for ${args.duration}s against ${baseUrl}...`);
    results.push(
      summarize(
        'baseline_60s_100rps',
        await runAutocannon({
          url: baseUrl,
          duration: args.duration,
          rate: args.rate,
          connections: args.connections,
          bodyFactory: electroBody,
        }),
      ),
    );

    if (ctx) {
      ctx.smsState.delayMs = 2000;
      console.error(`Running scenario 2 (slow SMS 2000ms): ${args.rate} req/s for ${args.scenarioDuration}s...`);
      results.push(
        summarize(
          'slow_sms_2000ms',
          await runAutocannon({
            url: baseUrl,
            duration: args.scenarioDuration,
            rate: args.rate,
            connections: args.connections,
            bodyFactory: electroBody,
          }),
        ),
      );
      ctx.smsState.delayMs = 0;

      ctx.aquaMock.switches.update({ delayMs: 3000 });
      console.error(`Running scenario 3 (slow AquaCo 3000ms): ElectroCo ${args.rate} req/s for ${args.scenarioDuration}s...`);
      const slowAquaTraffic = Promise.all(
        Array.from({ length: 4 }, () =>
          fetch(`${baseUrl}/payments`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              idempotencyKey: randomUUID(),
              walletId: ids.CUSTOMER_WALLET_ID,
              billerId: ids.AQUACO_BILLER_ID,
              amount: '10.00',
              fields: { subscriberNo: 'WTR-440192', billReference: 'AQ-INV-99210' },
            }),
          }).catch(() => null),
        ),
      );
      results.push(
        summarize(
          'slow_aquaco_3000ms_electroco_isolated',
          await runAutocannon({
            url: baseUrl,
            duration: args.scenarioDuration,
            rate: args.rate,
            connections: args.connections,
            bodyFactory: electroBody,
          }),
        ),
      );
      await slowAquaTraffic;
    }

    console.log(JSON.stringify({ timestamp: new Date().toISOString(), results }, null, 2));
  } finally {
    if (ctx) {
      await ctx.stop();
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
