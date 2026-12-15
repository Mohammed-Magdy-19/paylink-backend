import { customerMessageFor } from '../../../shared/errors/customer-messages';
import { DomainError } from '../../../shared/errors/domain-error';
import { BillerErrorCode, isBillerErrorCode } from './biller-error-code';
import { BillerCode } from './biller.model';

// resolve is the factory looking up an adapter; the other three are the port
// methods that can fail.
export type BillerOperation = 'inquiry' | 'pay' | 'queryStatus' | 'resolve';

export interface BillerErrorContext {
  readonly billerCode: BillerCode;
  readonly operation: BillerOperation;
  // The transport error, kept only for logging. It never reaches a customer.
  readonly cause?: unknown;
}

// The error an adapter or the factory throws, already in canonical form.
export class BillerError extends DomainError {
  declare readonly code: BillerErrorCode;
  readonly billerCode: BillerCode;
  readonly operation: BillerOperation;

  constructor(code: BillerErrorCode, context: BillerErrorContext) {
    if (!isBillerErrorCode(code)) {
      throw new RangeError(`Not a biller error code: ${String(code)}`);
    }
    super(code, customerMessageFor(code));
    this.name = 'BillerError';
    this.billerCode = context.billerCode;
    this.operation = context.operation;
    if (context.cause !== undefined) {
      this.cause = context.cause;
    }
  }
}
