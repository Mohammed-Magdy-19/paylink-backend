export const PAYLINK_EVENTS_EXCHANGE = 'paylink.events';
export const PAYLINK_DLX_EXCHANGE = 'paylink.dlx';
export const NOTIFICATIONS_QUEUE = 'notifications.queue';
export const NOTIFICATIONS_DLQ = 'paylink.dlq';
export const NOTIFICATIONS_DLQ_ROUTING_KEY = 'notifications.dlq';
export const RECONCILIATION_QUEUE = 'reconciliation.queue';
export const RECONCILIATION_DLQ_ROUTING_KEY = 'reconciliation.dlq';
export const SETTLEMENT_READY_EVENT_TYPE = 'settlement.ready';
export const SETTLEMENT_READY_ROUTING_KEY = SETTLEMENT_READY_EVENT_TYPE;
export const PAYMENT_NOTIFICATION_ROUTING_KEYS = [
  'payment.completed',
  'payment.failed',
  'payment.refunded',
] as const;
export const RECONCILIATION_QUEUE_ROUTING_KEYS = [
  SETTLEMENT_READY_ROUTING_KEY,
  ...PAYMENT_NOTIFICATION_ROUTING_KEYS,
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
