import { customerMessageFor, ErrorCode } from '../../../../shared';
import { BaseFraudCheckHandler } from '../fraud-check.handler';
import {
  FraudCheckContext,
  FraudCheckDecision,
  FraudRuleName,
} from '../fraud-check.types';

export class BlockedAccountHandler extends BaseFraudCheckHandler {
  readonly rule: FraudRuleName = 'BLOCKED_ACCOUNT';

  protected evaluate(context: FraudCheckContext): FraudCheckDecision {
    const { accountStatus, velocityBlockedUntil, at } = context.input;

    const isVelocityBlocked =
      velocityBlockedUntil !== undefined &&
      velocityBlockedUntil !== null &&
      at.getTime() < velocityBlockedUntil.getTime();

    if (accountStatus === 'BLOCKED' || isVelocityBlocked) {
      return {
        passed: false,
        code: ErrorCode.ACCOUNT_BLOCKED,
        rule: this.rule,
        reason: customerMessageFor(ErrorCode.ACCOUNT_BLOCKED),
      };
    }

    return { passed: true };
  }
}
