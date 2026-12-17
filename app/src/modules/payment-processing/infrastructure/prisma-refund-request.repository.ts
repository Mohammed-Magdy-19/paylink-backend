import { Injectable } from '@nestjs/common';
import {
  getPrismaTransaction,
  PrismaService,
  type TransactionContext,
} from '../../../shared/db';
import {
  CreateRefundRequestInput,
  RefundRequestRecord,
  RefundRequestRepository,
  RefundRequestStatus,
  ReviewRefundRequestInput,
} from '../application/ports/refund-request.repository.port';

@Injectable()
export class PrismaRefundRequestRepository implements RefundRequestRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    input: CreateRefundRequestInput,
    tx: TransactionContext,
  ): Promise<RefundRequestRecord> {
    const client = getPrismaTransaction(tx);
    const created = await client.refundRequest.create({
      data: {
        id: input.id,
        paymentId: input.paymentId,
        requestedBy: input.requestedBy,
        status: 'PENDING',
        reason: input.reason,
        createdAt: input.createdAt,
      },
    });
    return toRefundRequestRecord(created);
  }

  async findById(
    id: string,
    tx?: TransactionContext,
  ): Promise<RefundRequestRecord | null> {
    const client = tx ? getPrismaTransaction(tx) : this.prisma;
    const row = await client.refundRequest.findUnique({ where: { id } });
    return row ? toRefundRequestRecord(row) : null;
  }

  async findByPaymentId(
    paymentId: string,
    tx?: TransactionContext,
  ): Promise<RefundRequestRecord | null> {
    const client = tx ? getPrismaTransaction(tx) : this.prisma;
    const row = await client.refundRequest.findUnique({ where: { paymentId } });
    return row ? toRefundRequestRecord(row) : null;
  }

  async transitionStatus(
    input: ReviewRefundRequestInput,
    tx: TransactionContext,
  ): Promise<RefundRequestRecord | null> {
    const client = getPrismaTransaction(tx);
    const result = await client.refundRequest.updateMany({
      where: {
        id: input.id,
        status: input.expectedStatus,
      },
      data: {
        status: input.newStatus,
        reviewedBy: input.reviewedBy,
        reason: input.reason,
      },
    });
    if (result.count !== 1) {
      return null;
    }
    return this.findById(input.id, tx);
  }
}

function toRefundRequestRecord(row: {
  id: string;
  paymentId: string;
  requestedBy: string;
  status: string;
  reviewedBy: string | null;
  reason: string | null;
  createdAt: Date;
}): RefundRequestRecord {
  return {
    id: row.id,
    paymentId: row.paymentId,
    requestedBy: row.requestedBy,
    status: row.status as RefundRequestStatus,
    reviewedBy: row.reviewedBy,
    reason: row.reason,
    createdAt: row.createdAt,
  };
}
