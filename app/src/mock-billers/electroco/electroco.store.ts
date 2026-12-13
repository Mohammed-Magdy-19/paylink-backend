import { Injectable } from '@nestjs/common';
import { ElectroCoPayDto } from './electroco.dto';

export interface ElectroCoPaymentRecord {
  paymentReference: string;
  status: 'CONFIRMED' | 'REFUSED';
  amount: string;
  currency: string;
  // Present when the payment was confirmed.
  billerTxId?: string;
  confirmedAtUtc?: string;
  // Present when the payment was refused.
  errorCode?: string;
}

// In-memory payments of the ElectroCo mock, keyed by payment reference so a
// repeated reference is answered with the first result and never charged twice.
@Injectable()
export class ElectroCoStore {
  private readonly records = new Map<string, ElectroCoPaymentRecord>();
  private nextTransactionNumber = 774920;

  find(paymentReference: string): ElectroCoPaymentRecord | undefined {
    return this.records.get(paymentReference);
  }

  confirm(dto: ElectroCoPayDto): ElectroCoPaymentRecord {
    const record: ElectroCoPaymentRecord = {
      paymentReference: dto.paymentReference,
      status: 'CONFIRMED',
      amount: dto.amount,
      currency: dto.currency,
      billerTxId: `EL-TX-${this.nextTransactionNumber++}`,
      confirmedAtUtc: new Date().toISOString(),
    };
    this.records.set(record.paymentReference, record);
    return record;
  }

  refuse(dto: ElectroCoPayDto, errorCode: string): ElectroCoPaymentRecord {
    const record: ElectroCoPaymentRecord = {
      paymentReference: dto.paymentReference,
      status: 'REFUSED',
      amount: dto.amount,
      currency: dto.currency,
      errorCode,
    };
    this.records.set(record.paymentReference, record);
    return record;
  }
}
