import { Inject, Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import nock from 'nock';
import { Money } from '../../src/shared';
import {
  BILLER_ADAPTER_FACTORY,
  BillerAdapterFactory,
  BillerIntegrationModule,
} from '../../src/modules/biller-integration';
import {
  BillerIntegrationConfig,
  loadBillerIntegrationConfig,
} from '../../src/modules/biller-integration/application/biller-integration-config';
import { createBillerAdapters } from '../../src/modules/biller-integration/application/create-biller-adapters';
import { ResilientBillerAdapter } from '../../src/modules/biller-integration/resilience/resilient-biller-adapter';
import { captureAsync } from './capture-async';
import { billerEnv } from './support/biller-env';

const ELECTROCO = 'http://electroco.test';
const AQUACO = 'http://aquaco.test';
const TOPUPNET = 'http://topupnet.test';

function configFor(enabled: string): BillerIntegrationConfig {
  return loadBillerIntegrationConfig({
    BILLERS_ENABLED: enabled,
    ...billerEnv('ELECTROCO', ELECTROCO, { TIMEOUT_MS: '200', RETRY_ATTEMPTS: '1', RETRY_BASE_DELAY_MS: '1' }),
    ...billerEnv('AQUACO', AQUACO, { TIMEOUT_MS: '200' }),
    ...billerEnv('TOPUPNET', TOPUPNET, { TIMEOUT_MS: '200' }),
  });
}

@Injectable()
class Consumer {
  constructor(@Inject(BILLER_ADAPTER_FACTORY) readonly billers: BillerAdapterFactory) {}
}

async function consumerFor(module: ReturnType<typeof BillerIntegrationModule.registerFromConfig>) {
  @Module({ imports: [module], providers: [Consumer] })
  class Host {}
  const app = await Test.createTestingModule({ imports: [Host] }).compile();
  return app.get(Consumer);
}

describe('config-driven biller selection (Q46)', () => {
  beforeAll(() => nock.disableNetConnect());
  afterEach(() => nock.cleanAll());
  afterAll(() => nock.enableNetConnect());

  it('test_create_adapters_builds_one_resilient_adapter_per_enabled_biller', () => {
    const adapters = createBillerAdapters(configFor('ELECTROCO,TOPUPNET'));

    expect(adapters.map((adapter) => adapter.billerCode)).toEqual(['ELECTROCO', 'TOPUPNET']);
    expect(adapters.every((adapter) => adapter instanceof ResilientBillerAdapter)).toBe(true);
  });

  it('test_create_adapters_builds_nothing_for_a_biller_that_is_not_enabled', () => {
    const adapters = createBillerAdapters(configFor('AQUACO'));

    expect(adapters.map((adapter) => adapter.billerCode)).toEqual(['AQUACO']);
  });

  it('test_each_adapter_talks_to_the_base_url_of_its_own_biller', async () => {
    const electro = nock(ELECTROCO).get('/health').reply(200, { status: 'UP' });
    const aqua = nock(AQUACO).persist().post('/soap/water').reply(200, 'unused');
    const [adapter] = createBillerAdapters(configFor('ELECTROCO'));

    await adapter.isAvailable();

    expect(electro.isDone()).toBe(true);
    expect(aqua.isDone()).toBe(false);
  });

  it('test_a_down_biller_opens_only_its_own_breaker', async () => {
    const config = loadBillerIntegrationConfig({
      BILLERS_ENABLED: 'ELECTROCO,AQUACO',
      ...billerEnv('ELECTROCO', ELECTROCO, { BREAKER_FAILURE_THRESHOLD: '1', TIMEOUT_MS: '200' }),
      ...billerEnv('AQUACO', AQUACO, { TIMEOUT_MS: '200' }),
    });
    const [electro, aqua] = createBillerAdapters(config);
    nock(ELECTROCO).post('/v1/payments').reply(503);
    nock(AQUACO).get('/health').reply(200, { status: 'UP' });
    const request = {
      billerCode: 'ELECTROCO',
      paymentReference: 'PAY-1',
      idempotencyKey: '6b2f6c1a-9b41-4a7e-8c1e-22c9a1100001',
      fields: { meterNumber: 'M1', billReference: 'B1' },
      amount: Money.fromString('10.00'),
    };

    await electro.pay(request);
    const refused = await electro.pay(request);

    expect(refused.status).toBe('UNAVAILABLE');
    expect(await aqua.isAvailable()).toBe(true);
  });

  it('test_register_from_config_exposes_the_enabled_billers_through_the_factory', async () => {
    const consumer = await consumerFor(BillerIntegrationModule.registerFromConfig(configFor('ELECTROCO,AQUACO')));

    expect(consumer.billers.resolve('AQUACO').billerCode).toBe('AQUACO');
    const unknown = await captureAsync(async () => consumer.billers.resolve('TOPUPNET'));
    expect(unknown.kind).toBe('error');
  });

  it('test_register_from_env_reads_the_environment_it_is_given', async () => {
    const env = {
      BILLERS_ENABLED: 'TOPUPNET',
      ...billerEnv('TOPUPNET', TOPUPNET),
    };

    const consumer = await consumerFor(BillerIntegrationModule.registerFromEnv(env));

    expect(consumer.billers.resolve('TOPUPNET').billerCode).toBe('TOPUPNET');
  });

  it('test_register_from_env_fails_at_declaration_when_a_setting_is_missing', () => {
    expect(() => BillerIntegrationModule.registerFromEnv({ BILLERS_ENABLED: 'ELECTROCO' })).toThrow(
      'BILLER_ELECTROCO_BASE_URL',
    );
  });
});

describe('createBillerAdapters with a hand-built configuration', () => {
  it('test_topupnet_without_a_callback_url_is_refused_not_defaulted', () => {
    const [topupnet] = configFor('TOPUPNET').billers;

    expect(() => createBillerAdapters({ billers: [{ ...topupnet, callbackUrl: null }] })).toThrow(
      'callbackUrl',
    );
  });
});
