import { Money } from '../../../shared';
import { FeeStrategy, FeeStrategyContext } from './fee-strategy';

export class PromotionFeeStrategy implements FeeStrategy {
  readonly type = 'PROMOTION';

  calculate(_context: FeeStrategyContext): Money {
    void _context;
    throw new Error('Not implemented');
  }
}
