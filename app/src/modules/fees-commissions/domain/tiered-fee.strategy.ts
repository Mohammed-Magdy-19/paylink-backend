import { Money } from '../../../shared';
import { FeeStrategy, FeeStrategyContext } from './fee-strategy';

export class TieredFeeStrategy implements FeeStrategy {
  readonly type = 'TIERED';

  calculate(_context: FeeStrategyContext): Money {
    void _context;
    throw new Error('Not implemented');
  }
}
