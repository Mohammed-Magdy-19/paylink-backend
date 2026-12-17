import { customerMessageFor, ErrorCode } from '../../../../shared';
import { BaseFraudCheckHandler } from '../fraud-check.handler';
import {
  FraudCheckContext,
  FraudCheckDecision,
  FraudRuleName,
} from '../fraud-check.types';

export class DailyLimitHandler extends BaseFraudCheckHandler {
  readonly rule: FraudRuleName = 'DAILY_LIMIT';

  protected evaluate(context: FraudCheckContext): FraudCheckDecision {
    const { billAmount, dailyTotal, verificationLevel } = context.input;
    const limit =
      verificationLevel === 'VERIFIED'
        ? context.config.dailyLimitVerified
        : context.config.dailyLimitBasic;

    if (dailyTotal.add(billAmount).greaterThan(limit)) {
      return {
        passed: false,
        code: ErrorCode.DAILY_LIMIT_EXCEEDED,
        rule: this.rule,
        reason: customerMessageFor(ErrorCode.DAILY_LIMIT_EXCEEDED),
      };
    }

    return { passed: true };
  }
}
