import { Money } from '../../../../src/shared';
import {
  FeeCalculatorService,
  FeeConfigProvider,
  FeeRuleConfig,
  FeeRuleNotConfiguredError,
  FeeStrategy,
  FeeStrategyContext,
  FeeStrategyResolver,
  InvalidFeeAmountError,
  PromotionConfig,
  UnknownFeeStrategyError,
} from '@modules/fees-commissions';
import { FixedFeeStrategy } from '../../../../src/modules/fees-commissions/domain/fixed-fee.strategy';
import { PercentageFeeStrategy } from '../../../../src/modules/fees-commissions/domain/percentage-fee.strategy';
import { PromotionFeeStrategy } from '../../../../src/modules/fees-commissions/domain/promotion-fee.strategy';
import { TieredFeeStrategy } from '../../../../src/modules/fees-commissions/domain/tiered-fee.strategy';

class InMemoryFeeConfigProvider implements FeeConfigProvider {
  constructor(
    private readonly rules: Record<string, FeeRuleConfig>,
    private readonly promotion: PromotionConfig | null,
    private readonly commissionRate: string,
  ) {}

  async getFeeRule(serviceType: string): Promise<FeeRuleConfig | null> {
    return this.rules[serviceType] ?? null;
  }

  async getPromotion(): Promise<PromotionConfig | null> {
    return this.promotion;
  }

  async getAgentCommissionRate(): Promise<string> {
    return this.commissionRate;
  }
}

const DEFAULT_RULES: Record<string, FeeRuleConfig> = {
  ELECTRICITY: { strategyType: 'FIXED', parameters: { fixedAmount: '2.50' } },
  WATER: { strategyType: 'FIXED', parameters: { fixedAmount: '2.50' } },
  MOBILE_TOPUP: {
    strategyType: 'PERCENTAGE',
    parameters: { rate: '0.015', minimumFee: '1.00' },
  },
  INTERNET: {
    strategyType: 'TIERED',
    parameters: { threshold: '200.00', lowFee: '2.00', highFee: '4.00' },
  },
};

function createCalculator(
  rules: Record<string, FeeRuleConfig> = DEFAULT_RULES,
  promotion: PromotionConfig | null = null,
  commissionRate = '0.40',
  extraStrategies: readonly FeeStrategy[] = [],
): FeeCalculatorService {
  const resolver = new FeeStrategyResolver([
    new FixedFeeStrategy(),
    new PercentageFeeStrategy(),
    new TieredFeeStrategy(),
    new PromotionFeeStrategy(),
    ...extraStrategies,
  ]);
  return new FeeCalculatorService(
    new InMemoryFeeConfigProvider(rules, promotion, commissionRate),
    resolver,
  );
}

