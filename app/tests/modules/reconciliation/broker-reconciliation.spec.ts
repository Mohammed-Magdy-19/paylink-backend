import type { Channel } from 'amqplib';
import {
  InMemoryOutboxRepository,
  InMemoryProcessedEventStore,
  OutboxRelayService,
  PAYMENT_NOTIFICATION_ROUTING_KEYS,
  PAYLINK_EVENTS_EXCHANGE,
  RECONCILIATION_DLQ_ROUTING_KEY,
  RECONCILIATION_QUEUE,
  SETTLEMENT_READY_EVENT_TYPE,
  SETTLEMENT_READY_ROUTING_KEY,
  assertPaylinkRabbitMqTopology,
  type DomainEventEnvelope,
  type EventPublisherPort,
} from '../../../src/shared/events';
import { ConfigService, InMemoryConfigStore } from '../../../src/shared/config';
import {
  InMemoryNotificationRepository,
  NotificationBrokerConsumer,
  NotificationsService,
  type NotificationSenderPort,
} from '../../../src/modules/notifications';
import {
  ReconciliationBrokerConsumer,
  ReconciliationDispatchJobService,
  ReconciliationDispatchService,
  type ClaimCheck,
  type ReconciliationSettlementFile,
} from '../../../src/modules/reconciliation';

const FILE_ID = 'b3cf74ac-ef0e-4e51-95bd-35414cf045da';
const RAW_SETTLEMENT_CSV =
  'paymentReference,billerTxId,meterNumber,amount,currency,status,settledAtUtc\nPAY-EL-1,EL-TX-1,EG-EL-904210,350.00,EGP,CONFIRMED,2026-11-25T14:22:05Z';
const CLAIM: ClaimCheck = {
  fileId: FILE_ID,
  checksum: 'a'.repeat(64),
  path: `${FILE_ID}.csv`,
};

function makeSettlementFile(): ReconciliationSettlementFile {
  return {
    id: FILE_ID,
    billerCode: 'ELECTROCO',
    settlementDate: new Date('2026-12-17T00:00:00.000Z'),
    fileName: 'electroco_settlement_2026-12-17.csv',
    receivedAt: new Date('2026-12-18T01:00:00.000Z'),
    billerServiceIds: ['ELEC-1'],
    claim: CLAIM,
  };
}

function settlementReadyEnvelope(
  overrides: Partial<DomainEventEnvelope<Record<string, unknown>>> = {},
): DomainEventEnvelope<Record<string, unknown>> {
  return {
    eventId: 'evt-settlement-1',
    eventType: SETTLEMENT_READY_EVENT_TYPE,
    aggregateType: 'SettlementFile',
    aggregateId: FILE_ID,
    version: 1,
    occurredAt: '2026-12-18T02:00:00.000Z',
    payload: { ...CLAIM },
    ...overrides,
  };
}

function mockChannel() {
  const channel = {
    assertExchange: jest.fn().mockResolvedValue(undefined),
    assertQueue: jest.fn().mockResolvedValue(undefined),
    bindQueue: jest.fn().mockResolvedValue(undefined),
  };
  return channel;
}

