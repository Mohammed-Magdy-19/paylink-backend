import { BillerRefusalReason } from '../../domain/biller-error-code';
import { isRecord, readString } from '../http/wire';

// Test biller wire types (C6, US-29 / Hard Case 8). They never leave
// infrastructure/: the adapter turns them into canonical models.

export interface TestBillerBillDto {
  readonly billReference: string;
  readonly customerName: string | null;
  readonly amountDue: string;
}

export interface TestBillerPaymentDto {
  readonly status: string;
  readonly billerTransactionId: string | null;
  readonly errorCode: string | null;
}

const PAYMENT_STATUSES: readonly string[] = [
  'CONFIRMED',
  'REFUSED',
  'PENDING',
  'NOT_FOUND',
];

export function readBill(data: unknown): TestBillerBillDto | null {
  if (!isRecord(data)) {
    return null;
  }
  const billReference = readString(data, 'billReference');
  const amountDue = readString(data, 'amountDue');
  return billReference !== null && amountDue !== null
    ? {
        billReference,
        customerName: readString(data, 'customerName'),
        amountDue,
      }
    : null;
}

export function readErrorCode(data: unknown): string | null {
  return readString(data, 'errorCode');
}

export function readPayment(data: unknown): TestBillerPaymentDto | null {
  const rawStatus = readString(data, 'status');
  const status = rawStatus?.toUpperCase() ?? null;
  if (status === null || !PAYMENT_STATUSES.includes(status)) {
    return null;
  }
  return {
    status,
    billerTransactionId: readString(data, 'billerTransactionId'),
    errorCode: readString(data, 'errorCode'),
  };
}

const REFUSAL_REASONS: Readonly<Record<string, BillerRefusalReason>> = {
  'TB-INVALID-ACCOUNT': 'INVALID_ACCOUNT',
  'TB-OVERPAY': 'AMOUNT_MISMATCH',
  'TB-ALREADY-PAID': 'ALREADY_PAID',
};

// A test-biller code PayLink does not know is still a refusal: OTHER.
export function refusalReasonOf(errorCode: string | null): BillerRefusalReason {
  return (errorCode !== null && REFUSAL_REASONS[errorCode]) || 'OTHER';
}
