import { ErrorCode, Money } from '../../src/shared';
import { BillerError } from '../../src/modules/biller-integration/domain/biller-error';
import {
  BillerPayOutcome,
  BillerPayRequest,
  BillerPayStatus,
} from '../../src/modules/biller-integration/domain/biller.model';
import { FakeBillerAdapter } from '../../src/modules/biller-integration/infrastructure/fake-biller-adapter';
import {
  BillerResilienceConfig,
  ResilientBillerAdapter,
} from '../../src/modules/biller-integration/resilience/resilient-biller-adapter';
import { describeBillerAdapterContract } from './biller-adapter.contract';
import { captureAsync } from './capture-async';
import {
  gate,
  notFoundError,
  ScriptedBillerAdapter,
  sleep,
  tick,
  unavailableError,
} from './scripted-biller-adapter';

const HALF_OPEN_MS = 60;

function config(overrides: Partial<BillerResilienceConfig> = {}): BillerResilienceConfig {
  return {
    maxConcurrent: 4,
    queueSize: 0,
    breakerFailureThreshold: 3,
    breakerHalfOpenAfterMs: HALF_OPEN_MS,
    retryAttempts: 2,
    retryBaseDelayMs: 5,
    ...overrides,
  };
}

function payRequest(reference = 'PAY-1'): BillerPayRequest {
  return {
    billerCode: 'SCRIPTED',
    paymentReference: reference,
    idempotencyKey: '6b2f6c1a-9b41-4a7e-8c1e-22c9a1100001',
    fields: { meterNumber: '123456' },
    amount: Money.fromString('10.00'),
  };
}

const INQUIRY = { billerCode: 'SCRIPTED', fields: { meterNumber: '123456' } };
const STATUS = { billerCode: 'SCRIPTED', paymentReference: 'PAY-1' };

function wrap(
  overrides: Partial<BillerResilienceConfig> = {},
): { scripted: ScriptedBillerAdapter; resilient: ResilientBillerAdapter } {
  const scripted = new ScriptedBillerAdapter();
  return { scripted, resilient: new ResilientBillerAdapter(scripted, config(overrides)) };
}

async function billerErrorCode(promise: () => Promise<unknown>): Promise<unknown> {
  const outcome = await captureAsync(promise);
  return outcome.kind === 'error' && outcome.error instanceof BillerError
    ? outcome.error.code
    : outcome;
}

// Opens the circuit: three payments that may or may not have reached the biller.
async function openTheCircuit(
  scripted: ScriptedBillerAdapter,
  resilient: ResilientBillerAdapter,
): Promise<void> {
  scripted.payBehavior = () => Promise.resolve({ status: 'UNKNOWN' });
  for (let i = 0; i < 3; i += 1) {
    await resilient.pay(payRequest(`PAY-OPEN-${i}`));
  }
}

describe('ResilientBillerAdapter keeps the BillerAdapter contract', () => {
  const OUTCOMES: Record<BillerPayStatus, BillerPayOutcome> = {
    CONFIRMED: { status: 'CONFIRMED', billerTransactionId: 'TX-CONFIRMED' },
    ACCEPTED: { status: 'ACCEPTED', billerTransactionId: 'TX-ACCEPTED' },
    REFUSED: { status: 'REFUSED', reason: 'INVALID_ACCOUNT' },
    UNAVAILABLE: { status: 'UNAVAILABLE' },
    UNKNOWN: { status: 'UNKNOWN' },
  };

  describeBillerAdapterContract('ResilientBillerAdapter around the fake', () => {
    const fake = new FakeBillerAdapter('FAKEBILLER');
    const fields = { meterNumber: '123456' };
    fake.addBill(fields, {
      billReference: 'BILL-1',
      customerName: 'Mona Adel',
      amountDue: Money.fromString('122.50'),
    });
    return {
      adapter: new ResilientBillerAdapter(fake, config({ breakerFailureThreshold: 10 })),
      supportsInquiry: true,
      knownBillFields: fields,
      unknownBillFields: { meterNumber: '000000' },
      arrangePayOutcome: (status) => {
        fake.willPay(OUTCOMES[status]);
      },
      arrangeUnavailable: () => {
        fake.setAvailable(false);
      },
      processedCount: (reference) => fake.processedCount(reference),
    };
  });
});

