import { Inject, Injectable } from '@nestjs/common';
import type { OutboxEventRecord } from '../../../shared/events';
import { ReconciliationDispatchService } from './reconciliation-dispatch.service';
import {
  RECONCILIATION_LOCK_REPOSITORY,
  type ReconciliationLockRepository,
} from './ports/reconciliation-lock.repository.port';

@Injectable()
export class ReconciliationDispatchJobService {
  constructor(
    @Inject(RECONCILIATION_LOCK_REPOSITORY)
    private readonly lock: ReconciliationLockRepository,
    @Inject(ReconciliationDispatchService)
    private readonly dispatcher: Pick<
      ReconciliationDispatchService,
      'dispatchScheduled'
    >,
  ) {}

  async runScheduled(
    now: Date = new Date(),
    timezone = 'UTC',
  ): Promise<{
    readonly acquired: boolean;
    readonly dispatched: readonly OutboxEventRecord[];
  }> {
    const result = await this.lock.runWithAdvisoryLock(() =>
      this.dispatcher.dispatchScheduled(now, timezone),
    );
    return {
      acquired: result.acquired,
      dispatched: result.value ?? [],
    };
  }
}
