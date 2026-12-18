import { Injectable } from '@nestjs/common';
import {
  getPrismaTransaction,
  PrismaService,
  type TransactionContext,
} from '../../../shared/db';
import type {
  BillerCallbackRecord,
  PaymentCallbackRepository,
  ProcessedEventInput,
} from '../application/ports/payment-callback.repository.port';

@Injectable()
export class PrismaPaymentCallbackRepository
  implements PaymentCallbackRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async claimProcessedEvent(
    input: ProcessedEventInput,
    tx: TransactionContext,
  ): Promise<boolean> {
    const client = getPrismaTransaction(tx);
    // The primary key (event_id, consumer_group) decides the winner when two
    // callbacks with the same callbackId arrive at the same time.
    const result = await client.processedEvent.createMany({
      data: [
        {
          eventId: input.eventId,
          consumerGroup: input.consumerGroup,
          aggregateId: input.aggregateId,
          version: input.version,
          processedAt: input.processedAt,
        },
      ],
      skipDuplicates: true,
    });
    return result.count === 1;
  }

  async recordCallback(
    record: BillerCallbackRecord,
    tx: TransactionContext,
  ): Promise<void> {
    const client = getPrismaTransaction(tx);
    await client.billerCallback.create({
      data: {
        id: record.id,
        paymentId: record.paymentId,
        billerReference: record.billerReference,
        externalStatus: record.externalStatus,
        payloadHash: record.payloadHash,
        receivedAt: record.receivedAt,
        processed: record.processed,
      },
    });
  }

  async listByPaymentId(
    paymentId: string,
    tx?: TransactionContext,
  ): Promise<readonly BillerCallbackRecord[]> {
    const client = tx ? getPrismaTransaction(tx) : this.prisma;
    const rows = await client.billerCallback.findMany({
      where: { paymentId },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      paymentId: row.paymentId,
      billerReference: row.billerReference,
      externalStatus: row.externalStatus,
      payloadHash: row.payloadHash,
      receivedAt: row.receivedAt,
      processed: row.processed,
    }));
  }
}
