import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/db';
import type {
  ReconciliationItemRepository,
  StoredReconciliationItem,
} from '../application/ports/reconciliation-item.repository.port';
import type { ReconciliationItemToSave } from '../application/stages/settlement-reporter';

@Injectable()
export class PrismaReconciliationItemRepository
  implements ReconciliationItemRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async saveItems(
    settlementFileId: string,
    items: readonly ReconciliationItemToSave[],
  ): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      for (const item of items) {
        const existing = await transaction.reconciliationItem.findFirst({
          where: {
            settlementFileId,
            externalReference: item.externalReference,
          },
          orderBy: { id: 'asc' },
        });
        if (existing) {
          await transaction.reconciliationItem.update({
            where: { id: existing.id },
            data: {
              paymentId: item.paymentId,
              matchStatus: item.matchStatus,
              resolutionNote: item.resolutionNote,
            },
          });
        } else {
          await transaction.reconciliationItem.create({
            data: {
              settlementFileId,
              paymentId: item.paymentId,
              externalReference: item.externalReference,
              matchStatus: item.matchStatus,
              resolutionNote: item.resolutionNote,
            },
          });
        }
      }
    });
  }

  async findByFileId(
    settlementFileId: string,
  ): Promise<readonly StoredReconciliationItem[]> {
    return this.prisma.reconciliationItem.findMany({
      where: { settlementFileId },
      orderBy: [{ externalReference: 'asc' }, { id: 'asc' }],
      select: {
        externalReference: true,
        paymentId: true,
        matchStatus: true,
        resolutionNote: true,
      },
    });
  }
}
