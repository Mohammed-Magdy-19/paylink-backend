import { Inject, Injectable } from '@nestjs/common';
import { FeeStrategy } from '../domain/fee-strategy';

export const FEE_STRATEGIES = Symbol('FEE_STRATEGIES');

@Injectable()
export class FeeStrategyResolver {
  constructor(
    @Inject(FEE_STRATEGIES) private readonly strategies: readonly FeeStrategy[],
  ) {}

  resolve(_strategyType: string): FeeStrategy {
    void _strategyType;
    throw new Error('Not implemented');
  }
}
