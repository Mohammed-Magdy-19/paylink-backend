import type { NotificationChannel } from '../../domain/notification-types';

export const NOTIFICATION_SENDER = Symbol('NOTIFICATION_SENDER');

export interface SendNotificationMessage {
  channel: NotificationChannel;
  recipient: string;
  body: string;
  paymentId: string;
  paymentReference: string;
}

export interface NotificationSenderPort {
  send(message: SendNotificationMessage): Promise<void>;
}
