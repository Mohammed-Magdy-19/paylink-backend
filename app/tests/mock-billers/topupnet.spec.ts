import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { TopUpNetMockModule } from '../../src/mock-billers';
import {
  CallbackReceiver,
  pause,
  startCallbackReceiver,
  waitFor,
} from './callback-receiver';
import { createMockApp } from './test-app';

const REFERENCE = 'PAY-20261125-000309';

describe('TopUpNet mock (asynchronous REST / JSON)', () => {
  let app: NestExpressApplication;
  let server: ReturnType<NestExpressApplication['getHttpServer']>;
  let receiver: CallbackReceiver;

  function topUpBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      paymentReference: REFERENCE,
      idempotencyKey: '4c10a8d2-33f1-4a09-88b2-000000000309',
      phoneNumber: '01012345678',
      amount: '120.00',
      currency: 'EGP',
      callbackUrl: receiver.url,
      ...overrides,
    };
  }

  function submit(overrides: Record<string, unknown> = {}) {
    return request(server).post('/v1/topups').send(topUpBody(overrides));
  }

  function switches(change: Record<string, unknown>) {
    return request(server).put('/_control/switches').send(change).expect(200);
  }

  beforeEach(async () => {
    receiver = await startCallbackReceiver();
    app = await createMockApp(TopUpNetMockModule);
    server = app.getHttpServer();
  });

  afterEach(async () => {
    await app.close();
    await receiver.close();
  });

  describe('submit POST /v1/topups', () => {
    it('test_mock_topupnet_submit_is_accepted_with_202', async () => {
      const res = await submit().set('Idempotency-Key', '4c10a8d2-33f1-4a09-88b2-000000000309');

      expect(res.status).toBe(202);
      expect(res.body).toEqual({
        paymentReference: REFERENCE,
        billerTxId: expect.stringMatching(/^TN-REQ-\d+$/),
        status: 'accepted',
      });
    });

    it('test_mock_topupnet_same_reference_gets_the_same_biller_transaction', async () => {
      const first = await submit().expect(202);
      const second = await submit().expect(202);

      expect(second.body.billerTxId).toBe(first.body.billerTxId);
    });

    it('test_mock_topupnet_repeated_reference_sends_no_second_callback', async () => {
      await submit().expect(202);
      await submit().expect(202);
      await waitFor(() => receiver.received.length >= 1);
      await pause(150);

      expect(receiver.received).toHaveLength(1);
    });
  });

  describe('callback', () => {
    it('test_mock_topupnet_sends_a_success_callback_after_accepting', async () => {
      const accepted = await submit().expect(202);

      await waitFor(() => receiver.received.length >= 1);

      expect(receiver.received[0]).toEqual({
        callbackId: expect.stringMatching(/^TN-CB-\d+$/),
        paymentReference: REFERENCE,
        billerTxId: accepted.body.billerTxId,
        amount: '120.00',
        currency: 'EGP',
        status: 'success',
        reasonCode: null,
        completedAtUtc: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/),
      });
    });

    it('test_mock_topupnet_duplicate_callback_switch_sends_the_same_callback_twice', async () => {
      await switches({ duplicateCallback: true });

      await submit().expect(202);
      await waitFor(() => receiver.received.length >= 2);
      await pause(150);

      expect(receiver.received).toHaveLength(2);
      expect(receiver.received[1]).toEqual(receiver.received[0]);
    });

    it('test_mock_topupnet_auto_callback_off_sends_nothing', async () => {
      await switches({ autoCallback: false });

      await submit().expect(202);
      await pause(200);

      expect(receiver.received).toHaveLength(0);
    });

    it('test_mock_topupnet_a_failing_callback_target_does_not_break_the_submit', async () => {
      await receiver.close();

      await submit().expect(202);
      await pause(100);

      await request(server).get('/health').expect(200);
      receiver = await startCallbackReceiver();
    });
  });

  describe('manual callback POST /_control/callbacks', () => {
    beforeEach(async () => {
      await switches({ autoCallback: false });
      await submit().expect(202);
    });

    it('test_mock_topupnet_manual_success_callback_is_delivered_once', async () => {
      const res = await request(server)
        .post('/_control/callbacks')
        .send({ paymentReference: REFERENCE, status: 'success' })
        .expect(200);

      expect(res.body).toEqual({
        callbackId: expect.stringMatching(/^TN-CB-\d+$/),
        status: 'success',
        deliveries: [{ delivered: true, httpStatus: 200, error: null }],
      });
      expect(receiver.received).toHaveLength(1);
      expect(receiver.received[0]).toMatchObject({ status: 'success', reasonCode: null });
    });

    it('test_mock_topupnet_manual_failed_callback_carries_the_reason_code', async () => {
      await request(server)
        .post('/_control/callbacks')
        .send({ paymentReference: REFERENCE, status: 'failed', reasonCode: 'TN_INVALID_MSISDN' })
        .expect(200);

      expect(receiver.received[0]).toMatchObject({
        status: 'failed',
        reasonCode: 'TN_INVALID_MSISDN',
      });
    });

    it('test_mock_topupnet_manual_callbacks_get_new_ids_unless_one_is_given', async () => {
      const send = (extra: Record<string, unknown> = {}) =>
        request(server)
          .post('/_control/callbacks')
          .send({ paymentReference: REFERENCE, status: 'success', ...extra })
          .expect(200);

      const first = await send();
      const second = await send();
      const replay = await send({ callbackId: first.body.callbackId });

      expect(second.body.callbackId).not.toBe(first.body.callbackId);
      expect(replay.body.callbackId).toBe(first.body.callbackId);
      expect(receiver.received).toHaveLength(3);
    });

    it('test_mock_topupnet_manual_callback_honours_the_duplicate_switch', async () => {
      await switches({ duplicateCallback: true });

      const res = await request(server)
        .post('/_control/callbacks')
        .send({ paymentReference: REFERENCE, status: 'success' })
        .expect(200);

      expect(res.body.deliveries).toHaveLength(2);
      expect(receiver.received).toHaveLength(2);
      expect(receiver.received[1]).toEqual(receiver.received[0]);
    });

    it('test_mock_topupnet_manual_callback_reports_a_failed_delivery', async () => {
      await receiver.close();

      const res = await request(server)
        .post('/_control/callbacks')
        .send({ paymentReference: REFERENCE, status: 'success' })
        .expect(200);

      expect(res.body.deliveries).toEqual([
        { delivered: false, httpStatus: null, error: expect.any(String) },
      ]);
      receiver = await startCallbackReceiver();
    });

    it('test_mock_topupnet_manual_callback_for_an_unknown_reference_is_404', async () => {
      await request(server)
        .post('/_control/callbacks')
        .send({ paymentReference: 'PAY-NEVER-SENT', status: 'success' })
        .expect(404);
    });

    it('test_mock_topupnet_manual_callback_stays_reachable_while_down', async () => {
      await switches({ mode: 'DOWN' });

      await request(server)
        .post('/_control/callbacks')
        .send({ paymentReference: REFERENCE, status: 'success' })
        .expect(200);
    });

    it.each([
      ['unknown status', { status: 'maybe' }, 'status'],
      ['missing status', { status: undefined }, 'status'],
      ['missing payment reference', { paymentReference: undefined }, 'paymentReference'],
      ['callback id with spaces', { callbackId: 'bad id!' }, 'callbackId'],
      ['reason code with spaces', { reasonCode: 'bad code!' }, 'reasonCode'],
      ['unknown field', { extra: 1 }, 'extra'],
    ])('rejects %s with 422', async (_name, change, field) => {
      const res = await request(server)
        .post('/_control/callbacks')
        .send({ paymentReference: REFERENCE, status: 'success', ...change })
        .expect(422);

      expect(res.body).toEqual({
        statusCode: 422,
        message: 'Validation failed',
        errors: expect.objectContaining({ [field]: expect.any(Array) }),
      });
    });
  });

  describe('status re-query GET /v1/topups/{paymentReference}', () => {
    it('test_mock_topupnet_status_is_accepted_until_a_callback_is_sent', async () => {
      await switches({ autoCallback: false });
      const accepted = await submit().expect(202);

      await request(server)
        .get(`/v1/topups/${REFERENCE}`)
        .expect(200)
        .expect({
          paymentReference: REFERENCE,
          billerTxId: accepted.body.billerTxId,
          status: 'accepted',
        });
    });

    it('test_mock_topupnet_status_becomes_success_after_the_callback', async () => {
      await submit().expect(202);
      await waitFor(() => receiver.received.length >= 1);

      const res = await request(server).get(`/v1/topups/${REFERENCE}`).expect(200);

      expect(res.body.status).toBe('success');
    });

    it('test_mock_topupnet_status_of_an_unknown_reference_is_404', async () => {
      await request(server).get('/v1/topups/PAY-NEVER-SENT').expect(404);
    });
  });

  describe('failure switches', () => {
    it('test_mock_topupnet_error_switch_refuses_synchronously_with_400', async () => {
      await switches({ mode: 'ERROR' });

      await submit()
        .expect(400)
        .expect({ errorCode: 'TN_INVALID_MSISDN', message: 'Top-up refused by TopUpNet' });
      await pause(150);

      expect(receiver.received).toHaveLength(0);
    });

    it('test_mock_topupnet_error_switch_uses_the_configured_code', async () => {
      await switches({ mode: 'ERROR', errorCode: 'TN_LIMIT_EXCEEDED' });

      const res = await submit().expect(400);

      expect(res.body.errorCode).toBe('TN_LIMIT_EXCEEDED');
    });

    it('test_mock_topupnet_refused_top_up_is_reported_as_failed', async () => {
      await switches({ mode: 'ERROR' });
      await submit().expect(400);

      const res = await request(server).get(`/v1/topups/${REFERENCE}`).expect(200);

      expect(res.body).toMatchObject({ status: 'failed', reasonCode: 'TN_INVALID_MSISDN' });
    });

    it('test_mock_topupnet_down_switch_answers_503_everywhere', async () => {
      await switches({ mode: 'DOWN' });

      await submit().expect(503);
      await request(server).get(`/v1/topups/${REFERENCE}`).expect(503);
      await request(server).get('/health').expect(503);
    });

    it('test_mock_topupnet_delay_switch_slows_accept_but_the_callback_still_arrives', async () => {
      await switches({ delayMs: 300 });

      const startedAt = Date.now();
      await submit().expect(202);

      expect(Date.now() - startedAt).toBeGreaterThanOrEqual(290);
      await waitFor(() => receiver.received.length >= 1);
    });
  });

  describe('TopUpRequest validation (layer 1, shape only)', () => {
    it.each([
      ['missing payment reference', { paymentReference: undefined }, 'paymentReference'],
      ['idempotency key that is not a UUID', { idempotencyKey: 'abc' }, 'idempotencyKey'],
      ['phone number with letters', { phoneNumber: '0101234abcd' }, 'phoneNumber'],
      ['phone number that is too short', { phoneNumber: '1234' }, 'phoneNumber'],
      ['amount sent as a number', { amount: 120 }, 'amount'],
      ['amount in exponent form', { amount: '1e3' }, 'amount'],
      ['amount with three decimals', { amount: '120.555' }, 'amount'],
      ['currency other than EGP', { currency: 'USD' }, 'currency'],
      ['missing callback URL', { callbackUrl: undefined }, 'callbackUrl'],
      ['callback URL that is not a URL', { callbackUrl: 'not a url' }, 'callbackUrl'],
      ['callback URL with a file scheme', { callbackUrl: 'file:///etc/passwd' }, 'callbackUrl'],
      ['unknown field', { extra: 'x' }, 'extra'],
    ])('rejects %s with 422', async (_name, change, field) => {
      const res = await submit(change).expect(422);

      expect(res.body).toEqual({
        statusCode: 422,
        message: 'Validation failed',
        errors: expect.objectContaining({ [field]: expect.any(Array) }),
      });
    });

    it('test_mock_topupnet_accepts_a_callback_url_with_a_docker_service_host', async () => {
      await switches({ autoCallback: false });

      await submit({ callbackUrl: 'http://app:3000/callbacks/billers/topupnet' }).expect(202);
    });

    it('test_mock_topupnet_rejected_top_up_is_never_recorded', async () => {
      await submit({ amount: 'oops' }).expect(422);

      await request(server).get(`/v1/topups/${REFERENCE}`).expect(404);
    });
  });
});
