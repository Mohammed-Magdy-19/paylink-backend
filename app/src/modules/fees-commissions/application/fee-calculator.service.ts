import { Inject, Injectable } from '@nestjs/common';
import { Money } from '../../../shared';
import { FeeStrategyResolver } from './fee-strategy.resolver';
import { FEE_CONFIG_PROVIDER, FeeConfigProvider } from './ports/fee-config.port';

export interface QuoteFeeInput {
  readonly serviceType: string;
  readonly billerCode: string;
  readonly billAmount: Money;
  readonly at: Date;
}

export interface FeeQuoteResult {
  readonly fee: Money;
  readonly total: Money;
  readonly appliedStrategy: string;
}

@Injectable()
export class FeeCalculatorService {
  constructor(
    @Inject(FEE_CONFIG_PROVIDER)
    private readonly configProvider: FeeConfigProvider,
    private readonly resolver: FeeStrategyResolver,
  ) {}

  async quoteFee(_input: QuoteFeeInput): Promise<FeeQuoteResult> {
    void _input;
    throw new Error('Not implemented');
  }

  async calculateAgentCommission(_fee: Money): Promise<Money> {
    void _fee;
    throw new Error('Not implemented');
  }
}
