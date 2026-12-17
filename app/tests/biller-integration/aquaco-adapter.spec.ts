import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import nock from 'nock';
import { AquaCoMockModule } from '../../src/mock-billers';
import { AquaCoStore } from '../../src/mock-billers/aquaco/aquaco.store';
import { ErrorCode, Money } from '../../src/shared';
import { BillerError } from '../../src/modules/biller-integration/domain/biller-error';
import {
  BillerPayRequest,
  BillerPayStatus,
} from '../../src/modules/biller-integration/domain/biller.model';
import { AquaCoAdapter } from '../../src/modules/biller-integration/infrastructure/aquaco/aquaco.adapter';
import { createBillerHttp } from '../../src/modules/biller-integration/infrastructure/http/biller-http';
import { describeBillerAdapterContract } from './biller-adapter.contract';
import { captureAsync } from './capture-async';
import { RunningMockBiller, startMockBiller } from './support/mock-biller-server';

const TIMEOUT_MS = 150;
// The adapters that talk to a real mock over real HTTP get a roomy timeout: on a slow
// or busy machine a 150 ms limit turns a healthy first call into UNKNOWN. The
// in-process nock tests keep the short one, so they stay fast.
const MOCK_TIMEOUT_MS = 1000;
const SUBSCRIBER = 'WTR-440192';
const INVOICE = 'AQ-INV-99210';
const BASE = 'http://aquaco.test';
const KEY = '9e4b1a00-7d12-4c22-91a3-000000000205';

const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false });
const builder = new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: '@_' });

function envelope(body: Record<string, unknown>): string {
  return builder.build({
    'soapenv:Envelope': {
      '@_xmlns:soapenv': 'http://schemas.xmlsoap.org/soap/envelope/',
      '@_xmlns:aq': 'http://aquaco.mock/water',
      'soapenv:Body': body,
    },
  });
}

function reply(operation: string, fields: Record<string, string>): string {
  const prefixed = Object.fromEntries(Object.entries(fields).map(([k, v]) => [`aq:${k}`, v]));
  return envelope({ [`aq:${operation}Response`]: prefixed });
}

function fault(errorCode: string, detail = 'detail'): string {
  return envelope({
    'soapenv:Fault': {
      faultcode: 'soapenv:Server',
      faultstring: detail,
      detail: { 'aq:ErrorCode': errorCode, 'aq:ErrorDetail': detail },
    },
  });
}

// What a request put on the wire says: the operation, its fields and the header.
function requestFields(body: string): { operation: string; fields: Record<string, string> } {
  const document = parser.parse(body, true) as {
    Envelope: { Body: Record<string, Record<string, string>> };
  };
  const [name, fields] = Object.entries(document.Envelope.Body)[0];
  return { operation: name.replace(/Request$/, ''), fields };
}

function adapterFor(baseUrl: string, timeoutMs = TIMEOUT_MS): AquaCoAdapter {
  return new AquaCoAdapter(createBillerHttp({ baseUrl, timeoutMs, maxSockets: 4 }));
}

