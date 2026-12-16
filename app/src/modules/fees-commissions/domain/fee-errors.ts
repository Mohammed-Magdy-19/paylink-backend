import { DomainError, ErrorCode } from '../../../shared';

export class FeeRuleNotConfiguredError extends Error {
  constructor(serviceType: string) {
    super(`Fee rule not configured for service type: ${serviceType}`);
    this.name = 'FeeRuleNotConfiguredError';
  }
}

export class UnknownFeeStrategyError extends Error {
  constructor(strategyType: string) {
    super(`Unknown fee strategy type: ${strategyType}`);
    this.name = 'UnknownFeeStrategyError';
  }
}

export class InvalidFeeAmountError extends DomainError {
  constructor(message = 'Bill amount must be greater than zero') {
    super(ErrorCode.INVALID_AMOUNT, message);
    this.name = 'InvalidFeeAmountError';
  }
}

export class InvalidFeeConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidFeeConfigError';
  }
}
