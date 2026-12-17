import { Inject, Injectable } from '@nestjs/common';
import { Money } from '../../../shared';
import { FraudCheckChain } from '../domain/fraud-check-chain';
import { FraudCheckHandler } from '../domain/fraud-check.handler';
import { FraudCheckDecision } from '../domain/fraud-check.types';
import { getCairoDayBoundsUtc } from './cairo-day';
import {
  FRAUD_ACCOUNT_READER,
  FRAUD_CONFIG_PROVIDER,
  FRAUD_HANDLERS,
  FraudAccountReader,
  FraudConfigProvider,
  PAYMENT_ACTIVITY_READER,
  PaymentActivityReader,
  VELOCITY_BLOCK_STORE,
  VelocityBlockStore,
} from './ports/fraud-checks.ports';

export interface EvaluateFraudCheckRequest {
  readonly accountId: string;
  readonly billAmount: Money;
  readonly at: Date;
}

@Injectable()
export class FraudChecksService {
  private readonly chain: FraudCheckChain;

  constructor(
    @Inject(FRAUD_CONFIG_PROVIDER)
    private readonly configProvider: FraudConfigProvider,
    @Inject(FRAUD_ACCOUNT_READER)
    private readonly accountReader: FraudAccountReader,
    @Inject(PAYMENT_ACTIVITY_READER)
    private readonly activityReader: PaymentActivityReader,
    @Inject(VELOCITY_BLOCK_STORE)
    private readonly velocityBlockStore: VelocityBlockStore,
    @Inject(FRAUD_HANDLERS)
    handlers: readonly FraudCheckHandler[],
  ) {
    this.chain = new FraudCheckChain(handlers);
  }

  async evaluate(
    request: EvaluateFraudCheckRequest,
  ): Promise<FraudCheckDecision> {
    const config = await this.configProvider.getLimitsConfig();
    const account = await this.accountReader.getAccountForFraudCheck(
      request.accountId,
    );

    const { dayStartUtc, dayEndUtc } = getCairoDayBoundsUtc(request.at);
    const windowStartUtc = new Date(
      request.at.getTime() - config.velocityWindowSeconds * 1000,
    );

    const [dailyTotal, recentAttemptCount, velocityBlockedUntil] =
      await Promise.all([
        this.activityReader.getDailyBillTotal(
          request.accountId,
          dayStartUtc,
          dayEndUtc,
        ),
        this.activityReader.countRecentAttempts(
          request.accountId,
          windowStartUtc,
          request.at,
        ),
        this.velocityBlockStore.getBlockedUntil(request.accountId),
      ]);

    const decision = this.chain.evaluate({
      input: {
        accountId: request.accountId,
        billAmount: request.billAmount,
        at: request.at,
        verificationLevel: account.verificationLevel,
        accountStatus: account.status,
        dailyTotal,
        recentAttemptCount,
        velocityBlockedUntil,
      },
      config,
    });

    if (!decision.passed && decision.blockDurationSeconds !== undefined) {
      const blockedUntil = new Date(
        request.at.getTime() + decision.blockDurationSeconds * 1000,
      );
      await this.velocityBlockStore.recordBlock(
        request.accountId,
        blockedUntil,
      );
    }

    return decision;
  }
}
