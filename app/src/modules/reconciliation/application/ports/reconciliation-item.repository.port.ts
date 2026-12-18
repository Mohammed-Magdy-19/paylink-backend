import type { ReconciliationItemToSave } from '../stages/settlement-reporter';

export const RECONCILIATION_ITEM_REPOSITORY = Symbol(
  'RECONCILIATION_ITEM_REPOSITORY',
);

export interface StoredReconciliationItem {
  readonly externalReference: string;
  readonly paymentId: string | null;
  readonly matchStatus: string;
  readonly resolutionNote: string | null;
}

export interface ReconciliationItemRepository {
  saveItems(
    settlementFileId: string,
    items: readonly ReconciliationItemToSave[],
  ): Promise<void>;
  findByFileId(
    settlementFileId: string,
  ): Promise<readonly StoredReconciliationItem[]>;
}
