import { ErrorCode, Money } from '../../src/shared';
import { BillerError } from '../../src/modules/biller-integration/domain/biller-error';
import {
  BillerPayOutcome,
  BillerPayRequest,
  BillerPayStatus,
} from '../../src/modules/biller-integration/domain/biller.model';
import { FakeBillerAdapter } from '../../src/modules/biller-integration/infrastructure/fake-biller-adapter';
import {
  BillerAdapterContractHarness,
  describeBillerAdapterContract,
} from './biller-adapter.contract';
import { captureAsync } from './capture-async';

const KNOWN = { meterNumber: '123456' };
const UNKNOWN = { meterNumber: '000000' };
const BILL = {
  billReference: 'BILL-1',
  customerName: 'Mona Adel',
  amountDue: Money.fromString('122.50'),
};

const OUTCOMES: Record<BillerPayStatus, BillerPayOutcome> = {
  CONFIRMED: { status: 'CONFIRMED', billerTransactionId: 'TX-CONFIRMED' },
  ACCEPTED: { status: 'ACCEPTED', billerTransactionId: 'TX-ACCEPTED' },
  REFUSED: { status: 'REFUSED', reason: 'INVALID_ACCOUNT' },
  UNAVAILABLE: { status: 'UNAVAILABLE' },
  UNKNOWN: { status: 'UNKNOWN' },
};

function harnessFor(supportsInquiry: boolean): BillerAdapterContractHarness {
  const fake = new FakeBillerAdapter('FAKEBILLER', { supportsInquiry });
  fake.addBill(KNOWN, BILL);
  return {
    adapter: fake,
    supportsInquiry,
    knownBillFields: KNOWN,
    unknownBillFields: UNKNOWN,
    arrangePayOutcome: (status) => {
      fake.willPay(OUTCOMES[status]);
    },
    arrangeUnavailable: () => {
      fake.setAvailable(false);
    },
    processedCount: (reference) => fake.processedCount(reference),
  };
}

describeBillerAdapterContract('FakeBillerAdapter with inquiry', () =>
  harnessFor(true),
);
describeBillerAdapterContract('FakeBillerAdapter without inquiry', () =>
  harnessFor(false),
);

function request(
  paymentReference: string,
  overrides: Partial<BillerPayRequest> = {},
): BillerPayRequest {
  return {
    billerCode: 'FAKEBILLER',
    paymentReference,
    idempotencyKey: `key-${paymentReference}`,
    fields: KNOWN,
    amount: Money.fromString('50.00'),
    ...overrides,
  };
}

function newFake(): FakeBillerAdapter {
  return new FakeBillerAdapter('FAKEBILLER').addBill(KNOWN, BILL);
}

