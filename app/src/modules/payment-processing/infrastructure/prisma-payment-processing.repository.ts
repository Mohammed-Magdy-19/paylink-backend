import { Injectable } from '@nestjs/common';
import { Money } from '../../../shared';
import {
  getPrismaTransaction,
  PrismaService,
  runInTransaction,
  type TransactionContext,
} from '../../../shared/db';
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
export class PrismaPaymentProcessingRepository
  implements PaymentProcessingRepository
{
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    return runInTransaction(this.prisma, work);
  }

  async lockPayment(
    paymentId: string,
    tx: TransactionContext,
  ): Promise<void> {
    const rows = await getPrismaTransaction(tx).$queryRaw<Array<{ id: string }>>`
      SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE
    `;
    if (rows.length !== 1) {
      throw new Error(
        `Payment ${paymentId} must resolve to exactly one row; found ${rows.length}`,
      );
    }
  }

  async reserveIdempotencyKey(
    input: ReserveIdempotencyInput,
    tx: TransactionContext,
  ): Promise<ReserveIdempotencyResult> {
    const client = getPrismaTransaction(tx);

    // Ensure a row exists under the unique (account_id, idempotency_key) constraint
    // without failing concurrent transactions, then lock it with FOR UPDATE.
    await client.$executeRaw`
      INSERT INTO idempotency_records (id, account_id, idempotency_key, payload_hash, payment_id, created_at, expires_at)
      VALUES (gen_random_uuid(), ${input.accountId}::uuid, ${input.idempotencyKey}, ${input.payloadHash}, NULL, ${input.now}, ${input.expiresAt})
      ON CONFLICT (account_id, idempotency_key) DO NOTHING
    `;

    const rows = await client.$queryRaw<
      Array<{
        id: string;
        account_id: string;
        idempotency_key: string;
        payload_hash: string;
        payment_id: string | null;
        created_at: Date;
        expires_at: Date;
      }>
    >`
      SELECT id, account_id, idempotency_key, payload_hash, payment_id, created_at, expires_at
      FROM idempotency_records
      WHERE account_id = ${input.accountId}::uuid
        AND idempotency_key = ${input.idempotencyKey}
      FOR UPDATE
    `;

    const row = rows[0];
    if (!row) {
      throw new Error('Failed to reserve idempotency record');
    }

    const existing: IdempotencyRecordData = {
      id: row.id,
      accountId: row.account_id,
      idempotencyKey: row.idempotency_key,
      payloadHash: row.payload_hash,
      paymentId: row.payment_id,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };

    if (
      existing.paymentId !== null &&
      existing.expiresAt.getTime() > input.now.getTime()
    ) {
      if (existing.payloadHash === input.payloadHash) {
        return { outcome: 'REPLAY', record: existing };
      }
      return { outcome: 'CONFLICT', record: existing };
    }

    // Either freshly inserted (paymentId is null) or expired: update/reset TTL and hash.
    if (existing.expiresAt.getTime() <= input.now.getTime()) {
      await client.idempotencyRecord.update({
        where: { id: existing.id },
        data: {
          payloadHash: input.payloadHash,
          paymentId: null,
          createdAt: input.now,
          expiresAt: input.expiresAt,
        },
      });
      return {
        outcome: 'RESERVED',
        record: {
          ...existing,
          payloadHash: input.payloadHash,
          paymentId: null,
          createdAt: input.now,
          expiresAt: input.expiresAt,
        },
      };
    }

    return { outcome: 'RESERVED', record: existing };
  }

  async attachPaymentToIdempotency(
    idempotencyRecordId: string,
    paymentId: string,
    tx: TransactionContext,
  ): Promise<void> {
    const client = getPrismaTransaction(tx);
    await client.idempotencyRecord.update({
      where: { id: idempotencyRecordId },
      data: { paymentId },
    });
  }

  async createPayment(
    payment: PaymentRecord,
    initialHistory: PaymentStateHistoryEntry,
    tx: TransactionContext,
  ): Promise<void> {
    const client = getPrismaTransaction(tx);
    await client.payment.create({
      data: {
        id: payment.id,
        reference: payment.reference,
        idempotencyKey: payment.idempotencyKey,
        customerAccountId: payment.customerAccountId,
        agentAccountId: payment.agentAccountId,
        billerServiceId: payment.billerServiceId,
        billAmount: payment.billAmount,
        feeAmount: payment.feeAmount,
        totalAmount: payment.totalAmount,
        status: payment.status,
        createdAt: payment.createdAt,
      },
    });
    await client.paymentStateHistory.create({
      data: {
        id: initialHistory.id,
        paymentId: initialHistory.paymentId,
        fromState: initialHistory.fromState,
        toState: initialHistory.toState,
        event: initialHistory.event,
        reason: initialHistory.reason,
        changedAt: initialHistory.changedAt,
      },
    });
  }

  async appendTransition(
    paymentId: string,
    newStatus: PaymentStatus,
    entry: PaymentStateHistoryEntry,
    tx: TransactionContext,
  ): Promise<void> {
    const client = getPrismaTransaction(tx);
    await client.payment.update({
      where: { id: paymentId },
      data: { status: newStatus },
    });
    await client.paymentStateHistory.create({
      data: {
        id: entry.id,
        paymentId: entry.paymentId,
        fromState: entry.fromState,
        toState: entry.toState,
        event: entry.event,
        reason: entry.reason,
        changedAt: entry.changedAt,
      },
    });
  }

  async findById(
    paymentId: string,
    tx?: TransactionContext,
  ): Promise<PaymentWithHistory | null> {
    const client = tx ? getPrismaTransaction(tx) : this.prisma;
    const row = await client.payment.findUnique({
      where: { id: paymentId },
      include: {
        stateHistory: {
          orderBy: { changedAt: 'asc' },
        },
      },
    });
    return row ? toPaymentWithHistory(row) : null;
  }

  async findByReference(
    reference: string,
    tx?: TransactionContext,
  ): Promise<PaymentWithHistory | null> {
    const client = tx ? getPrismaTransaction(tx) : this.prisma;
    const row = await client.payment.findUnique({
      where: { reference },
      include: {
        stateHistory: {
          orderBy: { changedAt: 'asc' },
        },
      },
    });
    return row ? toPaymentWithHistory(row) : null;
  }

  async getDailyBillTotal(
    accountId: string,
    dayStartUtc: Date,
    dayEndUtc: Date,
    tx?: TransactionContext,
  ): Promise<Money> {
    const client = tx ? getPrismaTransaction(tx) : this.prisma;
    const aggregate = await client.payment.aggregate({
      _sum: { billAmount: true },
      where: {
        customerAccountId: accountId,
        status: {
          in: [
            PaymentStatus.FundsHeld,
            PaymentStatus.SentToBiller,
            PaymentStatus.Unknown,
            PaymentStatus.Completed,
          ],
        },
        createdAt: {
          gte: dayStartUtc,
          lt: dayEndUtc,
        },
      },
    });

    const sum = aggregate._sum.billAmount;
    return sum ? Money.fromString(sum.toFixed(2)) : Money.zero();
  }

  async countRecentAttempts(
    accountId: string,
    windowStartUtc: Date,
    atUtc: Date,
    tx?: TransactionContext,
  ): Promise<number> {
    const client = tx ? getPrismaTransaction(tx) : this.prisma;
    return client.payment.count({
      where: {
        customerAccountId: accountId,
        createdAt: {
          gte: windowStartUtc,
          lte: atUtc,
        },
      },
    });
  }

  async findAwaitingReconciliation(
    tx?: TransactionContext,
  ): Promise<readonly PaymentRecord[]> {
    const client = tx ? getPrismaTransaction(tx) : this.prisma;
    const rows = await client.payment.findMany({
      where: {
        status: PaymentStatus.Unknown,
        stateHistory: {
          some: {
            event: PaymentTransitionEvent.AWAITING_RECONCILIATION,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      reference: row.reference,
      idempotencyKey: row.idempotencyKey,
      customerAccountId: row.customerAccountId,
      agentAccountId: row.agentAccountId,
      billerServiceId: row.billerServiceId,
      billAmount: row.billAmount.toFixed(2),
      feeAmount: row.feeAmount.toFixed(2),
      totalAmount: row.totalAmount.toFixed(2),
      status: row.status as PaymentStatus,
      createdAt: row.createdAt,
    }));
  }

  async findSentToBillerByServiceIds(
    billerServiceIds: readonly string[],
    tx?: TransactionContext,
  ): Promise<readonly PaymentRecord[]> {
    if (billerServiceIds.length === 0) {
      return [];
    }
    const client = tx ? getPrismaTransaction(tx) : this.prisma;
    const rows = await client.payment.findMany({
      where: {
        status: PaymentStatus.SentToBiller,
        billerServiceId: { in: [...billerServiceIds] },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      reference: row.reference,
      idempotencyKey: row.idempotencyKey,
      customerAccountId: row.customerAccountId,
      agentAccountId: row.agentAccountId,
      billerServiceId: row.billerServiceId,
      billAmount: row.billAmount.toFixed(2),
      feeAmount: row.feeAmount.toFixed(2),
      totalAmount: row.totalAmount.toFixed(2),
      status: row.status as PaymentStatus,
      createdAt: row.createdAt,
    }));
  }
}

function toPaymentWithHistory(row: {
  id: string;
  reference: string;
  idempotencyKey: string;
  customerAccountId: string;
  agentAccountId: string | null;
  billerServiceId: string;
  billAmount: { toFixed(digits: number): string };
  feeAmount: { toFixed(digits: number): string };
  totalAmount: { toFixed(digits: number): string };
  status: string;
  createdAt: Date;
  stateHistory: Array<{
    id: string;
    paymentId: string;
    fromState: string | null;
    toState: string;
    event: string;
    reason: string | null;
    changedAt: Date;
  }>;
}): PaymentWithHistory {
  const payment: PaymentRecord = {
    id: row.id,
    reference: row.reference,
    idempotencyKey: row.idempotencyKey,
    customerAccountId: row.customerAccountId,
    agentAccountId: row.agentAccountId,
    billerServiceId: row.billerServiceId,
    billAmount: row.billAmount.toFixed(2),
    feeAmount: row.feeAmount.toFixed(2),
    totalAmount: row.totalAmount.toFixed(2),
    status: row.status as PaymentStatus,
    createdAt: row.createdAt,
  };

  const history = row.stateHistory.map((h) =>
    PaymentStateHistoryEntry.create({
      id: h.id,
      paymentId: h.paymentId,
      fromState: h.fromState ? (h.fromState as PaymentStatus) : null,
      toState: h.toState as PaymentStatus,
      event: h.event as PaymentTransitionEvent,
      reason: h.reason,
      changedAt: h.changedAt,
    }),
  );

  return { payment, history };
}
