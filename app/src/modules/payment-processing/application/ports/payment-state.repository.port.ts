import { Payment } from '../../domain/payment-state.entity';
import { PaymentStateHistoryEntry } from '../../domain/payment-state-history-entry';

export const PAYMENT_STATE_REPOSITORY = Symbol('PAYMENT_STATE_REPOSITORY');

export interface PaymentStateRepository {
  saveNew(payment: Payment): Promise<void>;
  findById(paymentId: string): Promise<Payment | null>;
  appendTransition(
    payment: Payment,
    entry: PaymentStateHistoryEntry,
  ): Promise<void>;
  getHistory(paymentId: string): Promise<readonly PaymentStateHistoryEntry[]>;
}
