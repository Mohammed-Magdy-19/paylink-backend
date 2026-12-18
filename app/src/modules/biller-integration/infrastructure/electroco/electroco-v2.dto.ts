import { Money } from '../../../../shared/money/money';
import { BillerRefusalReason } from '../../domain/biller-error-code';
import { readString } from '../http/wire';
import { refusalReasonOf } from './electroco.dto';

export interface ElectroCoV2BillDto {
  readonly invoiceId: string;
  readonly amountPiasters: number;
}

export interface ElectroCoV2PaymentDto {
  readonly txState: string;
  readonly providerTxId: string | null;
  readonly code: string | null;
}

export function readV2Bill(data: unknown): ElectroCoV2BillDto | null {
  const invoiceId = readString(data, 'invoiceId');
  const amountPiasters = readSafePositiveInteger(data, 'amountPiasters');
  return invoiceId !== null && amountPiasters !== null
    ? { invoiceId, amountPiasters }
    : null;
}

export function readV2ErrorCode(data: unknown): string | null {
  return readString(data, 'code') ?? readString(data, 'errorCode');
}

export function readV2Payment(data: unknown): ElectroCoV2PaymentDto | null {
  const txState = readString(data, 'txState');
  if (txState === null) {
    return null;
  }
  return {
    txState,
    providerTxId: readString(data, 'providerTxId'),
    code: readV2ErrorCode(data),
  };
}

export function piastersToMoney(piasters: number): Money | null {
  if (!Number.isSafeInteger(piasters) || piasters <= 0) {
    return null;
  }
  const whole = Math.floor(piasters / 100);
  const fraction = String(piasters % 100).padStart(2, '0');
  return Money.fromString(`${whole}.${fraction}`);
}

export function moneyToPiasters(amount: Money): number {
  const digits = amount.toString().replace('.', '');
  const piasters = Number(digits);
  if (!Number.isSafeInteger(piasters) || piasters <= 0) {
    throw new RangeError(`Amount cannot be represented as positive piasters: ${amount.toString()}`);
  }
  return piasters;
}

export function refusalReasonV2Of(code: string | null): BillerRefusalReason {
  return refusalReasonOf(code);
}

function readSafePositiveInteger(data: unknown, field: string): number | null {
  if (typeof data !== 'object' || data === null) {
    return null;
  }
  const value = (data as Record<string, unknown>)[field];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    return null;
  }
  return value;
}
