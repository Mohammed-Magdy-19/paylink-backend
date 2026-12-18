import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileSystemSettlementPayloadStore } from '../../../../src/modules/reconciliation/infrastructure/filesystem-settlement-payload.store';
import { ReconciliationPipelineService } from '../../../../src/modules/reconciliation/application/reconciliation-pipeline.service';

describe('A7 reconciliation pipeline and Claim Check', () => {
  let directory: string;
  let storage: FileSystemSettlementPayloadStore;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'paylink-a7-'));
    storage = new FileSystemSettlementPayloadStore(directory);
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('test_claim_check_persists_raw_payload_and_returns_only_a_file_reference', async () => {
    const rawPayload =
      'paymentReference,billerTxId,meterNumber,amount,currency,status,settledAtUtc\nPAY-EL-1,EL-TX-1,EG-EL-904210,350.00,EGP,CONFIRMED,2026-11-25T14:22:05Z';

    const claim = await storage.persist({
      settlementFileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
      fileName: 'electroco_settlement_2026-11-25.csv',
      rawPayload,
    });
    const stored = await readFile(join(directory, claim.path), 'utf8');

    expect(stored).toBe(rawPayload);
    expect(claim).toMatchObject({
      fileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
      checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
      path: expect.any(String),
    });
    expect(claim).not.toHaveProperty('rawPayload');
  });

  it('rejects a traversal claim before touching the configured storage directory', async () => {
    await expect(
      storage.persist({
        settlementFileId: '../../outside',
        fileName: 'outside.csv',
        rawPayload: 'must not be written',
      }),
    ).rejects.toThrow('Settlement file ID must be a UUID v4');
  });

  it('test_pipeline_runs_parse_validate_match_classify_report_in_order_and_passes_the_claim_reference', async () => {
    const stageOrder: string[] = [];
    const claim = {
      fileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
      checksum: 'a'.repeat(64),
      path: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da.csv',
    };
    const pipeline = new ReconciliationPipelineService({
      settlementFiles: {
        findById: jest.fn(async () => ({
          id: claim.fileId,
          billerCode: 'ELECTROCO',
          fileName: 'electroco_settlement_2026-11-25.csv',
          claim,
        })),
      },
      payloadStorage: {
        read: jest.fn(async () => 'raw csv contents'),
      },
      parser: {
        parse: jest.fn(() => {
          stageOrder.push('parse');
          return { lines: [], quarantined: [] };
        }),
      },
      validator: {
        validate: jest.fn((parsed) => {
          stageOrder.push('validate');
          return parsed;
        }),
      },
      matcher: {
        match: jest.fn(async () => {
          stageOrder.push('match');
          return { matched: [], missingAwaitingReconciliation: [] };
        }),
      },
      classifier: {
        classify: jest.fn(() => {
          stageOrder.push('classify');
          return { items: [], quarantined: [], paymentResolutions: [] };
        }),
      },
      reporter: {
        report: jest.fn(async (input) => {
          stageOrder.push('report');
          return {
            settlementFileId: claim.fileId,
            claim: input.claim,
            items: [],
            quarantined: [],
          };
        }),
      },
      paymentResolution: {
        resolve: jest.fn(async () => undefined),
      },
    });

    const report = await pipeline.run(claim.fileId);

    expect(stageOrder).toEqual([
      'parse',
      'validate',
      'match',
      'classify',
      'report',
    ]);
    expect(report).toMatchObject({
      settlementFileId: claim.fileId,
      claim,
    });
    expect(report).not.toHaveProperty('rawPayload');
    expect(report).not.toHaveProperty('payload');
  });

  it('test_pipeline_applies_only_classified_payment_resolutions', async () => {
    const resolve = jest.fn(async () => undefined);
    const claim = {
      fileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
      checksum: 'a'.repeat(64),
      path: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da.csv',
    };
    const pipeline = new ReconciliationPipelineService({
      settlementFiles: {
        findById: jest.fn(async () => ({
          id: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
          billerCode: 'ELECTROCO',
          fileName: 'electroco_settlement_2026-11-25.csv',
          claim: {
            fileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
            checksum: 'a'.repeat(64),
            path: 'settlement.csv',
          },
        })),
      },
      payloadStorage: { read: jest.fn(async () => 'csv') },
      parser: { parse: jest.fn(() => ({ lines: [], quarantined: [] })) },
      validator: { validate: jest.fn(() => ({ lines: [], quarantined: [] })) },
      matcher: {
        match: jest.fn(async () => ({
          matched: [],
          missingAwaitingReconciliation: [],
        })),
      },
      classifier: {
        classify: jest.fn(() => ({
          items: [
            {
              externalReference: 'PAY-FAILED',
              paymentId: null,
              classification: 'SETTLEMENT_DIFFERENCE',
              reviewRequired: true,
              paymentMutation: null,
            },
          ],
          quarantined: [
            {
              lineNumber: 3,
              context: 'bad line',
              reason: 'Missing required fields',
            },
          ],
          paymentResolutions: [
            {
              paymentId: 'payment-unknown',
              outcome: 'NOT_SETTLED',
              requiredTransitions: ['Failed', 'Refunded'],
            },
          ],
        })),
      },
      reporter: {
        report: jest.fn(async () => ({
          settlementFileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
          claim,
          items: [],
          quarantined: [],
        })),
      },
      paymentResolution: { resolve },
    });

    await pipeline.run('b3cf74ac-ef0e-4e51-95bd-35414cf045da');

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith({
      paymentId: 'payment-unknown',
      outcome: 'NOT_SETTLED',
      requiredTransitions: ['Failed', 'Refunded'],
    });
  });

  it('test_pipeline_does_not_mutate_failed_payments_or_quarantined_lines', async () => {
    const resolve = jest.fn(async () => undefined);
    const claim = {
      fileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
      checksum: 'a'.repeat(64),
      path: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da.csv',
    };
    const report = jest.fn(async () => ({
      settlementFileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
      claim,
      items: [],
      quarantined: [],
    }));
    const pipeline = new ReconciliationPipelineService({
      settlementFiles: {
        findById: jest.fn(async () => ({
          id: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
          billerCode: 'AQUACO',
          fileName: 'aquaco_settlement_2026-11-25.csv',
          claim: {
            fileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
            checksum: 'a'.repeat(64),
            path: 'settlement.csv',
          },
        })),
      },
      payloadStorage: { read: jest.fn(async () => 'csv') },
      parser: { parse: jest.fn(() => ({ lines: [], quarantined: [] })) },
      validator: { validate: jest.fn(() => ({ lines: [], quarantined: [] })) },
      matcher: {
        match: jest.fn(async () => ({
          matched: [],
          missingAwaitingReconciliation: [],
        })),
      },
      classifier: {
        classify: jest.fn(() => ({
          items: [
            {
              externalReference: 'PAY-FAILED',
              paymentId: null,
              classification: 'SETTLEMENT_DIFFERENCE',
              reviewRequired: true,
              paymentMutation: null,
            },
          ],
          quarantined: [
            {
              lineNumber: 3,
              context: 'bad line',
              reason: 'Missing required fields',
            },
          ],
          paymentResolutions: [],
        })),
      },
      reporter: {
        report,
      },
      paymentResolution: { resolve },
    });

    await pipeline.run('b3cf74ac-ef0e-4e51-95bd-35414cf045da');

    expect(resolve).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('test_pipeline_resolves_confirmed_unknown_payments_but_does_not_resolve_failed_payment_differences', async () => {
    const resolve = jest.fn(async () => undefined);
    const claim = {
      fileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
      checksum: 'a'.repeat(64),
      path: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da.csv',
    };
    const pipeline = new ReconciliationPipelineService({
      settlementFiles: {
        findById: jest.fn(async () => ({
          id: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
          billerCode: 'ELECTROCO',
          fileName: 'electroco_settlement_2026-11-25.csv',
          claim: {
            fileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
            checksum: 'a'.repeat(64),
            path: 'settlement.csv',
          },
        })),
      },
      payloadStorage: { read: jest.fn(async () => 'csv') },
      parser: { parse: jest.fn(() => ({ lines: [], quarantined: [] })) },
      validator: { validate: jest.fn(() => ({ lines: [], quarantined: [] })) },
      matcher: {
        match: jest.fn(async () => ({
          matched: [],
          missingAwaitingReconciliation: [],
        })),
      },
      classifier: {
        classify: jest.fn(() => ({
          items: [
            {
              externalReference: 'PAY-FAILED',
              paymentId: null,
              classification: 'SETTLEMENT_DIFFERENCE',
              reviewRequired: true,
              paymentMutation: null,
            },
          ],
          quarantined: [],
          paymentResolutions: [
            {
              paymentId: 'payment-confirmed-unknown',
              outcome: 'SETTLED',
              requiredTransitions: ['Completed'],
            },
          ],
        })),
      },
      reporter: {
        report: jest.fn(async () => ({
          settlementFileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
          claim,
          items: [],
          quarantined: [],
        })),
      },
      paymentResolution: { resolve },
    });

    await pipeline.run('b3cf74ac-ef0e-4e51-95bd-35414cf045da');

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith({
      paymentId: 'payment-confirmed-unknown',
      outcome: 'SETTLED',
      requiredTransitions: ['Completed'],
    });
  });
});
