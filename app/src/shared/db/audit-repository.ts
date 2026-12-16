import { Injectable } from '@nestjs/common';
import { getPrismaTransaction } from './transaction-context';
import { PrismaService } from './prisma.service';
import type { TransactionContext } from './transaction-context';

export const AUDIT_REPOSITORY = Symbol('AUDIT_REPOSITORY');

export interface AuditRecordInput {
  readonly actorId: string;
  readonly actorRole: AuditActorRole;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly correlationId?: string;
  readonly reason: string;
  readonly relatedReference: string;
  readonly beforeValue?: string;
  readonly afterValue?: string;
}

export type AuditActorRole =
  | 'customer'
  | 'agent'
  | 'admin'
  | 'support'
  | 'system';

export interface AuditLogRecord extends AuditRecordInput {
  readonly createdAt: string;
}

export interface AuditRepository {
  append(
    record: AuditRecordInput,
    transaction: TransactionContext,
  ): Promise<void>;
  findByRelatedReference(
    relatedReference: string,
  ): Promise<readonly AuditLogRecord[]>;
}

@Injectable()
export class PrismaAuditRepository implements AuditRepository {
  constructor(private readonly prisma: PrismaService) {}

  async append(
    record: AuditRecordInput,
    transaction: TransactionContext,
  ): Promise<void> {
    const client = getPrismaTransaction(transaction);
    await client.auditRecord.create({
      data: {
        who: record.actorId,
        actorRole: record.actorRole,
        action: record.action,
        reason: record.reason,
        entityType: record.entityType,
        entityId: record.entityId,
        correlationId: record.correlationId,
        relatedReference: record.relatedReference,
        beforeValue: record.beforeValue,
        afterValue: record.afterValue,
      },
    });
  }

  async findByRelatedReference(
    relatedReference: string,
  ): Promise<readonly AuditLogRecord[]> {
    const records = await this.prisma.auditRecord.findMany({
      where: { relatedReference },
      orderBy: [{ whenUtc: 'asc' }, { id: 'asc' }],
    });
    return records.map((record) => ({
      actorId: record.who,
      actorRole: parseActorRole(record.actorRole),
      action: record.action,
      entityType: record.entityType,
      entityId: record.entityId,
      correlationId: record.correlationId ?? undefined,
      reason: record.reason,
      relatedReference: record.relatedReference,
      beforeValue: record.beforeValue ?? undefined,
      afterValue: record.afterValue ?? undefined,
      createdAt: record.whenUtc.toISOString(),
    }));
  }
}

function parseActorRole(value: string): AuditActorRole {
  switch (value) {
    case 'customer':
    case 'agent':
    case 'admin':
    case 'support':
    case 'system':
      return value;
    default:
      throw new Error(`Unsupported audit actor role in database: ${value}`);
  }
}
