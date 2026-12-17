import { randomUUID } from 'node:crypto';
import { ErrorCode, Money } from '../../src/shared';
import { BillerError } from '../../src/modules/biller-integration/domain/biller-error';
import {
  BillerFields,
  BillerPayRequest,
  BillerPayStatus,
} from '../../src/modules/biller-integration/domain/biller.model';
import { BillerAdapter } from '../../src/modules/biller-integration/ports/biller-adapter.port';
import { TestOutcome } from '../shared/test-outcome';
import { captureAsync } from './capture-async';

// What a contract run needs from an adapter under test. A real adapter (C2b)
// implements this against its mock biller; the fake implements it in memory.
export interface BillerAdapterContractHarness {
  readonly adapter: BillerAdapter;
  readonly supportsInquiry: boolean;
  readonly knownBillFields: BillerFields;
  readonly unknownBillFields: BillerFields;
  // Makes the next new payment end with this outcome.
  arrangePayOutcome(status: BillerPayStatus): void;
  // Makes the biller unreachable: it certainly accepts nothing.
  arrangeUnavailable(): void;
  // How many times the biller actually processed this payment.
  processedCount(paymentReference: string): number;
}

// Says why an outcome is not a value: the canonical code, the operation and what
// the transport saw (HTTP status and body, or the low-level error). A bare
// "expected value, received error" hides whether a slow machine timed out or
// the biller really answered something unexpected.
// Axios errors carry the whole request configuration; only the rest is useful.
const NOISY_KEYS = new Set(['stack', 'config', 'request', 'headers']);

function describeFailure(outcome: TestOutcome<unknown>): string {
  if (outcome.kind !== 'error') {
    return outcome.kind;
  }
  const { error } = outcome;
  if (!(error instanceof BillerError)) {
    return String(error);
  }
  let cause = '';
  try {
    cause = JSON.stringify(error.cause, (key, value: unknown) =>
      NOISY_KEYS.has(key) ? undefined : value,
    );
  } catch {
    cause = String(error.cause);
  }
  return `${error.code} on ${error.operation}; cause=${(cause ?? '').slice(0, 600)}`;
}

function expectValue(outcome: TestOutcome<unknown>): void {
  if (outcome.kind !== 'value') {
    throw new Error(`expected the adapter to return a value but it failed: ${describeFailure(outcome)}`);
  }
}

const PAY_STATUSES: readonly BillerPayStatus[] = [
  'CONFIRMED',
  'ACCEPTED',
  'REFUSED',
  'UNAVAILABLE',
  'UNKNOWN',
];

function payRequest(
  harness: BillerAdapterContractHarness,
  paymentReference: string,
): BillerPayRequest {
  return {
    billerCode: harness.adapter.billerCode,
    paymentReference,
    // A real biller requires a UUID v4 here; a test that resubmits reuses the
    // same request object, so the key stays the same for one payment.
    idempotencyKey: randomUUID(),
    fields: harness.knownBillFields,
    amount: Money.fromString('100.00'),
  };
}

export interface BillerAdapterContractOptions {
  // The pay outcomes this adapter can produce. A synchronous biller never
  // answers ACCEPTED and an asynchronous one never answers CONFIRMED to pay.
  // Defaults to all five.
  readonly payOutcomes?: readonly BillerPayStatus[];
}

