export type NotificationChannel = 'SMS' | 'PUSH';

export type NotificationStatus = 'PENDING' | 'SENT' | 'UNDELIVERED';

export interface NotificationRecord {
  id: string;
  paymentId: string;
  templateCode: string;
  channel: NotificationChannel;
  recipient: string;
  body: string;
  status: NotificationStatus;
  retryCount: number;
  sentAt: Date | null;
  createdAt: Date;
}

export interface NotificationTemplateDefinition {
  code: string;
  channel: NotificationChannel;
  bodyTemplate: string;
}

export interface PaymentCompletedNotificationEvent {
  paymentId: string;
  paymentReference: string;
  amountEgp: string;
  recipientPhone?: string;
  recipientDeviceToken?: string;
}

export interface PaymentFailedNotificationEvent {
  paymentId: string;
  paymentReference: string;
  amountEgp: string;
  reason: string;
  recipientPhone?: string;
  recipientDeviceToken?: string;
}

export interface PaymentRefundedNotificationEvent {
  paymentId: string;
  paymentReference: string;
  amountEgp: string;
  reason: string;
  recipientPhone?: string;
  recipientDeviceToken?: string;
}
