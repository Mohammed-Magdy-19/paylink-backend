import { customerMessageFor, ErrorCode } from '../../../../shared';
import { BaseFraudCheckHandler } from '../fraud-check.handler';
import {
  FraudCheckContext,
  FraudCheckDecision,
  FraudRuleName,
} from '../fraud-check.types';

export class VelocityHandler extends BaseFraudCheckHandler {
  readonly rule: FraudRuleName = 'VELOCITY';

  protected evaluate(context: FraudCheckContext): FraudCheckDecision {
    const { recentAttemptCount } = context.input;
    const { velocityMaxAttempts, velocityBlockSeconds } = context.config;

    // Business rule: "More than N attempts in window" means the (N + 1)th attempt is blocked.
    if (recentAttemptCount >= velocityMaxAttempts) {
      const blockDurationMinutes = String(
        Math.max(1, Math.ceil(velocityBlockSeconds / 60)),
      );
      return {
        passed: false,
        code: ErrorCode.VELOCITY_BLOCKED,
        rule: this.rule,
        reason: customerMessageFor(ErrorCode.VELOCITY_BLOCKED, {
          blockDurationMinutes,
        }),
        blockDurationSeconds: velocityBlockSeconds,
      };
    }

    return { passed: true };
  }
}
