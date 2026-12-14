import Decimal from 'decimal.js';

const EgpDecimal = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
});

const MONEY_PATTERN = /^\d{1,10}(?:\.\d{1,2})?$/;
const RATE_PATTERN = /^\d+(?:\.\d+)?$/;

export class Money {
  private constructor(private readonly amount: Decimal) {
    Object.freeze(this);
  }

  static fromString(value: string): Money {
    if (typeof value !== 'string') {
      throw new TypeError('Money value must be a string');
    }

    if (!MONEY_PATTERN.test(value)) {
      throw new TypeError('Money value must be a non-negative EGP decimal string');
    }

    return new Money(new EgpDecimal(value));
  }

  static zero(): Money {
    return new Money(new EgpDecimal(0));
  }

  add(other: Money): Money {
    return new Money(this.amount.plus(other.amount));
  }

  subtract(other: Money): Money {
    return new Money(this.amount.minus(other.amount));
  }

  negate(): Money {
    return new Money(this.amount.negated());
  }

  multiplyByRate(rateString: string): Money {
    if (typeof rateString !== 'string' || !RATE_PATTERN.test(rateString)) {
      throw new TypeError('Rate must be a non-negative decimal string');
    }

    return new Money(
      this.amount
        .times(new EgpDecimal(rateString))
        .toDecimalPlaces(2, EgpDecimal.ROUND_HALF_UP),
    );
  }

  equals(other: Money): boolean {
    return this.amount.equals(other.amount);
  }

  lessThan(other: Money): boolean {
    return this.amount.lessThan(other.amount);
  }

  lessThanOrEqual(other: Money): boolean {
    return this.amount.lessThanOrEqualTo(other.amount);
  }

  greaterThan(other: Money): boolean {
    return this.amount.greaterThan(other.amount);
  }

  greaterThanOrEqual(other: Money): boolean {
    return this.amount.greaterThanOrEqualTo(other.amount);
  }

  isZero(): boolean {
    return this.amount.isZero();
  }

  isNegative(): boolean {
    return this.amount.isNegative() && !this.amount.isZero();
  }

  toString(): string {
    return this.amount.toFixed(2);
  }

  toJSON(): string {
    return this.toString();
  }
}
