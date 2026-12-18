import type { Money } from '../../../../shared';
import type { TransactionContext } from '../../../../shared/db';
import type { PaymentStateHistoryEntry } from '../../domain/payment-state-history-entry';
import type { PaymentStatus } from '../../domain/payment-status';

export const PAYMENT_PROCESSING_REPOSITORY = Symbol(
  'PAYMENT_PROCESSING_REPOSITORY',
);

export interface PaymentRecord {
  readonly id: string;
  readonly reference: string;
  readonly idempotencyKey: string;
  readonly customerAccountId: string;
  readonly agentAccountId: string | null;
  readonly billerServiceId: string;
  readonly billAmount: string;
  readonly feeAmount: string;
  readonly totalAmount: string;
  readonly status: PaymentStatus;
  readonly createdAt: Date;
}

export interface IdempotencyRecordData {
  readonly id: string;
  readonly accountId: string;
  readonly idempotencyKey: string;
  readonly payloadHash: string;
  readonly paymentId: string | null;
  readonly createdAt: Date;
  readonly expiresAt: Date;
}

export interface ReserveIdempotencyInput {
  readonly accountId: string;
  readonly idempotencyKey: string;
  readonly payloadHash: string;
  readonly now: Date;
  readonly expiresAt: Date;
}

export type ReserveIdempotencyResult =
  | { readonly outcome: 'RESERVED'; readonly record: IdempotencyRecordData }
  | { readonly outcome: 'REPLAY'; readonly record: IdempotencyRecordData }
  | { readonly outcome: 'CONFLICT'; readonly record: IdempotencyRecordData };

export interface PaymentWithHistory {
  readonly payment: PaymentRecord;
  readonly history: readonly PaymentStateHistoryEntry[];
}

export interface PaymentProcessingRepository {
  transaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T>;
  lockPayment(paymentId: string, tx: TransactionContext): Promise<void>;
  reserveIdempotencyKey(
    input: ReserveIdempotencyInput,
    tx: TransactionContext,
  ): Promise<ReserveIdempotencyResult>;
  attachPaymentToIdempotency(
    idempotencyRecordId: string,
    paymentId: string,
    tx: TransactionContext,
  ): Promise<void>;
  createPayment(
    payment: PaymentRecord,
    initialHistory: PaymentStateHistoryEntry,
    tx: TransactionContext,
  ): Promise<void>;
  appendTransition(
    paymentId: string,
    newStatus: PaymentStatus,
    entry: PaymentStateHistoryEntry,
    tx: TransactionContext,
  ): Promise<void>;
  findById(
    paymentId: string,
    tx?: TransactionContext,
  ): Promise<PaymentWithHistory | null>;
  findByReference(
    reference: string,
    tx?: TransactionContext,
  ): Promise<PaymentWithHistory | null>;
  getDailyBillTotal(
    accountId: string,
    dayStartUtc: Date,
    dayEndUtc: Date,
    tx?: TransactionContext,
  ): Promise<Money>;
  countRecentAttempts(
    accountId: string,
    windowStartUtc: Date,
    atUtc: Date,
    tx?: TransactionContext,
  ): Promise<number>;
  findAwaitingReconciliation(
    tx?: TransactionContext,
  ): Promise<readonly PaymentRecord[]>;
  findSentToBillerByServiceIds(
    billerServiceIds: readonly string[],
    tx?: TransactionContext,
  ): Promise<readonly PaymentRecord[]>;
}
