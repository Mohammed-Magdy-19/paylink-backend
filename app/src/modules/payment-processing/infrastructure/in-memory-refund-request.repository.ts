import { Injectable } from '@nestjs/common';
import {
  CreateRefundRequestInput,
  RefundRequestRecord,
  RefundRequestRepository,
  ReviewRefundRequestInput,
} from '../application/ports/refund-request.repository.port';

@Injectable()
export class InMemoryRefundRequestRepository
  implements RefundRequestRepository
{
  private readonly byId = new Map<string, RefundRequestRecord>();
  private readonly idByPaymentId = new Map<string, string>();

  async create(input: CreateRefundRequestInput): Promise<RefundRequestRecord> {
    if (this.idByPaymentId.has(input.paymentId)) {
      throw new Error(`Refund request already exists for payment ${input.paymentId}`);
    }
    const record: RefundRequestRecord = {
      id: input.id,
      paymentId: input.paymentId,
      requestedBy: input.requestedBy,
      status: 'PENDING',
      reviewedBy: null,
      reason: input.reason,
      createdAt: input.createdAt,
    };
    this.byId.set(record.id, record);
    this.idByPaymentId.set(record.paymentId, record.id);
    return record;
  }

  async findById(id: string): Promise<RefundRequestRecord | null> {
    return this.byId.get(id) ?? null;
  }

  async findByPaymentId(
    paymentId: string,
  ): Promise<RefundRequestRecord | null> {
    const id = this.idByPaymentId.get(paymentId);
    return id ? (this.byId.get(id) ?? null) : null;
  }

  async transitionStatus(
    input: ReviewRefundRequestInput,
  ): Promise<RefundRequestRecord | null> {
    const existing = this.byId.get(input.id);
    if (!existing || existing.status !== input.expectedStatus) {
      return null;
    }
    const updated: RefundRequestRecord = {
      ...existing,
      status: input.newStatus,
      reviewedBy: input.reviewedBy,
      reason: input.reason,
    };
    this.byId.set(updated.id, updated);
    return updated;
  }
}
