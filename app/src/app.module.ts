import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AccountsWalletModule } from './modules/accounts-wallet';
import { BillerCatalogModule } from './modules/biller-catalog';
import { NotificationsModule } from './modules/notifications';
import { PaymentProcessingModule } from './modules/payment-processing';
import { DatabaseModule } from './shared/db';
import { createLoggingModule } from './shared';
import { HealthController } from './health.controller';

@Module({
  imports: [
    createLoggingModule(),
    EventEmitterModule.forRoot(),
    DatabaseModule,
    AccountsWalletModule,
    BillerCatalogModule,
    NotificationsModule.register(),
    PaymentProcessingModule.register({ useRealBillersFromEnv: true }),
  ],
  controllers: [HealthController],
})
export class AppModule {}
