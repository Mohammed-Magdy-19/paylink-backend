import { ErrorCode } from '../../../../shared/errors/error-code';
import { Money } from '../../../../shared/money/money';
import { BillerError, BillerOperation } from '../../domain/biller-error';
import {
  BillerCode,
  BillerFields,
  BillerPayOutcome,
} from '../../domain/biller.model';
import { HttpResult } from './biller-http';
import { TransportFailure } from './transport-failure';

// Helpers the real adapters share. They carry no biller-specific knowledge.

export function isSuccess(status: number): boolean {
  return status >= 200 && status < 300;
}

export function isClientError(status: number): boolean {
  return status >= 400 && status < 500;
}

export function isSuccessReply(result: HttpResult): boolean {
  return result.kind === 'reply' && isSuccess(result.reply.status);
}

// A request for another biller is a programming error: a plain Error, thrown
// before anything is sent.
export function assertOwnBiller(adapter: string, own: BillerCode, requested: BillerCode): void {
  if (requested !== own) {
    throw new Error(`${adapter} cannot handle biller ${requested}`);
  }
}

// A field the biller needs but the caller left out is a programming error too.
export function requiredField(biller: string, fields: BillerFields, key: string): string {
  const value = fields[key];
  if (value === undefined || value.trim() === '') {
    throw new Error(`${biller} requires fields.${key}`);
  }
  return value;
}

export function parseMoney(text: string): Money | null {
  try {
    return Money.fromString(text);
  } catch {
    return null;
  }
}

// A transport failure on pay: nothing was accepted, or it may have been (Q43).
export function payOutcomeForFailure(failure: TransportFailure): BillerPayOutcome {
  return failure === 'NOT_ACCEPTED' ? { status: 'UNAVAILABLE' } : { status: 'UNKNOWN' };
}

export function billerError(
  code: ErrorCode.BILL_NOT_FOUND | ErrorCode.BILLER_UNAVAILABLE,
  billerCode: BillerCode,
  operation: BillerOperation,
  result?: HttpResult,
): BillerError {
  const cause =
    result === undefined ? undefined : result.kind === 'failure' ? result.cause : result.reply.status;
  return new BillerError(code, { billerCode, operation, cause });
}
