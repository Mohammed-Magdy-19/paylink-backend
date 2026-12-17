import { Injectable } from '@nestjs/common';
import { ConfigService } from '../../../shared';
import { FraudConfigProvider } from '../application/ports/fraud-checks.ports';
import { FraudLimitsConfig } from '../domain/fraud-check.types';

@Injectable()
export class ConfigFraudConfigProvider implements FraudConfigProvider {
  constructor(private readonly configService: ConfigService) {}

  async getLimitsConfig(): Promise<FraudLimitsConfig> {
    const [
      singleMin,
      singleMax,
      dailyLimitBasic,
      dailyLimitVerified,
      velocityMaxAttempts,
      velocityWindowSeconds,
      velocityBlockSeconds,
    ] = await Promise.all([
      this.configService.getMoney('payment.single.min'),
      this.configService.getMoney('payment.single.max'),
      this.configService.getMoney('payment.daily.basic'),
      this.configService.getMoney('payment.daily.verified'),
      this.configService.getInteger('velocity.max_attempts'),
      this.configService.getDurationSeconds('velocity.window'),
      this.configService.getDurationSeconds('velocity.block'),
    ]);

    return {
      singleMin,
      singleMax,
      dailyLimitBasic,
      dailyLimitVerified,
      velocityMaxAttempts,
      velocityWindowSeconds,
      velocityBlockSeconds,
    };
  }
}
