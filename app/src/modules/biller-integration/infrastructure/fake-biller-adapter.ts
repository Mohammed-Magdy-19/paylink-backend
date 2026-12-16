import { ErrorCode } from '../../../shared/errors/error-code';
import { Money } from '../../../shared/money/money';
import { BillerError } from '../domain/biller-error';
import {
  BillerCode,
  BillerFields,
  BillerInquiryRequest,
  BillerInquiryResult,
  BillerPayOutcome,
  BillerPayRequest,
  BillerStatusRequest,
  BillerStatusResult,
} from '../domain/biller.model';
import { BillerAdapter } from '../ports/biller-adapter.port';

export interface FakeBillerOptions {
  // false models a biller with no live inquiry (NetCo, TopUpNet). Default true.
  readonly supportsInquiry?: boolean;
}

export interface FakeBill {
  readonly billReference: string;
  readonly customerName: string | null;
  readonly amountDue: Money;
}

function fieldsKey(fields: BillerFields): string {
  return JSON.stringify(
    Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

// An in-memory, scriptable BillerAdapter so that pay-bill orchestration (B4a)
// can be built and tested before the real adapters (C2b) exist. It is part of
// the public entry on purpose (Q36); no configuration selects it.
export class FakeBillerAdapter implements BillerAdapter {
  readonly billerCode: BillerCode;

  private readonly supportsInquiry: boolean;
  private readonly bills = new Map<string, FakeBill>();
  private readonly scripted: BillerPayOutcome[] = [];
  // The first outcome per paymentReference. A resubmission replays it.
  private readonly outcomes = new Map<string, BillerPayOutcome>();
  private readonly statusOverrides = new Map<string, BillerStatusResult>();
  private readonly processed = new Map<string, number>();
  private readonly requests: BillerPayRequest[] = [];
  private available = true;
  private transactionCounter = 0;

  constructor(billerCode: BillerCode, options: FakeBillerOptions = {}) {
    this.billerCode = billerCode;
    this.supportsInquiry = options.supportsInquiry ?? true;
  }

  // A snapshot, oldest first, including resubmissions.
  get payRequests(): readonly BillerPayRequest[] {
    return [...this.requests];
  }

  addBill(fields: BillerFields, bill: FakeBill): this {
    this.bills.set(fieldsKey(fields), bill);
    return this;
  }

  // Queues the outcome of the next new payment. Outcomes are used in order;
  // with none queued a payment is CONFIRMED.
  willPay(outcome: BillerPayOutcome): this {
    this.scripted.push(outcome);
    return this;
  }

  setAvailable(available: boolean): void {
    this.available = available;
  }

  // Forces what queryStatus reports for a payment, for example to resolve an
  // UNKNOWN payment later.
  setStatus(paymentReference: string, result: BillerStatusResult): void {
    this.statusOverrides.set(paymentReference, result);
  }

  // How many times the biller processed this payment: 1 once the submission
  // reached it (any outcome except UNAVAILABLE), never more.
  processedCount(paymentReference: string): number {
    return this.processed.get(paymentReference) ?? 0;
  }

  inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    this.assertAddressedToThisBiller(request.billerCode);
    if (!this.available) {
      return Promise.reject(this.error(ErrorCode.BILLER_UNAVAILABLE, 'inquiry'));
    }
    if (!this.supportsInquiry) {
      return Promise.reject(this.error(ErrorCode.NO_LIVE_INQUIRY, 'inquiry'));
    }
    const bill = this.bills.get(fieldsKey(request.fields));
    if (bill === undefined) {
      return Promise.reject(this.error(ErrorCode.BILL_NOT_FOUND, 'inquiry'));
    }
    return Promise.resolve({ billerCode: this.billerCode, ...bill });
  }

  pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    this.assertAddressedToThisBiller(request.billerCode);
    this.requests.push(request);

    const replay = this.outcomes.get(request.paymentReference);
    if (replay !== undefined) {
      return Promise.resolve(replay);
    }
    if (!this.available) {
      // Certainly not accepted, so it is not remembered: a later submission of
      // the same reference is a fresh one.
      return Promise.resolve({ status: 'UNAVAILABLE' });
    }

    const outcome = this.scripted.shift() ?? this.confirmed();
    this.outcomes.set(request.paymentReference, outcome);
    if (outcome.status !== 'UNAVAILABLE') {
      this.processed.set(request.paymentReference, 1);
    }
    return Promise.resolve(outcome);
  }

  queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult> {
    this.assertAddressedToThisBiller(request.billerCode);
    if (!this.available) {
      return Promise.reject(
        this.error(ErrorCode.BILLER_UNAVAILABLE, 'queryStatus'),
      );
    }
    const override = this.statusOverrides.get(request.paymentReference);
    if (override !== undefined) {
      return Promise.resolve(override);
    }
    const outcome = this.outcomes.get(request.paymentReference);
    return Promise.resolve(
      outcome === undefined ? { status: 'NOT_FOUND' } : this.derive(outcome),
    );
  }

  isAvailable(): Promise<boolean> {
    return Promise.resolve(this.available);
  }

  private confirmed(): BillerPayOutcome {
    this.transactionCounter += 1;
    return {
      status: 'CONFIRMED',
      billerTransactionId: `FAKE-TX-${this.transactionCounter}`,
    };
  }

  // What a real biller would report afterwards for each pay outcome. UNKNOWN
  // maps to PENDING: the fake never claims a failure it cannot know about.
  private derive(outcome: BillerPayOutcome): BillerStatusResult {
    switch (outcome.status) {
      case 'CONFIRMED':
        return {
          status: 'CONFIRMED',
          billerTransactionId: outcome.billerTransactionId,
        };
      case 'REFUSED':
        return { status: 'REFUSED', reason: outcome.reason };
      case 'ACCEPTED':
      case 'UNKNOWN':
        return { status: 'PENDING' };
      case 'UNAVAILABLE':
        return { status: 'NOT_FOUND' };
    }
  }

  private error(
    code:
      | ErrorCode.BILLER_UNAVAILABLE
      | ErrorCode.NO_LIVE_INQUIRY
      | ErrorCode.BILL_NOT_FOUND,
    operation: 'inquiry' | 'queryStatus',
  ): BillerError {
    return new BillerError(code, { billerCode: this.billerCode, operation });
  }

  // Routing a request to the wrong adapter is a programming error, not a
  // biller result, so it is a plain Error and never a BillerError.
  private assertAddressedToThisBiller(billerCode: BillerCode): void {
    if (billerCode !== this.billerCode) {
      throw new Error(
        `Request for biller ${billerCode} sent to adapter ${this.billerCode}`,
      );
    }
  }
}
