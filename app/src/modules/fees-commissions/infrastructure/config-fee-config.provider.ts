import { Injectable } from '@nestjs/common';
import { ConfigService } from '../../../shared';
import {
  FeeConfigProvider,
  FeeRuleConfig,
  PromotionConfig,
} from '../application/ports/fee-config.port';

@Injectable()
export class ConfigFeeConfigProvider implements FeeConfigProvider {
  constructor(private readonly configService: ConfigService) {}

  async getFeeRule(serviceType: string): Promise<FeeRuleConfig | null> {
    switch (serviceType) {
      case 'ELECTRICITY':
      case 'WATER': {
        const fixedAmount = await this.configService.getMoney('fee.fixed');
        return {
          strategyType: 'FIXED',
          parameters: { fixedAmount: fixedAmount.toString() },
        };
      }
      case 'MOBILE_TOPUP': {
        const rate = await this.configService.getRate('fee.mobile.rate');
        const minimumFee = await this.configService.getMoney(
          'fee.mobile.minimum',
        );
        return {
          strategyType: 'PERCENTAGE',
          parameters: { rate, minimumFee: minimumFee.toString() },
        };
      }
      case 'INTERNET': {
        const threshold = await this.configService.getMoney(
          'fee.internet.threshold',
        );
        const lowFee = await this.configService.getMoney('fee.internet.low');
        const highFee = await this.configService.getMoney('fee.internet.high');
        return {
          strategyType: 'TIERED',
          parameters: {
            threshold: threshold.toString(),
            lowFee: lowFee.toString(),
            highFee: highFee.toString(),
          },
        };
      }
      default:
        return null;
    }
  }

  async getPromotion(): Promise<PromotionConfig | null> {
    try {
      const [billerCode, startsAt, endsAt] = await Promise.all([
        this.configService.getString('promotion.biller_code'),
        this.configService.getPromotionDate('promotion.start_date'),
        this.configService.getPromotionDate('promotion.end_date'),
      ]);
      return { billerCode, startsAt, endsAt };
    } catch (error: unknown) {
      if (
        error instanceof Error &&
        error.message.startsWith('Missing configuration key: promotion.')
      ) {
        return null;
      }
      throw error;
    }
  }

  async getAgentCommissionRate(): Promise<string> {
    return this.configService.getRate('commission.agent.rate');
  }
}
