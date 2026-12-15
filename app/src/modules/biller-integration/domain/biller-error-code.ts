import { ErrorCode } from '../../../shared/errors/error-code';

export type BillerErrorCode =
  | ErrorCode.BILL_NOT_FOUND
  | ErrorCode.NO_LIVE_INQUIRY
  | ErrorCode.BILLER_UNAVAILABLE
  | ErrorCode.BILLER_REFUSED
  | ErrorCode.PAYMENT_PROCESSING;

export type BillerRefusalReason =
  | 'INVALID_ACCOUNT'
  | 'AMOUNT_MISMATCH'
  | 'ALREADY_PAID'
  | 'OTHER';

// Stubs for the red stage of C2a: the tests fail until the green commit.
export const BILLER_ERROR_CODES: readonly BillerErrorCode[] = [];
export const BILLER_REFUSAL_REASONS: readonly BillerRefusalReason[] = [];

export function isBillerErrorCode(value: unknown): value is BillerErrorCode {
  void value;
  throw new Error('not implemented');
}

export function isBillerRefusalReason(
  value: unknown,
): value is BillerRefusalReason {
  void value;
  throw new Error('not implemented');
}
