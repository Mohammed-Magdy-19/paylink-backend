import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Injectable } from '@nestjs/common';
import type {
  PersistSettlementPayloadInput,
  SettlementPayloadStore,
} from '../application/ports/settlement-payload-store.port';
import type { ClaimCheck } from '../application/stages/settlement-types';

const FILE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CHECKSUM_PATTERN = /^[a-f0-9]{64}$/;

export class InvalidSettlementClaimError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidSettlementClaimError';
  }
}

export class SettlementPayloadIntegrityError extends Error {
  constructor(fileId: string) {
    super(`Settlement payload checksum does not match claim ${fileId}`);
    this.name = 'SettlementPayloadIntegrityError';
  }
}

@Injectable()
export class FileSystemSettlementPayloadStore implements SettlementPayloadStore {
  private readonly rootDirectory: string;

  constructor(rootDirectory?: string) {
    this.rootDirectory = resolve(
      rootDirectory ??
        process.env.SETTLEMENT_STORAGE_DIR ??
        join(process.cwd(), 'var', 'settlements'),
    );
  }

  async persist(input: PersistSettlementPayloadInput): Promise<ClaimCheck> {
    this.assertFileId(input.settlementFileId);
    const claim = this.createClaim(input.settlementFileId, input.rawPayload);
    const payloadPath = this.resolveClaimPath(claim);
    const claimPath = this.resolveClaimMetadataPath(claim.fileId);
    await mkdir(this.rootDirectory, { recursive: true });

    await writeFile(payloadPath, input.rawPayload, {
      encoding: 'utf8',
      flag: 'wx',
    });
    try {
      await writeFile(claimPath, JSON.stringify(claim), {
        encoding: 'utf8',
        flag: 'wx',
      });
    } catch (error: unknown) {
      try {
        await rm(payloadPath, { force: true });
      } catch (cleanupError: unknown) {
        throw new AggregateError(
          [error, cleanupError],
          `Could not save claim metadata or remove payload ${claim.fileId}`,
        );
      }
      throw error;
    }
    return claim;
  }

  async getClaim(settlementFileId: string): Promise<ClaimCheck> {
    this.assertFileId(settlementFileId);
    const metadataPath = this.resolveClaimMetadataPath(settlementFileId);
    let value: unknown;
    try {
      value = JSON.parse(await readFile(metadataPath, 'utf8')) as unknown;
    } catch (error: unknown) {
      throw new InvalidSettlementClaimError(
        `Could not read claim metadata for ${settlementFileId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (
      typeof value !== 'object' ||
      value === null ||
      !('fileId' in value) ||
      !('checksum' in value) ||
      !('path' in value)
    ) {
      throw new InvalidSettlementClaimError(
        `Claim metadata for ${settlementFileId} has an invalid shape`,
      );
    }

    const claim = value as ClaimCheck;
    this.assertClaim(claim);
    return claim;
  }

  async read(claim: ClaimCheck): Promise<string> {
    this.assertClaim(claim);
    const payload = await readFile(this.resolveClaimPath(claim), 'utf8');
    if (checksum(payload) !== claim.checksum) {
      throw new SettlementPayloadIntegrityError(claim.fileId);
    }
    return payload;
  }

  async remove(claim: ClaimCheck): Promise<void> {
    this.assertClaim(claim);
    await Promise.all([
      rm(this.resolveClaimPath(claim), { force: true }),
      rm(this.resolveClaimMetadataPath(claim.fileId), { force: true }),
    ]);
  }

  private createClaim(fileId: string, rawPayload: string): ClaimCheck {
    return {
      fileId,
      checksum: checksum(rawPayload),
      path: `${fileId}.csv`,
    };
  }

  private assertClaim(claim: ClaimCheck): void {
    this.assertFileId(claim.fileId);
    if (
      !CHECKSUM_PATTERN.test(claim.checksum) ||
      claim.path !== `${claim.fileId}.csv`
    ) {
      throw new InvalidSettlementClaimError(
        `Settlement claim ${claim.fileId} contains an invalid path or checksum`,
      );
    }
  }

  private assertFileId(fileId: string): void {
    if (!FILE_ID_PATTERN.test(fileId)) {
      throw new InvalidSettlementClaimError(
        'Settlement file ID must be a UUID v4',
      );
    }
  }

  private resolveClaimPath(claim: ClaimCheck): string {
    return this.resolveContainedPath(claim.path);
  }

  private resolveClaimMetadataPath(fileId: string): string {
    this.assertFileId(fileId);
    return this.resolveContainedPath(`${fileId}.claim.json`);
  }

  private resolveContainedPath(fileName: string): string {
    const path = resolve(this.rootDirectory, fileName);
    const relativePath = relative(this.rootDirectory, path);
    if (
      relativePath === '..' ||
      relativePath.startsWith(`..${sep}`) ||
      isAbsolute(relativePath)
    ) {
      throw new InvalidSettlementClaimError(
        'Settlement payload path escapes the configured storage directory',
      );
    }
    return path;
  }
}

function checksum(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
