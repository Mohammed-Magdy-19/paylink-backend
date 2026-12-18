export const SETTLEMENT_FILE_REPOSITORY = Symbol(
  'SETTLEMENT_FILE_REPOSITORY',
);

export interface SettlementFileRow {
  readonly id: string;
  readonly billerId: string;
  readonly settlementDate: Date;
  readonly fileName: string;
  readonly receivedAt: Date;
}

export interface CreateSettlementFileInput {
  readonly id: string;
  readonly billerId: string;
  readonly settlementDate: Date;
  readonly fileName: string;
}

export interface SettlementFileRepository {
  create(input: CreateSettlementFileInput): Promise<void>;
  findById(id: string): Promise<SettlementFileRow | null>;
  findBySettlementDate(date: Date): Promise<readonly SettlementFileRow[]>;
}
