import { customerMessageFor, ErrorCode } from '../../../../shared';
import { BaseFraudCheckHandler } from '../fraud-check.handler';
import {
  FraudCheckContext,
  FraudCheckDecision,
  FraudRuleName,
} from '../fraud-check.types';

export class MaximumAmountHandler extends BaseFraudCheckHandler {
  readonly rule: FraudRuleName = 'MAXIMUM_AMOUNT';

  protected evaluate(context: FraudCheckContext): FraudCheckDecision {
    const { billAmount } = context.input;
    const { singleMax } = context.config;

    if (billAmount.greaterThan(singleMax)) {
      return {
        passed: false,
        code: ErrorCode.ABOVE_MAX_SINGLE,
        rule: this.rule,
        reason: customerMessageFor(ErrorCode.ABOVE_MAX_SINGLE, {
          maximum: singleMax.toString(),
        }),
      };
    }

    return { passed: true };
  }
}
