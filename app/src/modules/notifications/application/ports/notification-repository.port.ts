import type {
  NotificationChannel,
  NotificationRecord,
  NotificationStatus,
  NotificationTemplateDefinition,
} from '../../domain/notification-types';

export const NOTIFICATION_REPOSITORY = Symbol('NOTIFICATION_REPOSITORY');

export interface CreateNotificationInput {
  paymentId: string;
  templateCode: string;
  channel: NotificationChannel;
  recipient: string;
  body: string;
}

export interface NotificationRepositoryPort {
  findTemplate(code: string): Promise<NotificationTemplateDefinition | null>;
  create(input: CreateNotificationInput): Promise<NotificationRecord>;
  updateDeliveryStatus(
    id: string,
    status: NotificationStatus,
    retryCount: number,
    sentAt: Date | null,
  ): Promise<NotificationRecord>;
  findByPaymentId(paymentId: string): Promise<NotificationRecord[]>;
  findUndelivered(): Promise<NotificationRecord[]>;
}
