import { INestApplication } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AccountsWalletModule } from '../../src/modules/accounts-wallet';
import { BillerCatalogModule } from '../../src/modules/biller-catalog';
import { NotificationsModule } from '../../src/modules/notifications';
import { PaymentProcessingModule } from '../../src/modules/payment-processing';
import { HealthController } from '../../src/health.controller';
import { PrismaService } from '../../src/shared/db';
import {
  CORRELATION_ID_HEADER,
  createCorrelationIdMiddleware,
  createLoggingModule,
  createOpenApiDocument,
  mountOpenApiEndpoints,
} from '../../src/shared';

function countOperations(paths: Record<string, Record<string, unknown>>): number {
  const methods = new Set(['get', 'post', 'put', 'patch', 'delete']);
  let count = 0;
  for (const pathItem of Object.values(paths)) {
    for (const key of Object.keys(pathItem)) {
      if (methods.has(key.toLowerCase())) {
        count++;
      }
    }
  }
  return count;
}

describe('D4 OpenAPI & Structured Request Logging (nestjs-pino)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        createLoggingModule({ silent: true }),
        EventEmitterModule.forRoot(),
        AccountsWalletModule,
        BillerCatalogModule,
        NotificationsModule.register(),
        PaymentProcessingModule.register({ useInMemory: true }),
      ],
      controllers: [HealthController],
    })
      .overrideProvider(PrismaService)
      .useValue({ $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]) })
      .compile();

    app = moduleRef.createNestApplication();
    app.use(createCorrelationIdMiddleware());
    const document = createOpenApiDocument(app);
    mountOpenApiEndpoints(app, document);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('generates OpenAPI 3.0 document with at least 20 endpoints and DTO schemas', async () => {
    const res = await request(app.getHttpServer()).get('/docs-json').expect(200);
    const endpointCount = countOperations(res.body.paths ?? {});

    expect(res.body.openapi).toMatch(/^3\./);
    expect(endpointCount).toBeGreaterThanOrEqual(20);
    expect(res.body.components?.schemas).toBeDefined();
    expect(Object.keys(res.body.components.schemas).length).toBeGreaterThan(0);
  });

  it('serves Swagger UI HTML at /docs', async () => {
    const res = await request(app.getHttpServer()).get('/docs').expect(200);
    expect(res.text).toContain('/docs-json');
  });

  it('test_correlation_id_on_every_request: generates or propagates x-correlation-id', async () => {
    const generated = await request(app.getHttpServer())
      .get('/health')
      .expect(200);
    expect(generated.headers[CORRELATION_ID_HEADER]).toBeTruthy();

    const incomingId = 'corr-d4-test-12345';
    const echoed = await request(app.getHttpServer())
      .get('/health')
      .set(CORRELATION_ID_HEADER, incomingId)
      .expect(200);
    expect(echoed.headers[CORRELATION_ID_HEADER]).toBe(incomingId);
  });
});
