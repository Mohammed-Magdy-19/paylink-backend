import type { Channel } from 'amqplib';
import {
  NOTIFICATIONS_DLQ,
  NOTIFICATIONS_DLQ_ROUTING_KEY,
  NOTIFICATIONS_QUEUE,
  PAYMENT_NOTIFICATION_ROUTING_KEYS,
  PAYLINK_DLX_EXCHANGE,
  PAYLINK_EVENTS_EXCHANGE,
  RECONCILIATION_DLQ_ROUTING_KEY,
  RECONCILIATION_QUEUE,
  RECONCILIATION_QUEUE_ROUTING_KEYS,
} from './domain-event';

export async function assertPaylinkRabbitMqTopology(
  channel: Channel,
): Promise<void> {
  await channel.assertExchange(PAYLINK_EVENTS_EXCHANGE, 'topic', {
    durable: true,
  });
  await channel.assertExchange(PAYLINK_DLX_EXCHANGE, 'direct', {
    durable: true,
  });

  await channel.assertQueue(NOTIFICATIONS_DLQ, {
    durable: true,
  });
  await channel.bindQueue(
    NOTIFICATIONS_DLQ,
    PAYLINK_DLX_EXCHANGE,
    NOTIFICATIONS_DLQ_ROUTING_KEY,
  );
  await channel.bindQueue(
    NOTIFICATIONS_DLQ,
    PAYLINK_DLX_EXCHANGE,
    RECONCILIATION_DLQ_ROUTING_KEY,
  );

  await channel.assertQueue(NOTIFICATIONS_QUEUE, {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': PAYLINK_DLX_EXCHANGE,
      'x-dead-letter-routing-key': NOTIFICATIONS_DLQ_ROUTING_KEY,
    },
  });

  for (const routingKey of PAYMENT_NOTIFICATION_ROUTING_KEYS) {
    await channel.bindQueue(
      NOTIFICATIONS_QUEUE,
      PAYLINK_EVENTS_EXCHANGE,
      routingKey,
    );
  }

  await channel.assertQueue(RECONCILIATION_QUEUE, {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': PAYLINK_DLX_EXCHANGE,
      'x-dead-letter-routing-key': RECONCILIATION_DLQ_ROUTING_KEY,
    },
  });

  for (const routingKey of RECONCILIATION_QUEUE_ROUTING_KEYS) {
    await channel.bindQueue(
      RECONCILIATION_QUEUE,
      PAYLINK_EVENTS_EXCHANGE,
      routingKey,
    );
  }
}