describe('test_fee_rules_and_promotion', () => {
  const at = new Date('2026-12-05T12:00:00.000Z');
  const activePromotion: PromotionConfig = {
    billerCode: 'ELECTROCO',
    startsAt: new Date('2026-12-01T00:00:00.000Z'),
    endsAt: new Date('2026-12-10T00:00:00.000Z'),
  };

  it.each([
    {
      label: 'Electricity 350.00',
      serviceType: 'ELECTRICITY',
      billerCode: 'ELECTROCO',
      bill: '350.00',
      promotion: null,
      expectedFee: '2.50',
      expectedTotal: '352.50',
      expectedCommission: '1.00',
    },
    {
      label: 'Water 120.00',
      serviceType: 'WATER',
      billerCode: 'AQUACO',
      bill: '120.00',
      promotion: null,
      expectedFee: '2.50',
      expectedTotal: '122.50',
      expectedCommission: '1.00',
    },
    {
      label: 'Mobile 120.00',
      serviceType: 'MOBILE_TOPUP',
      billerCode: 'TOPUPNET',
      bill: '120.00',
      promotion: null,
      expectedFee: '1.80',
      expectedTotal: '121.80',
      expectedCommission: '0.72',
    },
    {
      label: 'Mobile 40.00 (minimum applies)',
      serviceType: 'MOBILE_TOPUP',
      billerCode: 'TOPUPNET',
      bill: '40.00',
      promotion: null,
      expectedFee: '1.00',
      expectedTotal: '41.00',
      expectedCommission: '0.40',
    },
    {
      label: 'Internet 200.00',
      serviceType: 'INTERNET',
      billerCode: 'NETCO',
      bill: '200.00',
      promotion: null,
      expectedFee: '2.00',
      expectedTotal: '202.00',
      expectedCommission: '0.80',
    },
    {
      label: 'Internet 200.01',
      serviceType: 'INTERNET',
      billerCode: 'NETCO',
      bill: '200.01',
      promotion: null,
      expectedFee: '4.00',
      expectedTotal: '204.01',
      expectedCommission: '1.60',
    },
    {
      label: 'Any biller during active promotion',
      serviceType: 'ELECTRICITY',
      billerCode: 'ELECTROCO',
      bill: '350.00',
      promotion: activePromotion,
      expectedFee: '0.00',
      expectedTotal: '350.00',
      expectedCommission: '0.00',
    },
  ])(
    'test_fee_and_commission_examples: $label',
    async ({
      serviceType,
      billerCode,
      bill,
      promotion,
      expectedFee,
      expectedTotal,
      expectedCommission,
    }) => {
      const calculator = createCalculator(DEFAULT_RULES, promotion);
      const quote = await calculator.quoteFee({
        serviceType,
        billerCode,
        billAmount: Money.fromString(bill),
        at,
      });
      const commission = await calculator.calculateAgentCommission(quote.fee);

      expect(quote.fee.toString()).toBe(expectedFee);
      expect(quote.total.toString()).toBe(expectedTotal);
      expect(commission.toString()).toBe(expectedCommission);
    },
  );

  it('test_promotion_gives_zero_fee_for_chosen_biller_only', async () => {
    const calculator = createCalculator(DEFAULT_RULES, activePromotion);

    const promoQuote = await calculator.quoteFee({
      serviceType: 'ELECTRICITY',
      billerCode: 'ELECTROCO',
      billAmount: Money.fromString('350.00'),
      at,
    });
    const otherQuote = await calculator.quoteFee({
      serviceType: 'WATER',
      billerCode: 'AQUACO',
      billAmount: Money.fromString('120.00'),
      at,
    });

    expect(promoQuote.fee.toString()).toBe('0.00');
    expect(promoQuote.appliedStrategy).toBe('PROMOTION');
    expect(otherQuote.fee.toString()).toBe('2.50');
    expect(otherQuote.appliedStrategy).toBe('FIXED');
  });

  it('test_promotion_not_active_before_start_or_at_end', async () => {
    const calculator = createCalculator(DEFAULT_RULES, activePromotion);

    const beforeStart = await calculator.quoteFee({
      serviceType: 'ELECTRICITY',
      billerCode: 'ELECTROCO',
      billAmount: Money.fromString('350.00'),
      at: new Date('2026-11-30T23:59:59.999Z'),
    });
    const atExactStart = await calculator.quoteFee({
      serviceType: 'ELECTRICITY',
      billerCode: 'ELECTROCO',
      billAmount: Money.fromString('350.00'),
      at: new Date('2026-12-01T00:00:00.000Z'),
    });
    const atExactEnd = await calculator.quoteFee({
      serviceType: 'ELECTRICITY',
      billerCode: 'ELECTROCO',
      billAmount: Money.fromString('350.00'),
      at: new Date('2026-12-10T00:00:00.000Z'),
    });

    expect(beforeStart.fee.toString()).toBe('2.50');
    expect(atExactStart.fee.toString()).toBe('0.00');
    expect(atExactEnd.fee.toString()).toBe('2.50');
  });

  it('test_missing_promotion_config_means_no_promotion', async () => {
    const calculator = createCalculator(DEFAULT_RULES, null);
    const quote = await calculator.quoteFee({
      serviceType: 'ELECTRICITY',
      billerCode: 'ELECTROCO',
      billAmount: Money.fromString('350.00'),
      at,
    });

    expect(quote.fee.toString()).toBe('2.50');
  });

  it('test_fee_values_come_from_configuration', async () => {
    const customRules: Record<string, FeeRuleConfig> = {
      ...DEFAULT_RULES,
      ELECTRICITY: { strategyType: 'FIXED', parameters: { fixedAmount: '5.00' } },
    };
    const calculator = createCalculator(customRules, null, '0.50');
    const quote = await calculator.quoteFee({
      serviceType: 'ELECTRICITY',
      billerCode: 'ELECTROCO',
      billAmount: Money.fromString('100.00'),
      at,
    });
    const commission = await calculator.calculateAgentCommission(quote.fee);

    expect(quote.fee.toString()).toBe('5.00');
    expect(quote.total.toString()).toBe('105.00');
    expect(commission.toString()).toBe('2.50');
  });

  it('test_fee_calculation_never_uses_floats', async () => {
    const calculator = createCalculator();

    const q6633 = await calculator.quoteFee({
      serviceType: 'MOBILE_TOPUP',
      billerCode: 'TOPUPNET',
      billAmount: Money.fromString('66.33'),
      at,
    });
    const q6700 = await calculator.quoteFee({
      serviceType: 'MOBILE_TOPUP',
      billerCode: 'TOPUPNET',
      billAmount: Money.fromString('67.00'),
      at,
    });

    expect(typeof q6633.fee.toString()).toBe('string');
    expect(q6633.fee.toString()).toBe('1.00');
    expect(q6633.total.toString()).toBe('67.33');
    expect(q6700.fee.toString()).toBe('1.01');
    expect(q6700.total.toString()).toBe('68.01');
  });

  it('test_fees_are_calculated_even_outside_single_payment_limits', async () => {
    const calculator = createCalculator();

    const belowMin = await calculator.quoteFee({
      serviceType: 'ELECTRICITY',
      billerCode: 'ELECTROCO',
      billAmount: Money.fromString('4.99'),
      at,
    });
    const aboveMax = await calculator.quoteFee({
      serviceType: 'INTERNET',
      billerCode: 'NETCO',
      billAmount: Money.fromString('10000.01'),
      at,
    });

    expect(belowMin.fee.toString()).toBe('2.50');
    expect(belowMin.total.toString()).toBe('7.49');
    expect(aboveMax.fee.toString()).toBe('4.00');
    expect(aboveMax.total.toString()).toBe('10004.01');
  });

  it('test_non_positive_amount_is_rejected', async () => {
    const calculator = createCalculator();

    await expect(
      calculator.quoteFee({
        serviceType: 'ELECTRICITY',
        billerCode: 'ELECTROCO',
        billAmount: Money.zero(),
        at,
      }),
    ).rejects.toThrow(InvalidFeeAmountError);

    await expect(
      calculator.quoteFee({
        serviceType: 'ELECTRICITY',
        billerCode: 'ELECTROCO',
        billAmount: Money.fromString('1.00').negate(),
        at,
      }),
    ).rejects.toThrow(InvalidFeeAmountError);
  });

  it('test_missing_fee_rule_fails_fast_with_clear_error', async () => {
    const calculator = createCalculator({
      ...DEFAULT_RULES,
      UNKNOWN_STRATEGY_SVC: { strategyType: 'MYSTERY', parameters: {} },
    });

    await expect(
      calculator.quoteFee({
        serviceType: 'UNCONFIGURED_SERVICE',
        billerCode: 'ANY',
        billAmount: Money.fromString('100.00'),
        at,
      }),
    ).rejects.toThrow(FeeRuleNotConfiguredError);

    await expect(
      calculator.quoteFee({
        serviceType: 'UNKNOWN_STRATEGY_SVC',
        billerCode: 'ANY',
        billAmount: Money.fromString('100.00'),
        at,
      }),
    ).rejects.toThrow(UnknownFeeStrategyError);
  });

  it('test_new_strategy_can_be_added_without_changing_calculator', async () => {
    class FlatPlusOneStrategy implements FeeStrategy {
      readonly type = 'FLAT_PLUS_ONE';
      calculate(context: FeeStrategyContext): Money {
        return Money.fromString(context.parameters.base).add(
          Money.fromString('1.00'),
        );
      }
    }

    const calculator = createCalculator(
      {
        GAS: { strategyType: 'FLAT_PLUS_ONE', parameters: { base: '3.00' } },
      },
      null,
      '0.40',
      [new FlatPlusOneStrategy()],
    );

    const quote = await calculator.quoteFee({
      serviceType: 'GAS',
      billerCode: 'GASCO',
      billAmount: Money.fromString('50.00'),
      at,
    });

    expect(quote.fee.toString()).toBe('4.00');
    expect(quote.total.toString()).toBe('54.00');
    expect(quote.appliedStrategy).toBe('FLAT_PLUS_ONE');
  });
});
