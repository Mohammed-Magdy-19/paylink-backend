export {
  NotificationsModule,
  type NotificationsModuleOptions,
} from './api/notifications.module';
export { NotificationsService } from './application/notifications.service';
export { NotificationEventListener } from './application/notification-event.listener';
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
