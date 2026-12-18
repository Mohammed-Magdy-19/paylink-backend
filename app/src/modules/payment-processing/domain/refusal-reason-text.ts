import { ErrorCode } from '../../../shared';

const GENERIC_REFUSAL = 'the biller refused the payment';

// What the customer reads in the failure SMS. Keys are the canonical refusal
// reasons the biller adapters return, plus the reason stored when a biller is
// unavailable. The raw code stays in the payment history for support.
const REASON_TEXT: Readonly<Record<string, string>> = {
  INVALID_ACCOUNT: 'the account number was not recognised',
  AMOUNT_MISMATCH: 'the amount does not match the bill',
  ALREADY_PAID: 'the bill was already paid',
  OTHER: GENERIC_REFUSAL,
  [ErrorCode.BILLER_UNAVAILABLE]: 'the biller is unavailable right now',
};

// A reason we do not recognise falls back to a generic sentence, never to the
// raw code: this runs after the payment committed and must not throw.
export function refusalReasonText(reason: string | null): string {
  return (reason !== null && REASON_TEXT[reason]) || GENERIC_REFUSAL;
}
