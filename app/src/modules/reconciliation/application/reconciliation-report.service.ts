import { Inject, Injectable } from '@nestjs/common';
import {
  RECONCILIATION_ITEM_REPOSITORY,
  type ReconciliationItemRepository,
  type StoredReconciliationItem,
} from './ports/reconciliation-item.repository.port';
import { SettlementFileNotFoundError, SettlementFileService } from './settlement-file.service';
import type {
  ClaimCheck,
  PaymentResolution,
  QuarantinedSettlementLine,
  ReconciliationItem,
} from './stages/settlement-types';

export const RECONCILIATION_REPORT_SERVICE = Symbol(
  'RECONCILIATION_REPORT_SERVICE',
);

export interface ReconciliationReportResult {
  readonly settlementFileId: string;
  readonly claim: ClaimCheck;
  readonly items: readonly ReconciliationItem[];
  readonly quarantined: readonly QuarantinedSettlementLine[];
}

interface StoredReportNote {
  readonly version: 1;
  readonly externalReference?: string;
  readonly reviewRequired?: boolean;
  readonly paymentMutation?: PaymentResolution | null;
  readonly lineNumber?: number;
  readonly reason?: string;
  readonly context?: string;
}

export class InvalidReconciliationReportError extends Error {
  constructor(fileId: string, reason: string) {
    super(`Reconciliation report ${fileId} is invalid: ${reason}`);
    this.name = 'InvalidReconciliationReportError';
  }
}

@Injectable()
export class ReconciliationReportService {
  constructor(
    private readonly files: SettlementFileService,
    @Inject(RECONCILIATION_ITEM_REPOSITORY)
    private readonly items: ReconciliationItemRepository,
  ) {}

  async getReport(fileId: string): Promise<ReconciliationReportResult> {
    const file = await this.files.findById(fileId);
    if (!file) {
      throw new SettlementFileNotFoundError(fileId);
    }

    const rows = await this.items.findByFileId(fileId);
    const reportItems: ReconciliationItem[] = [];
    const quarantined: QuarantinedSettlementLine[] = [];
    for (const row of rows) {
      const note = parseNote(fileId, row);
      if (row.matchStatus === 'QUARANTINED') {
        if (
          note.lineNumber === undefined ||
          note.context === undefined ||
          note.reason === undefined
        ) {
          throw new InvalidReconciliationReportError(
            fileId,
            `quarantined item ${row.externalReference} is missing line details`,
          );
        }
        quarantined.push({
          lineNumber: note.lineNumber,
          context: note.context,
          reason: note.reason,
        });
        continue;
      }

      reportItems.push({
        externalReference: note.externalReference ?? row.externalReference,
        paymentId: row.paymentId,
        classification: row.matchStatus,
        reviewRequired: note.reviewRequired ?? false,
        paymentMutation: note.paymentMutation ?? null,
        ...(note.lineNumber === undefined
          ? {}
          : { lineNumber: note.lineNumber }),
        ...(note.reason === undefined ? {} : { reason: note.reason }),
      });
    }

    quarantined.sort((left, right) => left.lineNumber - right.lineNumber);
    return {
      settlementFileId: fileId,
      claim: file.claim,
      items: reportItems,
      quarantined,
    };
  }
}

function parseNote(
  fileId: string,
  item: StoredReconciliationItem,
): StoredReportNote {
  if (item.resolutionNote === null) {
    return { version: 1 };
  }

  let value: unknown;
  try {
    value = JSON.parse(item.resolutionNote) as unknown;
  } catch (error: unknown) {
    throw new InvalidReconciliationReportError(
      fileId,
      `item ${item.externalReference} note is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (
    typeof value !== 'object' ||
    value === null ||
    !('version' in value) ||
    value.version !== 1
  ) {
    throw new InvalidReconciliationReportError(
      fileId,
      `item ${item.externalReference} has an unsupported note format`,
    );
  }

  const fields = value as Record<string, unknown>;
  const note: {
    version: 1;
    externalReference?: string;
    reviewRequired?: boolean;
    paymentMutation?: PaymentResolution | null;
    lineNumber?: number;
    reason?: string;
    context?: string;
  } = { version: 1 };

  if ('externalReference' in fields) {
    if (typeof fields.externalReference !== 'string') {
      throw invalidNote(fileId, item.externalReference);
    }
    note.externalReference = fields.externalReference;
  }
  if ('reviewRequired' in fields) {
    if (typeof fields.reviewRequired !== 'boolean') {
      throw invalidNote(fileId, item.externalReference);
    }
    note.reviewRequired = fields.reviewRequired;
  }
  if ('paymentMutation' in fields) {
    note.paymentMutation = parsePaymentMutation(
      fields.paymentMutation,
      fileId,
      item.externalReference,
    );
  }
  if ('lineNumber' in fields) {
    if (
      typeof fields.lineNumber !== 'number' ||
      !Number.isInteger(fields.lineNumber) ||
      fields.lineNumber < 1
    ) {
      throw invalidNote(fileId, item.externalReference);
    }
    note.lineNumber = fields.lineNumber;
  }
  if ('reason' in fields) {
    if (typeof fields.reason !== 'string') {
      throw invalidNote(fileId, item.externalReference);
    }
    note.reason = fields.reason;
  }
  if ('context' in fields) {
    if (typeof fields.context !== 'string') {
      throw invalidNote(fileId, item.externalReference);
    }
    note.context = fields.context;
  }
  return note;
}

function parsePaymentMutation(
  value: unknown,
  fileId: string,
  externalReference: string,
): PaymentResolution | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalidNote(fileId, externalReference);
  }
  const fields = value as Record<string, unknown>;
  if (
    typeof fields.paymentId !== 'string' ||
    (fields.outcome !== 'SETTLED' &&
      fields.outcome !== 'REFUSED' &&
      fields.outcome !== 'NOT_SETTLED') ||
    !Array.isArray(fields.requiredTransitions) ||
    !fields.requiredTransitions.every(
      (transition): transition is string => typeof transition === 'string',
    )
  ) {
    throw invalidNote(fileId, externalReference);
  }
  return {
    paymentId: fields.paymentId,
    outcome: fields.outcome,
    requiredTransitions: fields.requiredTransitions,
  };
}

function invalidNote(fileId: string, externalReference: string): Error {
  return new InvalidReconciliationReportError(
    fileId,
    `item ${externalReference} note has invalid fields`,
  );
}
