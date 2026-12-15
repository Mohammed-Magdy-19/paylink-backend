import { ErrorCode } from '../../../shared/errors/error-code';

function isOneOf<Member>(
  members: readonly Member[],
  value: unknown,
): value is Member {
  return (members as readonly unknown[]).includes(value);
}

// The error codes an adapter may report. They are a subset of the shared
// ErrorCode, so the taxonomy adds no new customer-facing code (Q30).
export const BILLER_ERROR_CODES = [
  ErrorCode.BILL_NOT_FOUND,
  ErrorCode.NO_LIVE_INQUIRY,
  ErrorCode.BILLER_UNAVAILABLE,
  ErrorCode.BILLER_REFUSED,
  ErrorCode.PAYMENT_PROCESSING,
] as const;

export type BillerErrorCode = (typeof BILLER_ERROR_CODES)[number];

export function isBillerErrorCode(value: unknown): value is BillerErrorCode {
  return isOneOf(BILLER_ERROR_CODES, value);
}

// Why a biller refused a payment, in PayLink's own words. Raw biller codes
// (EL_*, AQ-*, TN_*, NC_*) never leave the adapters; C3 turns the reason into
// the SMS text.
export const BILLER_REFUSAL_REASONS = [
  'INVALID_ACCOUNT',
  'AMOUNT_MISMATCH',
  'ALREADY_PAID',
  'OTHER',
] as const;

export type BillerRefusalReason = (typeof BILLER_REFUSAL_REASONS)[number];

export function isBillerRefusalReason(
  value: unknown,
): value is BillerRefusalReason {
  return isOneOf(BILLER_REFUSAL_REASONS, value);
}
