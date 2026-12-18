import { SettlementClassifier } from '../../../../src/modules/reconciliation/application/stages/settlement-classifier';
import { SettlementMatcher } from '../../../../src/modules/reconciliation/application/stages/settlement-matcher';
import { SettlementReporter } from '../../../../src/modules/reconciliation/application/stages/settlement-reporter';
import { SettlementValidator } from '../../../../src/modules/reconciliation/application/stages/settlement-validator';
import { SettlementParser } from '../../../../src/modules/reconciliation/application/stages/settlement-parser';

const SETTLEMENT_FILES = [
  {
    billerCode: 'AQUACO',
    payload:
      'PayLinkTxRef,AquaTxId,SubscriberNo,PaidAmount,CurrencyCode,Result,SettledAtUtc\nPAY-AQ-1,AQ-TX-1,WTR-440192,120.00,EGP,SETTLED,2026-11-25T15:01:12Z',
    expected: { paymentReference: 'PAY-AQ-1', amount: '120.00', status: 'SETTLED' },
  },
  {
    billerCode: 'ELECTROCO',
    payload:
      'paymentReference,billerTxId,meterNumber,amount,currency,status,settledAtUtc\nPAY-EL-1,EL-TX-1,EG-EL-904210,350.00,EGP,CONFIRMED,2026-11-25T14:22:05Z',
    expected: { paymentReference: 'PAY-EL-1', amount: '350.00', status: 'CONFIRMED' },
  },
  {
    billerCode: 'NETCO',
    payload:
      'paymentReference,billerTxId,customerAccountNumber,amount,currency,status,reasonCode,processedAtUtc\nPAY-NC-1,NC-TX-1,NET-778201,200.00,EGP,PAID,,2026-11-26T06:00:12Z',
    expected: { paymentReference: 'PAY-NC-1', amount: '200.00', status: 'PAID' },
  },
  {
    billerCode: 'TOPUPNET',
    payload:
      'paymentReference,billerTxId,phoneNumber,amount,currency,status,settledAtUtc\nPAY-TN-1,TN-TX-1,01012345678,120.00,EGP,success,2026-11-25T16:04:10Z',
    expected: { paymentReference: 'PAY-TN-1', amount: '120.00', status: 'success' },
  },
] as const;

