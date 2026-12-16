import { Money } from '../../../shared';

export class FeeQuote {
  private constructor(
    public readonly fee: Money,
    public readonly total: Money,
    public readonly appliedStrategy: string,
  ) {}

  static create(
    _billAmount: Money,
    _fee: Money,
    _appliedStrategy: string,
  ): FeeQuote {
    void _billAmount;
    void _fee;
    void _appliedStrategy;
    throw new Error('Not implemented');
  }
}
