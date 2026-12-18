import { Injectable } from '@nestjs/common';
import { Money } from '../../../shared';
import type { TransactionContext } from '../../../shared/db';
import {
  IdempotencyRecordData,
  PaymentProcessingRepository,
  PaymentRecord,
  PaymentWithHistory,
  ReserveIdempotencyInput,
  ReserveIdempotencyResult,
} from '../application/ports/payment-processing.repository.port';
import { PaymentStateHistoryEntry } from '../domain/payment-state-history-entry';
import { PaymentStatus } from '../domain/payment-status';
import { PaymentTransitionEvent } from '../domain/payment-transition-event';

@Injectable()
export class InMemoryPaymentProcessingRepository
  implements PaymentProcessingRepository
{
  private readonly payments = new Map<string, PaymentRecord>();
  private readonly idByReference = new Map<string, string>();
  private readonly historyByPaymentId = new Map<
    string,
    PaymentStateHistoryEntry[]
  >();
  private readonly idempotencyRecords = new Map<string, IdempotencyRecordData>();
  private readonly keyLocks = new Map<string, Promise<void>>();

  private txQueue: Promise<void> = Promise.resolve();

  async transaction<T>(
    work: (tx: TransactionContext) => Promise<T>,
  ): Promise<T> {
    const previous = this.txQueue;
    let release!: () => void;
    this.txQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await work({} as TransactionContext);
    } finally {
      release();
    }
  }

  async lockPayment(): Promise<void> {}

  async reserveIdempotencyKey(
    input: ReserveIdempotencyInput,
  ): Promise<ReserveIdempotencyResult> {
    const compositeKey = `${input.accountId}:${input.idempotencyKey}`;
    return this.withKeyLock(compositeKey, async () => {
      const existing = this.idempotencyRecords.get(compositeKey);
      if (existing && existing.expiresAt.getTime() > input.now.getTime()) {
        if (existing.payloadHash === input.payloadHash) {
          return { outcome: 'REPLAY', record: existing };
        }
        return { outcome: 'CONFLICT', record: existing };
      }

      const record: IdempotencyRecordData = {
        id: existing?.id ?? globalThis.crypto.randomUUID(),
        accountId: input.accountId,
        idempotencyKey: input.idempotencyKey,
        payloadHash: input.payloadHash,
        paymentId: null,
        createdAt: input.now,
        expiresAt: input.expiresAt,
      };
      this.idempotencyRecords.set(compositeKey, record);
      return { outcome: 'RESERVED', record };
    });
  }

  async attachPaymentToIdempotency(
    idempotencyRecordId: string,
    paymentId: string,
  ): Promise<void> {
    for (const [key, record] of this.idempotencyRecords.entries()) {
      if (record.id === idempotencyRecordId) {
        this.idempotencyRecords.set(key, { ...record, paymentId });
        return;
      }
    }
  }

  async createPayment(
    payment: PaymentRecord,
    initialHistory: PaymentStateHistoryEntry,
  ): Promise<void> {
    this.payments.set(payment.id, payment);
    this.idByReference.set(payment.reference, payment.id);
    this.historyByPaymentId.set(payment.id, [initialHistory]);
  }

  async appendTransition(
    paymentId: string,
    newStatus: PaymentStatus,
    entry: PaymentStateHistoryEntry,
  ): Promise<void> {
    const existing = this.payments.get(paymentId);
    if (!existing) {
      throw new Error(`Payment not found: ${paymentId}`);
    }
    this.payments.set(paymentId, { ...existing, status: newStatus });
    const history = this.historyByPaymentId.get(paymentId) ?? [];
    history.push(entry);
    this.historyByPaymentId.set(paymentId, history);
  }

  async findById(
    paymentId: string,
  ): Promise<PaymentWithHistory | null> {
    const payment = this.payments.get(paymentId);
    if (!payment) {
      return null;
    }
    const history = [...(this.historyByPaymentId.get(payment.id) ?? [])];
    return { payment, history };
  }

  async findByReference(
    reference: string,
  ): Promise<PaymentWithHistory | null> {
    const paymentId = this.idByReference.get(reference);
    if (!paymentId) {
      return null;
    }
    return this.findById(paymentId);
  }

  async getDailyBillTotal(
    accountId: string,
    dayStartUtc: Date,
    dayEndUtc: Date,
  ): Promise<Money> {
    const countedStatuses = new Set<PaymentStatus>([
      PaymentStatus.FundsHeld,
      PaymentStatus.SentToBiller,
      PaymentStatus.Unknown,
      PaymentStatus.Completed,
    ]);

    let total = Money.zero();
    for (const payment of this.payments.values()) {
      if (
        payment.customerAccountId === accountId &&
        countedStatuses.has(payment.status) &&
        payment.createdAt.getTime() >= dayStartUtc.getTime() &&
        payment.createdAt.getTime() < dayEndUtc.getTime()
      ) {
        total = total.add(Money.fromString(payment.billAmount));
      }
    }
    return total;
  }

  async countRecentAttempts(
    accountId: string,
    windowStartUtc: Date,
    atUtc: Date,
  ): Promise<number> {
    let count = 0;
    for (const payment of this.payments.values()) {
      const createdAtMs = payment.createdAt.getTime();
      if (
        payment.customerAccountId === accountId &&
        createdAtMs >= windowStartUtc.getTime() &&
        createdAtMs <= atUtc.getTime()
      ) {
        count += 1;
      }
    }
    return count;
  }

  async findAwaitingReconciliation(): Promise<readonly PaymentRecord[]> {
    const result: PaymentRecord[] = [];
    for (const payment of this.payments.values()) {
      if (payment.status !== PaymentStatus.Unknown) {
        continue;
      }
      const history = this.historyByPaymentId.get(payment.id) ?? [];
      if (
        history.some(
          (entry) =>
            entry.event === PaymentTransitionEvent.AWAITING_RECONCILIATION,
        )
      ) {
        result.push(payment);
      }
    }
    return result;
  }

  async findSentToBillerByServiceIds(
    billerServiceIds: readonly string[],
  ): Promise<readonly PaymentRecord[]> {
    const serviceIds = new Set(billerServiceIds);
    return [...this.payments.values()].filter(
      (payment) =>
        payment.status === PaymentStatus.SentToBiller &&
        serviceIds.has(payment.billerServiceId),
    );
  }

  private async withKeyLock<T>(
    key: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const previous = this.keyLocks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.keyLocks.set(key, current);
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (this.keyLocks.get(key) === current) {
        this.keyLocks.delete(key);
      }
    }
  }
}
