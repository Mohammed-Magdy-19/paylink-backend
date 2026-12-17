import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { DomainEventEnvelope } from './domain-event';
import {
  EVENT_PUBLISHER,
  OUTBOX_REPOSITORY,
  type EventPublisherPort,
  type OutboxRepositoryPort,
} from './outbox.port';

const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_MAX_PUBLISH_RETRIES = 5;
const DEFAULT_POLL_INTERVAL_MS = 500;

@Injectable()
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelayService.name);
  private timer: NodeJS.Timeout | null = null;
  private polling = false;

  constructor(
    @Inject(OUTBOX_REPOSITORY)
    private readonly outbox: OutboxRepositoryPort,
    @Inject(EVENT_PUBLISHER)
    private readonly publisher: EventPublisherPort,
  ) {}

  onModuleInit(): void {
    if (process.env.OUTBOX_RELAY_DISABLED === 'true' || !process.env.RABBITMQ_URL) {
      return;
    }
    this.timer = setInterval(() => {
      void this.relayPending();
    }, DEFAULT_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async relayPending(batchSize = DEFAULT_BATCH_SIZE): Promise<number> {
    if (this.polling) {
      return 0;
    }
    this.polling = true;
    let published = 0;

    try {
      const pending = await this.outbox.findPending(batchSize);
      for (const record of pending) {
        const envelope: DomainEventEnvelope = {
          eventId: record.id,
          eventType: record.eventType,
          aggregateType: record.aggregateType,
          aggregateId: record.aggregateId,
          version: record.version,
          occurredAt: record.createdAt.toISOString(),
          payload: record.payload,
        };
        try {
          await this.publisher.publish(envelope);
          await this.outbox.markPublished(record.id, new Date());
          published++;
        } catch (error: unknown) {
          const nextRetries = record.retryCount + 1;
          const failed = nextRetries >= DEFAULT_MAX_PUBLISH_RETRIES;
          await this.outbox.markRetryOrFailed(record.id, nextRetries, failed);
          const detail = error instanceof Error ? error.message : String(error);
          this.logger.warn(
            `Outbox publish failed for ${record.id} (attempt ${nextRetries}): ${detail}`,
          );
        }
      }
      return published;
    } finally {
      this.polling = false;
    }
  }
}
