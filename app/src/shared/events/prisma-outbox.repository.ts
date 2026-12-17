import { Injectable } from '@nestjs/common';
import { PrismaService } from '../db';
import type {
  EnqueueOutboxEventInput,
  OutboxEventRecord,
  OutboxRepositoryPort,
} from './outbox.port';

@Injectable()
export class PrismaOutboxRepository implements OutboxRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async enqueue(input: EnqueueOutboxEventInput): Promise<OutboxEventRecord> {
    const row = await this.prisma.outboxEvent.create({
      data: {
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        eventType: input.eventType,
        version: input.version,
        payload: input.payload as object,
        status: 'PENDING',
      },
    });
    return this.mapRow(row);
  }

  async findPending(limit: number): Promise<OutboxEventRecord[]> {
    const rows = await this.prisma.outboxEvent.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    return rows.map((row) => this.mapRow(row));
  }

  async markPublished(id: string, publishedAt: Date): Promise<void> {
    await this.prisma.outboxEvent.update({
      where: { id },
      data: { status: 'PUBLISHED', publishedAt },
    });
  }

  async markRetryOrFailed(
    id: string,
    retryCount: number,
    failed: boolean,
  ): Promise<void> {
    await this.prisma.outboxEvent.update({
      where: { id },
      data: {
        retryCount,
        ...(failed ? { status: 'FAILED' } : {}),
      },
    });
  }

  private mapRow(row: {
    id: string;
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    version: number;
    payload: unknown;
    status: string;
    retryCount: number;
    createdAt: Date;
    publishedAt: Date | null;
  }): OutboxEventRecord {
    return {
      id: row.id,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      eventType: row.eventType,
      version: row.version,
      payload: (row.payload ?? {}) as Record<string, unknown>,
      status: row.status as OutboxEventRecord['status'],
      retryCount: row.retryCount,
      createdAt: row.createdAt,
      publishedAt: row.publishedAt,
    };
  }
}
