import { Money } from '../../../shared';

export interface FeeStrategyContext {
  readonly billAmount: Money;
  readonly parameters: Readonly<Record<string, string>>;
}

export interface FeeStrategy {
  readonly type: string;
  calculate(context: FeeStrategyContext): Money;
}
