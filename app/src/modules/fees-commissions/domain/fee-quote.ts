import { Money } from '../../../shared';
import { InvalidFeeAmountError } from './fee-errors';

export class FeeQuote {
  private constructor(
    public readonly fee: Money,
    public readonly total: Money,
    public readonly appliedStrategy: string,
  ) {}

  static create(
    billAmount: Money,
    fee: Money,
    appliedStrategy: string,
  ): FeeQuote {
    if (billAmount.isZero() || billAmount.isNegative()) {
      throw new InvalidFeeAmountError();
    }
    if (fee.isNegative()) {
      throw new InvalidFeeAmountError('Fee must not be negative');
    }

    return new FeeQuote(fee, billAmount.add(fee), appliedStrategy);
  }
}
