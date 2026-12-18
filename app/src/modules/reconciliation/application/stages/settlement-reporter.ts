import { Injectable } from '@nestjs/common';
import type { ClaimCheck, ClassifiedSettlement } from './settlement-types';

export interface ReconciliationItemToSave {
  readonly externalReference: string;
  readonly paymentId: string | null;
  readonly matchStatus: string;
  readonly resolutionNote: string;
}

export interface ReconciliationItemWriter {
  saveItems(
    settlementFileId: string,
    items: readonly ReconciliationItemToSave[],
  ): Promise<void>;
}

export interface ReconciliationReport {
  readonly settlementFileId: string;
  readonly claim: ClaimCheck;
  readonly items: ClassifiedSettlement['items'];
  readonly quarantined: ClassifiedSettlement['quarantined'];
}

@Injectable()
export class SettlementReporter {
  constructor(private readonly repository: ReconciliationItemWriter) {}

  async report(input: {
    readonly settlementFileId: string;
    readonly claim: ClaimCheck;
    readonly items: ClassifiedSettlement['items'];
    readonly quarantined: ClassifiedSettlement['quarantined'];
    readonly paymentResolutions: ClassifiedSettlement['paymentResolutions'];
  }): Promise<ReconciliationReport> {
    const records: ReconciliationItemToSave[] = input.items.map((item) => ({
      externalReference:
        item.lineNumber === undefined
          ? item.externalReference
          : `SETTLEMENT_LINE:${item.lineNumber}:${item.externalReference}`,
      paymentId: item.paymentId,
      matchStatus: item.classification,
      resolutionNote: JSON.stringify({
        version: 1,
        externalReference: item.externalReference,
        reviewRequired: item.reviewRequired,
        paymentMutation: item.paymentMutation,
        lineNumber: item.lineNumber,
        reason: item.reason,
      }),
    }));
    for (const line of input.quarantined) {
      records.push({
        externalReference: `QUARANTINED_LINE:${line.lineNumber}`,
        paymentId: null,
        matchStatus: 'QUARANTINED',
        resolutionNote: JSON.stringify({
          version: 1,
          lineNumber: line.lineNumber,
          context: line.context,
          reason: line.reason,
        }),
      });
    }

    await this.repository.saveItems(input.settlementFileId, records);
    return {
      settlementFileId: input.settlementFileId,
      claim: input.claim,
      items: input.items,
      quarantined: input.quarantined,
    };
  }
}
