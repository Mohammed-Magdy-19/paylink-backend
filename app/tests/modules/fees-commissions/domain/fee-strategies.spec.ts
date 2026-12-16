import { Money } from '../../../../src/shared';
import { calculateAgentCommission } from '../../../../src/modules/fees-commissions/domain/agent-commission';
import { FeeQuote } from '../../../../src/modules/fees-commissions/domain/fee-quote';
import { FixedFeeStrategy } from '../../../../src/modules/fees-commissions/domain/fixed-fee.strategy';
import { PercentageFeeStrategy } from '../../../../src/modules/fees-commissions/domain/percentage-fee.strategy';
import { PromotionFeeStrategy } from '../../../../src/modules/fees-commissions/domain/promotion-fee.strategy';
import { TieredFeeStrategy } from '../../../../src/modules/fees-commissions/domain/tiered-fee.strategy';

describe('Fee strategies and agent commission (domain)', () => {
  const fixedStrategy = new FixedFeeStrategy();
  const percentageStrategy = new PercentageFeeStrategy();
  const tieredStrategy = new TieredFeeStrategy();
  const promotionStrategy = new PromotionFeeStrategy();

  it('test_fixed_fee_electricity_and_water', () => {
    const elecFee = fixedStrategy.calculate({
      billAmount: Money.fromString('350.00'),
      parameters: { fixedAmount: '2.50' },
    });
    const waterFee = fixedStrategy.calculate({
      billAmount: Money.fromString('120.00'),
      parameters: { fixedAmount: '2.50' },
    });

    expect(elecFee.toString()).toBe('2.50');
    expect(waterFee.toString()).toBe('2.50');
  });

  it('test_percentage_fee_rounds_half_up', () => {
    const parameters = { rate: '0.015', minimumFee: '1.00' };

    expect(
      percentageStrategy
        .calculate({ billAmount: Money.fromString('120.00'), parameters })
        .toString(),
    ).toBe('1.80');
    expect(
      percentageStrategy
        .calculate({ billAmount: Money.fromString('67.00'), parameters })
        .toString(),
    ).toBe('1.01');
    expect(
      percentageStrategy
        .calculate({ billAmount: Money.fromString('100.00'), parameters })
        .toString(),
    ).toBe('1.50');
  });

  it('test_percentage_fee_applies_minimum_fee', () => {
    const parameters = { rate: '0.015', minimumFee: '1.00' };

    expect(
      percentageStrategy
        .calculate({ billAmount: Money.fromString('40.00'), parameters })
        .toString(),
    ).toBe('1.00');
    expect(
      percentageStrategy
        .calculate({ billAmount: Money.fromString('66.33'), parameters })
        .toString(),
    ).toBe('1.00');
    expect(
      percentageStrategy
        .calculate({ billAmount: Money.fromString('66.67'), parameters })
        .toString(),
    ).toBe('1.00');
    expect(
      percentageStrategy
        .calculate({ billAmount: Money.fromString('5.00'), parameters })
        .toString(),
    ).toBe('1.00');
  });

  it('test_internet_tier_boundary_200_00_and_200_01', () => {
    const parameters = {
      threshold: '200.00',
      lowFee: '2.00',
      highFee: '4.00',
    };

    expect(
      tieredStrategy
        .calculate({ billAmount: Money.fromString('200.00'), parameters })
        .toString(),
    ).toBe('2.00');
    expect(
      tieredStrategy
        .calculate({ billAmount: Money.fromString('200.01'), parameters })
        .toString(),
    ).toBe('4.00');
  });

  it('test_total_is_bill_amount_plus_fee', () => {
    const quote = FeeQuote.create(
      Money.fromString('350.00'),
      Money.fromString('2.50'),
      'FIXED',
    );

    expect(quote.fee.toString()).toBe('2.50');
    expect(quote.total.toString()).toBe('352.50');
    expect(quote.appliedStrategy).toBe('FIXED');

    const promoFee = promotionStrategy.calculate({
      billAmount: Money.fromString('350.00'),
      parameters: {},
    });
    expect(promoFee.toString()).toBe('0.00');
  });

  describe('test_agent_commission_40_percent', () => {
    it('test_commission_zero_when_fee_zero', () => {
      expect(calculateAgentCommission(Money.zero(), '0.40').toString()).toBe(
        '0.00',
      );
    });

    it('test_commission_rounds_half_up', () => {
      // 0.04 * 0.125 = 0.005 -> rounds half up to 0.01
      expect(
        calculateAgentCommission(Money.fromString('0.04'), '0.125').toString(),
      ).toBe('0.01');
      // 1.01 * 0.40 = 0.404 -> 0.40
      expect(
        calculateAgentCommission(Money.fromString('1.01'), '0.40').toString(),
      ).toBe('0.40');
      // 1.50 * 0.40 = 0.60
      expect(
        calculateAgentCommission(Money.fromString('1.50'), '0.40').toString(),
      ).toBe('0.60');
    });
  });
});
