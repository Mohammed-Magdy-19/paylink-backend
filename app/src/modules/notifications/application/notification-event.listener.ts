import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type {
  PaymentCompletedNotificationEvent,
  PaymentFailedNotificationEvent,
  PaymentRefundedNotificationEvent,
} from '../domain/notification-types';
import { NotificationsService } from './notifications.service';

@Injectable()
export class NotificationEventListener {
  private readonly logger = new Logger(NotificationEventListener.name);

  constructor(private readonly notifications: NotificationsService) {}

  // Q16 / US-22: notification failure never throws or changes payment state.
  @OnEvent('payment.completed')
  async handlePaymentCompleted(
    event: PaymentCompletedNotificationEvent,
  ): Promise<void> {
    try {
      await this.notifications.notifyPaymentCompleted(event);
    } catch (error: unknown) {
      this.logIsolationFailure('payment.completed', event.paymentId, error);
    }
  }

  @OnEvent('payment.failed')
  async handlePaymentFailed(
    event: PaymentFailedNotificationEvent,
  ): Promise<void> {
    try {
      await this.notifications.notifyPaymentFailed(event);
    } catch (error: unknown) {
      this.logIsolationFailure('payment.failed', event.paymentId, error);
    }
  }

  @OnEvent('payment.refunded')
  async handlePaymentRefunded(
    event: PaymentRefundedNotificationEvent,
  ): Promise<void> {
    try {
      await this.notifications.notifyPaymentFailed(event);
    } catch (error: unknown) {
      this.logIsolationFailure('payment.refunded', event.paymentId, error);
    }
  }

  private logIsolationFailure(
    eventName: string,
    paymentId: string,
    error: unknown,
  ): void {
    const detail = error instanceof Error ? error.message : String(error);
    this.logger.error(
      `Isolated notification error on ${eventName} for payment ${paymentId}: ${detail}`,
    );
  }
}
