import { Money } from '../../../shared';
import { InvalidFeeConfigError } from './fee-errors';
import { FeeStrategy, FeeStrategyContext } from './fee-strategy';

export class PercentageFeeStrategy implements FeeStrategy {
  readonly type = 'PERCENTAGE';

  calculate(context: FeeStrategyContext): Money {
    const { rate, minimumFee } = context.parameters;
    if (!rate || !minimumFee) {
      throw new InvalidFeeConfigError(
        'PERCENTAGE strategy requires rate and minimumFee',
      );
    }

    // Q4: Round percentage fee half up to 2 decimals first, then apply minimum fee.
    const percentageFee = context.billAmount.multiplyByRate(rate);
    const minimum = Money.fromString(minimumFee);
    return percentageFee.lessThan(minimum) ? minimum : percentageFee;
  }
}
