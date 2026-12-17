import {
  InMemoryOutboxRepository,
  OutboxRelayService,
  type DomainEventEnvelope,
  type EventPublisherPort,
} from '../../../src/shared/events';
import {
  InMemoryNotificationRepository,
  InMemoryProcessedEventStore,
  NotificationBrokerConsumer,
  NotificationsService,
  type NotificationSenderPort,
  type PaymentCompletedNotificationEvent,
} from '../../../src/modules/notifications';
import { ConfigService, InMemoryConfigStore } from '../../../src/shared/config';

describe('D5a Broker Notifications (Idempotent Consumer, Competing Consumers, Quarantine, Outbox)', () => {
  let configService: ConfigService;
  let sender: jest.Mocked<NotificationSenderPort>;
  let notificationRepo: InMemoryNotificationRepository;
  let processedStore: InMemoryProcessedEventStore;
  let notificationsService: NotificationsService;

  beforeEach(() => {
    const store = new InMemoryConfigStore([
      { key: 'notification.retries', value: '3', valueType: 'integer' },
    ]);
    configService = new ConfigService(store);
    sender = {
      send: jest.fn().mockResolvedValue(undefined),
    };
    notificationRepo = new InMemoryNotificationRepository();
    processedStore = new InMemoryProcessedEventStore();
    notificationsService = new NotificationsService(
      notificationRepo,
      sender,
      configService,
    );
  });

  function makeCompletedEvent(
    overrides: Partial<DomainEventEnvelope<PaymentCompletedNotificationEvent>> = {},
  ): DomainEventEnvelope<PaymentCompletedNotificationEvent> {
    return {
      eventId: 'evt-1',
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
      ...overrides,
    };
  }

  it('test_duplicate_message_processed_once', async () => {
    const consumer = new NotificationBrokerConsumer(
      notificationsService,
      processedStore,
    );
    const event = makeCompletedEvent({ eventId: 'evt-dup-1' });

    const first = await consumer.handleEnvelope(event);
    const second = await consumer.handleEnvelope(event);

    expect(first).toBe('PROCESSED');
    expect(second).toBe('DUPLICATE_OR_STALE');
    expect(sender.send).toHaveBeenCalledTimes(2); // 1 SMS + 1 PUSH from the first delivery only
  });

  it('ignores stale out-of-order events using monotonic version', async () => {
    const consumer = new NotificationBrokerConsumer(
      notificationsService,
      processedStore,
    );

    const newer = makeCompletedEvent({ eventId: 'evt-v2', version: 2 });
    const stale = makeCompletedEvent({ eventId: 'evt-v1', version: 1 });

    expect(await consumer.handleEnvelope(newer)).toBe('PROCESSED');
    expect(await consumer.handleEnvelope(stale)).toBe('DUPLICATE_OR_STALE');
    expect(sender.send).toHaveBeenCalledTimes(2);
  });

  it('test_two_workers_no_duplicate_notification', async () => {
    const workerA = new NotificationBrokerConsumer(
      notificationsService,
      processedStore,
    );
    const workerB = new NotificationBrokerConsumer(
      notificationsService,
      processedStore,
    );
    const event = makeCompletedEvent({ eventId: 'evt-competing-1' });

    const [resA, resB] = await Promise.all([
      workerA.handleEnvelope(event),
      workerB.handleEnvelope(event),
    ]);

    expect([resA, resB].sort()).toEqual(['DUPLICATE_OR_STALE', 'PROCESSED']);
    expect(sender.send).toHaveBeenCalledTimes(2);
  });

  it('test_poison_message_goes_to_dead_letter_after_3_attempts', async () => {
    sender.send.mockRejectedValue(new Error('SMS gateway unreachable'));
    const consumer = new NotificationBrokerConsumer(
      notificationsService,
      processedStore,
    );
    const event = makeCompletedEvent({ eventId: 'evt-poison-1' });

    const result = await consumer.handleEnvelope(event);

    expect(result).toBe('DEAD_LETTERED');
    const undelivered = await notificationsService.listUndelivered();
    expect(undelivered).toHaveLength(2);
    expect(undelivered.every((n) => n.status === 'UNDELIVERED' && n.retryCount === 3)).toBe(true);
  });

  it('test_outbox_relay_publishes_pending_events_to_broker', async () => {
    const outboxRepo = new InMemoryOutboxRepository();
    const publisher: jest.Mocked<EventPublisherPort> = {
      publish: jest.fn().mockResolvedValue(undefined),
    };
    const relay = new OutboxRelayService(outboxRepo, publisher);

    await outboxRepo.enqueue({
      aggregateType: 'Payment',
      aggregateId: 'pay-99',
      eventType: 'payment.completed',
      version: 1,
      payload: {
        paymentId: 'pay-99',
        paymentReference: 'PAY-2026-0099',
        amountEgp: '100.00',
      },
    });

    const publishedCount = await relay.relayPending();

    expect(publishedCount).toBe(1);
    expect(publisher.publish).toHaveBeenCalledTimes(1);
    expect(publisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'payment.completed',
        aggregateId: 'pay-99',
        version: 1,
      }),
    );
    expect(await outboxRepo.findPending(10)).toHaveLength(0);
  });
});
