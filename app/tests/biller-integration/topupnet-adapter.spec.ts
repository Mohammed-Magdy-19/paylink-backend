import nock from 'nock';
import { TopUpNetMockModule } from '../../src/mock-billers';
import { TopUpNetStore } from '../../src/mock-billers/topupnet/topupnet.store';
import { ErrorCode, Money } from '../../src/shared';
import { BillerError } from '../../src/modules/biller-integration/domain/biller-error';
import {
  BillerPayRequest,
  BillerPayStatus,
} from '../../src/modules/biller-integration/domain/biller.model';
import { createBillerHttp } from '../../src/modules/biller-integration/infrastructure/http/biller-http';
import { TopUpNetAdapter } from '../../src/modules/biller-integration/infrastructure/topupnet/topupnet.adapter';
import { describeBillerAdapterContract } from './biller-adapter.contract';
import { captureAsync } from './capture-async';
import { RunningMockBiller, startMockBiller } from './support/mock-biller-server';

const TIMEOUT_MS = 150;
// The adapters that talk to a real mock over real HTTP get a roomy timeout: on a slow
// or busy machine a 150 ms limit turns a healthy first call into UNKNOWN. The
// in-process nock tests keep the short one, so they stay fast.
const MOCK_TIMEOUT_MS = 1000;
const PHONE = '01012345678';
const CALLBACK_URL = 'https://paylink.internal/callbacks/billers/topupnet';
const BASE = 'http://topupnet.test';

function adapterFor(baseUrl: string, timeoutMs = TIMEOUT_MS): TopUpNetAdapter {
  return new TopUpNetAdapter(
    createBillerHttp({ baseUrl, timeoutMs, maxSockets: 4 }),
    { callbackUrl: CALLBACK_URL },
  );
}

function payRequest(overrides: Partial<BillerPayRequest> = {}): BillerPayRequest {
  return {
    billerCode: 'TOPUPNET',
    paymentReference: 'PAY-20261125-000309',
    idempotencyKey: '4c10a8d2-33f1-4a09-88b2-000000000309',
    fields: { phoneNumber: PHONE },
    amount: Money.fromString('120.00'),
    ...overrides,
  };
}

async function billerErrorCode(promise: () => Promise<unknown>): Promise<unknown> {
  const outcome = await captureAsync(promise);
  return outcome.kind === 'error' && outcome.error instanceof BillerError
    ? outcome.error.code
    : outcome;
}

describe('TopUpNetAdapter against the TopUpNet mock (real HTTP)', () => {
  let mock: RunningMockBiller;

  beforeAll(async () => {
    mock = await startMockBiller(TopUpNetMockModule);
  });

  afterAll(async () => {
    await mock.stop();
  });

  describeBillerAdapterContract(
    'TopUpNetAdapter',
    () => {
      mock.switches.reset();
      // The callback is C5's job; without a receiver the mock must not send one.
      mock.switches.update({ autoCallback: false });
      return {
        adapter: adapterFor(mock.baseUrl, MOCK_TIMEOUT_MS),
        supportsInquiry: false,
        knownBillFields: { phoneNumber: PHONE },
        unknownBillFields: { phoneNumber: PHONE },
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
          mock.get(TopUpNetStore).find(reference) ? 1 : 0,
      };
    },
    { payOutcomes: ['ACCEPTED', 'REFUSED', 'UNAVAILABLE', 'UNKNOWN'] },
  );

  it('test_topupnet_query_status_after_accepted_is_pending_then_confirmed_when_it_succeeds', async () => {
    mock.switches.reset();
    mock.switches.update({ autoCallback: false });
    const adapter = adapterFor(mock.baseUrl, MOCK_TIMEOUT_MS);
    await adapter.pay(payRequest({ paymentReference: 'PAY-ASYNC-1' }));

    const pending = await adapter.queryStatus({
      billerCode: 'TOPUPNET',
      paymentReference: 'PAY-ASYNC-1',
    });
    mock.get(TopUpNetStore).finish('PAY-ASYNC-1', 'success', null);
    const done = await adapter.queryStatus({
      billerCode: 'TOPUPNET',
      paymentReference: 'PAY-ASYNC-1',
    });

    expect(pending).toEqual({ status: 'PENDING' });
    expect(done.status).toBe('CONFIRMED');
  });
});

