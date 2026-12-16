import { getPrismaTransaction } from './transaction-context';
import type { TransactionContext } from './transaction-context';

export const AUDIT_REPOSITORY = Symbol('AUDIT_REPOSITORY');

export interface AuditRecordInput {
  readonly who: string;
  readonly action: string;
  readonly reason: string;
  readonly relatedReference: string;
  readonly beforeValue?: string;
  readonly afterValue?: string;
}

export interface AuditRepository {
  append(
    record: AuditRecordInput,
    transaction: TransactionContext,
  ): Promise<void>;
}

export class PrismaAuditRepository implements AuditRepository {
  async append(
    record: AuditRecordInput,
    transaction: TransactionContext,
  ): Promise<void> {
    const client = getPrismaTransaction(transaction);
    await client.auditRecord.create({
      data: {
        who: record.who,
        action: record.action,
        reason: record.reason,
        relatedReference: record.relatedReference,
        beforeValue: record.beforeValue,
        afterValue: record.afterValue,
      },
    });
  }
}
