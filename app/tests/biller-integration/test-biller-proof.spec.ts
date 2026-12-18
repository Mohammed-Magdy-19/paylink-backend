import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { Inject, Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import nock from 'nock';
import { Money } from '../../src/shared';
import {
  BILLER_ADAPTER_FACTORY,
  BillerAdapterFactory,
  BillerIntegrationModule,
} from '../../src/modules/biller-integration';
import { loadBillerIntegrationConfig } from '../../src/modules/biller-integration/application/biller-integration-config';
import { createBillerAdapters } from '../../src/modules/biller-integration/application/create-biller-adapters';
import { billerEnv } from './support/biller-env';

const CODE = 'TESTBILLER';
const BASE = 'http://testbiller.test';
const APP_SRC = join(__dirname, '..', '..', 'src');
const MODULE_DIR = join(APP_SRC, 'modules', 'biller-integration');

function testBillerEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    BILLERS_ENABLED: CODE,
    ...billerEnv(CODE, BASE, {
      TIMEOUT_MS: '200',
      RETRY_ATTEMPTS: '0',
      BREAKER_FAILURE_THRESHOLD: '5',
    }),
    ...overrides,
  };
}

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      files.push(...sourceFiles(path));
    } else if (path.endsWith('.ts')) {
      files.push(path);
    }
  }
  return files;
}

@Injectable()
class Consumer {
  constructor(
    @Inject(BILLER_ADAPTER_FACTORY) readonly billers: BillerAdapterFactory,
  ) {}
}

async function consumerFor(module: ReturnType<typeof BillerIntegrationModule.registerFromEnv>) {
  @Module({ imports: [module], providers: [Consumer] })
  class Host {}
  const app = await Test.createTestingModule({ imports: [Host] }).compile();
  return { app, consumer: app.get(Consumer) };
}

describe('New biller proof (US-29, Hard Case 8)', () => {
  beforeAll(() => nock.disableNetConnect());
  afterEach(() => nock.cleanAll());
  afterAll(() => nock.enableNetConnect());

  it('test_config_reads_a_new_biller_from_its_environment_only', () => {
    const config = loadBillerIntegrationConfig(testBillerEnv());

    expect(config.billers).toEqual([
      {
        code: CODE,
        baseUrl: BASE,
        timeoutMs: 200,
        callbackUrl: null,
        maxConcurrent: 10,
        queueSize: 0,
        breakerFailureThreshold: 5,
        breakerHalfOpenAfterMs: 30000,
        retryAttempts: 0,
        retryBaseDelayMs: 200,
      },
    ]);
  });

  it('test_create_adapters_builds_the_new_biller_from_configuration', () => {
    const adapters = createBillerAdapters(loadBillerIntegrationConfig(testBillerEnv()));

    expect(adapters.map((adapter) => adapter.billerCode)).toEqual([CODE]);
  });

  it('test_new_biller_added_without_changing_modules', async () => {
    const { app, consumer } = await consumerFor(
      BillerIntegrationModule.registerFromEnv(testBillerEnv()),
    );
    const adapter = consumer.billers.resolve(CODE);

    nock(BASE).get('/health').reply(200, { status: 'UP' });
    nock(BASE)
      .get('/v1/bills/ACC-1')
      .reply(200, {
        billReference: 'TB-BILL-1',
        customerName: 'Nour Adel',
        amountDue: '125.50',
      });
    nock(BASE, {
      reqheaders: { 'idempotency-key': 'key-c6-1' },
    })
      .post('/v1/payments', {
        paymentReference: 'PAY-C6-1',
        idempotencyKey: 'key-c6-1',
        accountNumber: 'ACC-1',
        billReference: 'TB-BILL-1',
        amount: '125.50',
        currency: 'EGP',
      })
      .reply(200, { status: 'CONFIRMED', billerTransactionId: 'TB-TX-1' });
    nock(BASE)
      .get('/v1/payments/PAY-C6-1')
      .reply(200, { status: 'CONFIRMED', billerTransactionId: 'TB-TX-1' });

    expect(await adapter.isAvailable()).toBe(true);
    const inquiry = await adapter.inquiry({
      billerCode: CODE,
      fields: { accountNumber: 'ACC-1' },
    });
    expect(inquiry.billReference).toBe('TB-BILL-1');
    expect(inquiry.customerName).toBe('Nour Adel');
    expect(inquiry.amountDue).toBeInstanceOf(Money);
    expect(inquiry.amountDue.toString()).toBe('125.50');

    const outcome = await adapter.pay({
      billerCode: CODE,
      paymentReference: 'PAY-C6-1',
      idempotencyKey: 'key-c6-1',
      fields: { accountNumber: 'ACC-1', billReference: 'TB-BILL-1' },
      amount: Money.fromString('125.50'),
    });
    expect(outcome).toEqual({
      status: 'CONFIRMED',
      billerTransactionId: 'TB-TX-1',
    });

    const status = await adapter.queryStatus({
      billerCode: CODE,
      paymentReference: 'PAY-C6-1',
    });
    expect(status).toEqual({
      status: 'CONFIRMED',
      billerTransactionId: 'TB-TX-1',
    });

    // The new biller is application code only inside Biller Integration.
    // Configuration (.env.example), tests and docs are outside src by design.
    const outsideModule = sourceFiles(APP_SRC)
      .filter((file) => !file.startsWith(`${MODULE_DIR}${sep}`))
      .filter((file) =>
        /TESTBILLER|TestBiller|test-biller/i.test(readFileSync(file, 'utf8')),
      )
      .map((file) => relative(APP_SRC, file).split(sep).join('/'));
    expect(outsideModule).toEqual([]);

    await app.close();
  });
});
