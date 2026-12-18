import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '../../../shared/config';
import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  renderNotificationTemplate,
  type TemplateVariables,
} from '../domain/notification-template-renderer';
import type {
  NotificationChannel,
  NotificationRecord,
  PaymentCompletedNotificationEvent,
  PaymentFailedNotificationEvent,
  PaymentRefundedNotificationEvent,
} from '../domain/notification-types';
import {
  NOTIFICATION_REPOSITORY,
  type NotificationRepositoryPort,
} from './ports/notification-repository.port';
import {
  NOTIFICATION_SENDER,
  type NotificationSenderPort,
} from './ports/notification-sender.port';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly failureNoticesInFlight = new Set<string>();

  constructor(
    @Inject(NOTIFICATION_REPOSITORY)
    private readonly repository: NotificationRepositoryPort,
    @Inject(NOTIFICATION_SENDER)
    private readonly sender: NotificationSenderPort,
    private readonly configService: ConfigService,
  ) {}

  async notifyPaymentCompleted(
    event: PaymentCompletedNotificationEvent,
  ): Promise<{ undeliveredCount: number }> {
    return this.dispatchChannels(
      event.paymentId,
      event.paymentReference,
      { reference: event.paymentReference, amount: event.amountEgp },
      [
        {
          channel: 'SMS',
          templateCode: 'PAYMENT_COMPLETED_SMS',
          recipient: event.recipientPhone,
        },
        {
          channel: 'PUSH',
          templateCode: 'PAYMENT_COMPLETED_PUSH',
          recipient: event.recipientDeviceToken,
        },
      ],
    );
  }

  // A refused payment emits payment.failed and payment.refunded together, and
  // both land here. The customer gets one failure notice per payment: the first
  // event claims the payment at once (before any await), and a later duplicate
  // finds the stored failure notification instead.
  async notifyPaymentFailed(
    event: PaymentFailedNotificationEvent | PaymentRefundedNotificationEvent,
  ): Promise<{ undeliveredCount: number }> {
    if (this.failureNoticesInFlight.has(event.paymentId)) {
      return { undeliveredCount: 0 };
    }
    this.failureNoticesInFlight.add(event.paymentId);
    try {
      const earlier = await this.repository.findByPaymentId(event.paymentId);
      if (earlier.some((record) => record.templateCode.startsWith('PAYMENT_FAILED_'))) {
        return { undeliveredCount: 0 };
      }
      return await this.dispatchChannels(
        event.paymentId,
        event.paymentReference,
        {
          reference: event.paymentReference,
          amount: event.amountEgp,
          reason: event.reason,
        },
        [
          {
            channel: 'SMS',
            templateCode: 'PAYMENT_FAILED_SMS',
            recipient: event.recipientPhone,
          },
          {
            channel: 'PUSH',
            templateCode: 'PAYMENT_FAILED_PUSH',
            recipient: event.recipientDeviceToken,
          },
        ],
      );
    } finally {
      this.failureNoticesInFlight.delete(event.paymentId);
    }
  }

  async listByPayment(paymentId: string): Promise<NotificationRecord[]> {
    return this.repository.findByPaymentId(paymentId);
  }

  async listUndelivered(): Promise<NotificationRecord[]> {
    return this.repository.findUndelivered();
  }

  private async dispatchChannels(
    paymentId: string,
    paymentReference: string,
    vars: TemplateVariables,
    targets: Array<{
      channel: NotificationChannel;
      templateCode: string;
      recipient?: string;
    }>,
  ): Promise<{ undeliveredCount: number }> {
    const maxRetries = await this.readMaxRetries();
    let undeliveredCount = 0;

    for (const target of targets) {
      if (!target.recipient) {
        continue;
      }

      const template =
        (await this.repository.findTemplate(target.templateCode)) ??
        DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.code === target.templateCode);
      if (!template) {
        this.logger.warn(`Missing notification template ${target.templateCode}`);
        continue;
      }

      const body = renderNotificationTemplate(template.bodyTemplate, vars);
      const record = await this.repository.create({
        paymentId,
        templateCode: target.templateCode,
        channel: target.channel,
        recipient: target.recipient,
        body,
      });

      const delivered = await this.sendWithRetries(
        record.id,
        target.channel,
        target.recipient,
        body,
        paymentId,
        paymentReference,
        maxRetries,
      );
      if (!delivered) {
        undeliveredCount++;
      }
    }

    return { undeliveredCount };
  }

  private async sendWithRetries(
    notificationId: string,
    channel: NotificationChannel,
    recipient: string,
    body: string,
    paymentId: string,
    paymentReference: string,
    maxRetries: number,
  ): Promise<boolean> {
    let retriesUsed = 0;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        await this.sender.send({
          channel,
          recipient,
          body,
          paymentId,
          paymentReference,
        });
        await this.repository.updateDeliveryStatus(
          notificationId,
          'SENT',
          retriesUsed,
          new Date(),
        );
        return true;
      } catch (error: unknown) {
        if (attempt < maxRetries) {
          retriesUsed++;
          continue;
        }
        const detail = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          `Notification ${notificationId} (${channel}) marked UNDELIVERED after ${retriesUsed} retries: ${detail}`,
        );
        await this.repository.updateDeliveryStatus(
          notificationId,
          'UNDELIVERED',
          retriesUsed,
          null,
        );
      }
    }
    return false;
  }

  private async readMaxRetries(): Promise<number> {
    try {
      return await this.configService.getInteger('notification.retries');
    } catch {
      return 3;
    }
  }
}
