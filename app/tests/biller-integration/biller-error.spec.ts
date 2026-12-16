import { DomainError, ErrorCode } from '../../src/shared';
import { BillerError } from '../../src/modules/biller-integration/domain/biller-error';
import { BillerErrorCode } from '../../src/modules/biller-integration/domain/biller-error-code';
import { capture } from '../shared/test-outcome';

describe('BillerError', () => {
  it('carries the canonical code, the biller code, the operation and the customer message', () => {
    const outcome = capture(
      () =>
        new BillerError(ErrorCode.BILL_NOT_FOUND, {
          billerCode: 'ELECTROCO',
          operation: 'inquiry',
        }),
    );

    expect(outcome.kind).toBe('value');
    if (outcome.kind === 'value') {
      const error = outcome.value;
      expect(error).toBeInstanceOf(DomainError);
      expect(error).toBeInstanceOf(Error);
      expect(error.name).toBe('BillerError');
      expect(error.code).toBe(ErrorCode.BILL_NOT_FOUND);
      expect(error.billerCode).toBe('ELECTROCO');
      expect(error.operation).toBe('inquiry');
      expect(error.message).toBe(
        'Bill not found. Please check the reference and try again.',
      );
    }
  });

  it.each([
    [
      ErrorCode.BILL_NOT_FOUND,
      'Bill not found. Please check the reference and try again.',
    ],
    [
      ErrorCode.NO_LIVE_INQUIRY,
      'Live bill inquiry is not available for this biller.',
    ],
    [
      ErrorCode.BILLER_UNAVAILABLE,
      'This biller is currently unavailable. Please try again later.',
    ],
    [
      ErrorCode.BILLER_REFUSED,
      'Payment failed: refused by the biller. Held funds have been refunded.',
    ],
    [
      ErrorCode.PAYMENT_PROCESSING,
      'Your payment is still being processed. Funds remain held while we confirm with the biller.',
    ],
  ] as const)('uses the shared customer message for %s', (code, message) => {
    const outcome = capture(
      () => new BillerError(code, { billerCode: 'AQUACO', operation: 'pay' }),
    );

    expect(outcome.kind).toBe('value');
    if (outcome.kind === 'value') {
      expect(outcome.value.message).toBe(message);
    }
  });

  it('test_biller_error_rejects_a_code_outside_the_biller_taxonomy', () => {
    const outcome = capture(
      () =>
        new BillerError(ErrorCode.INSUFFICIENT_FUNDS as BillerErrorCode, {
          billerCode: 'ELECTROCO',
          operation: 'inquiry',
        }),
    );

    expect(outcome.kind).toBe('error');
    if (outcome.kind === 'error') {
      expect(outcome.error).toBeInstanceOf(RangeError);
    }
  });

  it('keeps the underlying cause for logging', () => {
    const cause = new Error('connect ECONNREFUSED');
    const outcome = capture(
      () =>
        new BillerError(ErrorCode.BILLER_UNAVAILABLE, {
          billerCode: 'TOPUPNET',
          operation: 'queryStatus',
          cause,
        }),
    );

    expect(outcome.kind).toBe('value');
    if (outcome.kind === 'value') {
      expect(outcome.value.cause).toBe(cause);
    }
  });

  it('has no cause when none is given', () => {
    const outcome = capture(
      () =>
        new BillerError(ErrorCode.BILLER_UNAVAILABLE, {
          billerCode: 'TOPUPNET',
          operation: 'resolve',
        }),
    );

    expect(outcome.kind).toBe('value');
    if (outcome.kind === 'value') {
      expect('cause' in outcome.value).toBe(false);
    }
  });
});