describe('ResilientBillerAdapter retry (inquiry and queryStatus only)', () => {
  it('test_inquiry_is_retried_after_biller_unavailable_until_it_succeeds', async () => {
    const { scripted, resilient } = wrap({ breakerFailureThreshold: 10 });
    let attempt = 0;
    scripted.inquiryBehavior = () => {
      attempt += 1;
      return attempt < 3 ? Promise.reject(unavailableError()) : Promise.resolve({
        billerCode: 'SCRIPTED',
        billReference: 'BILL-OK',
        customerName: null,
        amountDue: Money.fromString('10.00'),
      });
    };

    const result = await resilient.inquiry(INQUIRY);

    expect(result.billReference).toBe('BILL-OK');
    expect(scripted.inquiryCalls).toBe(3);
  });

  it('test_inquiry_gives_up_after_the_configured_attempts', async () => {
    const { scripted, resilient } = wrap({ breakerFailureThreshold: 10, retryAttempts: 2 });
    scripted.inquiryBehavior = () => Promise.reject(unavailableError());

    const code = await billerErrorCode(() => resilient.inquiry(INQUIRY));

    expect(code).toBe(ErrorCode.BILLER_UNAVAILABLE);
    expect(scripted.inquiryCalls).toBe(3);
  });

  it('test_retry_waits_between_attempts', async () => {
    const { scripted, resilient } = wrap({
      breakerFailureThreshold: 10,
      retryAttempts: 1,
      retryBaseDelayMs: 40,
    });
    scripted.inquiryBehavior = () => Promise.reject(unavailableError());
    const started = Date.now();

    await captureAsync(() => resilient.inquiry(INQUIRY));

    expect(Date.now() - started).toBeGreaterThanOrEqual(30);
  });

  it('test_inquiry_bill_not_found_is_not_retried', async () => {
    const { scripted, resilient } = wrap({ breakerFailureThreshold: 10 });
    scripted.inquiryBehavior = () => Promise.reject(notFoundError());

    const code = await billerErrorCode(() => resilient.inquiry(INQUIRY));

    expect(code).toBe(ErrorCode.BILL_NOT_FOUND);
    expect(scripted.inquiryCalls).toBe(1);
  });

  it('test_query_status_is_retried_after_biller_unavailable', async () => {
    const { scripted, resilient } = wrap({ breakerFailureThreshold: 10 });
    let attempt = 0;
    scripted.statusBehavior = () => {
      attempt += 1;
      return attempt < 2
        ? Promise.reject(unavailableError())
        : Promise.resolve({ status: 'CONFIRMED', billerTransactionId: 'TX-9' });
    };

    expect(await resilient.queryStatus(STATUS)).toEqual({
      status: 'CONFIRMED',
      billerTransactionId: 'TX-9',
    });
    expect(scripted.statusCalls).toBe(2);
  });

  it.each(['UNAVAILABLE', 'UNKNOWN'] as const)(
    'test_payment_submit_is_never_retried_after_%s',
    async (status) => {
      const { scripted, resilient } = wrap({ breakerFailureThreshold: 10, retryAttempts: 5 });
      scripted.payBehavior = () => Promise.resolve({ status });

      const outcome = await resilient.pay(payRequest());

      expect(outcome).toEqual({ status });
      expect(scripted.payCalls).toBe(1);
    },
  );

  it('test_retry_stops_when_the_circuit_opens', async () => {
    const { scripted, resilient } = wrap({ breakerFailureThreshold: 3, retryAttempts: 6 });
    scripted.inquiryBehavior = () => Promise.reject(unavailableError());

    const code = await billerErrorCode(() => resilient.inquiry(INQUIRY));

    expect(code).toBe(ErrorCode.BILLER_UNAVAILABLE);
    expect(scripted.inquiryCalls).toBe(3);
  });
});

