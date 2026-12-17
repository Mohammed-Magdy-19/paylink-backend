import { customerMessageFor, ErrorCode } from '../../../../shared';
import { BaseFraudCheckHandler } from '../fraud-check.handler';
import {
  FraudCheckContext,
  FraudCheckDecision,
  FraudRuleName,
} from '../fraud-check.types';

export class MinimumAmountHandler extends BaseFraudCheckHandler {
  readonly rule: FraudRuleName = 'MINIMUM_AMOUNT';

  protected evaluate(context: FraudCheckContext): FraudCheckDecision {
    const { billAmount } = context.input;
    const { singleMin } = context.config;

    if (
      billAmount.isZero() ||
      billAmount.isNegative() ||
      billAmount.lessThan(singleMin)
    ) {
      return {
        passed: false,
        code: ErrorCode.BELOW_MIN_SINGLE,
        rule: this.rule,
        reason: customerMessageFor(ErrorCode.BELOW_MIN_SINGLE, {
          minimum: singleMin.toString(),
        }),
      };
    }

    return { passed: true };
  }
}
