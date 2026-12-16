import { Money } from '../../../shared';
import { FeeStrategy, FeeStrategyContext } from './fee-strategy';

export class FixedFeeStrategy implements FeeStrategy {
  readonly type = 'FIXED';

  calculate(_context: FeeStrategyContext): Money {
    void _context;
    throw new Error('Not implemented');
  }
}
