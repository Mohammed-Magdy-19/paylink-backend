import type { DomainEventEnvelope } from './domain-event';

export const OUTBOX_REPOSITORY = Symbol('OUTBOX_REPOSITORY');
export const EVENT_PUBLISHER = Symbol('EVENT_PUBLISHER');

export interface EnqueueOutboxEventInput {
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  version: number;
  payload: Record<string, unknown>;
}

export interface OutboxEventRecord {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  version: number;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'PUBLISHED' | 'FAILED';
  retryCount: number;
  createdAt: Date;
  publishedAt: Date | null;
}

export interface OutboxRepositoryPort {
  enqueue(input: EnqueueOutboxEventInput): Promise<OutboxEventRecord>;
  findPending(limit: number): Promise<OutboxEventRecord[]>;
  markPublished(id: string, publishedAt: Date): Promise<void>;
  markRetryOrFailed(
    id: string,
    retryCount: number,
    failed: boolean,
  ): Promise<void>;
}

export interface EventPublisherPort {
  publish(event: DomainEventEnvelope): Promise<void>;
}
