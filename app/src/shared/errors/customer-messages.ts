import { ErrorCode } from './error-code';

const customerMessageTemplates: Record<ErrorCode, string> = {
  [ErrorCode.ALREADY_REGISTERED]: 'This phone number is already registered.',
  [ErrorCode.INVALID_AMOUNT]:
    'Please enter a valid amount greater than {minimum} EGP.',
  [ErrorCode.BILL_NOT_FOUND]:
    'Bill not found. Please check the reference and try again.',
  [ErrorCode.NO_LIVE_INQUIRY]:
    'Live bill inquiry is not available for this biller.',
  [ErrorCode.BILLER_UNAVAILABLE]:
    'This biller is currently unavailable. Please try again later.',
  [ErrorCode.ABOVE_MAX_SINGLE]:
    'Payment rejected: above maximum single payment of {maximum} EGP.',
  [ErrorCode.BELOW_MIN_SINGLE]:
    'Payment rejected: below minimum single payment of {minimum} EGP.',
  [ErrorCode.DAILY_LIMIT_EXCEEDED]: 'Payment rejected: daily limit exceeded.',
  [ErrorCode.INSUFFICIENT_FUNDS]:
    'Payment rejected: insufficient wallet balance.',
  [ErrorCode.VELOCITY_BLOCKED]:
    'Too many payment attempts. Your account is blocked for {blockDurationMinutes} minutes.',
  [ErrorCode.ACCOUNT_BLOCKED]: 'Payment rejected: account blocked.',
  [ErrorCode.IDEMPOTENCY_CONFLICT]:
    'Request conflict: this idempotency key was already used for a different payment.',
  [ErrorCode.ILLEGAL_TRANSITION]:
    'This payment cannot be updated in its current state.',
  [ErrorCode.BILLER_REFUSED]:
    'Payment failed: refused by the biller. Held funds have been refunded.',
  [ErrorCode.PAYMENT_PROCESSING]:
    'Your payment is still being processed. Funds remain held while we confirm with the biller.',
};

export function customerMessageFor(
  code: ErrorCode,
  parameters: Readonly<Record<string, string>> = {},
): string {
  // Missing codes or configured values must fail instead of using a fallback.
  const template = customerMessageTemplates[code];
  if (typeof template !== 'string') {
    throw new RangeError(`Unknown customer message code: ${code}`);
  }

  return template.replace(/\{([^}]+)\}/g, (_match, parameterName: string) => {
    const value = parameters[parameterName];
    if (value === undefined) {
      throw new Error(`Missing customer message parameter: ${parameterName}`);
    }

    return value;
  });
}
