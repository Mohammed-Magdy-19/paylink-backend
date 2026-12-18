import { createHmac } from 'node:crypto';
import nock from 'nock';
import { Money } from '../../src/shared/money/money';
import { ErrorCode } from '../../src/shared/errors/error-code';
import { BillerError } from '../../src/modules/biller-integration/domain/biller-error';
import { loadBillerIntegrationConfig } from '../../src/modules/biller-integration/application/biller-integration-config';
import { createBillerAdapters } from '../../src/modules/biller-integration/application/create-biller-adapters';
import { createBillerHttp } from '../../src/modules/biller-integration/infrastructure/http/biller-http';
import { ElectroCoV2Adapter } from '../../src/modules/biller-integration/infrastructure/electroco/electroco-v2.adapter';
import { billerEnv } from './support/biller-env';

const BASE_URL = 'http://electroco-v2.test';
const SIGNING_KEY = 'electroco-v2-test-secret-key';

describe('ElectroCoV2Adapter & Strangler Fig config switch (C7 / NFR-4)', () => {
  afterEach(() => {
    nock.cleanAll();
  });

  function adapter(signingKey = SIGNING_KEY): ElectroCoV2Adapter {
    return new ElectroCoV2Adapter(
      createBillerHttp({ baseUrl: BASE_URL, timeoutMs: 2000, maxSockets: 4 }),
      { signingKey },
    );
  }

  it('test_electroco_v2_mapped_to_canonical_model: maps v2 fields, converts piasters to exact EGP, and signs requests with HMAC-SHA256', async () => {
    nock(BASE_URL)
      .get('/v2/accounts/EG-EL-904210/invoice')
      .reply(200, {
        meterAccount: 'EG-EL-904210',
        invoiceId: 'EL-INV-202612-0001',
        amountPiasters: 35050,
        currencyCode: 'EGP',
        dueDateUtc: '2026-12-31',
      });

    const inquiry = await adapter().inquiry({
      billerCode: 'ELECTROCO',
      fields: { meterNumber: 'EG-EL-904210' },
    });

    expect(inquiry).toEqual({
      billerCode: 'ELECTROCO',
      billReference: 'EL-INV-202612-0001',
      customerName: null,
      amountDue: Money.fromString('350.50'),
    });

    let capturedHeaders: Record<string, string | string[] | undefined> = {};
    let capturedBody: Record<string, unknown> = {};

    nock(BASE_URL)
      .post('/v2/settlements', (body: Record<string, unknown>) => {
        capturedBody = body;
        return true;
      })
      .reply(200, function () {
        capturedHeaders = this.req.headers;
        return {
          clientTxRef: 'PAY-C7-001',
          providerTxId: 'EL-V2-TX-9001',
          txState: 'SETTLED',
          amountPiasters: 35050,
          currencyCode: 'EGP',
          settledAtUtc: '2026-12-18T10:00:00.000Z',
        };
      });

    const payOutcome = await adapter().pay({
      billerCode: 'ELECTROCO',
      paymentReference: 'PAY-C7-001',
      idempotencyKey: '6b2f6c1a-9b41-4a7e-8c1e-22c9a1100001',
      fields: {
        meterNumber: 'EG-EL-904210',
        billReference: 'EL-INV-202612-0001',
      },
      amount: Money.fromString('350.50'),
    });

    expect(payOutcome).toEqual({
      status: 'CONFIRMED',
      billerTransactionId: 'EL-V2-TX-9001',
    });
    expect(capturedBody).toEqual({
      clientTxRef: 'PAY-C7-001',
      requestId: '6b2f6c1a-9b41-4a7e-8c1e-22c9a1100001',
      meterAccount: 'EG-EL-904210',
      invoiceId: 'EL-INV-202612-0001',
      amountPiasters: 35050,
      currencyCode: 'EGP',
    });

    const timestamp = String(capturedHeaders['x-electroco-timestamp']);
    const signature = String(capturedHeaders['x-electroco-signature']);
    const expectedSig = createHmac('sha256', SIGNING_KEY)
      .update(`POST:/v2/settlements:${timestamp}:${JSON.stringify(capturedBody)}`)
      .digest('hex');
    expect(signature).toBe(expectedSig);
  });

  it('maps v2 queryStatus responses and 401 bad-signature refusal safely', async () => {
    nock(BASE_URL)
      .get('/v2/settlements/PAY-C7-002')
      .reply(200, {
        clientTxRef: 'PAY-C7-002',
        providerTxId: 'EL-V2-TX-9002',
        txState: 'SETTLED',
      });

    const confirmed = await adapter().queryStatus({
      billerCode: 'ELECTROCO',
      paymentReference: 'PAY-C7-002',
    });
    expect(confirmed).toEqual({
      status: 'CONFIRMED',
      billerTransactionId: 'EL-V2-TX-9002',
    });

    nock(BASE_URL)
      .post('/v2/settlements')
      .reply(401, {
        code: 'EL_INVALID_SIGNATURE',
        detail: 'Invalid request signature',
      });

    const badSig = await adapter('wrong-key').pay({
      billerCode: 'ELECTROCO',
      paymentReference: 'PAY-C7-003',
      idempotencyKey: '6b2f6c1a-9b41-4a7e-8c1e-22c9a1100002',
      fields: {
        meterNumber: 'EG-EL-904210',
        billReference: 'EL-INV-202612-0001',
      },
      amount: Money.fromString('100.00'),
    });
    expect(badSig).toEqual({ status: 'REFUSED', reason: 'OTHER' });
  });

  it('rejects non-integer piaster amounts from v2 inquiry as BILLER_UNAVAILABLE', async () => {
    nock(BASE_URL)
      .get('/v2/accounts/EG-EL-904210/invoice')
      .reply(200, {
        meterAccount: 'EG-EL-904210',
        invoiceId: 'EL-INV-BAD',
        amountPiasters: 350.5,
      });

    await expect(
      adapter().inquiry({
        billerCode: 'ELECTROCO',
        fields: { meterNumber: 'EG-EL-904210' },
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.BILLER_UNAVAILABLE,
    } satisfies Partial<BillerError>);
  });

  it('test_electroco_version_switch_by_config: switches between v1 and v2 via BILLER_ELECTROCO_API_VERSION', async () => {
    nock('http://electroco.internal:4001')
      .get('/v1/bills/EG-EL-1')
      .reply(200, {
        meterNumber: 'EG-EL-1',
        billReference: 'EL-V1-BILL',
        amount: '120.00',
        currency: 'EGP',
        dueDate: '2026-12-31',
      });

    const v1Config = loadBillerIntegrationConfig({
      BILLERS_ENABLED: 'ELECTROCO',
      ...billerEnv('ELECTROCO', 'http://electroco.internal:4001'),
      BILLER_ELECTROCO_API_VERSION: 'v1',
    });
    const [v1Adapter] = createBillerAdapters(v1Config);
    const v1Result = await v1Adapter.inquiry({
      billerCode: 'ELECTROCO',
      fields: { meterNumber: 'EG-EL-1' },
    });
    expect(v1Result.billReference).toBe('EL-V1-BILL');
    expect(v1Result.amountDue).toEqual(Money.fromString('120.00'));

    nock('http://electroco.internal:4001')
      .get('/v2/accounts/EG-EL-2/invoice')
      .reply(200, {
        meterAccount: 'EG-EL-2',
        invoiceId: 'EL-V2-INV',
        amountPiasters: 24500,
        currencyCode: 'EGP',
        dueDateUtc: '2026-12-31',
      });

    const v2Config = loadBillerIntegrationConfig({
      BILLERS_ENABLED: 'ELECTROCO',
      ...billerEnv('ELECTROCO', 'http://electroco.internal:4001'),
      BILLER_ELECTROCO_API_VERSION: 'v2',
      BILLER_ELECTROCO_SIGNING_KEY: SIGNING_KEY,
    });
    const [v2Adapter] = createBillerAdapters(v2Config);
    const v2Result = await v2Adapter.inquiry({
      billerCode: 'ELECTROCO',
      fields: { meterNumber: 'EG-EL-2' },
    });
    expect(v2Result.billReference).toBe('EL-V2-INV');
    expect(v2Result.amountDue).toEqual(Money.fromString('245.00'));
  });

  it('requires BILLER_ELECTROCO_SIGNING_KEY when BILLER_ELECTROCO_API_VERSION=v2', () => {
    expect(() =>
      loadBillerIntegrationConfig({
        BILLERS_ENABLED: 'ELECTROCO',
        ...billerEnv('ELECTROCO', 'http://electroco.internal:4001'),
        BILLER_ELECTROCO_API_VERSION: 'v2',
      }),
    ).toThrow(/BILLER_ELECTROCO_SIGNING_KEY/);
  });
});
