import { Money } from '../../src/shared';
import { BillerError } from '../../src/modules/biller-integration/domain/biller-error';
import {
  BillerInquiryResult,
  BillerPayOutcome,
  BillerStatusResult,
} from '../../src/modules/biller-integration/domain/biller.model';
import { BillerAdapter } from '../../src/modules/biller-integration/ports/biller-adapter.port';
import { ErrorCode } from '../../src/shared';

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

// Lets already-started calls reach their next await.
export const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

export function unavailableError(): BillerError {
  return new BillerError(ErrorCode.BILLER_UNAVAILABLE, {
    billerCode: 'SCRIPTED',
    operation: 'inquiry',
  });
}

export function notFoundError(): BillerError {
  return new BillerError(ErrorCode.BILL_NOT_FOUND, {
    billerCode: 'SCRIPTED',
    operation: 'inquiry',
  });
}

export interface Gate {
  readonly wait: Promise<void>;
  open(): void;
}

export function gate(): Gate {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

const BILL: BillerInquiryResult = {
  billerCode: 'SCRIPTED',
  billReference: 'BILL-1',
  customerName: null,
  amountDue: Money.fromString('10.00'),
};

// An adapter whose every answer a test decides, that counts its calls and the
// most calls it ever served at once.
export class ScriptedBillerAdapter implements BillerAdapter {
  inquiryCalls = 0;
  payCalls = 0;
  statusCalls = 0;
  probeCalls = 0;
  maxPayInFlight = 0;
  private payInFlight = 0;

  inquiryBehavior: () => Promise<BillerInquiryResult> = () => Promise.resolve(BILL);
  payBehavior: () => Promise<BillerPayOutcome> = () =>
    Promise.resolve({ status: 'CONFIRMED', billerTransactionId: 'TX-1' });
  statusBehavior: () => Promise<BillerStatusResult> = () =>
    Promise.resolve({ status: 'PENDING' });
  probeBehavior: () => Promise<boolean> = () => Promise.resolve(true);

  constructor(readonly billerCode: string = 'SCRIPTED') {}

  inquiry(): Promise<BillerInquiryResult> {
    this.inquiryCalls += 1;
    return this.inquiryBehavior();
  }

  async pay(): Promise<BillerPayOutcome> {
    this.payCalls += 1;
    this.payInFlight += 1;
    this.maxPayInFlight = Math.max(this.maxPayInFlight, this.payInFlight);
    try {
      return await this.payBehavior();
    } finally {
      this.payInFlight -= 1;
    }
  }

  queryStatus(): Promise<BillerStatusResult> {
    this.statusCalls += 1;
    return this.statusBehavior();
  }

  isAvailable(): Promise<boolean> {
    this.probeCalls += 1;
    return this.probeBehavior();
  }
}
