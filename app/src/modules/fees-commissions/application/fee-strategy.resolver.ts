import { Inject, Injectable } from '@nestjs/common';
import { UnknownFeeStrategyError } from '../domain/fee-errors';
import { FeeStrategy } from '../domain/fee-strategy';

export const FEE_STRATEGIES = Symbol('FEE_STRATEGIES');

@Injectable()
export class FeeStrategyResolver {
  private readonly registry: ReadonlyMap<string, FeeStrategy>;

  constructor(@Inject(FEE_STRATEGIES) strategies: readonly FeeStrategy[]) {
    this.registry = new Map(
      strategies.map((strategy) => [strategy.type, strategy]),
    );
  }

  resolve(strategyType: string): FeeStrategy {
    const strategy = this.registry.get(strategyType);
    if (!strategy) {
      throw new UnknownFeeStrategyError(strategyType);
    }
    return strategy;
  }
}
