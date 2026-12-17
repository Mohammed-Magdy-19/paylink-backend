import { Inject, Injectable, Logger } from '@nestjs/common';
import type { DomainEventEnvelope } from '../../../shared/events';
import type {
  PaymentCompletedNotificationEvent,
  PaymentFailedNotificationEvent,
  PaymentRefundedNotificationEvent,
} from '../domain/notification-types';
import { NotificationsService } from './notifications.service';
import {
  PROCESSED_EVENT_STORE,
  type ProcessedEventStorePort,
} from './ports/processed-event.port';

export type BrokerConsumeOutcome =
  | 'PROCESSED'
  | 'DUPLICATE_OR_STALE'
  | 'DEAD_LETTERED';

const NOTIFICATIONS_CONSUMER_GROUP = 'notifications';

@Injectable()
export class NotificationBrokerConsumer {
  private readonly logger = new Logger(NotificationBrokerConsumer.name);

  constructor(
    private readonly notifications: NotificationsService,
    @Inject(PROCESSED_EVENT_STORE)
    private readonly processedEvents: ProcessedEventStorePort,
  ) {}

  async handleEnvelope(
    envelope: DomainEventEnvelope<unknown>,
  ): Promise<BrokerConsumeOutcome> {
    if (!envelope?.eventId || !envelope?.eventType || !envelope?.aggregateId) {
      this.logger.warn('Poison notification message missing required envelope fields');
      return 'DEAD_LETTERED';
    }

    const acquired = await this.processedEvents.tryAcquire(
      envelope.eventId,
      NOTIFICATIONS_CONSUMER_GROUP,
      envelope.aggregateId,
      envelope.version ?? 1,
    );
    if (!acquired) {
      return 'DUPLICATE_OR_STALE';
    }

    try {
      const result = await this.dispatchEvent(envelope);
      if (result.undeliveredCount > 0) {
        return 'DEAD_LETTERED';
      }
      return 'PROCESSED';
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Dead-lettering notification event ${envelope.eventId} (${envelope.eventType}): ${detail}`,
      );
      return 'DEAD_LETTERED';
    }
  }

  private async dispatchEvent(
    envelope: DomainEventEnvelope<unknown>,
  ): Promise<{ undeliveredCount: number }> {
    switch (envelope.eventType) {
      case 'payment.completed':
        return this.notifications.notifyPaymentCompleted(
          envelope.payload as PaymentCompletedNotificationEvent,
        );
      case 'payment.failed':
        return this.notifications.notifyPaymentFailed(
          envelope.payload as PaymentFailedNotificationEvent,
        );
      case 'payment.refunded':
        return this.notifications.notifyPaymentFailed(
          envelope.payload as PaymentRefundedNotificationEvent,
        );
      default:
        throw new Error(`Unsupported notification eventType: ${envelope.eventType}`);
    }
  }
}
