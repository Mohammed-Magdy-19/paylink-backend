import { Injectable } from '@nestjs/common';
import type { SettlementPayloadStore } from './ports/settlement-payload-store.port';
import type { ReconciliationReport } from './stages/settlement-reporter';
import type {
  ClassifiedSettlement,
  PaymentResolution,
  ParsedSettlementFile,
  ClaimCheck,
} from './stages/settlement-types';
import type { SettlementParser } from './stages/settlement-parser';
import type { SettlementValidator } from './stages/settlement-validator';
import type { SettlementMatcher } from './stages/settlement-matcher';
import type { SettlementClassifier } from './stages/settlement-classifier';
import type { SettlementReporter } from './stages/settlement-reporter';

export interface ReconciliationPipelineDependencies {
  readonly settlementFiles: {
    findById(fileId: string): Promise<{
      readonly id: string;
      readonly billerCode: string;
      readonly fileName: string;
      readonly billerServiceIds?: readonly string[];
      readonly claim: ClaimCheck;
    } | null>;
    findBySettlementDate?(
      date: Date,
    ): Promise<
      readonly {
        readonly id: string;
        readonly billerCode: string;
        readonly fileName: string;
        readonly billerServiceIds?: readonly string[];
        readonly claim: ClaimCheck;
      }[]
    >;
  };
  readonly payloadStorage: Pick<SettlementPayloadStore, 'read'>;
  readonly parser: Pick<SettlementParser, 'parse'>;
  readonly validator: Pick<SettlementValidator, 'validate'>;
  readonly matcher: Pick<SettlementMatcher, 'match'>;
  readonly classifier: Pick<SettlementClassifier, 'classify'>;
  readonly reporter: Pick<SettlementReporter, 'report'>;
  readonly paymentResolution: {
    resolve(input: PaymentResolution): Promise<void>;
  };
}

export class ReconciliationFileNotFoundError extends Error {
  constructor(fileId: string) {
    super(`Settlement file not found: ${fileId}`);
    this.name = 'ReconciliationFileNotFoundError';
  }
}

@Injectable()
export class ReconciliationPipelineService {
  constructor(
    private readonly dependencies: ReconciliationPipelineDependencies,
  ) {}

  async run(settlementFileId: string): Promise<ReconciliationReport> {
    const file =
      await this.dependencies.settlementFiles.findById(settlementFileId);
    if (!file) {
      throw new ReconciliationFileNotFoundError(settlementFileId);
    }

    const payload = await this.dependencies.payloadStorage.read(file.claim);
    const parsed: ParsedSettlementFile = this.dependencies.parser.parse({
      billerCode: file.billerCode,
      payload,
    });
    const validated = this.dependencies.validator.validate(parsed);
    const matching = await this.dependencies.matcher.match(
      validated.lines,
      file.billerServiceIds,
    );
    const classified: ClassifiedSettlement =
      this.dependencies.classifier.classify({
        ...matching,
        quarantined: validated.quarantined,
      });
    const report = await this.dependencies.reporter.report({
      settlementFileId: file.id,
      claim: file.claim,
      ...classified,
    });

    for (const resolution of classified.paymentResolutions) {
      await this.dependencies.paymentResolution.resolve(resolution);
    }
    return report;
  }

  async runScheduled(
    now: Date = new Date(),
    timezone = 'UTC',
  ): Promise<readonly ReconciliationReport[]> {
    const findBySettlementDate =
      this.dependencies.settlementFiles.findBySettlementDate;
    if (!findBySettlementDate) {
      throw new Error(
        'Settlement file repository does not support scheduled lookup',
      );
    }
    const settlementDate = previousCalendarDate(now, timezone);
    const files = await findBySettlementDate.call(
      this.dependencies.settlementFiles,
      settlementDate,
    );
    const reports: ReconciliationReport[] = [];
    for (const file of files) {
      reports.push(await this.run(file.id));
    }
    return reports;
  }
}

export function previousCalendarDate(now: Date, timezone: string): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  return new Date(Date.UTC(year, month - 1, day - 1));
}
