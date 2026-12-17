import { Global, Module } from '@nestjs/common';
import { InMemoryOutboxRepository } from './in-memory-outbox.repository';
import {
  EVENT_PUBLISHER,
  OUTBOX_REPOSITORY,
  type EventPublisherPort,
} from './outbox.port';
import { OutboxRelayService } from './outbox-relay.service';
import { PrismaOutboxRepository } from './prisma-outbox.repository';
import { RabbitMqEventPublisher } from './rabbitmq-event.publisher';

const NOOP_PUBLISHER: EventPublisherPort = {
  publish: async () => undefined,
};

@Global()
@Module({
  providers: [
    {
      provide: OUTBOX_REPOSITORY,
      useClass: process.env.DATABASE_URL
        ? PrismaOutboxRepository
        : InMemoryOutboxRepository,
    },
    {
      provide: EVENT_PUBLISHER,
      useFactory: (): EventPublisherPort => {
        const url = process.env.RABBITMQ_URL;
        return url ? new RabbitMqEventPublisher(url) : NOOP_PUBLISHER;
      },
    },
    OutboxRelayService,
  ],
  exports: [OUTBOX_REPOSITORY, EVENT_PUBLISHER, OutboxRelayService],
})
export class EventsModule {}
