import { Module } from '@nestjs/common';
import { BillerCatalogService } from '../application/biller-catalog.service';
import { BILLER_CATALOG_REPOSITORY } from '../application/ports/biller-catalog.repository.port';
import { CatalogFieldValidator } from '../domain/catalog-field-validator';
import { InMemoryBillerCatalogRepository } from '../infrastructure/in-memory-biller-catalog.repository';
import { AdminRoleGuard } from './admin-role.guard';
import { BillerCatalogController } from './biller-catalog.controller';

@Module({
  controllers: [BillerCatalogController],
  providers: [
    CatalogFieldValidator,
    AdminRoleGuard,
    {
      provide: BILLER_CATALOG_REPOSITORY,
      useClass: InMemoryBillerCatalogRepository,
    },
    BillerCatalogService,
  ],
  exports: [
    BillerCatalogService,
    CatalogFieldValidator,
    BILLER_CATALOG_REPOSITORY,
  ],
})
export class BillerCatalogModule {}
