import { BillerRefusalReason } from '../../domain/biller-error-code';
import { isRecord, readString } from '../http/wire';

// AquaCo wire types (docs/design/billers/aquaco.md). They never leave
// infrastructure/: the adapter turns them into canonical models.

export interface AquaCoInvoiceDto {
  readonly invoiceCode: string;
  readonly dueAmount: string;
}

export interface AquaCoPaymentDto {
  readonly status: string;
  readonly aquaTxId: string | null;
  readonly errorCode: string | null;
}

function section(body: Record<string, unknown>, name: string): Record<string, unknown> | null {
  const value = body[name];
  return isRecord(value) ? value : null;
}

export function readInvoice(body: Record<string, unknown>): AquaCoInvoiceDto | null {
  const response = section(body, 'GetWaterBillResponse');
  const invoiceCode = readString(response, 'InvoiceCode');
  const dueAmount = readString(response, 'DueAmount');
  return invoiceCode !== null && dueAmount !== null ? { invoiceCode, dueAmount } : null;
}

function readPayment(response: Record<string, unknown> | null): AquaCoPaymentDto | null {
  const status = readString(response, 'Status');
  if (status === null) {
    return null;
  }
  return {
    status,
    aquaTxId: readString(response, 'AquaTxId'),
    errorCode: readString(response, 'ErrorCode'),
  };
}

export function readPayResult(body: Record<string, unknown>): AquaCoPaymentDto | null {
  return readPayment(section(body, 'PayWaterBillResponse'));
}

export function readQueryResult(body: Record<string, unknown>): AquaCoPaymentDto | null {
  return readPayment(section(body, 'QueryWaterPaymentResponse'));
}

// The AQ-* code inside a SOAP Fault, when the reply carries one.
export function readFaultCode(body: Record<string, unknown> | null): string | null {
  const fault = body === null ? null : section(body, 'Fault');
  return readString(fault !== null ? fault['detail'] : null, 'ErrorCode');
}

const REFUSAL_REASONS: Readonly<Record<string, BillerRefusalReason>> = {
  'AQ-OVERPAY': 'AMOUNT_MISMATCH',
  'AQ-INVALID-SUB': 'INVALID_ACCOUNT',
  'AQ-ALREADY-PAID': 'ALREADY_PAID',
};

// An AquaCo code PayLink does not know is still a refusal: OTHER (Q47).
export function refusalReasonOf(code: string | null): BillerRefusalReason {
  return (code !== null && REFUSAL_REASONS[code]) || 'OTHER';
}
