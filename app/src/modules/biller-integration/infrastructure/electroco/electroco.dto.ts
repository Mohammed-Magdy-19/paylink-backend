import { BillerRefusalReason } from '../../domain/biller-error-code';
import { readString } from '../http/wire';

// ElectroCo v1 wire types (docs/design/billers/electroco-v1.md). They never
// leave infrastructure/: the adapter turns them into canonical models.

export interface ElectroCoBillDto {
  readonly billReference: string;
  readonly amount: string;
}

export interface ElectroCoPaymentDto {
  readonly status: string;
  readonly billerTxId: string | null;
  readonly errorCode: string | null;
}

export function readBill(data: unknown): ElectroCoBillDto | null {
  const billReference = readString(data, 'billReference');
  const amount = readString(data, 'amount');
  return billReference !== null && amount !== null ? { billReference, amount } : null;
}

export function readErrorCode(data: unknown): string | null {
  return readString(data, 'errorCode');
}

export function readPayment(data: unknown): ElectroCoPaymentDto | null {
  const status = readString(data, 'status');
  if (status === null) {
    return null;
  }
  return {
    status,
    billerTxId: readString(data, 'billerTxId'),
    errorCode: readString(data, 'errorCode'),
  };
}

const REFUSAL_REASONS: Readonly<Record<string, BillerRefusalReason>> = {
  EL_INVALID_METER: 'INVALID_ACCOUNT',
  EL_AMOUNT_MISMATCH: 'AMOUNT_MISMATCH',
  EL_ALREADY_PAID: 'ALREADY_PAID',
};

// An ElectroCo code PayLink does not know is still a refusal: OTHER.
export function refusalReasonOf(errorCode: string | null): BillerRefusalReason {
  return (errorCode !== null && REFUSAL_REASONS[errorCode]) || 'OTHER';
}
