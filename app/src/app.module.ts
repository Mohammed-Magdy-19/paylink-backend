import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AccountsWalletModule } from './modules/accounts-wallet';
import { BillerCatalogModule } from './modules/biller-catalog';
import { NotificationsModule } from './modules/notifications';
import { ReconciliationModule } from './modules/reconciliation';
import { DatabaseModule } from './shared/db';
import { EventsModule } from './shared/events';
import { createLoggingModule } from './shared';
import { HealthController } from './health.controller';

@Module({
  imports: [
    createLoggingModule(),
    EventEmitterModule.forRoot(),
    DatabaseModule,
    EventsModule,
    AccountsWalletModule,
    BillerCatalogModule,
    NotificationsModule.register(),
    ReconciliationModule.register({ useRealBillersFromEnv: true }),
  ],
  controllers: [HealthController],
})
export class AppModule {}
