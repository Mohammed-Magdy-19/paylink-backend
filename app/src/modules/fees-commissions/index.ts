export { FeesCommissionsModule } from './api/fees-commissions.module';
export type { FeeQuoteResponseDto } from './api/fee-quote.response.dto';
export { toFeeQuoteResponseDto } from './api/fee-quote.mapper';
export {
  FeeCalculatorService,
  type QuoteFeeInput,
  type FeeQuoteResult,
} from './application/fee-calculator.service';
export {
  FEE_STRATEGIES,
  FeeStrategyResolver,
} from './application/fee-strategy.resolver';
export {
  FEE_CONFIG_PROVIDER,
  type FeeConfigProvider,
  type FeeRuleConfig,
  type PromotionConfig,
} from './application/ports/fee-config.port';
export type { FeeStrategy, FeeStrategyContext } from './domain/fee-strategy';
export {
  FeeRuleNotConfiguredError,
  UnknownFeeStrategyError,
  InvalidFeeAmountError,
  InvalidFeeConfigError,
} from './domain/fee-errors';