describe('ResilientBillerAdapter circuit breaker', () => {
  it('test_circuit_opens_after_the_configured_consecutive_failures', async () => {
    const { scripted, resilient } = wrap();

    await openTheCircuit(scripted, resilient);

    expect(await resilient.isAvailable()).toBe(false);
  });

  it('test_open_circuit_refuses_a_payment_before_anything_is_sent', async () => {
    const { scripted, resilient } = wrap();
    await openTheCircuit(scripted, resilient);
    const callsBefore = scripted.payCalls;

    const outcome = await resilient.pay(payRequest('PAY-REFUSED-BY-CIRCUIT'));

    expect(outcome).toEqual({ status: 'UNAVAILABLE' });
    expect(scripted.payCalls).toBe(callsBefore);
  });

  it('test_open_circuit_refuses_reads_without_calling_the_biller', async () => {
    const { scripted, resilient } = wrap();
    await openTheCircuit(scripted, resilient);

    expect(await billerErrorCode(() => resilient.inquiry(INQUIRY))).toBe(
      ErrorCode.BILLER_UNAVAILABLE,
    );
    expect(await billerErrorCode(() => resilient.queryStatus(STATUS))).toBe(
      ErrorCode.BILLER_UNAVAILABLE,
    );
    expect(scripted.inquiryCalls).toBe(0);
    expect(scripted.statusCalls).toBe(0);
  });

  it('test_an_open_circuit_does_not_probe_the_biller_before_the_half_open_delay', async () => {
    const { scripted, resilient } = wrap();
    await openTheCircuit(scripted, resilient);

    await resilient.isAvailable();

    expect(scripted.probeCalls).toBe(0);
  });

  it.each([
    ['biller unavailable on a read', async (s: ScriptedBillerAdapter, r: ResilientBillerAdapter) => {
      s.inquiryBehavior = () => Promise.reject(unavailableError());
      await captureAsync(() => r.inquiry(INQUIRY));
    }],
    ['payment unavailable', async (s: ScriptedBillerAdapter, r: ResilientBillerAdapter) => {
      s.payBehavior = () => Promise.resolve({ status: 'UNAVAILABLE' });
      await r.pay(payRequest());
    }],
    ['payment unknown', async (s: ScriptedBillerAdapter, r: ResilientBillerAdapter) => {
      s.payBehavior = () => Promise.resolve({ status: 'UNKNOWN' });
      await r.pay(payRequest());
    }],
  ])('test_%s_counts_toward_opening_the_circuit', async (_name, fail) => {
    const { scripted, resilient } = wrap({ retryAttempts: 0 });

    for (let i = 0; i < 3; i += 1) {
      await fail(scripted, resilient);
    }

    expect(await resilient.isAvailable()).toBe(false);
  });

  it('test_refusals_and_not_found_never_open_the_circuit', async () => {
    const { scripted, resilient } = wrap();
    scripted.payBehavior = () => Promise.resolve({ status: 'REFUSED', reason: 'OTHER' });
    scripted.inquiryBehavior = () => Promise.reject(notFoundError());
    scripted.statusBehavior = () => Promise.resolve({ status: 'NOT_FOUND' });

    for (let i = 0; i < 10; i += 1) {
      await resilient.pay(payRequest(`PAY-${i}`));
      await captureAsync(() => resilient.inquiry(INQUIRY));
      await resilient.queryStatus(STATUS);
    }

    expect(await resilient.isAvailable()).toBe(true);
    expect(scripted.payCalls).toBe(10);
  });

  it('test_a_success_resets_the_consecutive_failure_count', async () => {
    const { scripted, resilient } = wrap();
    const results: BillerPayOutcome[] = [
      { status: 'UNKNOWN' },
      { status: 'UNKNOWN' },
      { status: 'CONFIRMED', billerTransactionId: 'TX' },
      { status: 'UNKNOWN' },
      { status: 'UNKNOWN' },
    ];
    let index = 0;
    scripted.payBehavior = () => Promise.resolve(results[index++]);

    for (let i = 0; i < results.length; i += 1) {
      await resilient.pay(payRequest(`PAY-${i}`));
    }

    expect(await resilient.isAvailable()).toBe(true);
  });

  it('test_a_healthy_probe_does_not_hide_failing_payments', async () => {
    const { scripted, resilient } = wrap();
    scripted.payBehavior = () => Promise.resolve({ status: 'UNKNOWN' });
    scripted.probeBehavior = () => Promise.resolve(true);

    for (let i = 0; i < 3; i += 1) {
      expect(await resilient.isAvailable()).toBe(true);
      await resilient.pay(payRequest(`PAY-${i}`));
    }

    expect(await resilient.isAvailable()).toBe(false);
  });

  it('test_circuit_half_opens_and_closes_when_the_probe_succeeds', async () => {
    const { scripted, resilient } = wrap();
    await openTheCircuit(scripted, resilient);
    await sleep(HALF_OPEN_MS + 30);
    scripted.probeBehavior = () => Promise.resolve(true);
    scripted.payBehavior = () => Promise.resolve({ status: 'CONFIRMED', billerTransactionId: 'TX-AGAIN' });

    expect(await resilient.isAvailable()).toBe(true);
    const outcome = await resilient.pay(payRequest('PAY-AFTER-RECOVERY'));

    expect(scripted.probeCalls).toBe(1);
    expect(outcome).toEqual({ status: 'CONFIRMED', billerTransactionId: 'TX-AGAIN' });
  });

  it('test_circuit_stays_open_when_the_half_open_probe_fails', async () => {
    const { scripted, resilient } = wrap();
    await openTheCircuit(scripted, resilient);
    await sleep(HALF_OPEN_MS + 30);
    scripted.probeBehavior = () => Promise.resolve(false);
    const callsBefore = scripted.payCalls;

    expect(await resilient.isAvailable()).toBe(false);
    const outcome = await resilient.pay(payRequest('PAY-STILL-OPEN'));

    expect(outcome).toEqual({ status: 'UNAVAILABLE' });
    expect(scripted.payCalls).toBe(callsBefore);
  });

  it('test_circuit_state_is_per_biller_one_open_circuit_does_not_affect_another', async () => {
    const first = wrap();
    const second = wrap();

    await openTheCircuit(first.scripted, first.resilient);

    expect(await first.resilient.isAvailable()).toBe(false);
    expect(await second.resilient.isAvailable()).toBe(true);
    expect(await second.resilient.pay(payRequest())).toEqual({
      status: 'CONFIRMED',
      billerTransactionId: 'TX-1',
    });
  });

  it('test_programming_errors_pass_through_and_never_count_as_biller_failures', async () => {
    const { scripted, resilient } = wrap();
    scripted.payBehavior = () => Promise.reject(new Error('requires fields.billReference'));

    for (let i = 0; i < 5; i += 1) {
      const outcome = await captureAsync(() => resilient.pay(payRequest(`PAY-${i}`)));
      expect(outcome.kind).toBe('error');
    }

    expect(await resilient.isAvailable()).toBe(true);
  });
});

