import { ErrorCode } from './error-code';

export class DomainError extends Error {
  // Keep the machine-readable code separate from the customer-facing message.
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'DomainError';
  }
}
