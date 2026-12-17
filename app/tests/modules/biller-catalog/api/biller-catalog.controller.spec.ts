import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import {
  createValidationPipe,
  GatewayIdentity,
} from '../../../../src/shared';
import { BillerCatalogModule } from '@modules/biller-catalog';

interface TestAuthRequest extends Request {
  user?: GatewayIdentity;
}

function createBillerPayload(code = 'ELECTROCO') {
  return {
    code,
    name: `${code} Biller`,
    protocol: 'REST_JSON',
    supportsLiveInquiry: true,
    services: [
      {
        code: `${code}_BILL`,
        name: `${code} Service`,
        serviceType: 'ELECTRICITY',
        minAmount: '5.00',
        maxAmount: '10000.00',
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
}

describe('BillerCatalogController (HTTP)', () => {
  let app: INestApplication;
  let simulatedRole: string | undefined;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [BillerCatalogModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use((req: TestAuthRequest, _res: Response, next: NextFunction) => {
      if (simulatedRole !== undefined) {
        req.user = { accountId: 'test-actor', role: simulatedRole };
      }
      next();
    });
    app.useGlobalPipes(createValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    simulatedRole = undefined;
  });

  it('rejects unauthenticated callers with 401 and non-admin callers with 403', async () => {
    await request(app.getHttpServer())
      .post('/billers')
      .send(createBillerPayload('UNAUTH'))
      .expect(401);

    // Headers alone do not prove that the gateway verified the identity.
    await request(app.getHttpServer())
      .post('/billers')
      .set('x-account-role', 'ADMIN')
      .set('x-account-id', 'test-actor')
      .send(createBillerPayload('SPOOF'))
      .expect(401);

    simulatedRole = 'CUSTOMER';
    await request(app.getHttpServer())
      .post('/billers')
      .send(createBillerPayload('CUST'))
      .expect(403);
  });

  it('supports create, list, get fields, partial update, duplicate code 409, and disable', async () => {
    simulatedRole = 'ADMIN';

    const createRes = await request(app.getHttpServer())
      .post('/billers')
      .send(createBillerPayload('ELECTROCO'))
      .expect(201);

    const billerId = createRes.body.id as string;
    expect(createRes.body.code).toBe('ELECTROCO');
    expect(createRes.body.enabled).toBe(true);

    // Duplicate biller code -> 409 Conflict
    await request(app.getHttpServer())
      .post('/billers')
      .send(createBillerPayload('ELECTROCO'))
      .expect(409);

    // Extra property -> 422 Unprocessable Entity
    await request(app.getHttpServer())
      .post('/billers')
      .send({ ...createBillerPayload('OTHER'), extra: 'bad' })
      .expect(422);

    // Public list & fields endpoints work without admin role
    simulatedRole = undefined;
    const listRes = await request(app.getHttpServer())
      .get('/billers')
      .expect(200);
    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0].id).toBe(billerId);

    const fieldsRes = await request(app.getHttpServer())
      .get(`/billers/${billerId}/fields`)
      .expect(200);
    expect(fieldsRes.body).toHaveLength(1);
    expect(fieldsRes.body[0].fields[0].key).toBe('meterNumber');

    // Unauthenticated callers cannot update or disable (401 Unauthorized)
    simulatedRole = undefined;
    await request(app.getHttpServer())
      .patch(`/billers/${billerId}`)
      .send({ name: 'Nope' })
      .expect(401);
    await request(app.getHttpServer())
      .patch(`/billers/${billerId}/disable`)
      .expect(401);

    // Non-admin cannot update or disable (403 Forbidden)
    simulatedRole = 'CUSTOMER';
    await request(app.getHttpServer())
      .patch(`/billers/${billerId}`)
      .send({ name: 'Nope' })
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/billers/${billerId}/disable`)
      .expect(403);

    // Admin partial update preserves omitted fields (lowercase 'admin' normalized by RolesGuard)
    simulatedRole = 'admin';
    const patchRes = await request(app.getHttpServer())
      .patch(`/billers/${billerId}`)
      .send({ name: 'ElectroCo Updated' })
      .expect(200);
    expect(patchRes.body.name).toBe('ElectroCo Updated');
    expect(patchRes.body.code).toBe('ELECTROCO');

    // Admin disable -> excluded from GET /billers and GET /billers/:id/fields returns 400 BILLER_UNAVAILABLE
    const disableRes = await request(app.getHttpServer())
      .patch(`/billers/${billerId}/disable`)
      .expect(200);
    expect(disableRes.body.enabled).toBe(false);

    const afterDisableList = await request(app.getHttpServer())
      .get('/billers')
      .expect(200);
    expect(afterDisableList.body).toHaveLength(0);

    const disabledFieldsRes = await request(app.getHttpServer())
      .get(`/billers/${billerId}/fields`)
      .expect(400);
    expect(disabledFieldsRes.body.code).toBe('BILLER_UNAVAILABLE');
  });
});
