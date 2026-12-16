import { Global, Module } from '@nestjs/common';
import { AUDIT_REPOSITORY, PrismaAuditRepository } from './audit-repository';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [
    PrismaService,
    { provide: AUDIT_REPOSITORY, useClass: PrismaAuditRepository },
  ],
  exports: [PrismaService, AUDIT_REPOSITORY],
})
export class DatabaseModule {}
