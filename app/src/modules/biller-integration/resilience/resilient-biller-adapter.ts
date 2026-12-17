import {
  bulkhead,
  CircuitState,
  circuitBreaker,
  ConsecutiveBreaker,
  ConstantBackoff,
  handleWhen,
  isBrokenCircuitError,
  isBulkheadRejectedError,
  retry,
  wrap,
} from 'cockatiel';
import { ErrorCode } from '../../../shared/errors/error-code';
import { BillerError, BillerOperation } from '../domain/biller-error';
import {
  BillerCode,
  BillerInquiryRequest,
  BillerInquiryResult,
  BillerPayOutcome,
  BillerPayRequest,
  BillerStatusRequest,
  BillerStatusResult,
} from '../domain/biller.model';
import { BillerAdapter } from '../ports/biller-adapter.port';

// Every number comes from configuration, never from code (AGENTS.md rule 5).
export interface BillerResilienceConfig {
  // Calls to this biller that may run at the same time (bulkhead / semaphore).
  readonly maxConcurrent: number;
  // Calls that may wait for a free slot; 0 refuses at once when full.
  readonly queueSize: number;
  // Consecutive failures that open the circuit.
  readonly breakerFailureThreshold: number;
  // How long the circuit stays open before one trial call is allowed.
  readonly breakerHalfOpenAfterMs: number;
  // Extra attempts for inquiry and queryStatus. Never used for pay.
  readonly retryAttempts: number;
  readonly retryBaseDelayMs: number;
}

// A pay that the biller did not confirm or refuse. It is thrown inside the
// breaker only so the failure is counted, then turned back into its outcome.
class PayNotConfirmed extends Error {
  constructor(readonly outcome: BillerPayOutcome) {
    super(`payment not confirmed: ${outcome.status}`);
  }
}

class ProbeFailed extends Error {
  constructor() {
    super('health probe failed');
  }
}

function isBillerUnavailable(error: unknown): boolean {
  return error instanceof BillerError && error.code === ErrorCode.BILLER_UNAVAILABLE;
}

// What counts against the circuit (Q44): a biller that cannot be reached or did
// not answer. A refusal or "not found" means the biller answered, so it does not.
function isBillerFailure(error: unknown): boolean {
  return (
    isBillerUnavailable(error) ||
    error instanceof PayNotConfirmed ||
    error instanceof ProbeFailed
  );
}

// Wraps one biller's adapter with a circuit breaker, a bulkhead and a retry for
// the reads (plan section 6.2). A decorator, so the port does not change.
//
// - pay is never retried: a payment is sent once (AGENTS.md rule 9). When the
//   circuit is open or the bulkhead is full, pay returns UNAVAILABLE without
//   sending anything, which is safe to refuse (rule 10, Q45).
// - inquiry and queryStatus are retried on BILLER_UNAVAILABLE, nothing else.
export class ResilientBillerAdapter implements BillerAdapter {
  readonly billerCode: BillerCode;

  private readonly breaker;
  private readonly reads;
  private readonly writes;

  constructor(
    private readonly inner: BillerAdapter,
    config: BillerResilienceConfig,
  ) {
    this.billerCode = inner.billerCode;
    this.breaker = circuitBreaker(handleWhen(isBillerFailure), {
      halfOpenAfter: config.breakerHalfOpenAfterMs,
      breaker: new ConsecutiveBreaker(config.breakerFailureThreshold),
    });
    const slots = bulkhead(config.maxConcurrent, config.queueSize);
    // Retry sits outside the breaker, so every attempt is counted and a retry
    // stops at once when the circuit opens.
    this.reads = wrap(
      retry(handleWhen(isBillerUnavailable), {
        maxAttempts: config.retryAttempts,
        backoff: new ConstantBackoff(config.retryBaseDelayMs),
      }),
      this.breaker,
      slots,
    );
    this.writes = wrap(this.breaker, slots);
  }

  inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    return this.read('inquiry', () => this.inner.inquiry(request));
  }

  queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult> {
    return this.read('queryStatus', () => this.inner.queryStatus(request));
  }

  async pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    try {
      return await this.writes.execute(async () => {
        const outcome = await this.inner.pay(request);
        if (outcome.status === 'UNAVAILABLE' || outcome.status === 'UNKNOWN') {
          throw new PayNotConfirmed(outcome);
        }
        return outcome;
      });
    } catch (error: unknown) {
      if (error instanceof PayNotConfirmed) {
        return error.outcome;
      }
      if (isBrokenCircuitError(error) || isBulkheadRejectedError(error)) {
        return { status: 'UNAVAILABLE' };
      }
      throw error;
    }
  }

  // Never throws. While the circuit is closed it asks the biller directly and
  // does not touch the breaker, so a healthy probe cannot hide failing payments.
  // While it is open, it makes no call until the half-open delay has passed;
  // then the probe is the one trial call that closes the circuit or reopens it.
  async isAvailable(): Promise<boolean> {
    if (this.breaker.state === CircuitState.Closed) {
      return this.probe();
    }
    try {
      await this.breaker.execute(async () => {
        if (!(await this.probe())) {
          throw new ProbeFailed();
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  private async read<T>(operation: BillerOperation, call: () => Promise<T>): Promise<T> {
    try {
      return await this.reads.execute(call);
    } catch (error: unknown) {
      if (isBrokenCircuitError(error) || isBulkheadRejectedError(error)) {
        throw new BillerError(ErrorCode.BILLER_UNAVAILABLE, {
          billerCode: this.billerCode,
          operation,
          cause: error,
        });
      }
      throw error;
    }
  }

  private async probe(): Promise<boolean> {
    try {
      return await this.inner.isAvailable();
    } catch {
      return false;
    }
  }
}
