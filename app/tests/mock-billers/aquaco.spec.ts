import { NestExpressApplication } from '@nestjs/platform-express';
import { XMLParser } from 'fast-xml-parser';
import request from 'supertest';
import { AquaCoMockModule } from '../../src/mock-billers';
import { createMockApp } from './test-app';

const NAMESPACES =
  'xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:aq="http://aquaco.mock/water"';

function envelope(operation: string, fields: Record<string, string>): string {
  const inner = Object.entries(fields)
    .map(([name, value]) => `<aq:${name}>${value}</aq:${name}>`)
    .join('');
  return `<soapenv:Envelope ${NAMESPACES}><soapenv:Body><aq:${operation}Request>${inner}</aq:${operation}Request></soapenv:Body></soapenv:Envelope>`;
}

// Element values stay strings (parseTagValue false), as the money rule needs.
const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false });

type Parsed = Record<string, Record<string, string>>;

function bodyOf(xml: string): Record<string, unknown> {
  const parsed = parser.parse(xml) as { Envelope: { Body: Record<string, unknown> } };
  return parsed.Envelope.Body;
}

function responseOf(xml: string, operation: string): Record<string, string> {
  return (bodyOf(xml) as Parsed)[`${operation}Response`];
}

function faultOf(xml: string): Record<string, string> {
  const fault = (bodyOf(xml) as { Fault: { detail: Record<string, string> } }).Fault;
  return fault.detail;
}

const payFields = {
  PayLinkTxRef: 'PAY-20261125-000205',
  IdempotencyToken: '9e4b1a00-7d12-4c22-91a3-000000000205',
  SubscriberNo: 'WTR-440192',
  InvoiceCode: 'AQ-INV-99210',
  PaidAmount: '120.00',
  CurrencyCode: 'EGP',
};

