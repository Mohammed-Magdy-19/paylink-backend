import {
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  UseGuards,
  Inject,
} from '@nestjs/common';
import { Roles, RolesGuard } from '../../../shared';
import {
  RECONCILIATION_REPORT_SERVICE,
  ReconciliationReportService,
} from '../application/reconciliation-report.service';
import { SettlementFileNotFoundError } from '../application/settlement-file.service';

@Controller('support/reconciliation')
@UseGuards(RolesGuard)
export class ReconciliationController {
  constructor(
    @Inject(RECONCILIATION_REPORT_SERVICE)
    private readonly reports: Pick<ReconciliationReportService, 'getReport'>,
  ) {}

  @Get(':settlementFileId')
  @Roles('support', 'admin')
  async getReport(
    @Param('settlementFileId', new ParseUUIDPipe({ version: '4' }))
    settlementFileId: string,
  ): Promise<Awaited<ReturnType<ReconciliationReportService['getReport']>>> {
    try {
      return await this.reports.getReport(settlementFileId);
    } catch (error: unknown) {
      if (error instanceof SettlementFileNotFoundError) {
        throw new NotFoundException(error.message);
      }
      throw error;
    }
  }
}
