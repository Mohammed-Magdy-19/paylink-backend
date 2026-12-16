import { ErrorCode } from '../../src/shared';
import {
  BILLER_ERROR_CODES,
  BILLER_REFUSAL_REASONS,
  isBillerErrorCode,
  isBillerRefusalReason,
} from '../../src/modules/biller-integration/domain/biller-error-code';
import { capture } from '../shared/test-outcome';

describe('biller error-code taxonomy', () => {
  it('test_biller_error_codes_are_the_five_specified_codes', () => {
    expect([...BILLER_ERROR_CODES]).toEqual([
      'BILL_NOT_FOUND',
      'NO_LIVE_INQUIRY',
      'BILLER_UNAVAILABLE',
      'BILLER_REFUSED',
      'PAYMENT_PROCESSING',
    ]);
  });

  it('test_biller_error_codes_are_a_subset_of_the_shared_error_codes', () => {
    const sharedCodes: string[] = Object.values(ErrorCode);

    expect(BILLER_ERROR_CODES.length).toBeGreaterThan(0);
    for (const code of BILLER_ERROR_CODES) {
      expect(sharedCodes).toContain(code);
    }
  });

  it.each([
    ErrorCode.BILL_NOT_FOUND,
    ErrorCode.NO_LIVE_INQUIRY,
    ErrorCode.BILLER_UNAVAILABLE,
    ErrorCode.BILLER_REFUSED,
    ErrorCode.PAYMENT_PROCESSING,
  ])('recognises %s as a biller error code', (code) => {
    expect(capture(() => isBillerErrorCode(code))).toEqual({
      kind: 'value',
      value: true,
    });
  });

  it.each([
    ErrorCode.INSUFFICIENT_FUNDS,
    ErrorCode.ILLEGAL_TRANSITION,
    ErrorCode.IDEMPOTENCY_CONFLICT,
    'EL_BILL_NOT_FOUND',
    'NOT_A_CODE',
    '',
    undefined,
    null,
    42,
  ])('does not recognise %p as a biller error code', (value) => {
    expect(capture(() => isBillerErrorCode(value))).toEqual({
      kind: 'value',
      value: false,
    });
  });

  it('test_refusal_reasons_are_the_four_canonical_reasons', () => {
    expect([...BILLER_REFUSAL_REASONS]).toEqual([
      'INVALID_ACCOUNT',
      'AMOUNT_MISMATCH',
      'ALREADY_PAID',
      'OTHER',
    ]);
  });

  it('test_refusal_reasons_hold_no_biller_specific_code', () => {
    expect(BILLER_REFUSAL_REASONS.length).toBeGreaterThan(0);
    for (const reason of BILLER_REFUSAL_REASONS) {
      expect(reason).not.toMatch(/^(EL|AQ|TN|NC)[_-]/);
    }
  });

  it.each(['INVALID_ACCOUNT', 'AMOUNT_MISMATCH', 'ALREADY_PAID', 'OTHER'])(
    'recognises %s as a refusal reason',
    (reason) => {
      expect(capture(() => isBillerRefusalReason(reason))).toEqual({
        kind: 'value',
        value: true,
      });
    },
  );

  it.each(['EL_INVALID_METER', 'AQ-OVERPAY', '', 'invalid_account', null, 7])(
    'does not recognise %p as a refusal reason',
    (value) => {
      expect(capture(() => isBillerRefusalReason(value))).toEqual({
        kind: 'value',
        value: false,
      });
    },
  );
});
