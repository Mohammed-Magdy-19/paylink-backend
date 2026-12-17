export {
  NotificationsModule,
  type NotificationsModuleOptions,
} from './api/notifications.module';
export { NotificationsService } from './application/notifications.service';
export {
  NotificationBrokerConsumer,
  type BrokerConsumeOutcome,
} from './application/notification-broker.consumer';
export { NotificationEventListener } from './application/notification-event.listener';
export {
  PROCESSED_EVENT_STORE,
  type ProcessedEventStorePort,
} from './application/ports/processed-event.port';
export { InMemoryNotificationRepository } from './infrastructure/in-memory-notification.repository';
export { InMemoryProcessedEventStore } from './infrastructure/in-memory-processed-event.store';
export { PrismaProcessedEventStore } from './infrastructure/prisma-processed-event.store';
export {
  NOTIFICATION_REPOSITORY,
  type NotificationRepositoryPort,
  type CreateNotificationInput,
} from './application/ports/notification-repository.port';
export {
  NOTIFICATION_SENDER,
  type NotificationSenderPort,
  type SendNotificationMessage,
} from './application/ports/notification-sender.port';
export {
  DEFAULT_NOTIFICATION_TEMPLATES,
  renderNotificationTemplate,
  type TemplateVariables,
} from './domain/notification-template-renderer';
export type {
  NotificationChannel,
  NotificationStatus,
  NotificationRecord,
  NotificationTemplateDefinition,
  PaymentCompletedNotificationEvent,
  PaymentFailedNotificationEvent,
  PaymentRefundedNotificationEvent,
} from './domain/notification-types';