describe('A7 reconciliation pipeline stages', () => {
  it.each(SETTLEMENT_FILES)(
    'parse: maps the exact $billerCode settlement header to a line record',
    ({ billerCode, payload, expected }) => {
      const result = new SettlementParser().parse({ billerCode, payload });

      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toMatchObject({
        lineNumber: 2,
        paymentReference: expected.paymentReference,
        amount: expected.amount,
        status: expected.status,
      });
    },
  );

  it('parse/quarantine: retains malformed line number and context while keeping later valid lines', () => {
    const result = new SettlementParser().parse({
      billerCode: 'ELECTROCO',
      payload: [
        'paymentReference,billerTxId,meterNumber,amount,currency,status,settledAtUtc',
        'PAY-EL-1,EL-TX-1,EG-EL-904210,350.00,EGP,CONFIRMED,2026-11-25T14:22:05Z',
        'broken,"unterminated',
        'PAY-EL-2,EL-TX-2,EG-EL-904211,351.00,EGP,CONFIRMED,2026-11-25T14:23:05Z',
      ].join('\n'),
    });

    expect(
      result.lines.map(
        (line: { readonly paymentReference: string }) => line.paymentReference,
      ),
    ).toEqual([
      'PAY-EL-1',
      'PAY-EL-2',
    ]);
    expect(result.quarantined).toEqual([
      expect.objectContaining({
        lineNumber: 3,
        context: 'broken,"unterminated',
        reason: expect.any(String),
      }),
    ]);
  });

  it('validate: quarantines invalid EGP precision and currency without dropping valid rows', () => {
    const parsed = new SettlementParser().parse({
      billerCode: 'ELECTROCO',
      payload: [
        'paymentReference,billerTxId,meterNumber,amount,currency,status,settledAtUtc',
        'PAY-EL-1,EL-TX-1,EG-EL-904210,350.00,EGP,CONFIRMED,2026-11-25T14:22:05Z',
        'PAY-EL-2,EL-TX-2,EG-EL-904211,350.555,EGP,CONFIRMED,2026-11-25T14:23:05Z',
        'PAY-EL-3,EL-TX-3,EG-EL-904212,351.00,USD,CONFIRMED,2026-11-25T14:24:05Z',
      ].join('\n'),
    });

    const validated = new SettlementValidator().validate(parsed);

    expect(
      validated.lines.map(
        (line: { readonly paymentReference: string }) => line.paymentReference,
      ),
    ).toEqual([
      'PAY-EL-1',
    ]);
    expect(validated.quarantined).toHaveLength(2);
    expect(
      validated.quarantined.map(
        (line: { readonly lineNumber: number }) => line.lineNumber,
      ),
    ).toEqual([3, 4]);
    expect(
      validated.quarantined.every(
        (line: { readonly reason: string }) => line.reason.length > 0,
      ),
    ).toBe(true);
  });

  it('match: correlates only by the PayLink payment reference and leaves unknown references unmatched', async () => {
    const matcher = new SettlementMatcher({
      findByReference: jest.fn(async (reference: string) =>
        reference === 'PAY-EL-1'
          ? { id: 'payment-1', reference, status: 'Completed', billAmount: '350.00' }
          : null,
      ),
    });

    const matched = await matcher.match([
      {
        lineNumber: 2,
        paymentReference: 'PAY-EL-1',
        billerTransactionId: 'EL-TX-1',
        amount: '350.00',
        currency: 'EGP',
        status: 'CONFIRMED',
        rawLine: 'PAY-EL-1,EL-TX-1,EG-EL-904210,350.00,EGP,CONFIRMED,2026-11-25T14:22:05Z',
      },
      {
        lineNumber: 3,
        paymentReference: 'PAY-NOT-IN-PAYLINK',
        billerTransactionId: 'EL-TX-2',
        amount: '10.00',
        currency: 'EGP',
        status: 'CONFIRMED',
        rawLine: 'PAY-NOT-IN-PAYLINK,EL-TX-2,EG-EL-904211,10.00,EGP,CONFIRMED,2026-11-25T14:23:05Z',
      },
    ]);

    expect(matched.matched).toMatchObject([
      { payment: { id: 'payment-1' }, line: { paymentReference: 'PAY-EL-1' } },
      { payment: null, line: { paymentReference: 'PAY-NOT-IN-PAYLINK' } },
    ]);
  });

  it('classify: failed payments listed by the biller are flagged for review without a payment mutation', () => {
    const result = new SettlementClassifier().classify({
      matched: [
        {
          line: {
            lineNumber: 2,
            paymentReference: 'PAY-FAILED',
            amount: '120.00',
            currency: 'EGP',
            status: 'SETTLED',
            rawLine: 'PAY-FAILED,AQ-TX-1,WTR-440192,120.00,EGP,SETTLED,2026-11-25T15:01:12Z',
          },
          payment: {
            id: 'payment-failed',
            reference: 'PAY-FAILED',
            status: 'Failed',
            billAmount: '120.00',
          },
        },
      ],
      missingAwaitingReconciliation: [],
    });

    expect(result.items[0]).toMatchObject({
      classification: 'SETTLEMENT_DIFFERENCE',
      reviewRequired: true,
      paymentMutation: null,
    });
  });

  it('classify: only retry-exhausted Unknown payments missing from the file request a Failed then Refunded resolution', () => {
    const result = new SettlementClassifier().classify({
      matched: [],
      missingAwaitingReconciliation: [
        {
          id: 'payment-unknown',
          reference: 'PAY-UNKNOWN',
          status: 'Unknown',
          billAmount: '120.00',
          retryAttemptsExhausted: true,
        },
        {
          id: 'payment-not-ready',
          reference: 'PAY-NOT-READY',
          status: 'Unknown',
          billAmount: '120.00',
          retryAttemptsExhausted: false,
        },
      ],
    });

    expect(result.paymentResolutions).toEqual([
      {
        paymentId: 'payment-unknown',
        outcome: 'NOT_SETTLED',
        requiredTransitions: ['Failed', 'Refunded'],
      },
    ]);
    expect(result.items).toContainEqual(
      expect.objectContaining({
        externalReference: 'PAY-NOT-READY',
        classification: 'AWAITING_RECONCILIATION',
        paymentMutation: null,
      }),
    );
  });

  it('classify: a SentToBiller payment missing from its biller file is reported for support without mutation', () => {
    const result = new SettlementClassifier().classify({
      matched: [],
      missingAwaitingReconciliation: [
        {
          id: 'payment-sent',
          reference: 'PAY-SENT',
          status: 'SentToBiller',
          billAmount: '200.00',
          retryAttemptsExhausted: false,
        },
      ],
    });

    expect(result.items[0]).toMatchObject({
      externalReference: 'PAY-SENT',
      classification: 'SETTLEMENT_DIFFERENCE',
      reviewRequired: true,
      paymentMutation: null,
    });
    expect(result.paymentResolutions).toEqual([]);
  });

  it('classify: confirmed Unknown payments request completion, while malformed lines never reach classification', () => {
    const result = new SettlementClassifier().classify({
      matched: [
        {
          line: {
            lineNumber: 2,
            paymentReference: 'PAY-UNKNOWN',
            amount: '120.00',
            currency: 'EGP',
            status: 'SETTLED',
            rawLine: 'PAY-UNKNOWN,AQ-TX-1,WTR-440192,120.00,EGP,SETTLED,2026-11-25T15:01:12Z',
          },
          payment: {
            id: 'payment-unknown',
            reference: 'PAY-UNKNOWN',
            status: 'Unknown',
            billAmount: '120.00',
          },
        },
      ],
      missingAwaitingReconciliation: [],
    });

    expect(result.paymentResolutions).toEqual([
      {
        paymentId: 'payment-unknown',
        outcome: 'SETTLED',
        requiredTransitions: ['Completed'],
      },
    ]);
  });

  it('report: persists reconciliation items and keeps quarantine separate from payment resolutions', async () => {
    const repository = {
      saveItems: jest.fn(async () => undefined),
    };
    const reporter = new SettlementReporter(repository);

    const report = await reporter.report({
      settlementFileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
      claim: {
        fileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
        checksum: 'a'.repeat(64),
        path: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da.csv',
      },
      items: [
        {
          externalReference: 'PAY-FAILED',
          paymentId: 'payment-failed',
          classification: 'SETTLEMENT_DIFFERENCE',
          reviewRequired: true,
          paymentMutation: null,
        },
      ],
      quarantined: [
        {
          lineNumber: 3,
          context: 'broken,"unterminated',
          reason: 'Malformed CSV record',
        },
      ],
      paymentResolutions: [],
    });

    expect(repository.saveItems).toHaveBeenCalledWith(
      'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
      expect.any(Array),
    );
    expect(report).toMatchObject({
      settlementFileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
      claim: {
        fileId: 'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
        checksum: 'a'.repeat(64),
      },
      quarantined: [{ lineNumber: 3, reason: 'Malformed CSV record' }],
    });
    expect(report).not.toHaveProperty('rawPayload');
    expect(report).not.toHaveProperty('payload');
  });
});
