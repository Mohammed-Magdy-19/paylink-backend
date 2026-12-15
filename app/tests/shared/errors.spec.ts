import {
  customerMessageFor,
  DomainError,
  ErrorCode,
} from '../../src/shared';
import { capture } from './test-outcome';

describe('shared errors', () => {
  it('returns exactly the fifteen specified error codes', () => {
    expect(Object.values(ErrorCode)).toEqual([
      'ALREADY_REGISTERED',
      'INVALID_AMOUNT',
      'BILL_NOT_FOUND',
      'NO_LIVE_INQUIRY',
      'BILLER_UNAVAILABLE',
      'ABOVE_MAX_SINGLE',
      'BELOW_MIN_SINGLE',
      'DAILY_LIMIT_EXCEEDED',
      'INSUFFICIENT_FUNDS',
      'VELOCITY_BLOCKED',
      'ACCOUNT_BLOCKED',
      'IDEMPOTENCY_CONFLICT',
      'ILLEGAL_TRANSITION',
      'BILLER_REFUSED',
      'PAYMENT_PROCESSING',
    ]);
  });

  it('constructs a DomainError with its code and customer message', () => {
    const result = capture(
      () =>
        new DomainError(
          ErrorCode.INVALID_AMOUNT,
          'Please enter a valid amount greater than 0.00 EGP.',
        ),
    );

    expect(result.kind).toBe('value');
    if (result.kind === 'value') {
      expect(result.value).toBeInstanceOf(DomainError);
      expect(result.value.code).toBe(ErrorCode.INVALID_AMOUNT);
      expect(result.value.message).toBe(
        'Please enter a valid amount greater than 0.00 EGP.',
      );
    }
  });

  it.each([
    [
      ErrorCode.ALREADY_REGISTERED,
      {},
      'This phone number is already registered.',
    ],
    [
      ErrorCode.INVALID_AMOUNT,
      { minimum: '0.00' },
      'Please enter a valid amount greater than 0.00 EGP.',
    ],
    [
      ErrorCode.BILL_NOT_FOUND,
      {},
      'Bill not found. Please check the reference and try again.',
    ],
    [
      ErrorCode.NO_LIVE_INQUIRY,
      {},
      'Live bill inquiry is not available for this biller.',
    ],
    [
      ErrorCode.BILLER_UNAVAILABLE,
      {},
      'This biller is currently unavailable. Please try again later.',
    ],
    [
      ErrorCode.ABOVE_MAX_SINGLE,
      { maximum: '123.45' },
      'Payment rejected: above maximum single payment of 123.45 EGP.',
    ],
    [
      ErrorCode.BELOW_MIN_SINGLE,
      { minimum: '6.50' },
      'Payment rejected: below minimum single payment of 6.50 EGP.',
    ],
    [
      ErrorCode.DAILY_LIMIT_EXCEEDED,
      {},
      'Payment rejected: daily limit exceeded.',
    ],
    [
      ErrorCode.INSUFFICIENT_FUNDS,
      {},
      'Payment rejected: insufficient wallet balance.',
    ],
    [
      ErrorCode.VELOCITY_BLOCKED,
      { blockDurationMinutes: '12' },
      'Too many payment attempts. Your account is blocked for 12 minutes.',
    ],
    [
      ErrorCode.ACCOUNT_BLOCKED,
      {},
      'Payment rejected: account blocked.',
    ],
    [
      ErrorCode.IDEMPOTENCY_CONFLICT,
      {},
      'Request conflict: this idempotency key was already used for a different payment.',
    ],
    [
      ErrorCode.ILLEGAL_TRANSITION,
      {},
      'This payment cannot be updated in its current state.',
    ],
    [
      ErrorCode.BILLER_REFUSED,
      {},
      'Payment failed: refused by the biller. Held funds have been refunded.',
    ],
    [
      ErrorCode.PAYMENT_PROCESSING,
      {},
      'Your payment is still being processed. Funds remain held while we confirm with the biller.',
    ],
  ])('returns the configured customer message for %s', (code, parameters, message) => {
    expect(capture(() => customerMessageFor(code, parameters))).toEqual({
      kind: 'value',
      value: message,
    });
  });
});
