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

  async getFeeRule(_serviceType: string): Promise<FeeRuleConfig | null> {
    void _serviceType;
    throw new Error('Not implemented');
  }

  async getPromotion(): Promise<PromotionConfig | null> {
    throw new Error('Not implemented');
  }

  async getAgentCommissionRate(): Promise<string> {
    throw new Error('Not implemented');
  }
}