describe('TopUpNetAdapter wire format and failure modes', () => {
  beforeAll(() => {
    nock.disableNetConnect();
  });

  afterEach(() => {
    nock.cleanAll();
  });

  afterAll(() => {
    nock.enableNetConnect();
  });

  it('test_topupnet_inquiry_is_no_live_inquiry_and_sends_nothing', async () => {
    let calls = 0;
    nock(BASE)
      .persist()
      .get(/.*/)
      .reply(() => {
        calls += 1;
        return [200, {}];
      });

    const code = await billerErrorCode(() =>
      adapterFor(BASE).inquiry({ billerCode: 'TOPUPNET', fields: { phoneNumber: PHONE } }),
    );

    expect(code).toBe(ErrorCode.NO_LIVE_INQUIRY);
    expect(calls).toBe(0);
  });

  describe('pay', () => {
    it('test_topupnet_pay_sends_the_contract_request_and_is_accepted', async () => {
      const scope = nock(BASE, {
        reqheaders: { 'idempotency-key': '4c10a8d2-33f1-4a09-88b2-000000000309' },
      })
        .post('/v1/topups', {
          paymentReference: 'PAY-20261125-000309',
          idempotencyKey: '4c10a8d2-33f1-4a09-88b2-000000000309',
          phoneNumber: PHONE,
          amount: '120.00',
          currency: 'EGP',
          callbackUrl: CALLBACK_URL,
        })
        .reply(202, {
          paymentReference: 'PAY-20261125-000309',
          billerTxId: 'TN-REQ-88412',
          status: 'accepted',
        });

      const outcome = await adapterFor(BASE).pay(payRequest());

      expect(scope.isDone()).toBe(true);
      expect(outcome).toEqual({ status: 'ACCEPTED', billerTransactionId: 'TN-REQ-88412' });
    });

    it.each([
      ['TN_INVALID_MSISDN', 'INVALID_ACCOUNT'],
      ['TN_SOME_NEW_CODE', 'OTHER'],
    ])('test_topupnet_pay_refusal_%s_is_refused_with_reason_%s', async (errorCode, reason) => {
      nock(BASE).post('/v1/topups').reply(400, { errorCode, message: 'refused' });

      expect(await adapterFor(BASE).pay(payRequest())).toEqual({ status: 'REFUSED', reason });
    });

    it.each([
      ['http 503', () => nock(BASE).post('/v1/topups').reply(503)],
      [
        'connection refused',
        () =>
          nock(BASE).post('/v1/topups').replyWithError({ code: 'ECONNREFUSED', message: 'x' }),
      ],
    ])('test_topupnet_pay_%s_is_unavailable_because_nothing_was_accepted', async (_n, arrange) => {
      arrange();

      expect(await adapterFor(BASE).pay(payRequest())).toEqual({ status: 'UNAVAILABLE' });
    });

    it.each([
      ['no accepted reply within the timeout', () => nock(BASE).post('/v1/topups').delay(TIMEOUT_MS * 4).reply(202, {})],
      [
        'a connection reset',
        () => nock(BASE).post('/v1/topups').replyWithError({ code: 'ECONNRESET', message: 'x' }),
      ],
      ['http 500', () => nock(BASE).post('/v1/topups').reply(500)],
      ['an unreadable 202 body', () => nock(BASE).post('/v1/topups').reply(202, 'garbage')],
      [
        'a 202 without a biller transaction id',
        () => nock(BASE).post('/v1/topups').reply(202, { status: 'accepted' }),
      ],
      [
        'a 202 with an unexpected status',
        () => nock(BASE).post('/v1/topups').reply(202, { status: 'weird', billerTxId: 'TN-1' }),
      ],
    ])('test_topupnet_pay_%s_is_unknown', async (_n, arrange) => {
      arrange();

      expect(await adapterFor(BASE).pay(payRequest())).toEqual({ status: 'UNKNOWN' });
    });

    it('test_topupnet_payment_submit_is_never_retried', async () => {
      let calls = 0;
      nock(BASE)
        .post('/v1/topups')
        .times(5)
        .reply(() => {
          calls += 1;
          return [500, ''];
        });

      await adapterFor(BASE).pay(payRequest());

      expect(calls).toBe(1);
    });

    it('test_topupnet_pay_without_a_phone_number_is_a_programming_error', async () => {
      const outcome = await captureAsync(() => adapterFor(BASE).pay(payRequest({ fields: {} })));

      expect(outcome.kind).toBe('error');
      if (outcome.kind === 'error') {
        expect(outcome.error).not.toBeInstanceOf(BillerError);
        expect((outcome.error as Error).message).toContain('phoneNumber');
      }
    });
  });

  describe('queryStatus', () => {
    const request = { billerCode: 'TOPUPNET', paymentReference: 'PAY-1' };

    it.each([
      [{ status: 'accepted', billerTxId: 'TN-1' }, { status: 'PENDING' }],
      [
        { status: 'success', billerTxId: 'TN-1' },
        { status: 'CONFIRMED', billerTransactionId: 'TN-1' },
      ],
      [
        { status: 'failed', billerTxId: 'TN-1', reasonCode: 'TN_INVALID_MSISDN' },
        { status: 'REFUSED', reason: 'INVALID_ACCOUNT' },
      ],
      [
        { status: 'failed', billerTxId: null, reasonCode: 'TN_X' },
        { status: 'REFUSED', reason: 'OTHER' },
      ],
    ])('test_topupnet_query_status_%j_maps_to_%j', async (body, expected) => {
      nock(BASE).get('/v1/topups/PAY-1').reply(200, body);

      expect(await adapterFor(BASE).queryStatus(request)).toEqual(expected);
    });

    it('test_topupnet_query_status_404_is_not_found', async () => {
      nock(BASE).get('/v1/topups/PAY-1').reply(404, { errorCode: 'TN_PAYMENT_NOT_FOUND' });

      expect(await adapterFor(BASE).queryStatus(request)).toEqual({ status: 'NOT_FOUND' });
    });

    it.each([
      ['http 503', () => nock(BASE).get('/v1/topups/PAY-1').reply(503)],
      ['a timeout', () => nock(BASE).get('/v1/topups/PAY-1').delay(TIMEOUT_MS * 4).reply(200, {})],
      ['an unreadable body', () => nock(BASE).get('/v1/topups/PAY-1').reply(200, 'garbage')],
      ['an unknown status', () => nock(BASE).get('/v1/topups/PAY-1').reply(200, { status: 'weird' })],
    ])('test_topupnet_query_status_%s_is_biller_unavailable', async (_n, arrange) => {
      arrange();

      expect(await billerErrorCode(() => adapterFor(BASE).queryStatus(request))).toBe(
        ErrorCode.BILLER_UNAVAILABLE,
      );
    });
  });

  describe('isAvailable and programming errors', () => {
    it('test_topupnet_is_available_when_health_answers_200_and_not_otherwise', async () => {
      nock(BASE).get('/health').reply(200, { status: 'ok' });
      expect(await adapterFor(BASE).isAvailable()).toBe(true);

      nock(BASE).get('/health').reply(503, { status: 'down' });
      expect(await adapterFor(BASE).isAvailable()).toBe(false);

      nock(BASE).get('/health').replyWithError({ code: 'ECONNREFUSED', message: 'x' });
      expect(await adapterFor(BASE).isAvailable()).toBe(false);
    });

    it('test_topupnet_rejects_a_request_addressed_to_another_biller', async () => {
      const adapter = adapterFor(BASE);
      const calls: Array<() => Promise<unknown>> = [
        () => adapter.inquiry({ billerCode: 'ELECTROCO', fields: { phoneNumber: PHONE } }),
        () => adapter.pay(payRequest({ billerCode: 'ELECTROCO' })),
        () => adapter.queryStatus({ billerCode: 'ELECTROCO', paymentReference: 'PAY-1' }),
      ];

      for (const call of calls) {
        const outcome = await captureAsync(call);
        expect(outcome.kind).toBe('error');
        if (outcome.kind === 'error') {
          expect(outcome.error).not.toBeInstanceOf(BillerError);
          expect((outcome.error as Error).message).toContain('ELECTROCO');
        }
      }
    });
  });
});
