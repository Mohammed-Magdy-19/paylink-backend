import { Module } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  MOCK_BILLER_CODES,
  MockBillerCode,
  MockCoreModule,
} from '../../src/mock-billers';
import { createMockApp } from './test-app';

// A module that holds only the parts every mock biller shares:
// GET /health and the /_control/switches endpoints.
function coreModuleFor(code: MockBillerCode, env: NodeJS.ProcessEnv = {}) {
  @Module({ imports: [MockCoreModule.forBiller(code, env)] })
  class CoreOnlyModule {}
  return CoreOnlyModule;
}

describe('mock biller health endpoint', () => {
  let app: NestExpressApplication;

  afterEach(async () => {
    await app.close();
  });

  it.each(MOCK_BILLER_CODES)(
    'test_mock_biller_health_returns_200_for_%s',
    async (code) => {
      app = await createMockApp(coreModuleFor(code));

      await request(app.getHttpServer())
        .get('/health')
        .expect(200)
        .expect({ status: 'ok', biller: code, mode: 'NORMAL' });
    },
  );

  it('test_mock_biller_health_returns_503_when_down', async () => {
    app = await createMockApp(coreModuleFor('electroco'));

    await request(app.getHttpServer())
      .put('/_control/switches')
      .send({ mode: 'DOWN' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/health')
      .expect(503)
      .expect({ status: 'down', biller: 'electroco', mode: 'DOWN' });
  });

  it('test_mock_biller_health_recovers_after_reset', async () => {
    app = await createMockApp(coreModuleFor('aquaco'));
    const server = app.getHttpServer();

    await request(server).put('/_control/switches').send({ mode: 'DOWN' });
    await request(server).get('/health').expect(503);
    await request(server).delete('/_control/switches').expect(200);

    await request(server).get('/health').expect(200);
  });

  it('test_mock_biller_health_stays_200_in_error_mode', async () => {
    app = await createMockApp(coreModuleFor('aquaco'));

    await request(app.getHttpServer())
      .put('/_control/switches')
      .send({ mode: 'ERROR', errorCode: 'AQ-REFUSED' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok', biller: 'aquaco', mode: 'ERROR' });
  });

  it('test_mock_biller_health_is_never_delayed', async () => {
    app = await createMockApp(coreModuleFor('topupnet'));
    const server = app.getHttpServer();
    await request(server).put('/_control/switches').send({ delayMs: 600 });

    const startedAt = Date.now();
    await request(server).get('/health').expect(200);

    expect(Date.now() - startedAt).toBeLessThan(300);
  });
});

describe('mock biller control endpoints', () => {
  let app: NestExpressApplication;

  afterEach(async () => {
    await app.close();
  });

  it('test_mock_control_get_returns_default_switches', async () => {
    app = await createMockApp(coreModuleFor('electroco'));

    await request(app.getHttpServer())
      .get('/_control/switches')
      .expect(200)
      .expect({
        delayMs: 0,
        mode: 'NORMAL',
        errorCode: null,
        duplicateCallback: false,
        autoCallback: true,
      });
  });

  it('test_mock_control_starts_from_environment_defaults', async () => {
    app = await createMockApp(
      coreModuleFor('aquaco', { MOCK_DELAY_MS: '3000', MOCK_MODE: 'ERROR' }),
    );

    const res = await request(app.getHttpServer())
      .get('/_control/switches')
      .expect(200);

    expect(res.body).toMatchObject({ delayMs: 3000, mode: 'ERROR' });
  });

  it('test_mock_control_put_changes_only_the_given_fields', async () => {
    app = await createMockApp(coreModuleFor('topupnet'));
    const server = app.getHttpServer();

    await request(server).put('/_control/switches').send({ delayMs: 12000 });
    const res = await request(server)
      .put('/_control/switches')
      .send({ duplicateCallback: true })
      .expect(200);

    expect(res.body).toEqual({
      delayMs: 12000,
      mode: 'NORMAL',
      errorCode: null,
      duplicateCallback: true,
      autoCallback: true,
    });
  });

  it('test_mock_control_delete_resets_to_defaults', async () => {
    app = await createMockApp(coreModuleFor('electroco'));
    const server = app.getHttpServer();
    await request(server)
      .put('/_control/switches')
      .send({ delayMs: 5000, mode: 'ERROR', errorCode: 'EL_ALREADY_PAID' });

    const res = await request(server).delete('/_control/switches').expect(200);

    expect(res.body).toEqual({
      delayMs: 0,
      mode: 'NORMAL',
      errorCode: null,
      duplicateCallback: false,
      autoCallback: true,
    });
  });

  it('test_mock_control_stays_reachable_while_down', async () => {
    app = await createMockApp(coreModuleFor('electroco'));
    const server = app.getHttpServer();
    await request(server).put('/_control/switches').send({ mode: 'DOWN' });

    await request(server).get('/_control/switches').expect(200);
    await request(server)
      .put('/_control/switches')
      .send({ mode: 'NORMAL' })
      .expect(200);
  });
});

describe('UpdateSwitchesDto validation (through PUT /_control/switches)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createMockApp(coreModuleFor('electroco'));
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await request(app.getHttpServer()).delete('/_control/switches');
  });

  it.each([
    ['empty body', {}],
    ['zero delay', { delayMs: 0 }],
    ['twelve second delay', { delayMs: 12000 }],
    ['error mode with code', { mode: 'ERROR', errorCode: 'AQ-OVERPAY' }],
    ['down mode', { mode: 'DOWN' }],
    ['clear error code', { errorCode: null }],
    ['duplicate callback on', { duplicateCallback: true }],
    ['auto callback off', { autoCallback: false }],
  ])('accepts %s', async (_name, body) => {
    await request(app.getHttpServer())
      .put('/_control/switches')
      .send(body)
      .expect(200);
  });

  it.each([
    ['negative delay', { delayMs: -1 }, 'delayMs'],
    ['fractional delay', { delayMs: 1.5 }, 'delayMs'],
    ['delay sent as a string', { delayMs: '100' }, 'delayMs'],
    ['unknown mode', { mode: 'SLOW' }, 'mode'],
    ['empty error code', { errorCode: '' }, 'errorCode'],
    ['error code with spaces', { errorCode: 'bad code!' }, 'errorCode'],
    ['error code as a number', { errorCode: 42 }, 'errorCode'],
    ['duplicate flag as a string', { duplicateCallback: 'true' }, 'duplicateCallback'],
    ['auto callback as a number', { autoCallback: 1 }, 'autoCallback'],
    ['unknown field', { extra: 1 }, 'extra'],
  ])('rejects %s with 422 and the error envelope', async (_name, body, field) => {
    const res = await request(app.getHttpServer())
      .put('/_control/switches')
      .send(body)
      .expect(422);

    expect(res.body).toEqual({
      statusCode: 422,
      message: 'Validation failed',
      errors: { [field]: expect.any(Array) },
    });
  });

  it('test_mock_control_rejected_update_changes_nothing', async () => {
    await request(app.getHttpServer())
      .put('/_control/switches')
      .send({ mode: 'DOWN', delayMs: -5 })
      .expect(422);

    const res = await request(app.getHttpServer()).get('/_control/switches');
    expect(res.body).toMatchObject({ mode: 'NORMAL', delayMs: 0 });
  });
});
