export const PAYLINK_EVENTS_EXCHANGE = 'paylink.events';
export const PAYLINK_DLX_EXCHANGE = 'paylink.dlx';
export const NOTIFICATIONS_QUEUE = 'notifications.queue';
export const NOTIFICATIONS_DLQ = 'paylink.dlq';
export const NOTIFICATIONS_DLQ_ROUTING_KEY = 'notifications.dlq';
export const PAYMENT_NOTIFICATION_ROUTING_KEYS = [
  'payment.completed',
  'payment.failed',
  'payment.refunded',
] as const;

export type PaymentNotificationRoutingKey =
  (typeof PAYMENT_NOTIFICATION_ROUTING_KEYS)[number];

export interface DomainEventEnvelope<TPayload = Record<string, unknown>> {
  eventId: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  version: number;
  occurredAt: string;
  payload: TPayload;
}
