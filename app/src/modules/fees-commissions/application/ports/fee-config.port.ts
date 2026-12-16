export const FEE_CONFIG_PROVIDER = Symbol('FEE_CONFIG_PROVIDER');

export interface FeeRuleConfig {
  readonly strategyType: string;
  readonly parameters: Readonly<Record<string, string>>;
}

export interface PromotionConfig {
  readonly billerCode: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
}

export interface FeeConfigProvider {
  getFeeRule(serviceType: string): Promise<FeeRuleConfig | null>;
  getPromotion(): Promise<PromotionConfig | null>;
  getAgentCommissionRate(): Promise<string>;
}
