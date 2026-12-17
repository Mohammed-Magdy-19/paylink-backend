import type { PaymentWithHistory } from '../../application/ports/payment-processing.repository.port';
import type { PayBillResult } from '../../application/pay-bill.service';
import type { PaymentStatus } from '../../domain/payment-status';

export interface PaymentHistoryItemDto {
  readonly id: string;
  readonly fromState: PaymentStatus | null;
  readonly toState: PaymentStatus;
  readonly event: string;
  readonly reason: string | null;
  readonly changedAt: string;
}

export interface PaymentResponseDto {
  readonly id: string;
  readonly reference: string;
  readonly status: PaymentStatus;
  readonly billAmount: string;
  readonly feeAmount: string;
  readonly totalAmount: string;
  readonly billerServiceId: string;
  readonly statusUrl: string;
  readonly createdAt: string;
  readonly history: readonly PaymentHistoryItemDto[];
}

export function toPaymentResponseDto(
  source: PayBillResult | PaymentWithHistory,
): PaymentResponseDto {
  const { payment, history } = source;
  return {
    id: payment.id,
    reference: payment.reference,
    status: payment.status,
    billAmount: payment.billAmount,
    feeAmount: payment.feeAmount,
    totalAmount: payment.totalAmount,
    billerServiceId: payment.billerServiceId,
    statusUrl: `/payments/${payment.reference}`,
    createdAt: payment.createdAt.toISOString(),
    history: history.map((entry) => ({
      id: entry.id,
      fromState: entry.fromState,
      toState: entry.toState,
      event: entry.event,
      reason: entry.reason,
      changedAt: entry.changedAt.toISOString(),
    })),
  };
}
