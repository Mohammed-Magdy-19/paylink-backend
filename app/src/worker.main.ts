import 'reflect-metadata';
import http from 'node:http';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import amqp, { type Channel, type ChannelModel, type ConsumeMessage } from 'amqplib';
import {
  NotificationBrokerConsumer,
  NotificationsModule,
} from './modules/notifications';
import { DatabaseModule } from './shared/db';
import {
  assertPaylinkRabbitMqTopology,
  NOTIFICATIONS_QUEUE,
  type DomainEventEnvelope,
} from './shared/events';

@Module({
  imports: [DatabaseModule, NotificationsModule.register()],
})
class NotificationsWorkerModule {}

async function connectWithRetry(
  url: string,
  logger: Logger,
): Promise<ChannelModel> {
  const maxAttempts = 20;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await amqp.connect(url);
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      logger.warn(
        `Waiting for RabbitMQ (attempt ${attempt}/${maxAttempts}): ${detail}`,
      );
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw new Error('Could not connect to RabbitMQ after maximum attempts');
}

async function bootstrapWorker(): Promise<void> {
  const logger = new Logger('NotificationsWorker');
  const rabbitUrl =
    process.env.RABBITMQ_URL ?? 'amqp://paylink:paylink@rabbitmq:5672';
  const healthPort = Number(process.env.WORKER_HEALTH_PORT ?? 3001);

  const app = await NestFactory.createApplicationContext(
    NotificationsWorkerModule,
  );
  const consumer = app.get(NotificationBrokerConsumer);

  const connection = await connectWithRetry(rabbitUrl, logger);
  const channel: Channel = await connection.createChannel();
  await assertPaylinkRabbitMqTopology(channel);
  await channel.prefetch(1);

  let ready = true;

  await channel.consume(
    NOTIFICATIONS_QUEUE,
    (msg: ConsumeMessage | null) => {
      if (!msg) {
        return;
      }
      void (async () => {
        try {
          const envelope = JSON.parse(
            msg.content.toString('utf8'),
          ) as DomainEventEnvelope<unknown>;
          const outcome = await consumer.handleEnvelope(envelope);
          if (outcome === 'DEAD_LETTERED') {
            channel.nack(msg, false, false);
          } else {
            channel.ack(msg);
          }
        } catch (error: unknown) {
          const detail = error instanceof Error ? error.message : String(error);
          logger.error(`Malformed message sent to DLQ: ${detail}`);
          channel.nack(msg, false, false);
        }
      })();
    },
    { noAck: false },
  );

  const healthServer = http.createServer((req, res) => {
    if (req.url === '/health' && ready) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', queue: NOTIFICATIONS_QUEUE }));
      return;
    }
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'unavailable' }));
  });
  healthServer.listen(healthPort);

  const shutdown = async (): Promise<void> => {
    ready = false;
    healthServer.close();
    await channel.close().catch(() => undefined);
    await connection.close().catch(() => undefined);
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
  logger.log(
    `Notifications worker listening on ${NOTIFICATIONS_QUEUE} (health :${healthPort})`,
  );
}

void bootstrapWorker();
