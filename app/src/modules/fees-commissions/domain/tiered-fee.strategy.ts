import { Money } from '../../../shared';
import { InvalidFeeConfigError } from './fee-errors';
import { FeeStrategy, FeeStrategyContext } from './fee-strategy';

export class TieredFeeStrategy implements FeeStrategy {
  readonly type = 'TIERED';

  calculate(context: FeeStrategyContext): Money {
    const { threshold, lowFee, highFee } = context.parameters;
    if (!threshold || !lowFee || !highFee) {
      throw new InvalidFeeConfigError(
        'TIERED strategy requires threshold, lowFee, and highFee',
      );
    }

    // Q5: Threshold is inclusive (<= threshold -> lowFee; > threshold -> highFee).
    const tierThreshold = Money.fromString(threshold);
    return context.billAmount.lessThanOrEqual(tierThreshold)
      ? Money.fromString(lowFee)
      : Money.fromString(highFee);
  }
}
