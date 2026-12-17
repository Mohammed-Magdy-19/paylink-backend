import nock from 'nock';
import { ElectroCoMockModule } from '../../src/mock-billers';
import { ElectroCoStore } from '../../src/mock-billers/electroco/electroco.store';
import { ErrorCode, Money } from '../../src/shared';
import { BillerError } from '../../src/modules/biller-integration/domain/biller-error';
import {
  BillerPayRequest,
  BillerPayStatus,
} from '../../src/modules/biller-integration/domain/biller.model';
import { ElectroCoAdapter } from '../../src/modules/biller-integration/infrastructure/electroco/electroco.adapter';
import { createBillerHttp } from '../../src/modules/biller-integration/infrastructure/http/biller-http';
import { describeBillerAdapterContract } from './biller-adapter.contract';
import { captureAsync } from './capture-async';
import { RunningMockBiller, startMockBiller } from './support/mock-biller-server';

const TIMEOUT_MS = 150;
// The adapters that talk to a real mock over real HTTP get a roomy timeout: on a slow
// or busy machine a 150 ms limit turns a healthy first call into UNKNOWN. The
// in-process nock tests keep the short one, so they stay fast.
const MOCK_TIMEOUT_MS = 1000;
const METER = 'EG-EL-904210';
const BILL_REFERENCE = 'EL-BILL-202611-8812';
const BASE = 'http://electroco.test';

function adapterFor(baseUrl: string, timeoutMs = TIMEOUT_MS): ElectroCoAdapter {
  return new ElectroCoAdapter(
    createBillerHttp({ baseUrl, timeoutMs, maxSockets: 4 }),
  );
}

function payRequest(overrides: Partial<BillerPayRequest> = {}): BillerPayRequest {
  return {
    billerCode: 'ELECTROCO',
    paymentReference: 'PAY-20261125-000101',
    idempotencyKey: '6b2f6c1a-9b41-4a7e-8c1e-22c9a1100001',
    fields: { meterNumber: METER, billReference: BILL_REFERENCE },
    amount: Money.fromString('350.00'),
    ...overrides,
  };
}

async function billerErrorCode(promise: () => Promise<unknown>): Promise<unknown> {
  const outcome = await captureAsync(promise);
  if (outcome.kind === 'error' && outcome.error instanceof BillerError) {
    return outcome.error.code;
  }
  return outcome;
}

describe('ElectroCoAdapter against the ElectroCo mock (real HTTP)', () => {
  let mock: RunningMockBiller;

  beforeAll(async () => {
    mock = await startMockBiller(ElectroCoMockModule);
  });

  afterAll(async () => {
    await mock.stop();
  });

  describeBillerAdapterContract(
    'ElectroCoAdapter',
    () => {
      mock.switches.reset();
      return {
        adapter: adapterFor(mock.baseUrl, MOCK_TIMEOUT_MS),
        supportsInquiry: true,
        knownBillFields: { meterNumber: METER, billReference: BILL_REFERENCE },
        unknownBillFields: { meterNumber: '000000' },
        arrangePayOutcome(status: BillerPayStatus) {
          if (status === 'REFUSED') {
            mock.switches.update({ mode: 'ERROR' });
          } else if (status === 'UNAVAILABLE') {
            mock.switches.update({ mode: 'DOWN' });
          } else if (status === 'UNKNOWN') {
            mock.switches.update({ delayMs: MOCK_TIMEOUT_MS * 3 });
          }
        },
        arrangeUnavailable() {
          mock.switches.update({ mode: 'DOWN' });
        },
        processedCount: (reference: string) =>
          mock.get(ElectroCoStore).find(reference) ? 1 : 0,
      };
    },
    { payOutcomes: ['CONFIRMED', 'REFUSED', 'UNAVAILABLE', 'UNKNOWN'] },
  );
});

