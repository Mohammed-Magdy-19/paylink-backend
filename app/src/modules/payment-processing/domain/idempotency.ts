import { createHash } from 'node:crypto';
import { DomainError, ErrorCode } from '../../../shared';

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export class IdempotencyConflictError extends DomainError {
  constructor(
    message = 'Idempotency key was already used with a different payment payload',
  ) {
    super(ErrorCode.IDEMPOTENCY_CONFLICT, message);
    this.name = 'IdempotencyConflictError';
  }
}

export interface IdempotencyPayloadInput {
  readonly walletId: string;
  readonly billerId: string;
  readonly amount: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

export function computePayloadHash(input: IdempotencyPayloadInput): string {
  const sortedFields = Object.keys(input.fields)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = input.fields[key];
      return acc;
    }, {});

  const canonical = JSON.stringify({
    walletId: input.walletId,
    billerId: input.billerId,
    amount: input.amount,
    fields: sortedFields,
  });

  return createHash('sha256').update(canonical).digest('hex');
}
