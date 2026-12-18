import { expectInvalid, expectValid } from '../../../../src/shared';
import { TopUpNetCallbackDto } from '@modules/payment-processing';

const VALID_CALLBACK = {
  callbackId: 'TN-CB-991024',
  paymentReference: 'PAY-20261125-000309',
  billerTxId: 'TN-REQ-88412',
  amount: '120.00',
  currency: 'EGP',
  status: 'success',
  reasonCode: null,
  completedAtUtc: '2026-11-25T16:04:10Z',
};

describe('TopUpNetCallbackDto (Layer 1 validation)', () => {
  it('accepts a valid success callback and a valid failed callback', async () => {
    const success = await expectValid(TopUpNetCallbackDto, VALID_CALLBACK);
    expect(success.callbackId).toBe('TN-CB-991024');
    expect(success.paymentReference).toBe('PAY-20261125-000309');
    expect(success.billerTxId).toBe('TN-REQ-88412');
    expect(success.amount).toBe('120.00');
    expect(success.currency).toBe('EGP');
    expect(success.status).toBe('success');
    expect(success.reasonCode).toBeNull();
    expect(success.completedAtUtc).toBe('2026-11-25T16:04:10Z');

    const failed = await expectValid(TopUpNetCallbackDto, {
      ...VALID_CALLBACK,
      status: 'failed',
      reasonCode: 'TN_INVALID_MSISDN',
    });
    expect(failed.status).toBe('failed');
    expect(failed.reasonCode).toBe('TN_INVALID_MSISDN');

    const omittedReason = await expectValid(TopUpNetCallbackDto, {
      ...VALID_CALLBACK,
      reasonCode: undefined,
    });
    expect(omittedReason.reasonCode).toBeUndefined();
  });

  it('trims whitespace around strings and money strings', async () => {
    const dto = await expectValid(TopUpNetCallbackDto, {
      ...VALID_CALLBACK,
      callbackId: '  TN-CB-1  ',
      paymentReference: '  PAY-1  ',
      billerTxId: '  TN-REQ-1  ',
      amount: '  120.50  ',
      currency: '  EGP  ',
      status: '  success  ',
      reasonCode: '  TN_INVALID_MSISDN  ',
      completedAtUtc: '  2026-11-25T16:04:10Z  ',
    });
    expect(dto.callbackId).toBe('TN-CB-1');
    expect(dto.paymentReference).toBe('PAY-1');
    expect(dto.billerTxId).toBe('TN-REQ-1');
    expect(dto.amount).toBe('120.50');
    expect(dto.currency).toBe('EGP');
    expect(dto.status).toBe('success');
    expect(dto.reasonCode).toBe('TN_INVALID_MSISDN');
    expect(dto.completedAtUtc).toBe('2026-11-25T16:04:10Z');
  });

  it.each([
    ['callbackId', { callbackId: undefined }],
    ['callbackId', { callbackId: '' }],
    ['callbackId', { callbackId: '   ' }],
    ['callbackId', { callbackId: 123 }],
    ['paymentReference', { paymentReference: undefined }],
    ['paymentReference', { paymentReference: '' }],
    ['paymentReference', { paymentReference: 42 }],
    ['billerTxId', { billerTxId: undefined }],
    ['billerTxId', { billerTxId: '' }],
    ['amount', { amount: 120 }],
    ['amount', { amount: '120.555' }],
    ['amount', { amount: '-5.00' }],
    ['amount', { amount: '1e3' }],
    ['currency', { currency: 'USD' }],
    ['currency', { currency: undefined }],
    ['status', { status: 'accepted' }],
    ['status', { status: undefined }],
    ['reasonCode', { reasonCode: 123 }],
    ['completedAtUtc', { completedAtUtc: 'not-a-date' }],
    ['completedAtUtc', { completedAtUtc: undefined }],
    ['extraField', { extraField: 'unexpected' }],
  ])('rejects invalid %s value', async (field, override) => {
    await expectInvalid(
      TopUpNetCallbackDto,
      { ...VALID_CALLBACK, ...override },
      field,
    );
  });
});
