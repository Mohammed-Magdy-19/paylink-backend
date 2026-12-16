import { Money } from '../../../shared';
import { FeeStrategy, FeeStrategyContext } from './fee-strategy';

export class PercentageFeeStrategy implements FeeStrategy {
  readonly type = 'PERCENTAGE';

  calculate(_context: FeeStrategyContext): Money {
    void _context;
    throw new Error('Not implemented');
  }
}
