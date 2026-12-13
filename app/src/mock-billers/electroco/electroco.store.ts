import { Injectable } from '@nestjs/common';
import { ElectroCoPayDto } from './electroco.dto';

export interface ConfirmedPayment {
  status: 'CONFIRMED';
  paymentReference: string;
  amount: string;
  currency: string;
  billerTxId: string;
  confirmedAtUtc: string;
}

export interface RefusedPayment {
  status: 'REFUSED';
  paymentReference: string;
  amount: string;
  currency: string;
  errorCode: string;
}

export type ElectroCoPaymentRecord = ConfirmedPayment | RefusedPayment;

// In-memory payments of the ElectroCo mock, keyed by payment reference so a
// repeated reference is answered with the first result and never charged twice.
@Injectable()
export class ElectroCoStore {
  private readonly records = new Map<string, ElectroCoPaymentRecord>();
  private nextTransactionNumber = 774920;

  find(paymentReference: string): ElectroCoPaymentRecord | undefined {
    return this.records.get(paymentReference);
  }

  confirm(dto: ElectroCoPayDto): ConfirmedPayment {
    const record: ConfirmedPayment = {
      status: 'CONFIRMED',
      paymentReference: dto.paymentReference,
      amount: dto.amount,
      currency: dto.currency,
      billerTxId: `EL-TX-${this.nextTransactionNumber++}`,
      confirmedAtUtc: new Date().toISOString(),
    };
    this.records.set(record.paymentReference, record);
    return record;
  }

  refuse(dto: ElectroCoPayDto, errorCode: string): RefusedPayment {
    const record: RefusedPayment = {
      status: 'REFUSED',
      paymentReference: dto.paymentReference,
      amount: dto.amount,
      currency: dto.currency,
      errorCode,
    };
    this.records.set(record.paymentReference, record);
    return record;
  }
}
