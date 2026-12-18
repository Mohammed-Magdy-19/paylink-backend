import { Inject, Injectable } from '@nestjs/common';
import {
  RECONCILIATION_LOCK_REPOSITORY,
  type ReconciliationLockRepository,
} from './ports/reconciliation-lock.repository.port';
import { ReconciliationPipelineService } from './reconciliation-pipeline.service';
import type { ReconciliationReport } from './stages/settlement-reporter';

@Injectable()
export class ReconciliationJobService {
  constructor(
    @Inject(RECONCILIATION_LOCK_REPOSITORY)
    private readonly lock: ReconciliationLockRepository,
    @Inject(ReconciliationPipelineService)
    private readonly pipeline: Pick<
      ReconciliationPipelineService,
      'runScheduled'
    >,
  ) {}

  async runScheduled(
    now: Date = new Date(),
    timezone = 'UTC',
  ): Promise<{
    readonly acquired: boolean;
    readonly reports: readonly ReconciliationReport[];
  }> {
    const result = await this.lock.runWithAdvisoryLock(() =>
      this.pipeline.runScheduled(now, timezone),
    );
    return {
      acquired: result.acquired,
      reports: result.value ?? [],
    };
  }
}
