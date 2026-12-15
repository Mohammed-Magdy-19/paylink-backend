import { Injectable } from '@nestjs/common';

export interface SettledPayment {
  status: 'SETTLED';
  payLinkTxRef: string;
  aquaTxId: string;
}

export interface RefusedPayment {
  status: 'REFUSED';
  payLinkTxRef: string;
  errorCode: string;
  errorDetail: string;
}

export type AquaCoPaymentRecord = SettledPayment | RefusedPayment;

// In-memory payments of the AquaCo mock, keyed by PayLinkTxRef so a repeated
// reference gets the first outcome and is never settled twice.
@Injectable()
export class AquaCoStore {
  private readonly records = new Map<string, AquaCoPaymentRecord>();
  private nextTransactionNumber = 55109;

  find(payLinkTxRef: string): AquaCoPaymentRecord | undefined {
    return this.records.get(payLinkTxRef);
  }

  settle(payLinkTxRef: string): SettledPayment {
    const record: SettledPayment = {
      status: 'SETTLED',
      payLinkTxRef,
      aquaTxId: `AQ-TX-${this.nextTransactionNumber++}`,
    };
    this.records.set(payLinkTxRef, record);
    return record;
  }

  refuse(payLinkTxRef: string, errorCode: string, errorDetail: string): RefusedPayment {
    const record: RefusedPayment = {
      status: 'REFUSED',
      payLinkTxRef,
      errorCode,
      errorDetail,
    };
    this.records.set(payLinkTxRef, record);
    return record;
  }
}
