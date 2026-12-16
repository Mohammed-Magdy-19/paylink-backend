import { Money } from '../../../shared/money/money';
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

// Stub for the red stage of C2a: the tests fail until the green commit.
export class FakeBillerAdapter implements BillerAdapter {
  readonly billerCode: BillerCode;

  constructor(billerCode: BillerCode, options: FakeBillerOptions = {}) {
    this.billerCode = billerCode;
    void options;
  }

  get payRequests(): readonly BillerPayRequest[] {
    throw new Error('not implemented');
  }

  addBill(fields: BillerFields, bill: FakeBill): this {
    void fields;
    void bill;
    throw new Error('not implemented');
  }

  willPay(outcome: BillerPayOutcome): this {
    void outcome;
    throw new Error('not implemented');
  }

  setAvailable(available: boolean): void {
    void available;
    throw new Error('not implemented');
  }

  setStatus(paymentReference: string, result: BillerStatusResult): void {
    void paymentReference;
    void result;
    throw new Error('not implemented');
  }

  processedCount(paymentReference: string): number {
    void paymentReference;
    throw new Error('not implemented');
  }

  inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    void request;
    return Promise.reject(new Error('not implemented'));
  }

  pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    void request;
    return Promise.reject(new Error('not implemented'));
  }

  queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult> {
    void request;
    return Promise.reject(new Error('not implemented'));
  }

  isAvailable(): Promise<boolean> {
    return Promise.reject(new Error('not implemented'));
  }
}
