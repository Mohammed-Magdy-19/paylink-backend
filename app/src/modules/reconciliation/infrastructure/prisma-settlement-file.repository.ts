import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/db';
import type {
  CreateSettlementFileInput,
  SettlementFileRepository,
  SettlementFileRow,
} from '../application/ports/settlement-file.repository.port';

@Injectable()
export class PrismaSettlementFileRepository
  implements SettlementFileRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateSettlementFileInput): Promise<void> {
    await this.prisma.settlementFile.create({
      data: {
        id: input.id,
        billerId: input.billerId,
        settlementDate: input.settlementDate,
        fileName: input.fileName,
      },
    });
  }

  async findById(id: string): Promise<SettlementFileRow | null> {
    const row = await this.prisma.settlementFile.findUnique({
      where: { id },
      select: {
        id: true,
        billerId: true,
        settlementDate: true,
        fileName: true,
        receivedAt: true,
      },
    });
    return row;
  }

  findBySettlementDate(date: Date): Promise<readonly SettlementFileRow[]> {
    return this.prisma.settlementFile.findMany({
      where: { settlementDate: date },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        billerId: true,
        settlementDate: true,
        fileName: true,
        receivedAt: true,
      },
    });
  }
}
