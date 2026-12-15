import { DomainError } from '../../../shared/errors/domain-error';
import { BillerErrorCode } from './biller-error-code';
import { BillerCode } from './biller.model';

export type BillerOperation = 'inquiry' | 'pay' | 'queryStatus' | 'resolve';

export interface BillerErrorContext {
  readonly billerCode: BillerCode;
  readonly operation: BillerOperation;
  readonly cause?: unknown;
}

// Stub for the red stage of C2a: the tests fail until the green commit.
export class BillerError extends DomainError {
  declare readonly code: BillerErrorCode;
  readonly billerCode: BillerCode;
  readonly operation: BillerOperation;

  constructor(code: BillerErrorCode, context: BillerErrorContext) {
    super(code, '');
    this.billerCode = context.billerCode;
    this.operation = context.operation;
    throw new Error('not implemented');
  }
}