// Reusable contract: every BillerAdapter, fake or real, must pass it.
export function describeBillerAdapterContract(
  name: string,
  createHarness: () => BillerAdapterContractHarness,
  options: BillerAdapterContractOptions = {},
): void {
  const payOutcomes = options.payOutcomes ?? PAY_STATUSES;
  const successStatuses = (['CONFIRMED', 'ACCEPTED'] as const).filter(
    (status) => payOutcomes.includes(status),
  );

  describe(`BillerAdapter contract: ${name}`, () => {
    let harness: BillerAdapterContractHarness;

    beforeEach(() => {
      harness = createHarness();
    });

    it('test_contract_adapter_has_a_non_empty_biller_code', () => {
      expect(harness.adapter.billerCode.trim()).not.toBe('');
    });

    it('test_contract_is_available_resolves_true_for_a_healthy_biller', async () => {
      const outcome = await captureAsync(() => harness.adapter.isAvailable());

      expect(outcome).toEqual({ kind: 'value', value: true });
    });

    it('test_contract_inquiry_for_a_known_bill_returns_canonical_money', async () => {
      if (!harness.supportsInquiry) {
        return;
      }

      const outcome = await captureAsync(() =>
        harness.adapter.inquiry({
          billerCode: harness.adapter.billerCode,
          fields: harness.knownBillFields,
        }),
      );

      expectValue(outcome);
      if (outcome.kind === 'value') {
        expect(outcome.value.billerCode).toBe(harness.adapter.billerCode);
        expect(outcome.value.billReference).not.toBe('');
        expect(outcome.value.amountDue).toBeInstanceOf(Money);
      }
    });

    it('test_contract_inquiry_for_an_unknown_bill_is_bill_not_found', async () => {
      if (!harness.supportsInquiry) {
        return;
      }

      const outcome = await captureAsync(() =>
        harness.adapter.inquiry({
          billerCode: harness.adapter.billerCode,
          fields: harness.unknownBillFields,
        }),
      );

      expect(outcome.kind).toBe('error');
      if (outcome.kind === 'error') {
        expect(outcome.error).toBeInstanceOf(BillerError);
        expect((outcome.error as BillerError).code).toBe(
          ErrorCode.BILL_NOT_FOUND,
        );
      }
    });

    it('test_contract_inquiry_without_live_inquiry_is_no_live_inquiry', async () => {
      if (harness.supportsInquiry) {
        return;
      }

      const outcome = await captureAsync(() =>
        harness.adapter.inquiry({
          billerCode: harness.adapter.billerCode,
          fields: harness.knownBillFields,
        }),
      );

      expect(outcome.kind).toBe('error');
      if (outcome.kind === 'error') {
        expect((outcome.error as BillerError).code).toBe(
          ErrorCode.NO_LIVE_INQUIRY,
        );
      }
    });

    it.each(payOutcomes)(
      'test_contract_pay_returns_the_%s_outcome_and_never_throws',
      async (status) => {
        harness.arrangePayOutcome(status);

        const outcome = await captureAsync(() =>
          harness.adapter.pay(payRequest(harness, `PAY-${status}`)),
        );

        expectValue(outcome);
        if (outcome.kind === 'value') {
          expect(outcome.value.status).toBe(status);
        }
      },
    );

    it('test_contract_confirmed_and_accepted_carry_a_biller_transaction_id', async () => {
      for (const status of successStatuses) {
        harness.arrangePayOutcome(status);

        const outcome = await captureAsync(() =>
          harness.adapter.pay(payRequest(harness, `PAY-ID-${status}`)),
        );

        expectValue(outcome);
        if (
          outcome.kind === 'value' &&
          (outcome.value.status === 'CONFIRMED' ||
            outcome.value.status === 'ACCEPTED')
        ) {
          expect(outcome.value.billerTransactionId).not.toBe('');
        }
      }
    });

    it('test_contract_resubmitting_a_payment_reference_is_processed_once', async () => {
      harness.arrangePayOutcome(successStatuses[0]);
      const request = payRequest(harness, 'PAY-ONCE');

      const first = await captureAsync(() => harness.adapter.pay(request));
      const second = await captureAsync(() => harness.adapter.pay(request));

      expect(first.kind).toBe('value');
      expect(second).toEqual(first);
      expect(harness.processedCount('PAY-ONCE')).toBe(1);
    });

    it('test_contract_unavailable_biller_reports_unavailable_everywhere', async () => {
      harness.arrangeUnavailable();

      const available = await captureAsync(() => harness.adapter.isAvailable());
      const paid = await captureAsync(() =>
        harness.adapter.pay(payRequest(harness, 'PAY-DOWN')),
      );
      const status = await captureAsync(() =>
        harness.adapter.queryStatus({
          billerCode: harness.adapter.billerCode,
          paymentReference: 'PAY-DOWN',
        }),
      );

      expect(available).toEqual({ kind: 'value', value: false });
      expect(paid).toEqual({ kind: 'value', value: { status: 'UNAVAILABLE' } });
      expect(status.kind).toBe('error');
      if (status.kind === 'error') {
        expect((status.error as BillerError).code).toBe(
          ErrorCode.BILLER_UNAVAILABLE,
        );
      }
      expect(harness.processedCount('PAY-DOWN')).toBe(0);
    });

    it('test_contract_query_status_for_an_unknown_reference_is_not_found', async () => {
      const outcome = await captureAsync(() =>
        harness.adapter.queryStatus({
          billerCode: harness.adapter.billerCode,
          paymentReference: 'PAY-NEVER-SENT',
        }),
      );

      expect(outcome).toEqual({
        kind: 'value',
        value: { status: 'NOT_FOUND' },
      });
    });

    it('test_contract_query_status_after_a_confirmed_payment_is_confirmed', async () => {
      if (!payOutcomes.includes('CONFIRMED')) {
        return;
      }
      harness.arrangePayOutcome('CONFIRMED');
      await harness.adapter.pay(payRequest(harness, 'PAY-QS'));

      const outcome = await captureAsync(() =>
        harness.adapter.queryStatus({
          billerCode: harness.adapter.billerCode,
          paymentReference: 'PAY-QS',
        }),
      );

      expectValue(outcome);
      if (outcome.kind === 'value') {
        expect(outcome.value.status).toBe('CONFIRMED');
      }
    });
  });
}
