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

// Wraps one biller's adapter with a circuit breaker, a bulkhead and a retry for
// the reads (plan section 6.2). A decorator, so the port does not change.
export class ResilientBillerAdapter implements BillerAdapter {
  readonly billerCode: BillerCode;

  constructor(
    private readonly inner: BillerAdapter,
    private readonly config: BillerResilienceConfig,
  ) {
    this.billerCode = inner.billerCode;
  }

  inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    return Promise.reject(new Error(`not implemented: ${request.billerCode}`));
  }

  pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    return Promise.reject(new Error(`not implemented: ${request.billerCode}`));
  }

  queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult> {
    return Promise.reject(new Error(`not implemented: ${request.billerCode}`));
  }

  isAvailable(): Promise<boolean> {
    return Promise.reject(new Error(`not implemented: ${this.config.maxConcurrent}`));
  }
}