describe('D5b Broker Reconciliation (Claim Check, Idempotent Consumer, Pub/Sub)', () => {
  function makeConsumer(processedStore = new InMemoryProcessedEventStore()) {
    const files = {
      findById: jest.fn(async (fileId: string) =>
        fileId === FILE_ID ? makeSettlementFile() : null,
      ),
    };
    const pipeline = {
      run: jest.fn(async () => ({
        settlementFileId: FILE_ID,
        claim: CLAIM,
        items: [],
        quarantined: [],
      })),
    };
    const consumer = new ReconciliationBrokerConsumer(
      files,
      pipeline,
      processedStore,
    );
    return { consumer, files, pipeline, processedStore };
  }

  it('test_reconciliation_event_carries_file_reference_not_content', async () => {
    const outbox = new InMemoryOutboxRepository();
    const files = {
      findBySettlementDate: jest.fn(async () => [makeSettlementFile()]),
    };
    const dispatcher = new ReconciliationDispatchService(files as never, outbox);

    const dispatched = await dispatcher.dispatchScheduled(
      new Date('2026-12-18T02:00:00.000Z'),
      'UTC',
    );

    expect(files.findBySettlementDate).toHaveBeenCalledWith(
      new Date('2026-12-17T00:00:00.000Z'),
    );
    expect(dispatched).toHaveLength(1);
    const pending = await outbox.findPending(10);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      eventType: SETTLEMENT_READY_EVENT_TYPE,
      aggregateType: 'SettlementFile',
      aggregateId: FILE_ID,
      version: 1,
      payload: CLAIM,
    });
    expect(Object.keys(pending[0].payload).sort()).toEqual([
      'checksum',
      'fileId',
      'path',
    ]);
    expect(JSON.stringify(pending[0])).not.toContain('PAY-EL-1');
    expect(JSON.stringify(pending[0])).not.toContain(RAW_SETTLEMENT_CSV);
    expect(pending[0].payload).not.toHaveProperty('rawPayload');
    expect(pending[0].payload).not.toHaveProperty('content');
    expect(pending[0].payload).not.toHaveProperty('csv');

    const published: DomainEventEnvelope[] = [];
    const publisher: EventPublisherPort = {
      publish: jest.fn(async (event) => {
        published.push(event);
      }),
    };
    const relay = new OutboxRelayService(outbox, publisher);
    expect(await relay.relayPending()).toBe(1);
    expect(published).toHaveLength(1);

    const { consumer, pipeline } = makeConsumer();
    const outcome = await consumer.handleEnvelope(published[0]);
    expect(outcome).toBe('PROCESSED');
    expect(pipeline.run).toHaveBeenCalledWith(FILE_ID);
  });

  it('test_completed_event_reaches_notifications_and_reconciliation', async () => {
    const notificationSender: jest.Mocked<NotificationSenderPort> = {
      send: jest.fn().mockResolvedValue(undefined),
    };
    const configService = new ConfigService(
      new InMemoryConfigStore([
        { key: 'notification.retries', value: '3', valueType: 'integer' },
      ]),
    );
    const notificationsService = new NotificationsService(
      new InMemoryNotificationRepository(),
      notificationSender,
      configService,
    );
    const processedStore = new InMemoryProcessedEventStore();
    const notificationConsumer = new NotificationBrokerConsumer(
      notificationsService,
      processedStore,
    );
    const { consumer: reconciliationConsumer, pipeline } =
      makeConsumer(processedStore);

    const event: DomainEventEnvelope = {
      eventId: 'evt-payment-completed-1',
      eventType: 'payment.completed',
      aggregateType: 'Payment',
      aggregateId: 'pay-1',
      version: 1,
      occurredAt: '2026-12-17T12:00:00.000Z',
      payload: {
        paymentId: 'pay-1',
        paymentReference: 'PAY-2026-0001',
        amountEgp: '352.50',
        recipientPhone: '+201001234567',
        recipientDeviceToken: 'device-token-1',
      },
    };

    expect(await notificationConsumer.handleEnvelope(event)).toBe('PROCESSED');
    expect(await reconciliationConsumer.handleEnvelope(event)).toBe('PROCESSED');
    expect(notificationSender.send).toHaveBeenCalledTimes(2);
    expect(pipeline.run).not.toHaveBeenCalled();
  });

  it('test_reconciliation_queue_receives_payment_events_and_settlement_ready', async () => {
    const channel = mockChannel();
    await assertPaylinkRabbitMqTopology(channel as unknown as Channel);

    expect(channel.assertQueue).toHaveBeenCalledWith(
      RECONCILIATION_QUEUE,
      expect.objectContaining({
        durable: true,
        arguments: {
          'x-dead-letter-exchange': 'paylink.dlx',
          'x-dead-letter-routing-key': RECONCILIATION_DLQ_ROUTING_KEY,
        },
      }),
    );
    const boundKeys = channel.bindQueue.mock.calls
      .filter((call) => call[0] === RECONCILIATION_QUEUE)
      .map((call) => ({
        exchange: call[1],
        key: call[2],
      }));
    expect(boundKeys).toEqual(
      expect.arrayContaining([
        { exchange: PAYLINK_EVENTS_EXCHANGE, key: SETTLEMENT_READY_ROUTING_KEY },
        ...PAYMENT_NOTIFICATION_ROUTING_KEYS.map((key) => ({
          exchange: PAYLINK_EVENTS_EXCHANGE,
          key,
        })),
      ]),
    );
    expect(channel.bindQueue).toHaveBeenCalledWith(
      'paylink.dlq',
      'paylink.dlx',
      RECONCILIATION_DLQ_ROUTING_KEY,
    );
  });

  it('test_duplicate_message_processed_once', async () => {
    const { consumer, pipeline } = makeConsumer();
    const event = settlementReadyEnvelope();

    const first = await consumer.handleEnvelope(event);
    const second = await consumer.handleEnvelope(event);

    expect(first).toBe('PROCESSED');
    expect(second).toBe('DUPLICATE_OR_STALE');
    expect(pipeline.run).toHaveBeenCalledTimes(1);
  });

  it('ignores stale out-of-order settlement events using monotonic version', async () => {
    const { consumer, pipeline } = makeConsumer();
    const newer = settlementReadyEnvelope({
      eventId: 'evt-settlement-v2',
      version: 2,
    });
    const stale = settlementReadyEnvelope({
      eventId: 'evt-settlement-v1',
      version: 1,
    });

    expect(await consumer.handleEnvelope(newer)).toBe('PROCESSED');
    expect(await consumer.handleEnvelope(stale)).toBe('DUPLICATE_OR_STALE');
    expect(pipeline.run).toHaveBeenCalledTimes(1);
  });

  it('dead-letters settlement events that carry raw content or an altered claim', async () => {
    const { consumer, pipeline } = makeConsumer();
    const withContent = settlementReadyEnvelope({
      eventId: 'evt-settlement-content',
      payload: { ...CLAIM, rawPayload: RAW_SETTLEMENT_CSV },
    });
    const alteredClaim = settlementReadyEnvelope({
      eventId: 'evt-settlement-altered',
      version: 2,
      payload: { ...CLAIM, checksum: 'b'.repeat(64) },
    });
    const poison = {
      eventId: '',
      eventType: SETTLEMENT_READY_EVENT_TYPE,
      aggregateType: 'SettlementFile',
      aggregateId: FILE_ID,
      version: 1,
      occurredAt: '2026-12-18T02:00:00.000Z',
      payload: {},
    };

    expect(await consumer.handleEnvelope(withContent)).toBe('DEAD_LETTERED');
    expect(await consumer.handleEnvelope(alteredClaim)).toBe('DEAD_LETTERED');
    expect(await consumer.handleEnvelope(poison)).toBe('DEAD_LETTERED');
    expect(pipeline.run).not.toHaveBeenCalled();
  });

  it('dead-letters malformed claim references before touching the pipeline', async () => {
    const { consumer, pipeline } = makeConsumer();
    const malformed = settlementReadyEnvelope({
      eventId: 'evt-settlement-malformed',
      payload: { ...CLAIM, fileId: '../../outside', path: '../../outside.csv' },
    });

    expect(await consumer.handleEnvelope(malformed)).toBe('DEAD_LETTERED');
    expect(pipeline.run).not.toHaveBeenCalled();
  });

  it('test_outbox_event_stays_pending_and_retried_when_broker_publish_fails', async () => {
    const outbox = new InMemoryOutboxRepository();
    const dispatcher = new ReconciliationDispatchService(
      {
        findBySettlementDate: jest.fn(async () => [makeSettlementFile()]),
      } as never,
      outbox,
    );
    await dispatcher.dispatchScheduled(
      new Date('2026-12-18T02:00:00.000Z'),
      'UTC',
    );
    const publisher: EventPublisherPort = {
      publish: jest.fn().mockRejectedValue(new Error('RabbitMQ unavailable')),
    };
    const relay = new OutboxRelayService(outbox, publisher);

    expect(await relay.relayPending()).toBe(0);
    const pending = await outbox.findPending(10);
    expect(pending).toHaveLength(1);
    expect(pending[0].retryCount).toBe(1);
  });

  it('holds the leader lock while dispatching settlement events', async () => {
    const lock = {
      runWithAdvisoryLock: jest.fn(async <T>(work: () => Promise<T>) => ({
        acquired: true,
        value: await work(),
      })),
    };
    const dispatcher = {
      dispatchScheduled: jest.fn(async () => []),
    };
    const job = new ReconciliationDispatchJobService(
      lock as never,
      dispatcher as never,
    );

    await expect(
      job.runScheduled(new Date('2026-12-18T02:00:00.000Z'), 'UTC'),
    ).resolves.toEqual({ acquired: true, dispatched: [] });
    expect(lock.runWithAdvisoryLock).toHaveBeenCalledTimes(1);
    expect(dispatcher.dispatchScheduled).toHaveBeenCalledWith(
      new Date('2026-12-18T02:00:00.000Z'),
      'UTC',
    );
  });
});
