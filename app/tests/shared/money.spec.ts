import { Money } from '../../src/shared';
import { capture } from './test-outcome';

describe('Money', () => {
  it('parses accepted decimal strings and serializes with two decimals', () => {
    expect(capture(() => Money.fromString('350.50').toString())).toEqual({
      kind: 'value',
      value: '350.50',
    });
    expect(capture(() => Money.fromString('350').toString())).toEqual({
      kind: 'value',
      value: '350.00',
    });
    expect(capture(() => Money.fromString('12.5').toString())).toEqual({
      kind: 'value',
      value: '12.50',
    });
  });

  it('rejects malformed, negative, and whitespace-padded strings', () => {
    for (const input of ['350.555', '-5', '1e3', '', ' 12.5 ']) {
      expect(capture(() => Money.fromString(input)).kind).toBe('error');
    }
  });

  it('rejects numbers at the type and runtime boundaries', () => {
    const runtimeNumber = capture(() => {
      // @ts-expect-error Money accepts strings only; this deliberately exercises the runtime guard.
      return Money.fromString(350);
    });

    expect(runtimeNumber.kind).toBe('error');
    if (runtimeNumber.kind === 'error') {
      expect(runtimeNumber.error).toBeInstanceOf(TypeError);
    }
  });

  it('adds exactly and leaves the original values unchanged', () => {
    const cases = [
      ['0.1', '0.2', '0.30'],
      ['350.00', '2.50', '352.50'],
    ] as const;

    for (const [left, right, sum] of cases) {
      expect(
        capture(() =>
          Money.fromString(left).add(Money.fromString(right)).toString(),
        ),
      ).toEqual({ kind: 'value', value: sum });
    }

    expect(capture(() => Money.fromString('350.00').toString())).toEqual({
      kind: 'value',
      value: '350.00',
    });
  });

  it.each([
    ['120.00', '0.015', '1.80'],
    ['40.00', '0.015', '0.60'],
    ['66.33', '0.015', '0.99'],
    ['67.00', '0.015', '1.01'],
    ['2.50', '0.40', '1.00'],
    ['1.80', '0.40', '0.72'],
  ])('multiplies %s by rate %s with half-up rounding', (amount, rate, result) => {
    expect(
      capture(() => Money.fromString(amount).multiplyByRate(rate).toString()),
    ).toEqual({ kind: 'value', value: result });
  });

  it('supports zero, signed arithmetic, comparisons, and string JSON', () => {
    expect(capture(() => Money.zero().toString())).toEqual({
      kind: 'value',
      value: '0.00',
    });
    expect(
      capture(() =>
        Money.fromString('1.00').subtract(Money.fromString('2.25')).toString(),
      ),
    ).toEqual({ kind: 'value', value: '-1.25' });
    expect(capture(() => Money.fromString('1.25').negate().isNegative())).toEqual({
      kind: 'value',
      value: true,
    });
    expect(
      capture(() => Money.fromString('0.00').isZero()),
    ).toEqual({ kind: 'value', value: true });
    expect(
      capture(() => Money.fromString('1.00').lessThan(Money.fromString('2.00'))),
    ).toEqual({ kind: 'value', value: true });
    expect(
      capture(() => Money.fromString('2.00').lessThanOrEqual(Money.fromString('2.00'))),
    ).toEqual({ kind: 'value', value: true });
    expect(
      capture(() => Money.fromString('2.00').greaterThan(Money.fromString('1.00'))),
    ).toEqual({ kind: 'value', value: true });
    expect(
      capture(() => Money.fromString('2.00').greaterThanOrEqual(Money.fromString('2.00'))),
    ).toEqual({ kind: 'value', value: true });
    expect(
      capture(() => Money.fromString('2.00').equals(Money.fromString('2.00'))),
    ).toEqual({ kind: 'value', value: true });
    expect(capture(() => Money.fromString('350').toJSON())).toEqual({
      kind: 'value',
      value: '350.00',
    });
  });
});
