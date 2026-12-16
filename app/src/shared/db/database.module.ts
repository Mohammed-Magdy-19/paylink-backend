import { Global, Module } from '@nestjs/common';
import { AUDIT_REPOSITORY, PrismaAuditRepository } from './audit-repository';
import { AuditService } from './audit.service';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [
    PrismaService,
    { provide: AUDIT_REPOSITORY, useClass: PrismaAuditRepository },
    AuditService,
  ],
  exports: [PrismaService, AUDIT_REPOSITORY, AuditService],
})
export class DatabaseModule {}
