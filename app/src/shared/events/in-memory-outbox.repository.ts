import { randomUUID } from 'node:crypto';
import type {
  EnqueueOutboxEventInput,
  OutboxEventRecord,
  OutboxRepositoryPort,
} from './outbox.port';

export class InMemoryOutboxRepository implements OutboxRepositoryPort {
  private readonly records: OutboxEventRecord[] = [];

  async enqueue(input: EnqueueOutboxEventInput): Promise<OutboxEventRecord> {
    const record: OutboxEventRecord = {
      id: randomUUID(),
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      eventType: input.eventType,
      version: input.version,
      payload: input.payload,
      status: 'PENDING',
      retryCount: 0,
      createdAt: new Date(),
      publishedAt: null,
    };
    this.records.push(record);
    return record;
  }

  async findPending(limit: number): Promise<OutboxEventRecord[]> {
    return this.records
      .filter((r) => r.status === 'PENDING')
      .slice(0, limit);
  }

  async markPublished(id: string, publishedAt: Date): Promise<void> {
    const record = this.records.find((r) => r.id === id);
    if (record) {
      record.status = 'PUBLISHED';
      record.publishedAt = publishedAt;
    }
  }

  async markRetryOrFailed(
    id: string,
    retryCount: number,
    failed: boolean,
  ): Promise<void> {
    const record = this.records.find((r) => r.id === id);
    if (record) {
      record.retryCount = retryCount;
      if (failed) {
        record.status = 'FAILED';
      }
    }
  }
}