function payRequest(overrides: Partial<BillerPayRequest> = {}): BillerPayRequest {
  return {
    billerCode: 'AQUACO',
    paymentReference: 'PAY-20261125-000205',
    idempotencyKey: KEY,
    fields: { subscriberNo: SUBSCRIBER, billReference: INVOICE },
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

describe('AquaCoAdapter against the AquaCo mock (real HTTP)', () => {
  let mock: RunningMockBiller;

  beforeAll(async () => {
    mock = await startMockBiller(AquaCoMockModule);
  });

  afterAll(async () => {
    await mock.stop();
  });

  describeBillerAdapterContract(
    'AquaCoAdapter',
    () => {
      mock.switches.reset();
      return {
        adapter: adapterFor(mock.baseUrl, MOCK_TIMEOUT_MS),
        supportsInquiry: true,
        knownBillFields: { subscriberNo: SUBSCRIBER, billReference: INVOICE },
        unknownBillFields: { subscriberNo: '000000' },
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
        processedCount: (reference: string) => (mock.get(AquaCoStore).find(reference) ? 1 : 0),
      };
    },
    { payOutcomes: ['CONFIRMED', 'REFUSED', 'UNAVAILABLE', 'UNKNOWN'] },
  );

  it('test_aquaco_overpayment_is_refused_with_amount_mismatch', async () => {
    mock.switches.reset();

    const outcome = await adapterFor(mock.baseUrl, MOCK_TIMEOUT_MS).pay(
      payRequest({ paymentReference: 'PAY-OVER', amount: Money.fromString('120.50') }),
    );

    expect(outcome).toEqual({ status: 'REFUSED', reason: 'AMOUNT_MISMATCH' });
  });

  it('test_aquaco_status_of_a_refused_payment_carries_the_canonical_reason', async () => {
    mock.switches.reset();
    mock.switches.update({ mode: 'ERROR', errorCode: 'AQ-ALREADY-PAID' });
    const adapter = adapterFor(mock.baseUrl, MOCK_TIMEOUT_MS);
    await adapter.pay(payRequest({ paymentReference: 'PAY-REFUSED-STATUS' }));

    const status = await adapter.queryStatus({
      billerCode: 'AQUACO',
      paymentReference: 'PAY-REFUSED-STATUS',
    });

    expect(status).toEqual({ status: 'REFUSED', reason: 'ALREADY_PAID' });
  });
});

describe('AquaCoAdapter wire format and failure modes', () => {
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
    it('test_aquaco_inquiry_sends_a_soap_request_and_maps_the_bill', async () => {
      let body = '';
      const scope = nock(BASE, { reqheaders: { soapaction: '"GetWaterBill"' } })
        .post('/soap/water', (raw: string) => {
          body = raw;
          return true;
        })
        .matchHeader('content-type', /^text\/xml/)
        .reply(
          200,
          reply('GetWaterBill', {
            SubscriberNo: SUBSCRIBER,
            InvoiceCode: INVOICE,
            DueAmount: '120.00',
            CurrencyCode: 'EGP',
            DueDate: '2026-11-30',
          }),
        );

      const result = await adapterFor(BASE).inquiry({
        billerCode: 'AQUACO',
        fields: { subscriberNo: SUBSCRIBER },
      });

      expect(scope.isDone()).toBe(true);
      expect(requestFields(body)).toEqual({
        operation: 'GetWaterBill',
        fields: { SubscriberNo: SUBSCRIBER },
      });
      expect(result.billReference).toBe(INVOICE);
      expect(result.customerName).toBeNull();
      expect(result.amountDue.equals(Money.fromString('120.00'))).toBe(true);
    });

    it('test_aquaco_request_escapes_xml_special_characters_in_customer_input', async () => {
      let body = '';
      nock(BASE)
        .post('/soap/water', (raw: string) => {
          body = raw;
          return true;
        })
        .reply(500, fault('AQ-404'));
      const hostile = 'A&B<C>"D\'</aq:SubscriberNo><aq:Evil>x</aq:Evil>';

      await captureAsync(() =>
        adapterFor(BASE).inquiry({ billerCode: 'AQUACO', fields: { subscriberNo: hostile } }),
      );

      expect(body).not.toContain('<aq:Evil>');
      expect(requestFields(body).fields).toEqual({ SubscriberNo: hostile });
    });

    it('test_aquaco_inquiry_fault_aq_404_is_bill_not_found', async () => {
      nock(BASE).post('/soap/water').reply(500, fault('AQ-404', 'Subscriber or invoice not found'));

      expect(
        await billerErrorCode(() =>
          adapterFor(BASE).inquiry({ billerCode: 'AQUACO', fields: { subscriberNo: '000000' } }),
        ),
      ).toBe(ErrorCode.BILL_NOT_FOUND);
    });

    it.each([
      ['http 503', () => nock(BASE).post('/soap/water').reply(503)],
      ['an unreadable 500', () => nock(BASE).post('/soap/water').reply(500, 'oops')],
      ['another fault code', () => nock(BASE).post('/soap/water').reply(500, fault('AQ-INTERNAL'))],
      [
        'connection refused',
        () => nock(BASE).post('/soap/water').replyWithError({ code: 'ECONNREFUSED', message: 'x' }),
      ],
      ['a timeout', () => nock(BASE).post('/soap/water').delay(TIMEOUT_MS * 4).reply(200, '')],
      [
        'an amount that is not money',
        () =>
          nock(BASE)
            .post('/soap/water')
            .reply(200, reply('GetWaterBill', { InvoiceCode: INVOICE, DueAmount: 'abc' })),
      ],
      [
        'a reply that declares an entity',
        () =>
          nock(BASE)
            .post('/soap/water')
            .reply(
              200,
              `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>${reply('GetWaterBill', { InvoiceCode: '&e;', DueAmount: '1.00' })}`,
            ),
      ],
    ])('test_aquaco_inquiry_failure_%s_is_biller_unavailable', async (_n, arrange) => {
      arrange();

      expect(
        await billerErrorCode(() =>
          adapterFor(BASE).inquiry({ billerCode: 'AQUACO', fields: { subscriberNo: SUBSCRIBER } }),
        ),
      ).toBe(ErrorCode.BILLER_UNAVAILABLE);
    });
  });

  describe('pay', () => {
    it('test_aquaco_pay_sends_the_contract_request_and_is_confirmed_when_settled', async () => {
      let body = '';
      const scope = nock(BASE, { reqheaders: { soapaction: '"PayWaterBill"' } })
        .post('/soap/water', (raw: string) => {
          body = raw;
          return true;
        })
        .reply(
          200,
          reply('PayWaterBill', { ResultCode: 'AQ-000', Status: 'SETTLED', AquaTxId: 'AQ-TX-55109' }),
        );

      const outcome = await adapterFor(BASE).pay(payRequest());

      expect(scope.isDone()).toBe(true);
      expect(requestFields(body)).toEqual({
        operation: 'PayWaterBill',
        fields: {
          PayLinkTxRef: 'PAY-20261125-000205',
          IdempotencyToken: KEY,
          SubscriberNo: SUBSCRIBER,
          InvoiceCode: INVOICE,
          PaidAmount: '120.00',
          CurrencyCode: 'EGP',
        },
      });
      expect(outcome).toEqual({ status: 'CONFIRMED', billerTransactionId: 'AQ-TX-55109' });
    });

    it.each([
      ['AQ-OVERPAY', 'AMOUNT_MISMATCH'],
      ['AQ-INVALID-SUB', 'INVALID_ACCOUNT'],
      ['AQ-ALREADY-PAID', 'ALREADY_PAID'],
      ['AQ-REFUSED', 'OTHER'],
      ['AQ-SOMETHING-NEW', 'OTHER'],
    ])('test_aquaco_pay_fault_%s_is_refused_with_reason_%s', async (code, reason) => {
      nock(BASE).post('/soap/water').reply(500, fault(code));

      expect(await adapterFor(BASE).pay(payRequest())).toEqual({ status: 'REFUSED', reason });
    });

    it('test_aquaco_pay_a_400_bad_request_fault_is_refused_other', async () => {
      nock(BASE).post('/soap/water').reply(400, fault('AQ-BAD-REQUEST'));

      expect(await adapterFor(BASE).pay(payRequest())).toEqual({
        status: 'REFUSED',
        reason: 'OTHER',
      });
    });

    it.each([
      ['http 503', () => nock(BASE).post('/soap/water').reply(503)],
      [
        'connection refused',
        () => nock(BASE).post('/soap/water').replyWithError({ code: 'ECONNREFUSED', message: 'x' }),
      ],
    ])('test_aquaco_pay_%s_is_unavailable_because_nothing_was_accepted', async (_n, arrange) => {
      arrange();

      expect(await adapterFor(BASE).pay(payRequest())).toEqual({ status: 'UNAVAILABLE' });
    });

    it.each([
      ['a timeout', () => nock(BASE).post('/soap/water').delay(TIMEOUT_MS * 4).reply(200, '')],
      [
        'a connection reset',
        () => nock(BASE).post('/soap/water').replyWithError({ code: 'ECONNRESET', message: 'x' }),
      ],
      ['an unreadable 500', () => nock(BASE).post('/soap/water').reply(500, 'oops')],
      [
        'a 500 fault without an error code',
        () =>
          nock(BASE)
            .post('/soap/water')
            .reply(500, envelope({ 'soapenv:Fault': { faultcode: 'soapenv:Server' } })),
      ],
      ['http 502', () => nock(BASE).post('/soap/water').reply(502)],
      ['an unreadable 200 body', () => nock(BASE).post('/soap/water').reply(200, 'garbage')],
      [
        'a 200 with another status',
        () =>
          nock(BASE)
            .post('/soap/water')
            .reply(200, reply('PayWaterBill', { Status: 'PENDING', AquaTxId: 'AQ-1' })),
      ],
      [
        'a settled reply without a transaction id',
        () =>
          nock(BASE).post('/soap/water').reply(200, reply('PayWaterBill', { Status: 'SETTLED' })),
      ],
      [
        'a reply that declares an entity',
        () =>
          nock(BASE)
            .post('/soap/water')
            .reply(
              200,
              `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e "x">]>${reply('PayWaterBill', { Status: 'SETTLED', AquaTxId: '&e;' })}`,
            ),
      ],
    ])('test_aquaco_pay_%s_is_unknown_because_it_may_have_been_processed', async (_n, arrange) => {
      arrange();

      expect(await adapterFor(BASE).pay(payRequest())).toEqual({ status: 'UNKNOWN' });
    });

    it('test_aquaco_payment_submit_is_never_retried', async () => {
      let calls = 0;
      nock(BASE)
        .post('/soap/water')
        .times(5)
        .reply(() => {
          calls += 1;
          return [500, 'oops'];
        });

      await adapterFor(BASE).pay(payRequest());

      expect(calls).toBe(1);
    });

    it.each([
      ['subscriberNo', { billReference: INVOICE }],
      ['billReference', { subscriberNo: SUBSCRIBER }],
    ])('test_aquaco_pay_without_%s_is_a_programming_error_and_sends_nothing', async (key, fields) => {
      let calls = 0;
      nock(BASE)
        .post('/soap/water')
        .reply(() => {
          calls += 1;
          return [200, ''];
        });

      const outcome = await captureAsync(() => adapterFor(BASE).pay(payRequest({ fields })));

      expect(outcome.kind).toBe('error');
      if (outcome.kind === 'error') {
        expect(outcome.error).not.toBeInstanceOf(BillerError);
        expect((outcome.error as Error).message).toContain(key);
      }
      expect(calls).toBe(0);
    });
  });

  describe('queryStatus', () => {
    const request = { billerCode: 'AQUACO', paymentReference: 'PAY-1' };

    it('test_aquaco_query_status_sends_the_reference_and_maps_settled_to_confirmed', async () => {
      let body = '';
      nock(BASE, { reqheaders: { soapaction: '"QueryWaterPayment"' } })
        .post('/soap/water', (raw: string) => {
          body = raw;
          return true;
        })
        .reply(
          200,
          reply('QueryWaterPayment', { PayLinkTxRef: 'PAY-1', Status: 'SETTLED', AquaTxId: 'AQ-TX-9' }),
        );

      const status = await adapterFor(BASE).queryStatus(request);

      expect(requestFields(body)).toEqual({
        operation: 'QueryWaterPayment',
        fields: { PayLinkTxRef: 'PAY-1' },
      });
      expect(status).toEqual({ status: 'CONFIRMED', billerTransactionId: 'AQ-TX-9' });
    });

    it.each([
      [
        { Status: 'REFUSED', ErrorCode: 'AQ-OVERPAY' },
        { status: 'REFUSED', reason: 'AMOUNT_MISMATCH' },
      ],
      [{ Status: 'REFUSED' }, { status: 'REFUSED', reason: 'OTHER' }],
      [{ Status: 'AQ-TX-NOT-FOUND' }, { status: 'NOT_FOUND' }],
    ])('test_aquaco_query_status_%j_maps_to_%j', async (fields, expected) => {
      nock(BASE)
        .post('/soap/water')
        .reply(200, reply('QueryWaterPayment', { PayLinkTxRef: 'PAY-1', ...fields }));

      expect(await adapterFor(BASE).queryStatus(request)).toEqual(expected);
    });

    it.each([
      ['http 503', () => nock(BASE).post('/soap/water').reply(503)],
      ['a timeout', () => nock(BASE).post('/soap/water').delay(TIMEOUT_MS * 4).reply(200, '')],
      ['an unreadable body', () => nock(BASE).post('/soap/water').reply(200, 'garbage')],
      [
        'an unknown status',
        () =>
          nock(BASE).post('/soap/water').reply(200, reply('QueryWaterPayment', { Status: 'WEIRD' })),
      ],
    ])('test_aquaco_query_status_%s_is_biller_unavailable', async (_n, arrange) => {
      arrange();

      expect(await billerErrorCode(() => adapterFor(BASE).queryStatus(request))).toBe(
        ErrorCode.BILLER_UNAVAILABLE,
      );
    });
  });

  describe('isAvailable and programming errors', () => {
    it('test_aquaco_is_available_when_health_answers_200_and_not_otherwise', async () => {
      nock(BASE).get('/health').reply(200, { status: 'ok' });
      expect(await adapterFor(BASE).isAvailable()).toBe(true);

      nock(BASE).get('/health').reply(503, { status: 'down' });
      expect(await adapterFor(BASE).isAvailable()).toBe(false);

      nock(BASE).get('/health').delay(TIMEOUT_MS * 4).reply(200, {});
      expect(await adapterFor(BASE).isAvailable()).toBe(false);
    });

    it('test_aquaco_rejects_a_request_addressed_to_another_biller', async () => {
      const adapter = adapterFor(BASE);
      const calls: Array<() => Promise<unknown>> = [
        () => adapter.inquiry({ billerCode: 'ELECTROCO', fields: { subscriberNo: SUBSCRIBER } }),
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
