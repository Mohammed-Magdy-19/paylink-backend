import { Money } from '../../../shared';
import { InvalidFeeConfigError } from './fee-errors';
import { FeeStrategy, FeeStrategyContext } from './fee-strategy';

export class FixedFeeStrategy implements FeeStrategy {
  readonly type = 'FIXED';

  calculate(context: FeeStrategyContext): Money {
    const fixedAmount = context.parameters.fixedAmount;
    if (!fixedAmount) {
      throw new InvalidFeeConfigError('FIXED strategy requires fixedAmount');
    }
    return Money.fromString(fixedAmount);
  }
}
