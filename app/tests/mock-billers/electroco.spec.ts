import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { ElectroCoMockModule } from '../../src/mock-billers';
import { createMockApp } from './test-app';

const payBody = {
  paymentReference: 'PAY-20261125-000101',
  idempotencyKey: '6b2f6c1a-9b41-4a7e-8c1e-22c9a1100001',
  meterNumber: 'EG-EL-904210',
  billReference: 'EL-BILL-202611-8812',
  amount: '350.00',
  currency: 'EGP',
};

describe('ElectroCo mock (REST / JSON v1)', () => {
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;

  beforeEach(async () => {
    app = await createMockApp(ElectroCoMockModule);
    server = app.getHttpServer();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('bill inquiry GET /v1/bills/{meterNumber}', () => {
    it('test_mock_electroco_inquiry_returns_the_open_bill', async () => {
      await request(server)
        .get('/v1/bills/EG-EL-904210')
        .expect(200)
        .expect({
          meterNumber: 'EG-EL-904210',
          billReference: 'EL-BILL-202611-8812',
          amount: '350.00',
          currency: 'EGP',
          dueDate: '2026-11-30',
        });
    });

    it('test_mock_electroco_inquiry_meter_000000_has_no_open_bill', async () => {
      await request(server)
        .get('/v1/bills/000000')
        .expect(404)
        .expect({ errorCode: 'EL_BILL_NOT_FOUND', message: 'Meter has no open bill' });
    });
  });

  describe('payment POST /v1/payments', () => {
    it('test_mock_electroco_payment_is_confirmed', async () => {
      const res = await request(server)
        .post('/v1/payments')
        .set('Idempotency-Key', payBody.idempotencyKey)
        .send(payBody)
        .expect(200);

      expect(res.body).toEqual({
        paymentReference: 'PAY-20261125-000101',
        billerTxId: expect.stringMatching(/^EL-TX-\d+$/),
        status: 'CONFIRMED',
        amount: '350.00',
        currency: 'EGP',
        confirmedAtUtc: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/),
      });
    });

    it('test_mock_electroco_same_payment_reference_is_confirmed_once', async () => {
      const first = await request(server).post('/v1/payments').send(payBody).expect(200);
      const second = await request(server).post('/v1/payments').send(payBody).expect(200);

      expect(second.body.billerTxId).toBe(first.body.billerTxId);
      expect(second.body.confirmedAtUtc).toBe(first.body.confirmedAtUtc);
    });

    it('test_mock_electroco_different_references_get_different_transactions', async () => {
      const first = await request(server).post('/v1/payments').send(payBody).expect(200);
      const second = await request(server)
        .post('/v1/payments')
        .send({ ...payBody, paymentReference: 'PAY-20261125-000102' })
        .expect(200);

      expect(second.body.billerTxId).not.toBe(first.body.billerTxId);
    });

    it('test_mock_electroco_trims_whitespace_around_the_amount', async () => {
      const res = await request(server)
        .post('/v1/payments')
        .send({ ...payBody, amount: ' 350.00 ' })
        .expect(200);

      expect(res.body.amount).toBe('350.00');
    });
  });

  describe('status re-query GET /v1/payments/{paymentReference}', () => {
    it('test_mock_electroco_status_of_a_confirmed_payment', async () => {
      const paid = await request(server).post('/v1/payments').send(payBody).expect(200);

      const res = await request(server)
        .get(`/v1/payments/${payBody.paymentReference}`)
        .expect(200);

      expect(res.body).toMatchObject({
        paymentReference: payBody.paymentReference,
        billerTxId: paid.body.billerTxId,
        status: 'CONFIRMED',
      });
    });

    it('test_mock_electroco_status_of_an_unknown_reference_is_404', async () => {
      await request(server)
        .get('/v1/payments/PAY-NEVER-SENT')
        .expect(404)
        .expect({
          errorCode: 'EL_PAYMENT_NOT_FOUND',
          status: 'NOT_FOUND',
          message: 'Payment not found',
        });
    });
  });

  describe('failure switches', () => {
    it('test_mock_electroco_error_switch_refuses_with_the_default_code', async () => {
      await request(server).put('/_control/switches').send({ mode: 'ERROR' }).expect(200);

      await request(server)
        .post('/v1/payments')
        .send(payBody)
        .expect(422)
        .expect({ errorCode: 'EL_AMOUNT_MISMATCH', message: 'Payment refused by ElectroCo' });
    });

    it('test_mock_electroco_error_switch_uses_the_configured_code', async () => {
      await request(server)
        .put('/_control/switches')
        .send({ mode: 'ERROR', errorCode: 'EL_ALREADY_PAID' })
        .expect(200);

      const res = await request(server).post('/v1/payments').send(payBody).expect(422);

      expect(res.body.errorCode).toBe('EL_ALREADY_PAID');
    });

    it('test_mock_electroco_refused_payment_is_reported_as_refused', async () => {
      await request(server).put('/_control/switches').send({ mode: 'ERROR' });
      await request(server).post('/v1/payments').send(payBody).expect(422);
      await request(server).delete('/_control/switches');

      const res = await request(server)
        .get(`/v1/payments/${payBody.paymentReference}`)
        .expect(200);

      expect(res.body).toMatchObject({ status: 'REFUSED' });
    });

    it('test_mock_electroco_error_switch_does_not_break_inquiry', async () => {
      await request(server).put('/_control/switches').send({ mode: 'ERROR' });

      await request(server).get('/v1/bills/EG-EL-904210').expect(200);
    });

    it('test_mock_electroco_down_switch_answers_503_everywhere', async () => {
      await request(server).put('/_control/switches').send({ mode: 'DOWN' });

      await request(server).get('/v1/bills/EG-EL-904210').expect(503);
      await request(server).post('/v1/payments').send(payBody).expect(503);
      await request(server).get(`/v1/payments/${payBody.paymentReference}`).expect(503);
      await request(server).get('/health').expect(503);
    });

    it('test_mock_electroco_delay_switch_slows_the_payment_but_still_confirms', async () => {
      await request(server).put('/_control/switches').send({ delayMs: 300 });

      const startedAt = Date.now();
      const res = await request(server).post('/v1/payments').send(payBody).expect(200);

      expect(Date.now() - startedAt).toBeGreaterThanOrEqual(290);
      expect(res.body.status).toBe('CONFIRMED');
    });
  });

  describe('PayBillRequest validation (layer 1, shape only)', () => {
    it.each([
      ['missing payment reference', { paymentReference: undefined }, 'paymentReference'],
      ['idempotency key that is not a UUID', { idempotencyKey: 'abc' }, 'idempotencyKey'],
      ['missing meter number', { meterNumber: undefined }, 'meterNumber'],
      ['missing bill reference', { billReference: undefined }, 'billReference'],
      ['amount sent as a number', { amount: 350 }, 'amount'],
      ['amount with three decimals', { amount: '350.555' }, 'amount'],
      ['negative amount', { amount: '-5' }, 'amount'],
      ['amount in exponent form', { amount: '1e3' }, 'amount'],
      ['empty amount', { amount: '' }, 'amount'],
      ['currency other than EGP', { currency: 'USD' }, 'currency'],
      ['unknown field', { extra: 'x' }, 'extra'],
    ])('rejects %s with 422', async (_name, change, field) => {
      const res = await request(server)
        .post('/v1/payments')
        .send({ ...payBody, ...change })
        .expect(422);

      expect(res.body).toEqual({
        statusCode: 422,
        message: 'Validation failed',
        errors: expect.objectContaining({ [field]: expect.any(Array) }),
      });
    });

    it('test_mock_electroco_accepts_an_amount_without_decimals', async () => {
      await request(server)
        .post('/v1/payments')
        .send({ ...payBody, amount: '350' })
        .expect(200);
    });

    it('test_mock_electroco_rejected_payment_is_never_recorded', async () => {
      await request(server)
        .post('/v1/payments')
        .send({ ...payBody, amount: 'oops' })
        .expect(422);

      await request(server).get(`/v1/payments/${payBody.paymentReference}`).expect(404);
    });
  });
});
