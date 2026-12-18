import { ErrorCode } from '../../../../src/shared';
import { refusalReasonText } from '../../../../src/modules/payment-processing/domain/refusal-reason-text';

// C3: the customer reads the reason in an SMS, so a biller refusal code becomes
// plain words. The raw code stays in the payment history for support.
describe('refusalReasonText (C3)', () => {
  it.each([
    ['INVALID_ACCOUNT', 'the account number was not recognised'],
    ['AMOUNT_MISMATCH', 'the amount does not match the bill'],
    ['ALREADY_PAID', 'the bill was already paid'],
    ['OTHER', 'the biller refused the payment'],
    [ErrorCode.BILLER_UNAVAILABLE, 'the biller is unavailable right now'],
  ])('test_refusal_reason_%s_reads_as_plain_words', (code, expected) => {
    expect(refusalReasonText(code)).toBe(expected);
  });

  it('test_unrecognised_reason_falls_back_to_a_generic_refusal_never_the_raw_code', () => {
    expect(refusalReasonText('AQ-SOMETHING-NEW')).toBe('the biller refused the payment');
    expect(refusalReasonText(null)).toBe('the biller refused the payment');
  });
});
