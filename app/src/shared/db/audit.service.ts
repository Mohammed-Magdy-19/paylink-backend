import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_REPOSITORY,
  type AuditLogRecord,
  type AuditRecordInput,
  type AuditRepository,
} from './audit-repository';
import type { TransactionContext } from './transaction-context';

@Injectable()
export class AuditService {
  constructor(
    @Inject(AUDIT_REPOSITORY)
    private readonly repository: AuditRepository,
  ) {}

  append(
    record: AuditRecordInput,
    transaction: TransactionContext,
  ): Promise<void> {
    return this.repository.append(record, transaction);
  }

  findByRelatedReference(
    relatedReference: string,
  ): Promise<readonly AuditLogRecord[]> {
    return this.repository.findByRelatedReference(relatedReference);
  }
}
