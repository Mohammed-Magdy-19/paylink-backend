import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/db';
import type { ProcessedEventStorePort } from '../application/ports/processed-event.port';

@Injectable()
export class PrismaProcessedEventStore implements ProcessedEventStorePort {
  constructor(private readonly prisma: PrismaService) {}

  async tryAcquire(
    eventId: string,
    consumerGroup: string,
    aggregateId: string,
    version: number,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.processedEvent.findUnique({
        where: {
          eventId_consumerGroup: { eventId, consumerGroup },
        },
      });
      if (existing) {
        return false;
      }

      const latest = await tx.processedEvent.findFirst({
        where: { consumerGroup, aggregateId },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      if (latest && version <= latest.version) {
        return false;
      }

      await tx.processedEvent.create({
        data: {
          eventId,
          consumerGroup,
          aggregateId,
          version,
        },
      });
      return true;
    });
  }
}
