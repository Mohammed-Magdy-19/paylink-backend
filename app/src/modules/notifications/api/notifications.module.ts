import { DynamicModule, Module, type Provider } from '@nestjs/common';
import {
  CONFIG_STORE,
  ConfigService,
  PostgresConfigStore,
} from '../../../shared/config';
import { PrismaService } from '../../../shared/db';
import { NotificationBrokerConsumer } from '../application/notification-broker.consumer';
import { NotificationEventListener } from '../application/notification-event.listener';
import { NotificationsService } from '../application/notifications.service';
import {
  PROCESSED_EVENT_STORE,
  type ProcessedEventStorePort,
} from '../application/ports/processed-event.port';
import {
  NOTIFICATION_REPOSITORY,
  type NotificationRepositoryPort,
} from '../application/ports/notification-repository.port';
import {
  NOTIFICATION_SENDER,
  type NotificationSenderPort,
} from '../application/ports/notification-sender.port';
import { InMemoryNotificationRepository } from '../infrastructure/in-memory-notification.repository';
import { InMemoryProcessedEventStore } from '../infrastructure/in-memory-processed-event.store';
import { PrismaNotificationRepository } from '../infrastructure/prisma-notification.repository';
import { PrismaProcessedEventStore } from '../infrastructure/prisma-processed-event.store';
import { SimulatedNotificationSender } from '../infrastructure/simulated-notification.sender';

export interface NotificationsModuleOptions {
  configService?: ConfigService;
  repository?: NotificationRepositoryPort;
  sender?: NotificationSenderPort;
  processedEventStore?: ProcessedEventStorePort;
}

@Module({})
export class NotificationsModule {
  static register(options: NotificationsModuleOptions = {}): DynamicModule {
    const providers: Provider[] = [
      NotificationsService,
      NotificationEventListener,
      NotificationBrokerConsumer,
    ];

    if (options.configService) {
      providers.push({
        provide: ConfigService,
        useValue: options.configService,
      });
    } else {
      providers.push(
        {
          provide: CONFIG_STORE,
          useFactory: (prisma: PrismaService) => new PostgresConfigStore(prisma),
          inject: [PrismaService],
        },
        ConfigService,
      );
    }

    if (options.repository) {
      providers.push({
        provide: NOTIFICATION_REPOSITORY,
        useValue: options.repository,
      });
    } else if (options.configService) {
      providers.push({
        provide: NOTIFICATION_REPOSITORY,
        useClass: InMemoryNotificationRepository,
      });
    } else {
      providers.push({
        provide: NOTIFICATION_REPOSITORY,
        useClass: PrismaNotificationRepository,
      });
    }

    if (options.sender) {
      providers.push({
        provide: NOTIFICATION_SENDER,
        useValue: options.sender,
      });
    } else {
      providers.push({
        provide: NOTIFICATION_SENDER,
        useClass: SimulatedNotificationSender,
      });
    }

    if (options.processedEventStore) {
      providers.push({
        provide: PROCESSED_EVENT_STORE,
        useValue: options.processedEventStore,
      });
    } else if (options.configService) {
      providers.push({
        provide: PROCESSED_EVENT_STORE,
        useClass: InMemoryProcessedEventStore,
      });
    } else {
      providers.push({
        provide: PROCESSED_EVENT_STORE,
        useClass: PrismaProcessedEventStore,
      });
    }

    return {
      module: NotificationsModule,
      providers,
      exports: [NotificationsService, NotificationBrokerConsumer],
    };
  }
}
