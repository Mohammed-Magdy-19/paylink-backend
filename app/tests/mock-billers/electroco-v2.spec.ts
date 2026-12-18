import { createHmac } from 'node:crypto';
import request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { ElectroCoMockModule } from '../../src/mock-billers/electroco/electroco-mock.module';
import { createMockApp } from './test-app';

const SIGNING_KEY = 'electroco-v2-dev-signing-key';

function sign(method: string, path: string, timestamp: string, body: unknown): string {
  const payload = body === undefined ? '' : JSON.stringify(body);
  return createHmac('sha256', SIGNING_KEY)
    .update(`${method}:${path}:${timestamp}:${payload}`)
    .digest('hex');
}

describe('ElectroCo Mock v2 (alongside v1)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.MOCK_ELECTROCO_SIGNING_KEY = SIGNING_KEY;
    app = await createMockApp(ElectroCoMockModule, 'electroco');
  });

  afterAll(async () => {
    delete process.env.MOCK_ELECTROCO_SIGNING_KEY;
    await app.close();
  });

  it('keeps v1 inquiry working while serving v2 inquiry in piasters', async () => {
    const v1 = await request(app.getHttpServer())
      .get('/v1/bills/EG-EL-100')
      .expect(200);
    expect(v1.body.amount).toBe('350.00');

    const v2 = await request(app.getHttpServer())
      .get('/v2/accounts/EG-EL-100/invoice')
      .expect(200);
    expect(v2.body).toMatchObject({
      meterAccount: 'EG-EL-100',
      amountPiasters: 35000,
      currencyCode: 'EGP',
    });
  });

  it('verifies HMAC signature on POST /v2/settlements and rejects bad signatures with 401', async () => {
    const body = {
      clientTxRef: 'PAY-MOCK-V2-1',
      requestId: '6b2f6c1a-9b41-4a7e-8c1e-22c9a1100099',
      meterAccount: 'EG-EL-100',
      invoiceId: 'EL-INV-202611-8812',
      amountPiasters: 35000,
      currencyCode: 'EGP',
    };
    const timestamp = '1766052000';

    await request(app.getHttpServer())
      .post('/v2/settlements')
      .set('X-ElectroCo-Timestamp', timestamp)
      .set('X-ElectroCo-Signature', 'bad-signature')
      .send(body)
      .expect(401);

    const ok = await request(app.getHttpServer())
      .post('/v2/settlements')
      .set('X-ElectroCo-Timestamp', timestamp)
      .set('X-ElectroCo-Signature', sign('POST', '/v2/settlements', timestamp, body))
      .send(body)
      .expect(200);

    expect(ok.body).toMatchObject({
      clientTxRef: 'PAY-MOCK-V2-1',
      txState: 'SETTLED',
      amountPiasters: 35000,
    });

    const status = await request(app.getHttpServer())
      .get('/v2/settlements/PAY-MOCK-V2-1')
      .set('X-ElectroCo-Timestamp', timestamp)
      .set(
        'X-ElectroCo-Signature',
        sign('GET', '/v2/settlements/PAY-MOCK-V2-1', timestamp, undefined),
      )
      .expect(200);

    expect(status.body.txState).toBe('SETTLED');
  });
});
