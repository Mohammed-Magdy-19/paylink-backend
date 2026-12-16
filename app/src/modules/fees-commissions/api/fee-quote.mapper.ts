import { FeeQuoteResult } from '../application/fee-calculator.service';
import { FeeQuoteResponseDto } from './fee-quote.response.dto';

export function toFeeQuoteResponseDto(
  _quote: FeeQuoteResult,
): FeeQuoteResponseDto {
  void _quote;
  throw new Error('Not implemented');
}
