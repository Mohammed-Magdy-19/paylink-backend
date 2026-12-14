import Decimal from 'decimal.js';

// Keep this money type's precision and rounding local to its cloned constructor.
const EgpDecimal = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
});

const MONEY_PATTERN = /^\d{1,10}(?:\.\d{1,2})?$/;
const RATE_PATTERN = /^\d+(?:\.\d+)?$/;

function parseDecimalString(
  value: unknown,
  pattern: RegExp,
  typeError: string,
  formatError = typeError,
): Decimal {
  if (typeof value !== 'string') {
    throw new TypeError(typeError);
  }

  if (!pattern.test(value)) {
    throw new TypeError(formatError);
  }

  return new EgpDecimal(value);
}

export class Money {
  private constructor(private readonly amount: Decimal) {
    // Prevent runtime reassignment of the wrapped Decimal.
    Object.freeze(this);
  }

  static fromString(value: string): Money {
    return new Money(
      parseDecimalString(
        value,
        MONEY_PATTERN,
        'Money value must be a string',
        'Money value must be a non-negative EGP decimal string',
      ),
    );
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
    return new Money(
      this.amount
        .times(
          parseDecimalString(
            rateString,
            RATE_PATTERN,
            'Rate must be a non-negative decimal string',
          ),
        )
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
