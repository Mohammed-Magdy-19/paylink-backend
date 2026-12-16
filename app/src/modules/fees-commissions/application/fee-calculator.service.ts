import { Inject, Injectable } from '@nestjs/common';
import { Money } from '../../../shared';
import { calculateAgentCommission } from '../domain/agent-commission';
import {
  FeeRuleNotConfiguredError,
  InvalidFeeAmountError,
} from '../domain/fee-errors';
import { FeeQuote } from '../domain/fee-quote';
import { FeeStrategyResolver } from './fee-strategy.resolver';
import {
  FEE_CONFIG_PROVIDER,
  FeeConfigProvider,
  PromotionConfig,
} from './ports/fee-config.port';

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

const PROMOTION_STRATEGY_TYPE = 'PROMOTION';

@Injectable()
export class FeeCalculatorService {
  constructor(
    @Inject(FEE_CONFIG_PROVIDER)
    private readonly configProvider: FeeConfigProvider,
    private readonly resolver: FeeStrategyResolver,
  ) {}

  async quoteFee(input: QuoteFeeInput): Promise<FeeQuoteResult> {
    if (input.billAmount.isZero() || input.billAmount.isNegative()) {
      throw new InvalidFeeAmountError();
    }

    const promotion = await this.configProvider.getPromotion();
    if (isPromotionActiveForBiller(promotion, input.billerCode, input.at)) {
      const strategy = this.resolver.resolve(PROMOTION_STRATEGY_TYPE);
      const fee = strategy.calculate({
        billAmount: input.billAmount,
        parameters: {},
      });
      return FeeQuote.create(input.billAmount, fee, strategy.type);
    }

    const rule = await this.configProvider.getFeeRule(input.serviceType);
    if (!rule) {
      throw new FeeRuleNotConfiguredError(input.serviceType);
    }

    const strategy = this.resolver.resolve(rule.strategyType);
    const fee = strategy.calculate({
      billAmount: input.billAmount,
      parameters: rule.parameters,
    });
    return FeeQuote.create(input.billAmount, fee, strategy.type);
  }

  async calculateAgentCommission(fee: Money): Promise<Money> {
    if (fee.isZero()) {
      return Money.zero();
    }

    const rate = await this.configProvider.getAgentCommissionRate();
    return calculateAgentCommission(fee, rate);
  }
}

function isPromotionActiveForBiller(
  promotion: PromotionConfig | null,
  billerCode: string,
  at: Date,
): boolean {
  if (!promotion || promotion.billerCode !== billerCode) {
    return false;
  }

  const instant = at.getTime();
  return (
    promotion.startsAt.getTime() <= instant &&
    instant < promotion.endsAt.getTime()
  );
}
