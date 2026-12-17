import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import amqp, { type Channel, type ChannelModel } from 'amqplib';
import { PAYLINK_EVENTS_EXCHANGE, type DomainEventEnvelope } from './domain-event';
import type { EventPublisherPort } from './outbox.port';
import { assertPaylinkRabbitMqTopology } from './rabbitmq-topology';

@Injectable()
export class RabbitMqEventPublisher
  implements EventPublisherPort, OnModuleDestroy
{
  private readonly logger = new Logger(RabbitMqEventPublisher.name);
  private connection: ChannelModel | null = null;
  private channel: Channel | null = null;

  constructor(private readonly url: string) {}

  async publish(event: DomainEventEnvelope): Promise<void> {
    const ch = await this.ensureChannel();
    const payload = Buffer.from(JSON.stringify(event), 'utf8');
    const ok = ch.publish(PAYLINK_EVENTS_EXCHANGE, event.eventType, payload, {
      persistent: true,
      contentType: 'application/json',
      messageId: event.eventId,
      timestamp: Date.now(),
    });
    if (!ok) {
      await new Promise<void>((resolve) => {
        ch.once('drain', resolve);
      });
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.channel?.close();
    } catch (error: unknown) {
      this.logger.warn(`Failed closing RabbitMQ channel: ${String(error)}`);
    }
    try {
      await this.connection?.close();
    } catch (error: unknown) {
      this.logger.warn(`Failed closing RabbitMQ connection: ${String(error)}`);
    }
    this.channel = null;
    this.connection = null;
  }

  private async ensureChannel(): Promise<Channel> {
    if (this.channel) {
      return this.channel;
    }
    this.connection = await amqp.connect(this.url);
    this.connection.on('close', () => {
      this.channel = null;
      this.connection = null;
    });
    this.channel = await this.connection.createChannel();
    await assertPaylinkRabbitMqTopology(this.channel);
    return this.channel;
  }
}
