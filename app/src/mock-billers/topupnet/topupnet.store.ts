import { Injectable } from '@nestjs/common';
import { TopUpRequestDto } from './topupnet.dto';

export type TopUpStatus = 'accepted' | 'success' | 'failed';

export interface TopUpRecord {
  paymentReference: string;
  // null when TopUpNet refused the request synchronously (no biller transaction).
  billerTxId: string | null;
  amount: string;
  currency: string;
  callbackUrl: string;
  status: TopUpStatus;
  reasonCode: string | null;
}

// In-memory top-ups of the TopUpNet mock, keyed by payment reference so a
// repeated reference is answered with the first biller transaction.
@Injectable()
export class TopUpNetStore {
  private readonly records = new Map<string, TopUpRecord>();
  private nextRequestNumber = 88412;
  private nextCallbackNumber = 991024;

  find(paymentReference: string): TopUpRecord | undefined {
    return this.records.get(paymentReference);
  }

  accept(dto: TopUpRequestDto): TopUpRecord {
    const record: TopUpRecord = {
      paymentReference: dto.paymentReference,
      billerTxId: `TN-REQ-${this.nextRequestNumber++}`,
      amount: dto.amount,
      currency: dto.currency,
      callbackUrl: dto.callbackUrl,
      status: 'accepted',
      reasonCode: null,
    };
    this.records.set(record.paymentReference, record);
    return record;
  }

  refuse(dto: TopUpRequestDto, reasonCode: string): TopUpRecord {
    const record: TopUpRecord = {
      paymentReference: dto.paymentReference,
      billerTxId: null,
      amount: dto.amount,
      currency: dto.currency,
      callbackUrl: dto.callbackUrl,
      status: 'failed',
      reasonCode,
    };
    this.records.set(record.paymentReference, record);
    return record;
  }

  finish(paymentReference: string, status: 'success' | 'failed', reasonCode: string | null): void {
    const record = this.records.get(paymentReference);
    if (record) {
      record.status = status;
      record.reasonCode = reasonCode;
    }
  }

  nextCallbackId(): string {
    return `TN-CB-${this.nextCallbackNumber++}`;
  }
}
