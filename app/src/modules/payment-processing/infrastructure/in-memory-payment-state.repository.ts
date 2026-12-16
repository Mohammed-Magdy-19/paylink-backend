import { Injectable } from '@nestjs/common';
import { PaymentStateRepository } from '../application/ports/payment-state.repository.port';
import { Payment } from '../domain/payment-state.entity';
import { PaymentStateHistoryEntry } from '../domain/payment-state-history-entry';

@Injectable()
export class InMemoryPaymentStateRepository implements PaymentStateRepository {
  private readonly payments = new Map<string, Payment>();
  private readonly historyByPaymentId = new Map<
    string,
    PaymentStateHistoryEntry[]
  >();

  async saveNew(payment: Payment): Promise<void> {
    if (this.payments.has(payment.id)) {
      throw new Error(`Payment already exists: ${payment.id}`);
    }
    this.payments.set(payment.id, payment);
    this.historyByPaymentId.set(payment.id, [...payment.history]);
  }

  async findById(paymentId: string): Promise<Payment | null> {
    return this.payments.get(paymentId) ?? null;
  }

  async appendTransition(
    payment: Payment,
    entry: PaymentStateHistoryEntry,
  ): Promise<void> {
    const existingHistory = this.historyByPaymentId.get(payment.id);
    if (!existingHistory) {
      throw new Error(`Payment history not initialized: ${payment.id}`);
    }
    // Append-only: push the new frozen entry without modifying or removing prior entries.
    existingHistory.push(entry);
    this.payments.set(payment.id, payment);
  }

  async getHistory(
    paymentId: string,
  ): Promise<readonly PaymentStateHistoryEntry[]> {
    const entries = this.historyByPaymentId.get(paymentId) ?? [];
    return Object.freeze([...entries]);
  }
}
