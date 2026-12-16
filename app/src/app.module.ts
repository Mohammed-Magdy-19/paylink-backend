import { Module } from '@nestjs/common';
import { BillerCatalogModule } from './modules/biller-catalog';
import { DatabaseModule } from './shared/db';
import { HealthController } from './health.controller';

@Module({
  imports: [DatabaseModule, BillerCatalogModule],
  controllers: [HealthController],
})
export class AppModule {}
