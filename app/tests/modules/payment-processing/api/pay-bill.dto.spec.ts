import { expectInvalid, expectValid } from '../../../../src/shared';
import { PayBillDto } from '@modules/payment-processing';

const VALID_PAY_BILL = {
  idempotencyKey: '550e8400-e29b-41d4-a716-446655440000',
  walletId: '660e8400-e29b-41d4-a716-446655440001',
  billerId: '770e8400-e29b-41d4-a716-446655440002',
  fields: { meterNumber: '1234567890' },
  amount: '350.50',
};

describe('PayBillDto (Layer 1 validation)', () => {
  it('accepts valid PayBillDto shape including out-of-range business amounts', async () => {
    const dto = await expectValid(PayBillDto, VALID_PAY_BILL);
    expect(dto.idempotencyKey).toBe(VALID_PAY_BILL.idempotencyKey);
    expect(dto.walletId).toBe(VALID_PAY_BILL.walletId);
    expect(dto.billerId).toBe(VALID_PAY_BILL.billerId);
    expect(dto.fields).toEqual({ meterNumber: '1234567890' });
    expect(dto.amount).toBe('350.50');

    // Business limits (min/max) belong to domain/fraud-checks, never DTO decorators.
    const belowMin = await expectValid(PayBillDto, {
      ...VALID_PAY_BILL,
      amount: '4.99',
    });
    expect(belowMin.amount).toBe('4.99');
  });

  it('rejects non-v4 idempotencyKey and invalid UUIDs', async () => {
    await expectInvalid(
      PayBillDto,
      { ...VALID_PAY_BILL, idempotencyKey: 'not-a-uuid' },
      'idempotencyKey',
    );
    await expectInvalid(
      PayBillDto,
      { ...VALID_PAY_BILL, idempotencyKey: '550e8400-e29b-11d4-a716-446655440000' },
      'idempotencyKey',
    );
    await expectInvalid(
      PayBillDto,
      { ...VALID_PAY_BILL, walletId: 'invalid-wallet' },
      'walletId',
    );
    await expectInvalid(
      PayBillDto,
      { ...VALID_PAY_BILL, billerId: 'invalid-biller' },
      'billerId',
    );
  });

  it('rejects missing required fields and unknown extra fields', async () => {
    await expectInvalid(
      PayBillDto,
      { ...VALID_PAY_BILL, extraField: 'unexpected' },
      'extraField',
    );
    await expectInvalid(
      PayBillDto,
      {
        walletId: VALID_PAY_BILL.walletId,
        billerId: VALID_PAY_BILL.billerId,
        fields: VALID_PAY_BILL.fields,
        amount: VALID_PAY_BILL.amount,
      },
      'idempotencyKey',
    );
    await expectInvalid(
      PayBillDto,
      { ...VALID_PAY_BILL, fields: 'not-an-object' },
      'fields',
    );
  });

  it('rejects non-string or malformed MoneyString amounts', async () => {
    await expectInvalid(
      PayBillDto,
      { ...VALID_PAY_BILL, amount: 350.5 },
      'amount',
    );
    await expectInvalid(
      PayBillDto,
      { ...VALID_PAY_BILL, amount: '350.555' },
      'amount',
    );
    await expectInvalid(
      PayBillDto,
      { ...VALID_PAY_BILL, amount: '-10.00' },
      'amount',
    );
    await expectInvalid(
      PayBillDto,
      { ...VALID_PAY_BILL, amount: 'abc' },
      'amount',
    );
  });
});