describe('FakeBillerAdapter', () => {
  describe('pay scripting', () => {
    it('test_fake_pay_defaults_to_confirmed_with_a_unique_transaction_id', async () => {
      const fake = newFake();

      const first = await captureAsync(() => fake.pay(request('PAY-1')));
      const second = await captureAsync(() => fake.pay(request('PAY-2')));

      expect(first).toEqual({
        kind: 'value',
        value: { status: 'CONFIRMED', billerTransactionId: 'FAKE-TX-1' },
      });
      expect(second).toEqual({
        kind: 'value',
        value: { status: 'CONFIRMED', billerTransactionId: 'FAKE-TX-2' },
      });
    });

    it('test_fake_will_pay_outcomes_are_used_in_order_then_default_to_confirmed', async () => {
      const fake = newFake()
        .willPay(OUTCOMES.REFUSED)
        .willPay(OUTCOMES.UNKNOWN);

      const a = await captureAsync(() => fake.pay(request('PAY-A')));
      const b = await captureAsync(() => fake.pay(request('PAY-B')));
      const c = await captureAsync(() => fake.pay(request('PAY-C')));

      expect(a).toEqual({ kind: 'value', value: OUTCOMES.REFUSED });
      expect(b).toEqual({ kind: 'value', value: OUTCOMES.UNKNOWN });
      expect(c.kind).toBe('value');
      if (c.kind === 'value') {
        expect(c.value.status).toBe('CONFIRMED');
      }
    });

    it('test_fake_a_resubmission_replays_the_first_outcome_and_keeps_the_queue', async () => {
      const fake = newFake().willPay(OUTCOMES.REFUSED);

      const first = await captureAsync(() => fake.pay(request('PAY-A')));
      const replay = await captureAsync(() => fake.pay(request('PAY-A')));
      fake.willPay(OUTCOMES.ACCEPTED);
      const next = await captureAsync(() => fake.pay(request('PAY-B')));

      expect(first).toEqual({ kind: 'value', value: OUTCOMES.REFUSED });
      expect(replay).toEqual(first);
      expect(next).toEqual({ kind: 'value', value: OUTCOMES.ACCEPTED });
      expect(fake.processedCount('PAY-A')).toBe(1);
    });

    it('test_fake_records_every_pay_request_including_resubmissions_in_order', async () => {
      const fake = newFake();

      await fake.pay(request('PAY-A'));
      await fake.pay(request('PAY-B'));
      await fake.pay(request('PAY-A'));

      expect(fake.payRequests.map((r) => r.paymentReference)).toEqual([
        'PAY-A',
        'PAY-B',
        'PAY-A',
      ]);
    });

    it('test_fake_pay_while_unavailable_does_not_consume_a_scripted_outcome', async () => {
      const fake = newFake().willPay(OUTCOMES.REFUSED);
      fake.setAvailable(false);

      const down = await captureAsync(() => fake.pay(request('PAY-DOWN')));
      fake.setAvailable(true);
      const up = await captureAsync(() => fake.pay(request('PAY-UP')));

      expect(down).toEqual({ kind: 'value', value: { status: 'UNAVAILABLE' } });
      expect(up).toEqual({ kind: 'value', value: OUTCOMES.REFUSED });
      expect(fake.processedCount('PAY-DOWN')).toBe(0);
    });

    it('test_fake_a_scripted_unavailable_outcome_is_not_counted_as_processed', async () => {
      const fake = newFake().willPay(OUTCOMES.UNAVAILABLE);

      await fake.pay(request('PAY-X'));

      expect(fake.processedCount('PAY-X')).toBe(0);
    });

    it.each(['CONFIRMED', 'ACCEPTED', 'REFUSED', 'UNKNOWN'] as const)(
      'test_fake_a_%s_payment_counts_as_processed_once',
      async (status) => {
        const fake = newFake().willPay(OUTCOMES[status]);

        await fake.pay(request('PAY-P'));
        await fake.pay(request('PAY-P'));

        expect(fake.processedCount('PAY-P')).toBe(1);
      },
    );

    it('test_fake_processed_count_is_zero_for_a_reference_never_sent', () => {
      expect(newFake().processedCount('PAY-NONE')).toBe(0);
    });
  });

  describe('queryStatus', () => {
    it.each([
      ['ACCEPTED', { status: 'PENDING' }],
      ['UNKNOWN', { status: 'PENDING' }],
      ['REFUSED', { status: 'REFUSED', reason: 'INVALID_ACCOUNT' }],
      ['UNAVAILABLE', { status: 'NOT_FOUND' }],
      ['CONFIRMED', { status: 'CONFIRMED', billerTransactionId: 'TX-CONFIRMED' }],
    ] as const)(
      'test_fake_query_status_after_a_%s_payment_is_derived',
      async (status, expected) => {
        const fake = newFake().willPay(OUTCOMES[status]);
        await fake.pay(request('PAY-S'));

        const outcome = await captureAsync(() =>
          fake.queryStatus({
            billerCode: 'FAKEBILLER',
            paymentReference: 'PAY-S',
          }),
        );

        expect(outcome).toEqual({ kind: 'value', value: expected });
      },
    );

    it('test_fake_set_status_overrides_the_derived_status', async () => {
      const fake = newFake().willPay(OUTCOMES.UNKNOWN);
      await fake.pay(request('PAY-U'));
      fake.setStatus('PAY-U', {
        status: 'CONFIRMED',
        billerTransactionId: 'TX-LATE',
      });

      const outcome = await captureAsync(() =>
        fake.queryStatus({
          billerCode: 'FAKEBILLER',
          paymentReference: 'PAY-U',
        }),
      );

      expect(outcome).toEqual({
        kind: 'value',
        value: { status: 'CONFIRMED', billerTransactionId: 'TX-LATE' },
      });
    });

    it('test_fake_set_status_works_for_a_reference_never_paid', async () => {
      const fake = newFake();
      fake.setStatus('PAY-Z', { status: 'PENDING' });

      const outcome = await captureAsync(() =>
        fake.queryStatus({
          billerCode: 'FAKEBILLER',
          paymentReference: 'PAY-Z',
        }),
      );

      expect(outcome).toEqual({ kind: 'value', value: { status: 'PENDING' } });
    });
  });

  describe('inquiry', () => {
    it('test_fake_inquiry_returns_the_bill_whatever_the_field_key_order', async () => {
      const fake = new FakeBillerAdapter('FAKEBILLER').addBill(
        { accountNumber: '9', areaCode: '2' },
        BILL,
      );

      const outcome = await captureAsync(() =>
        fake.inquiry({
          billerCode: 'FAKEBILLER',
          fields: { areaCode: '2', accountNumber: '9' },
        }),
      );

      expect(outcome).toEqual({
        kind: 'value',
        value: {
          billerCode: 'FAKEBILLER',
          billReference: 'BILL-1',
          customerName: 'Mona Adel',
          amountDue: BILL.amountDue,
        },
      });
    });

    it('test_fake_inquiry_error_names_the_biller_and_the_operation', async () => {
      const fake = newFake();

      const outcome = await captureAsync(() =>
        fake.inquiry({ billerCode: 'FAKEBILLER', fields: UNKNOWN }),
      );

      expect(outcome.kind).toBe('error');
      if (outcome.kind === 'error') {
        const error = outcome.error as BillerError;
        expect(error.code).toBe(ErrorCode.BILL_NOT_FOUND);
        expect(error.billerCode).toBe('FAKEBILLER');
        expect(error.operation).toBe('inquiry');
      }
    });

    it('test_fake_without_inquiry_throws_no_live_inquiry_even_for_a_known_bill', async () => {
      const fake = new FakeBillerAdapter('FAKEBILLER', {
        supportsInquiry: false,
      }).addBill(KNOWN, BILL);

      const outcome = await captureAsync(() =>
        fake.inquiry({ billerCode: 'FAKEBILLER', fields: KNOWN }),
      );

      expect(outcome.kind).toBe('error');
      if (outcome.kind === 'error') {
        expect((outcome.error as BillerError).code).toBe(
          ErrorCode.NO_LIVE_INQUIRY,
        );
      }
    });

    it('test_fake_unavailable_inquiry_and_status_name_their_operation', async () => {
      const fake = newFake();
      fake.setAvailable(false);

      const inquiry = await captureAsync(() =>
        fake.inquiry({ billerCode: 'FAKEBILLER', fields: KNOWN }),
      );
      const status = await captureAsync(() =>
        fake.queryStatus({ billerCode: 'FAKEBILLER', paymentReference: 'P' }),
      );

      expect(inquiry.kind).toBe('error');
      expect(status.kind).toBe('error');
      if (inquiry.kind === 'error' && status.kind === 'error') {
        expect((inquiry.error as BillerError).operation).toBe('inquiry');
        expect((status.error as BillerError).operation).toBe('queryStatus');
        expect((inquiry.error as BillerError).code).toBe(
          ErrorCode.BILLER_UNAVAILABLE,
        );
      }
    });
  });

  describe('availability', () => {
    it('test_fake_availability_can_be_switched_off_and_on', async () => {
      const fake = newFake();

      fake.setAvailable(false);
      const down = await captureAsync(() => fake.isAvailable());
      fake.setAvailable(true);
      const up = await captureAsync(() => fake.isAvailable());

      expect(down).toEqual({ kind: 'value', value: false });
      expect(up).toEqual({ kind: 'value', value: true });
    });
  });

  describe('biller code guard', () => {
    it('test_fake_rejects_a_request_addressed_to_another_biller', async () => {
      const fake = newFake();

      const inquiry = await captureAsync(() =>
        fake.inquiry({ billerCode: 'OTHER', fields: KNOWN }),
      );
      const pay = await captureAsync(() =>
        fake.pay(request('PAY-W', { billerCode: 'OTHER' })),
      );
      const status = await captureAsync(() =>
        fake.queryStatus({ billerCode: 'OTHER', paymentReference: 'PAY-W' }),
      );

      for (const outcome of [inquiry, pay, status]) {
        expect(outcome.kind).toBe('error');
        if (outcome.kind === 'error') {
          expect(outcome.error).toBeInstanceOf(Error);
          expect(outcome.error).not.toBeInstanceOf(BillerError);
          expect((outcome.error as Error).message).toContain('OTHER');
        }
      }
      expect(fake.payRequests).toHaveLength(0);
    });
  });
});