describe('ElectroCoAdapter wire format and failure modes', () => {
  beforeAll(() => {
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
  });

  afterAll(() => {
    nock.enableNetConnect();
  });

  describe('inquiry', () => {
    it('test_electroco_inquiry_maps_the_bill_to_the_canonical_model', async () => {
      nock(BASE).get(`/v1/bills/${METER}`).reply(200, {
        meterNumber: METER,
        billReference: BILL_REFERENCE,
        amount: '350.00',
        currency: 'EGP',
        dueDate: '2026-11-30',
      });

      const result = await adapterFor(BASE).inquiry({
        billerCode: 'ELECTROCO',
        fields: { meterNumber: METER },
      });

      expect(result.billerCode).toBe('ELECTROCO');
      expect(result.billReference).toBe(BILL_REFERENCE);
      expect(result.customerName).toBeNull();
      expect(result.amountDue.equals(Money.fromString('350.00'))).toBe(true);
    });

    it('test_electroco_inquiry_escapes_the_meter_number_in_the_path', async () => {
      const scope = nock(BASE)
        .get('/v1/bills/A%2FB%20C')
        .reply(200, { billReference: 'X', amount: '1.00' });

      await adapterFor(BASE).inquiry({
        billerCode: 'ELECTROCO',
        fields: { meterNumber: 'A/B C' },
      });

      expect(scope.isDone()).toBe(true);
    });

    it('test_electroco_inquiry_not_found_is_bill_not_found', async () => {
      nock(BASE)
        .get(`/v1/bills/${METER}`)
        .reply(404, { errorCode: 'EL_BILL_NOT_FOUND', message: 'Meter has no open bill' });

      const code = await billerErrorCode(() =>
        adapterFor(BASE).inquiry({ billerCode: 'ELECTROCO', fields: { meterNumber: METER } }),
      );

      expect(code).toBe(ErrorCode.BILL_NOT_FOUND);
    });

    it.each([
      ['http 503', () => nock(BASE).get(`/v1/bills/${METER}`).reply(503)],
      ['http 500', () => nock(BASE).get(`/v1/bills/${METER}`).reply(500)],
      [
        'connection refused',
        () =>
          nock(BASE)
            .get(`/v1/bills/${METER}`)
            .replyWithError({ code: 'ECONNREFUSED', message: 'refused' }),
      ],
      [
        'timeout',
        () => nock(BASE).get(`/v1/bills/${METER}`).delay(TIMEOUT_MS * 4).reply(200, {}),
      ],
      [
        'an amount that is not money',
        () =>
          nock(BASE)
            .get(`/v1/bills/${METER}`)
            .reply(200, { billReference: 'X', amount: 'abc' }),
      ],
      [
        'a body without a bill reference',
        () => nock(BASE).get(`/v1/bills/${METER}`).reply(200, { amount: '1.00' }),
      ],
    ])('test_electroco_inquiry_failure_%s_is_biller_unavailable', async (_name, arrange) => {
      arrange();

      const code = await billerErrorCode(() =>
        adapterFor(BASE).inquiry({ billerCode: 'ELECTROCO', fields: { meterNumber: METER } }),
      );

      expect(code).toBe(ErrorCode.BILLER_UNAVAILABLE);
    });
  });

  describe('pay', () => {
    it('test_electroco_pay_sends_the_contract_request_and_idempotency_key', async () => {
      const scope = nock(BASE, {
        reqheaders: { 'idempotency-key': '6b2f6c1a-9b41-4a7e-8c1e-22c9a1100001' },
      })
        .post('/v1/payments', {
          paymentReference: 'PAY-20261125-000101',
          idempotencyKey: '6b2f6c1a-9b41-4a7e-8c1e-22c9a1100001',
          meterNumber: METER,
          billReference: BILL_REFERENCE,
          amount: '350.00',
          currency: 'EGP',
        })
        .reply(200, {
          paymentReference: 'PAY-20261125-000101',
          billerTxId: 'EL-TX-774920',
          status: 'CONFIRMED',
          amount: '350.00',
          currency: 'EGP',
        });

      const outcome = await adapterFor(BASE).pay(payRequest());

      expect(scope.isDone()).toBe(true);
      expect(outcome).toEqual({ status: 'CONFIRMED', billerTransactionId: 'EL-TX-774920' });
    });

    it.each([
      [422, 'EL_AMOUNT_MISMATCH', 'AMOUNT_MISMATCH'],
      [422, 'EL_ALREADY_PAID', 'ALREADY_PAID'],
      [400, 'EL_INVALID_METER', 'INVALID_ACCOUNT'],
      [422, 'EL_SOME_NEW_CODE', 'OTHER'],
    ])(
      'test_electroco_pay_http_%s_%s_is_refused_with_reason_%s',
      async (status, errorCode, reason) => {
        nock(BASE).post('/v1/payments').reply(status, { errorCode, message: 'refused' });

        const outcome = await adapterFor(BASE).pay(payRequest());

        expect(outcome).toEqual({ status: 'REFUSED', reason });
      },
    );

    it('test_electroco_pay_a_4xx_without_a_readable_body_is_refused_other', async () => {
      nock(BASE).post('/v1/payments').reply(400, 'not json');

      expect(await adapterFor(BASE).pay(payRequest())).toEqual({
        status: 'REFUSED',
        reason: 'OTHER',
      });
    });

    it.each([
      ['http 503', () => nock(BASE).post('/v1/payments').reply(503)],
      [
        'connection refused',
        () =>
          nock(BASE)
            .post('/v1/payments')
            .replyWithError({ code: 'ECONNREFUSED', message: 'refused' }),
      ],
    ])('test_electroco_pay_%s_is_unavailable_because_nothing_was_accepted', async (_n, arrange) => {
      arrange();

      expect(await adapterFor(BASE).pay(payRequest())).toEqual({ status: 'UNAVAILABLE' });
    });

    it.each([
      [
        'a timeout',
        () => nock(BASE).post('/v1/payments').delay(TIMEOUT_MS * 4).reply(200, {}),
      ],
      [
        'a connection reset',
        () =>
          nock(BASE)
            .post('/v1/payments')
            .replyWithError({ code: 'ECONNRESET', message: 'reset' }),
      ],
      ['http 500', () => nock(BASE).post('/v1/payments').reply(500, 'oops')],
      ['http 502', () => nock(BASE).post('/v1/payments').reply(502)],
      ['an unreadable 200 body', () => nock(BASE).post('/v1/payments').reply(200, 'garbage')],
      [
        'a 200 with an unknown status',
        () =>
          nock(BASE)
            .post('/v1/payments')
            .reply(200, { status: 'PENDING', billerTxId: 'EL-TX-1' }),
      ],
      [
        'a confirmed reply without a biller transaction id',
        () => nock(BASE).post('/v1/payments').reply(200, { status: 'CONFIRMED' }),
      ],
    ])('test_electroco_pay_%s_is_unknown_because_it_may_have_been_processed', async (_n, arrange) => {
      arrange();

      expect(await adapterFor(BASE).pay(payRequest())).toEqual({ status: 'UNKNOWN' });
    });

    it('test_payment_submit_not_retried_without_biller_reference', async () => {
      let calls = 0;
      nock(BASE)
        .post('/v1/payments')
        .times(5)
        .reply(() => {
          calls += 1;
          return [500, 'oops'];
        });

      await adapterFor(BASE).pay(payRequest());

      expect(calls).toBe(1);
    });

    it('test_electroco_pay_without_bill_reference_is_a_programming_error_and_sends_nothing', async () => {
      let calls = 0;
      nock(BASE)
        .post('/v1/payments')
        .reply(() => {
          calls += 1;
          return [200, {}];
        });

      const outcome = await captureAsync(() =>
        adapterFor(BASE).pay(payRequest({ fields: { meterNumber: METER } })),
      );

      expect(outcome.kind).toBe('error');
      if (outcome.kind === 'error') {
        expect(outcome.error).not.toBeInstanceOf(BillerError);
        expect((outcome.error as Error).message).toContain('billReference');
      }
      expect(calls).toBe(0);
    });
  });

  describe('queryStatus', () => {
    const request = { billerCode: 'ELECTROCO', paymentReference: 'PAY-1' };

    it('test_electroco_query_status_confirmed_carries_the_biller_transaction_id', async () => {
      nock(BASE)
        .get('/v1/payments/PAY-1')
        .reply(200, { status: 'CONFIRMED', billerTxId: 'EL-TX-9', paymentReference: 'PAY-1' });

      expect(await adapterFor(BASE).queryStatus(request)).toEqual({
        status: 'CONFIRMED',
        billerTransactionId: 'EL-TX-9',
      });
    });

    it('test_electroco_query_status_refused_carries_the_canonical_reason', async () => {
      nock(BASE)
        .get('/v1/payments/PAY-1')
        .reply(200, { status: 'REFUSED', errorCode: 'EL_ALREADY_PAID' });

      expect(await adapterFor(BASE).queryStatus(request)).toEqual({
        status: 'REFUSED',
        reason: 'ALREADY_PAID',
      });
    });

    it('test_electroco_query_status_404_is_not_found', async () => {
      nock(BASE)
        .get('/v1/payments/PAY-1')
        .reply(404, { errorCode: 'EL_PAYMENT_NOT_FOUND', status: 'NOT_FOUND' });

      expect(await adapterFor(BASE).queryStatus(request)).toEqual({ status: 'NOT_FOUND' });
    });

    it.each([
      ['http 503', () => nock(BASE).get('/v1/payments/PAY-1').reply(503)],
      ['http 500', () => nock(BASE).get('/v1/payments/PAY-1').reply(500)],
      [
        'a timeout',
        () => nock(BASE).get('/v1/payments/PAY-1').delay(TIMEOUT_MS * 4).reply(200, {}),
      ],
      ['an unreadable body', () => nock(BASE).get('/v1/payments/PAY-1').reply(200, 'garbage')],
    ])('test_electroco_query_status_%s_is_biller_unavailable', async (_n, arrange) => {
      arrange();

      expect(await billerErrorCode(() => adapterFor(BASE).queryStatus(request))).toBe(
        ErrorCode.BILLER_UNAVAILABLE,
      );
    });
  });

  describe('isAvailable', () => {
    it('test_electroco_is_available_when_health_answers_200', async () => {
      nock(BASE).get('/health').reply(200, { status: 'ok' });

      expect(await adapterFor(BASE).isAvailable()).toBe(true);
    });

    it.each([
      ['http 503', () => nock(BASE).get('/health').reply(503, { status: 'down' })],
      [
        'connection refused',
        () =>
          nock(BASE)
            .get('/health')
            .replyWithError({ code: 'ECONNREFUSED', message: 'refused' }),
      ],
      ['a timeout', () => nock(BASE).get('/health').delay(TIMEOUT_MS * 4).reply(200, {})],
    ])('test_electroco_is_not_available_on_%s_and_never_throws', async (_n, arrange) => {
      arrange();

      expect(await adapterFor(BASE).isAvailable()).toBe(false);
    });
  });

  describe('programming errors', () => {
    it('test_electroco_rejects_a_request_addressed_to_another_biller', async () => {
      const adapter = adapterFor(BASE);
      const other = 'AQUACO';

      const calls: Array<() => Promise<unknown>> = [
        () => adapter.inquiry({ billerCode: other, fields: { meterNumber: METER } }),
        () => adapter.pay(payRequest({ billerCode: other })),
        () => adapter.queryStatus({ billerCode: other, paymentReference: 'PAY-1' }),
      ];

      for (const call of calls) {
        const outcome = await captureAsync(call);
        expect(outcome.kind).toBe('error');
        if (outcome.kind === 'error') {
          expect(outcome.error).not.toBeInstanceOf(BillerError);
          expect((outcome.error as Error).message).toContain(other);
        }
      }
    });
  });
});
