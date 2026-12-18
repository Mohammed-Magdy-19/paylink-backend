import { Injectable } from '@nestjs/common';
import type {
  BillerCallbackRecord,
  PaymentCallbackRepository,
  ProcessedEventInput,
} from '../application/ports/payment-callback.repository.port';

@Injectable()
export class InMemoryPaymentCallbackRepository
  implements PaymentCallbackRepository
{
  private readonly processedEventKeys = new Set<string>();
  private readonly callbacks: BillerCallbackRecord[] = [];

  async claimProcessedEvent(input: ProcessedEventInput): Promise<boolean> {
    const key = `${input.consumerGroup}:${input.eventId}`;
    if (this.processedEventKeys.has(key)) {
      return false;
    }
    this.processedEventKeys.add(key);
    return true;
  }

  async recordCallback(record: BillerCallbackRecord): Promise<void> {
    this.callbacks.push(record);
  }

  async listByPaymentId(
    paymentId: string,
  ): Promise<readonly BillerCallbackRecord[]> {
    return this.callbacks.filter(
      (callback) => callback.paymentId === paymentId,
    );
  }
}
