import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AccountsWalletModule } from './modules/accounts-wallet';
import { BillerCatalogModule } from './modules/biller-catalog';
import { NotificationsModule } from './modules/notifications';
import { DatabaseModule } from './shared/db';
import { EventsModule } from './shared/events';
import { HealthController } from './health.controller';

@Module({
  imports: [
    EventEmitterModule.forRoot(),
    DatabaseModule,
    EventsModule,
    AccountsWalletModule,
    BillerCatalogModule,
    NotificationsModule.register(),
  ],
  controllers: [HealthController],
})
export class AppModule {}