describe('ResilientBillerAdapter bulkhead (semaphore)', () => {
  it('test_semaphore_limits_concurrent_payments_to_the_configured_number', async () => {
    const { scripted, resilient } = wrap({ maxConcurrent: 2, queueSize: 0 });
    const hold = gate();
    scripted.payBehavior = async () => {
      await hold.wait;
      return { status: 'CONFIRMED', billerTransactionId: 'TX' };
    };

    const first = resilient.pay(payRequest('PAY-A'));
    const second = resilient.pay(payRequest('PAY-B'));
    await tick();
    const third = await resilient.pay(payRequest('PAY-C'));
    hold.open();
    await Promise.all([first, second]);

    expect(third).toEqual({ status: 'UNAVAILABLE' });
    expect(scripted.payCalls).toBe(2);
    expect(scripted.maxPayInFlight).toBe(2);
  });

  it('test_a_queued_call_runs_when_a_slot_frees_and_a_full_queue_is_refused', async () => {
    const { scripted, resilient } = wrap({ maxConcurrent: 1, queueSize: 1 });
    const hold = gate();
    scripted.payBehavior = async () => {
      await hold.wait;
      return { status: 'CONFIRMED', billerTransactionId: 'TX' };
    };

    const running = resilient.pay(payRequest('PAY-A'));
    await tick();
    const queued = resilient.pay(payRequest('PAY-B'));
    await tick();
    const refused = await resilient.pay(payRequest('PAY-C'));
    const callsWhileHeld = scripted.payCalls;
    hold.open();
    const [first, second] = await Promise.all([running, queued]);

    expect(refused).toEqual({ status: 'UNAVAILABLE' });
    expect(callsWhileHeld).toBe(1);
    expect(first.status).toBe('CONFIRMED');
    expect(second.status).toBe('CONFIRMED');
    expect(scripted.payCalls).toBe(2);
    expect(scripted.maxPayInFlight).toBe(1);
  });

  it('test_a_full_bulkhead_makes_reads_fail_fast_with_biller_unavailable', async () => {
    const { scripted, resilient } = wrap({ maxConcurrent: 1, queueSize: 0 });
    const hold = gate();
    scripted.inquiryBehavior = async () => {
      await hold.wait;
      return {
        billerCode: 'SCRIPTED',
        billReference: 'B',
        customerName: null,
        amountDue: Money.fromString('1.00'),
      };
    };

    const running = resilient.inquiry(INQUIRY);
    await tick();
    const code = await billerErrorCode(() => resilient.inquiry(INQUIRY));
    hold.open();
    await running;

    expect(code).toBe(ErrorCode.BILLER_UNAVAILABLE);
    expect(scripted.inquiryCalls).toBe(1);
  });

  it('test_a_full_bulkhead_is_load_not_a_biller_failure_so_it_does_not_open_the_circuit', async () => {
    const { scripted, resilient } = wrap({ maxConcurrent: 1, queueSize: 0 });
    const hold = gate();
    scripted.payBehavior = async () => {
      await hold.wait;
      return { status: 'CONFIRMED', billerTransactionId: 'TX' };
    };

    const running = resilient.pay(payRequest('PAY-A'));
    await tick();
    for (let i = 0; i < 6; i += 1) {
      await resilient.pay(payRequest(`PAY-REJECTED-${i}`));
    }
    hold.open();
    await running;

    expect(await resilient.isAvailable()).toBe(true);
  });

  it('test_a_slow_biller_does_not_starve_another_biller', async () => {
    const slow = wrap({ maxConcurrent: 1, queueSize: 0 });
    const fast = wrap({ maxConcurrent: 1, queueSize: 0 });
    const hold = gate();
    slow.scripted.payBehavior = async () => {
      await hold.wait;
      return { status: 'CONFIRMED', billerTransactionId: 'SLOW' };
    };

    const stuck = slow.resilient.pay(payRequest('PAY-SLOW'));
    await tick();
    const refusedBySlow = await slow.resilient.pay(payRequest('PAY-SLOW-2'));
    const servedByFast = await fast.resilient.pay(payRequest('PAY-FAST'));
    hold.open();
    await stuck;

    expect(refusedBySlow).toEqual({ status: 'UNAVAILABLE' });
    expect(servedByFast).toEqual({ status: 'CONFIRMED', billerTransactionId: 'TX-1' });
  });
});
