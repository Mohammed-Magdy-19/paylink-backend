import { Money } from '../../../shared';
import { FeeStrategy, FeeStrategyContext } from './fee-strategy';

export class PromotionFeeStrategy implements FeeStrategy {
  readonly type = 'PROMOTION';

  calculate(context: FeeStrategyContext): Money {
    void context;
    return Money.zero();
  }
}
