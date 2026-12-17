import { DomainError, ErrorCode } from '../../../shared';

export class BillerNotFoundError extends DomainError {
  constructor(billerId: string) {
    super(ErrorCode.BILLER_UNAVAILABLE, `Biller not found: ${billerId}`);
    this.name = 'BillerNotFoundError';
  }
}

export class BillerDisabledError extends DomainError {
  constructor(billerId: string) {
    super(ErrorCode.BILLER_UNAVAILABLE, `Biller is disabled: ${billerId}`);
    this.name = 'BillerDisabledError';
  }
}

export class DuplicateBillerCodeError extends Error {
  constructor(code: string) {
    super(`Biller code already exists: ${code}`);
    this.name = 'DuplicateBillerCodeError';
  }
}

export class InvalidFieldDefinitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidFieldDefinitionError';
  }
}

export class InvalidServiceAmountRangeError extends DomainError {
  constructor(serviceCode: string) {
    super(
      ErrorCode.INVALID_AMOUNT,
      `Service ${serviceCode} minAmount must not exceed maxAmount`,
    );
    this.name = 'InvalidServiceAmountRangeError';
  }
}

export class CatalogValidationError extends Error {
  constructor(
    public readonly errors: Readonly<Record<string, readonly string[]>>,
    message = 'Catalog field validation failed',
  ) {
    super(message);
    this.name = 'CatalogValidationError';
  }
}
