import nock from 'nock';
import { ErrorCode, Money } from '../../src/shared';
import { BillerError } from '../../src/modules/biller-integration/domain/biller-error';
import { BillerPayRequest } from '../../src/modules/biller-integration/domain/biller.model';
import { createBillerHttp } from '../../src/modules/biller-integration/infrastructure/http/biller-http';
import { TestBillerAdapter } from '../../src/modules/biller-integration/infrastructure/testbiller/test-biller.adapter';
import { captureAsync } from './capture-async';

const BASE = 'http://testbiller.test';
const TIMEOUT_MS = 150;
const FIELDS = { accountNumber: 'ACC-1', billReference: 'TB-BILL-1' };

function adapterFor(timeoutMs = TIMEOUT_MS): TestBillerAdapter {
  return new TestBillerAdapter(
    createBillerHttp({ baseUrl: BASE, timeoutMs, maxSockets: 4 }),
  );
}

function payRequest(overrides: Partial<BillerPayRequest> = {}): BillerPayRequest {
  return {
    billerCode: 'TESTBILLER',
    paymentReference: 'PAY-C6-1',
    idempotencyKey: 'key-c6-1',
    fields: FIELDS,
    amount: Money.fromString('125.50'),
    ...overrides,
  };
}

async function billerErrorCode(promise: () => Promise<unknown>): Promise<unknown> {
  const outcome = await captureAsync(promise);
  return outcome.kind === 'error' && outcome.error instanceof BillerError
    ? outcome.error.code
    : outcome;
}

describe('TestBillerAdapter wire format and failure modes', () => {
  beforeAll(() => nock.disableNetConnect());
  afterEach(() => nock.cleanAll());
  afterAll(() => nock.enableNetConnect());

  it('test_test_biller_inquiry_returns_canonical_money', async () => {
    nock(BASE)
      .get('/v1/bills/ACC-1')
      .reply(200, {
        billReference: 'TB-BILL-1',
        customerName: 'Nour Adel',
        amountDue: '125.50',
      });

    const result = await adapterFor().inquiry({
      billerCode: 'TESTBILLER',
      fields: { accountNumber: 'ACC-1' },
    });

    expect(result).toEqual({
      billerCode: 'TESTBILLER',
      billReference: 'TB-BILL-1',
      customerName: 'Nour Adel',
      amountDue: Money.fromString('125.50'),
    });
  });

  it('test_test_biller_unknown_account_is_bill_not_found', async () => {
    nock(BASE).get('/v1/bills/NOPE').reply(404);

    expect(
      await billerErrorCode(() =>
        adapterFor().inquiry({
          billerCode: 'TESTBILLER',
          fields: { accountNumber: 'NOPE' },
        }),
      ),
    ).toBe(ErrorCode.BILL_NOT_FOUND);
  });

  it('test_test_biller_inquiry_transport_failure_is_biller_unavailable', async () => {
    nock(BASE)
      .get('/v1/bills/ACC-1')
      .replyWithError({ code: 'ECONNREFUSED', message: 'down' });

    expect(
      await billerErrorCode(() =>
        adapterFor().inquiry({
          billerCode: 'TESTBILLER',
          fields: { accountNumber: 'ACC-1' },
        }),
      ),
    ).toBe(ErrorCode.BILLER_UNAVAILABLE);
  });

  it('test_test_biller_pay_sends_the_contract_request_and_confirms', async () => {
    const scope = nock(BASE, {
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

    const outcome = await adapterFor().pay(payRequest());

    expect(scope.isDone()).toBe(true);
    expect(outcome).toEqual({
      status: 'CONFIRMED',
      billerTransactionId: 'TB-TX-1',
    });
  });

  it.each([
    ['TB-INVALID-ACCOUNT', 'INVALID_ACCOUNT'],
    ['TB-OVERPAY', 'AMOUNT_MISMATCH'],
    ['TB-ALREADY-PAID', 'ALREADY_PAID'],
    ['TB-SOMETHING-NEW', 'OTHER'],
  ])(
    'test_test_biller_pay_refusal_%s_is_refused_with_reason_%s',
    async (errorCode, reason) => {
      nock(BASE).post('/v1/payments').reply(400, { errorCode });

      expect(await adapterFor().pay(payRequest())).toEqual({
        status: 'REFUSED',
        reason,
      });
    },
  );

  it.each([
    ['http 503', () => nock(BASE).post('/v1/payments').reply(503)],
    [
      'connection refused',
      () =>
        nock(BASE)
          .post('/v1/payments')
          .replyWithError({ code: 'ECONNREFUSED', message: 'down' }),
    ],
  ])(
    'test_test_biller_pay_%s_is_unavailable_because_nothing_was_accepted',
    async (_name, arrange) => {
      arrange();

      expect(await adapterFor().pay(payRequest())).toEqual({
        status: 'UNAVAILABLE',
      });
    },
  );

  it.each([
    [
      'timeout',
      () =>
        nock(BASE)
          .post('/v1/payments')
          .delay(TIMEOUT_MS * 4)
          .reply(200, { status: 'CONFIRMED', billerTransactionId: 'TB-TX-1' }),
    ],
    ['http 500', () => nock(BASE).post('/v1/payments').reply(500)],
    [
      'unreadable body',
      () => nock(BASE).post('/v1/payments').reply(200, { status: 'WAIT' }),
    ],
  ])('test_test_biller_pay_%s_is_unknown', async (_name, arrange) => {
    arrange();

    expect(await adapterFor().pay(payRequest())).toEqual({ status: 'UNKNOWN' });
  });

  it.each([
    [{ status: 'CONFIRMED', billerTransactionId: 'TB-TX-1' }, { status: 'CONFIRMED', billerTransactionId: 'TB-TX-1' }],
    [{ status: 'REFUSED', errorCode: 'TB-OVERPAY' }, { status: 'REFUSED', reason: 'AMOUNT_MISMATCH' }],
    [{ status: 'PENDING' }, { status: 'PENDING' }],
    [{ status: 'NOT_FOUND' }, { status: 'NOT_FOUND' }],
  ])(
    'test_test_biller_query_status_maps_%j',
    async (wire, expected) => {
      nock(BASE).get('/v1/payments/PAY-C6-1').reply(200, wire);

      expect(
        await adapterFor().queryStatus({
          billerCode: 'TESTBILLER',
          paymentReference: 'PAY-C6-1',
        }),
      ).toEqual(expected);
    },
  );

  it('test_test_biller_query_status_unknown_reference_is_not_found', async () => {
    nock(BASE).get('/v1/payments/PAY-NOPE').reply(404);

    expect(
      await adapterFor().queryStatus({
        billerCode: 'TESTBILLER',
        paymentReference: 'PAY-NOPE',
      }),
    ).toEqual({ status: 'NOT_FOUND' });
  });

  it('test_test_biller_health_maps_2xx_to_available_and_otherwise_false', async () => {
    nock(BASE).get('/health').reply(200, { status: 'UP' });
    nock(BASE).get('/health').reply(503);

    expect(await adapterFor().isAvailable()).toBe(true);
    expect(await adapterFor().isAvailable()).toBe(false);
  });

  it('test_test_biller_rejects_a_request_for_another_biller_before_sending', async () => {
    await expect(
      adapterFor().pay(payRequest({ billerCode: 'ELECTROCO' })),
    ).rejects.toThrow('TestBillerAdapter');
  });
});
