import { Inject, Injectable } from '@nestjs/common';
import {
  OUTBOX_REPOSITORY,
  SETTLEMENT_READY_EVENT_TYPE,
  type OutboxEventRecord,
  type OutboxRepositoryPort,
} from '../../../shared/events';
import { previousCalendarDate } from './reconciliation-pipeline.service';
import { SettlementFileService } from './settlement-file.service';

@Injectable()
export class ReconciliationDispatchService {
  constructor(
    @Inject(SettlementFileService)
    private readonly files: Pick<SettlementFileService, 'findBySettlementDate'>,
    @Inject(OUTBOX_REPOSITORY)
    private readonly outbox: OutboxRepositoryPort,
  ) {}

  async dispatchScheduled(
    now: Date = new Date(),
    timezone = 'UTC',
  ): Promise<readonly OutboxEventRecord[]> {
    const settlementDate = previousCalendarDate(now, timezone);
    const files = await this.files.findBySettlementDate(settlementDate);
    const dispatched: OutboxEventRecord[] = [];
    for (const file of files) {
      dispatched.push(
        await this.outbox.enqueue({
          aggregateType: 'SettlementFile',
          aggregateId: file.id,
          eventType: SETTLEMENT_READY_EVENT_TYPE,
          version: 1,
          payload: {
            fileId: file.claim.fileId,
            checksum: file.claim.checksum,
            path: file.claim.path,
          },
        }),
      );
    }
    return dispatched;
  }
}
