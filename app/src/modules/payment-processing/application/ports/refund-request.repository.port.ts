import type { TransactionContext } from '../../../../shared/db';

export const REFUND_REQUEST_REPOSITORY = Symbol('REFUND_REQUEST_REPOSITORY');

export type RefundRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface RefundRequestRecord {
  readonly id: string;
  readonly paymentId: string;
  readonly requestedBy: string;
  readonly status: RefundRequestStatus;
  readonly reviewedBy: string | null;
  readonly reason: string | null;
  readonly createdAt: Date;
}

export interface CreateRefundRequestInput {
  readonly id: string;
  readonly paymentId: string;
  readonly requestedBy: string;
  readonly reason: string;
  readonly createdAt: Date;
}

export interface ReviewRefundRequestInput {
  readonly id: string;
  readonly expectedStatus: 'PENDING';
  readonly newStatus: 'APPROVED' | 'REJECTED';
  readonly reviewedBy: string;
  readonly reason: string;
}

export interface RefundRequestRepository {
  create(
    input: CreateRefundRequestInput,
    tx: TransactionContext,
  ): Promise<RefundRequestRecord>;
  findById(
    id: string,
    tx?: TransactionContext,
  ): Promise<RefundRequestRecord | null>;
  findByPaymentId(
    paymentId: string,
    tx?: TransactionContext,
  ): Promise<RefundRequestRecord | null>;
  transitionStatus(
    input: ReviewRefundRequestInput,
    tx: TransactionContext,
  ): Promise<RefundRequestRecord | null>;
}
