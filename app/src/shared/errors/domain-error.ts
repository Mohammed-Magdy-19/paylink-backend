import { ErrorCode } from './error-code';

export class DomainError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super('not implemented');
    this.code = code;
    this.message = message;
    throw new Error('not implemented');
  }
}
