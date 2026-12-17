import { Module } from '@nestjs/common';
import { AccountsWalletModule } from './modules/accounts-wallet';
import { BillerCatalogModule } from './modules/biller-catalog';
import { DatabaseModule } from './shared/db';
import { HealthController } from './health.controller';

@Module({
  imports: [DatabaseModule, AccountsWalletModule, BillerCatalogModule],
  controllers: [HealthController],
})
export class AppModule {}
