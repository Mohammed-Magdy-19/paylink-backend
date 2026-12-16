import { FeeQuoteResult } from '../application/fee-calculator.service';
import { FeeQuoteResponseDto } from './fee-quote.response.dto';

export function toFeeQuoteResponseDto(
  quote: FeeQuoteResult,
): FeeQuoteResponseDto {
  return {
    fee: quote.fee.toString(),
    total: quote.total.toString(),
    appliedStrategy: quote.appliedStrategy,
  };
}