describe('AquaCo mock (SOAP-style XML)', () => {
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;

  function soap(operation: string, fields: Record<string, string>) {
    return request(server)
      .post('/soap/water')
      .set('Content-Type', 'text/xml; charset=utf-8')
      .set('SOAPAction', `"${operation}"`)
      .send(envelope(operation, fields));
  }

  beforeEach(async () => {
    app = await createMockApp(AquaCoMockModule);
    server = app.getHttpServer();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('GetWaterBill', () => {
    it('test_mock_aquaco_inquiry_returns_the_open_invoice_as_xml', async () => {
      const res = await soap('GetWaterBill', { SubscriberNo: 'WTR-440192' }).expect(200);

      expect(res.headers['content-type']).toMatch(/text\/xml/);
      expect(responseOf(res.text, 'GetWaterBill')).toEqual({
        SubscriberNo: 'WTR-440192',
        InvoiceCode: 'AQ-INV-99210',
        DueAmount: '120.00',
        CurrencyCode: 'EGP',
        DueDate: '2026-11-30',
      });
    });

    it('test_mock_aquaco_inquiry_unknown_subscriber_is_fault_aq_404', async () => {
      const res = await soap('GetWaterBill', { SubscriberNo: '000000' }).expect(500);

      expect(faultOf(res.text).ErrorCode).toBe('AQ-404');
    });

    it('test_mock_aquaco_escapes_xml_characters_it_echoes_back', async () => {
      const res = await soap('GetWaterBill', { SubscriberNo: 'A&amp;B' }).expect(200);

      expect(res.text).toContain('A&amp;B');
      expect(responseOf(res.text, 'GetWaterBill').SubscriberNo).toBe('A&B');
    });
  });

  describe('PayWaterBill', () => {
    it('test_mock_aquaco_payment_is_settled', async () => {
      const res = await soap('PayWaterBill', payFields).expect(200);

      expect(responseOf(res.text, 'PayWaterBill')).toEqual({
        ResultCode: 'AQ-000',
        Status: 'SETTLED',
        AquaTxId: expect.stringMatching(/^AQ-TX-\d+$/),
      });
    });

    it('test_mock_aquaco_same_payment_reference_is_settled_once', async () => {
      const first = await soap('PayWaterBill', payFields).expect(200);
      const second = await soap('PayWaterBill', payFields).expect(200);

      expect(responseOf(second.text, 'PayWaterBill').AquaTxId).toBe(
        responseOf(first.text, 'PayWaterBill').AquaTxId,
      );
    });

    it('test_mock_aquaco_overpayment_is_refused_with_aq_overpay', async () => {
      const res = await soap('PayWaterBill', { ...payFields, PaidAmount: '120.01' }).expect(500);

      expect(faultOf(res.text)).toEqual({
        ErrorCode: 'AQ-OVERPAY',
        ErrorDetail: 'Paid amount exceeds bill due amount',
      });
    });

    it.each(['120.00', '120', '100.00', '0.50'])(
      'test_mock_aquaco_accepts_a_payment_of_%s_that_does_not_exceed_the_bill',
      async (paidAmount) => {
        await soap('PayWaterBill', { ...payFields, PaidAmount: paidAmount }).expect(200);
      },
    );
  });

  describe('QueryWaterPayment', () => {
    it('test_mock_aquaco_status_of_a_settled_payment', async () => {
      const paid = await soap('PayWaterBill', payFields).expect(200);

      const res = await soap('QueryWaterPayment', {
        PayLinkTxRef: payFields.PayLinkTxRef,
      }).expect(200);

      expect(responseOf(res.text, 'QueryWaterPayment')).toEqual({
        PayLinkTxRef: payFields.PayLinkTxRef,
        Status: 'SETTLED',
        AquaTxId: responseOf(paid.text, 'PayWaterBill').AquaTxId,
      });
    });

    it('test_mock_aquaco_status_of_a_refused_payment', async () => {
      await soap('PayWaterBill', { ...payFields, PaidAmount: '500.00' }).expect(500);

      const res = await soap('QueryWaterPayment', {
        PayLinkTxRef: payFields.PayLinkTxRef,
      }).expect(200);

      expect(responseOf(res.text, 'QueryWaterPayment')).toEqual({
        PayLinkTxRef: payFields.PayLinkTxRef,
        Status: 'REFUSED',
        ErrorCode: 'AQ-OVERPAY',
      });
    });

    it('test_mock_aquaco_status_of_an_unknown_payment_is_not_found', async () => {
      const res = await soap('QueryWaterPayment', {
        PayLinkTxRef: 'PAY-NEVER-SENT',
      }).expect(200);

      expect(responseOf(res.text, 'QueryWaterPayment')).toEqual({
        PayLinkTxRef: 'PAY-NEVER-SENT',
        Status: 'AQ-TX-NOT-FOUND',
      });
    });
  });

  describe('failure switches', () => {
    it('test_mock_aquaco_error_switch_refuses_with_the_default_code', async () => {
      await request(server).put('/_control/switches').send({ mode: 'ERROR' }).expect(200);

      const res = await soap('PayWaterBill', payFields).expect(500);

      expect(faultOf(res.text)).toEqual({
        ErrorCode: 'AQ-REFUSED',
        ErrorDetail: 'Payment refused by AquaCo',
      });
    });

    it('test_mock_aquaco_error_switch_uses_the_configured_code', async () => {
      await request(server)
        .put('/_control/switches')
        .send({ mode: 'ERROR', errorCode: 'AQ-ALREADY-PAID' })
        .expect(200);

      const res = await soap('PayWaterBill', payFields).expect(500);

      expect(faultOf(res.text).ErrorCode).toBe('AQ-ALREADY-PAID');
    });

    it('test_mock_aquaco_error_switch_does_not_break_inquiry', async () => {
      await request(server).put('/_control/switches').send({ mode: 'ERROR' });

      await soap('GetWaterBill', { SubscriberNo: 'WTR-440192' }).expect(200);
    });

    it('test_mock_aquaco_down_switch_answers_503_everywhere', async () => {
      await request(server).put('/_control/switches').send({ mode: 'DOWN' });

      await soap('GetWaterBill', { SubscriberNo: 'WTR-440192' }).expect(503);
      await soap('PayWaterBill', payFields).expect(503);
      await soap('QueryWaterPayment', { PayLinkTxRef: 'PAY-X' }).expect(503);
      await request(server).get('/health').expect(503);
    });

    it('test_mock_aquaco_delay_switch_slows_the_payment_but_still_settles', async () => {
      await request(server).put('/_control/switches').send({ delayMs: 300 });

      const startedAt = Date.now();
      const res = await soap('PayWaterBill', payFields).expect(200);

      expect(Date.now() - startedAt).toBeGreaterThanOrEqual(290);
      expect(responseOf(res.text, 'PayWaterBill').Status).toBe('SETTLED');
    });
  });

  describe('request validation (layer 1, shape only)', () => {
    it('test_mock_aquaco_malformed_xml_is_a_bad_request_fault', async () => {
      const res = await request(server)
        .post('/soap/water')
        .set('Content-Type', 'text/xml')
        .send('<soapenv:Envelope><unclosed>')
        .expect(400);

      expect(faultOf(res.text).ErrorCode).toBe('AQ-BAD-REQUEST');
    });

    it('test_mock_aquaco_json_body_is_a_bad_request_fault', async () => {
      const res = await request(server)
        .post('/soap/water')
        .send({ SubscriberNo: 'WTR-440192' })
        .expect(400);

      expect(faultOf(res.text).ErrorCode).toBe('AQ-BAD-REQUEST');
    });

    it('test_mock_aquaco_unknown_operation_is_a_bad_request_fault', async () => {
      const res = await soap('DeleteEverything', { SubscriberNo: 'x' }).expect(400);

      expect(faultOf(res.text)).toEqual({
        ErrorCode: 'AQ-BAD-REQUEST',
        ErrorDetail: 'Unknown operation',
      });
    });

    it.each([
      ['missing subscriber number', { SubscriberNo: undefined }, 'SubscriberNo'],
      ['idempotency token that is not a UUID', { IdempotencyToken: 'abc' }, 'IdempotencyToken'],
      ['missing invoice code', { InvoiceCode: undefined }, 'InvoiceCode'],
      ['amount with three decimals', { PaidAmount: '1.555' }, 'PaidAmount'],
      ['amount in exponent form', { PaidAmount: '12e1' }, 'PaidAmount'],
      ['negative amount', { PaidAmount: '-1.00' }, 'PaidAmount'],
      ['currency other than EGP', { CurrencyCode: 'USD' }, 'CurrencyCode'],
      ['unknown element', { Surprise: 'x' }, 'Surprise'],
    ])('rejects a payment with %s as a bad request fault', async (_name, change, field) => {
      const fields: Record<string, string> = { ...payFields };
      for (const [key, value] of Object.entries(change)) {
        if (value === undefined) {
          delete fields[key];
        } else {
          fields[key] = value;
        }
      }

      const res = await soap('PayWaterBill', fields).expect(400);

      const fault = faultOf(res.text);
      expect(fault.ErrorCode).toBe('AQ-BAD-REQUEST');
      expect(fault.ErrorDetail).toContain(field);
    });

    it('test_mock_aquaco_rejected_payment_is_never_recorded', async () => {
      await soap('PayWaterBill', { ...payFields, PaidAmount: 'oops' }).expect(400);

      const res = await soap('QueryWaterPayment', {
        PayLinkTxRef: payFields.PayLinkTxRef,
      }).expect(200);
      expect(responseOf(res.text, 'QueryWaterPayment').Status).toBe('AQ-TX-NOT-FOUND');
    });
  });
});
