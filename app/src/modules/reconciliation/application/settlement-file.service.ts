import { Inject, Injectable } from '@nestjs/common';
import {
  BILLER_CATALOG_REPOSITORY,
  type BillerCatalogRepository,
} from '../../biller-catalog';
import {
  SETTLEMENT_FILE_REPOSITORY,
  type CreateSettlementFileInput,
  type SettlementFileRepository,
  type SettlementFileRow,
} from './ports/settlement-file.repository.port';
import {
  SETTLEMENT_PAYLOAD_STORE,
  type SettlementPayloadStore,
} from './ports/settlement-payload-store.port';
import type { ClaimCheck } from './stages/settlement-types';

export interface ReconciliationSettlementFile {
  readonly id: string;
  readonly billerCode: string;
  readonly settlementDate: Date;
  readonly fileName: string;
  readonly receivedAt: Date;
  readonly billerServiceIds: readonly string[];
  readonly claim: ClaimCheck;
}

export interface IngestSettlementFileInput {
  readonly billerCode: string;
  readonly settlementDate: Date;
  readonly fileName: string;
  readonly rawPayload: string;
}

export class SettlementFileNotFoundError extends Error {
  constructor(fileId: string) {
    super(`Settlement file not found: ${fileId}`);
    this.name = 'SettlementFileNotFoundError';
  }
}

export class SettlementBillerNotFoundError extends Error {
  constructor(billerId: string) {
    super(`Biller catalog entry not found: ${billerId}`);
    this.name = 'SettlementBillerNotFoundError';
  }
}

@Injectable()
export class SettlementFileService {
  constructor(
    @Inject(SETTLEMENT_FILE_REPOSITORY)
    private readonly files: SettlementFileRepository,
    @Inject(SETTLEMENT_PAYLOAD_STORE)
    private readonly payloads: SettlementPayloadStore,
    @Inject(BILLER_CATALOG_REPOSITORY)
    private readonly billers: BillerCatalogRepository,
  ) {}

  async ingest(input: IngestSettlementFileInput): Promise<ReconciliationSettlementFile> {
    const biller = await this.billers.findByCode(input.billerCode);
    if (!biller) {
      throw new SettlementBillerNotFoundError(input.billerCode);
    }

    const fileId = globalThis.crypto.randomUUID();
    const claim = await this.payloads.persist({
      settlementFileId: fileId,
      fileName: input.fileName,
      rawPayload: input.rawPayload,
    });
    const metadata: CreateSettlementFileInput = {
      id: fileId,
      billerId: biller.id,
      settlementDate: input.settlementDate,
      fileName: input.fileName,
    };

    try {
      await this.files.create(metadata);
    } catch (error: unknown) {
      try {
        await this.payloads.remove(claim);
      } catch (cleanupError: unknown) {
        throw new AggregateError(
          [error, cleanupError],
          `Could not persist settlement file ${fileId} or remove its claim payload`,
        );
      }
      throw error;
    }

    return {
      id: fileId,
      billerCode: biller.code,
      settlementDate: input.settlementDate,
      fileName: input.fileName,
      receivedAt: new Date(),
      billerServiceIds: biller.services.map((service) => service.id),
      claim,
    };
  }

  async findById(fileId: string): Promise<ReconciliationSettlementFile | null> {
    const row = await this.files.findById(fileId);
    return row ? this.hydrate(row) : null;
  }

  async findBySettlementDate(
    date: Date,
  ): Promise<readonly ReconciliationSettlementFile[]> {
    const rows = await this.files.findBySettlementDate(date);
    return Promise.all(rows.map((row) => this.hydrate(row)));
  }

  private async hydrate(
    row: SettlementFileRow,
  ): Promise<ReconciliationSettlementFile> {
    const biller = await this.billers.findById(row.billerId);
    if (!biller) {
      throw new SettlementBillerNotFoundError(row.billerId);
    }
    return {
      id: row.id,
      billerCode: biller.code,
      settlementDate: row.settlementDate,
      fileName: row.fileName,
      receivedAt: row.receivedAt,
      billerServiceIds: biller.services.map((service) => service.id),
      claim: await this.payloads.getClaim(row.id),
    };
  }
}
