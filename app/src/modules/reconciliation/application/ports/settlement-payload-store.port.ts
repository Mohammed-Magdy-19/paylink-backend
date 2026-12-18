import type { ClaimCheck } from '../stages/settlement-types';

export const SETTLEMENT_PAYLOAD_STORE = Symbol('SETTLEMENT_PAYLOAD_STORE');

export interface PersistSettlementPayloadInput {
  readonly settlementFileId: string;
  readonly fileName: string;
  readonly rawPayload: string;
}

export interface SettlementPayloadStore {
  persist(input: PersistSettlementPayloadInput): Promise<ClaimCheck>;
  getClaim(settlementFileId: string): Promise<ClaimCheck>;
  read(claim: ClaimCheck): Promise<string>;
  remove(claim: ClaimCheck): Promise<void>;
}
