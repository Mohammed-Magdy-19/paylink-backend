import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  PROCESSED_EVENT_STORE,
  SETTLEMENT_READY_EVENT_TYPE,
  type DomainEventEnvelope,
  type ProcessedEventStorePort,
} from '../../../shared/events';
import type { ClaimCheck } from './stages/settlement-types';
import { ReconciliationPipelineService } from './reconciliation-pipeline.service';
import { SettlementFileService } from './settlement-file.service';

export type ReconciliationConsumeOutcome =
  | 'PROCESSED'
  | 'DUPLICATE_OR_STALE'
  | 'DEAD_LETTERED';

const RECONCILIATION_CONSUMER_GROUP = 'reconciliation';
const FILE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CHECKSUM_PATTERN = /^[a-f0-9]{64}$/;
const CLAIM_KEYS = ['checksum', 'fileId', 'path'] as const;

@Injectable()
export class ReconciliationBrokerConsumer {
  private readonly logger = new Logger(ReconciliationBrokerConsumer.name);

  constructor(
    @Inject(SettlementFileService)
    private readonly files: Pick<SettlementFileService, 'findById'>,
    @Inject(ReconciliationPipelineService)
    private readonly pipeline: Pick<ReconciliationPipelineService, 'run'>,
    @Inject(PROCESSED_EVENT_STORE)
    private readonly processedEvents: ProcessedEventStorePort,
  ) {}

  async handleEnvelope(
    envelope: DomainEventEnvelope<unknown>,
  ): Promise<ReconciliationConsumeOutcome> {
    if (!envelope?.eventId || !envelope?.eventType || !envelope?.aggregateId) {
      this.logger.warn(
        'Poison reconciliation message missing required envelope fields',
      );
      return 'DEAD_LETTERED';
    }

    const acquired = await this.processedEvents.tryAcquire(
      envelope.eventId,
      RECONCILIATION_CONSUMER_GROUP,
      envelope.aggregateId,
      envelope.version ?? 1,
    );
    if (!acquired) {
      return 'DUPLICATE_OR_STALE';
    }

    try {
      await this.dispatchEvent(envelope);
      return 'PROCESSED';
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Dead-lettering reconciliation event ${envelope.eventId} (${envelope.eventType}): ${detail}`,
      );
      return 'DEAD_LETTERED';
    }
  }

  private async dispatchEvent(
    envelope: DomainEventEnvelope<unknown>,
  ): Promise<void> {
    switch (envelope.eventType) {
      case SETTLEMENT_READY_EVENT_TYPE:
        await this.processSettlementReady(envelope.payload);
        return;
      case 'payment.completed':
      case 'payment.failed':
      case 'payment.refunded':
        return;
      default:
        throw new Error(
          `Unsupported reconciliation eventType: ${envelope.eventType}`,
        );
    }
  }

  private async processSettlementReady(payload: unknown): Promise<void> {
    const claim = parseClaimCheck(payload);
    const file = await this.files.findById(claim.fileId);
    if (!file) {
      throw new Error(`Settlement file not found: ${claim.fileId}`);
    }
    if (
      file.claim.fileId !== claim.fileId ||
      file.claim.checksum !== claim.checksum ||
      file.claim.path !== claim.path
    ) {
      throw new Error(
        `Settlement claim for ${claim.fileId} does not match stored metadata`,
      );
    }
    await this.pipeline.run(claim.fileId);
  }
}

function parseClaimCheck(payload: unknown): ClaimCheck {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error('Settlement ready payload must be a claim check object');
  }
  const fields = payload as Record<string, unknown>;
  const keys = Object.keys(fields).sort();
  if (
    keys.length !== CLAIM_KEYS.length ||
    keys.some((key, index) => key !== CLAIM_KEYS[index])
  ) {
    throw new Error(
      'Settlement ready payload must contain only fileId, checksum and path',
    );
  }
  const { fileId, checksum, path } = fields;
  if (
    typeof fileId !== 'string' ||
    !FILE_ID_PATTERN.test(fileId) ||
    typeof checksum !== 'string' ||
    !CHECKSUM_PATTERN.test(checksum) ||
    typeof path !== 'string' ||
    path !== `${fileId}.csv`
  ) {
    throw new Error('Settlement ready payload has an invalid claim check');
  }
  return { fileId, checksum, path };
}
