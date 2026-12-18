import type { TransactionContext } from '../../../../shared/db';

export const PAYMENT_CALLBACK_REPOSITORY = Symbol(
  'PAYMENT_CALLBACK_REPOSITORY',
);

export interface BillerCallbackRecord {
  readonly id: string;
  readonly paymentId: string;
  readonly billerReference: string;
  readonly externalStatus: string;
  readonly payloadHash: string;
  readonly receivedAt: Date;
  readonly processed: boolean;
}

export interface ProcessedEventInput {
  readonly eventId: string;
  readonly consumerGroup: string;
  readonly aggregateId: string;
  readonly version: number;
  readonly processedAt: Date;
}

export interface PaymentCallbackRepository {
  // Claims the event id in processed_events inside the caller's transaction.
  // Returns false when the same callbackId was already claimed.
  claimProcessedEvent(
    input: ProcessedEventInput,
    tx: TransactionContext,
  ): Promise<boolean>;
  recordCallback(
    record: BillerCallbackRecord,
    tx: TransactionContext,
  ): Promise<void>;
  listByPaymentId(
    paymentId: string,
    tx?: TransactionContext,
  ): Promise<readonly BillerCallbackRecord[]>;
}
