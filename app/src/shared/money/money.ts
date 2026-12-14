function notImplemented(): never {
  throw new Error('not implemented');
}

export class Money {
  private constructor() {
    notImplemented();
  }

  static fromString(_value: string): Money {
    return notImplemented();
  }

  static zero(): Money {
    return notImplemented();
  }

  add(_other: Money): Money {
    return notImplemented();
  }

  subtract(_other: Money): Money {
    return notImplemented();
  }

  negate(): Money {
    return notImplemented();
  }

  multiplyByRate(_rateString: string): Money {
    return notImplemented();
  }

  equals(_other: Money): boolean {
    return notImplemented();
  }

  lessThan(_other: Money): boolean {
    return notImplemented();
  }

  lessThanOrEqual(_other: Money): boolean {
    return notImplemented();
  }

  greaterThan(_other: Money): boolean {
    return notImplemented();
  }

  greaterThanOrEqual(_other: Money): boolean {
    return notImplemented();
  }

  isZero(): boolean {
    return notImplemented();
  }

  isNegative(): boolean {
    return notImplemented();
  }

  toString(): string {
    return notImplemented();
  }

  toJSON(): string {
    return notImplemented();
  }
}
