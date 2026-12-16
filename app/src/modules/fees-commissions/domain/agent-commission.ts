import { Money } from '../../../shared';
import { InvalidFeeAmountError } from './fee-errors';

export function calculateAgentCommission(fee: Money, rate: string): Money {
  if (fee.isNegative()) {
    throw new InvalidFeeAmountError('Fee must not be negative');
  }
  if (fee.isZero()) {
    return Money.zero();
  }

  return fee.multiplyByRate(rate);
}
