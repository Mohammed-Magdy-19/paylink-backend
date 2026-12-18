import { Injectable } from '@nestjs/common';
import type {
  ParsedSettlementFile,
  QuarantinedSettlementLine,
  SettlementLine,
} from './settlement-types';

interface BillerCsvSchema {
  readonly headers: readonly string[];
  readonly fields: {
    readonly paymentReference: number;
    readonly billerTransactionId: number;
    readonly customerReference: number;
    readonly amount: number;
    readonly currency: number;
    readonly status: number;
    readonly reasonCode?: number;
    readonly processedAtUtc: number;
  };
}

const BILLER_SCHEMAS: Readonly<Record<string, BillerCsvSchema>> = {
  AQUACO: {
    headers: [
      'PayLinkTxRef',
      'AquaTxId',
      'SubscriberNo',
      'PaidAmount',
      'CurrencyCode',
      'Result',
      'SettledAtUtc',
    ],
    fields: {
      paymentReference: 0,
      billerTransactionId: 1,
      customerReference: 2,
      amount: 3,
      currency: 4,
      status: 5,
      processedAtUtc: 6,
    },
  },
  ELECTROCO: {
    headers: [
      'paymentReference',
      'billerTxId',
      'meterNumber',
      'amount',
      'currency',
      'status',
      'settledAtUtc',
    ],
    fields: {
      paymentReference: 0,
      billerTransactionId: 1,
      customerReference: 2,
      amount: 3,
      currency: 4,
      status: 5,
      processedAtUtc: 6,
    },
  },
  NETCO: {
    headers: [
      'paymentReference',
      'billerTxId',
      'customerAccountNumber',
      'amount',
      'currency',
      'status',
      'reasonCode',
      'processedAtUtc',
    ],
    fields: {
      paymentReference: 0,
      billerTransactionId: 1,
      customerReference: 2,
      amount: 3,
      currency: 4,
      status: 5,
      reasonCode: 6,
      processedAtUtc: 7,
    },
  },
  TOPUPNET: {
    headers: [
      'paymentReference',
      'billerTxId',
      'phoneNumber',
      'amount',
      'currency',
      'status',
      'settledAtUtc',
    ],
    fields: {
      paymentReference: 0,
      billerTransactionId: 1,
      customerReference: 2,
      amount: 3,
      currency: 4,
      status: 5,
      processedAtUtc: 6,
    },
  },
};

export class UnsupportedSettlementBillerError extends Error {
  constructor(billerCode: string) {
    super(`No settlement file schema is registered for biller ${billerCode}`);
    this.name = 'UnsupportedSettlementBillerError';
  }
}

export class InvalidSettlementHeaderError extends Error {
  constructor(billerCode: string) {
    super(`Settlement file header does not match the ${billerCode} contract`);
    this.name = 'InvalidSettlementHeaderError';
  }
}

@Injectable()
export class SettlementParser {
  parse(input: {
    readonly billerCode: string;
    readonly payload: string;
  }): ParsedSettlementFile {
    const schema = BILLER_SCHEMAS[input.billerCode];
    if (!schema) {
      throw new UnsupportedSettlementBillerError(input.billerCode);
    }

    const physicalLines = input.payload.split(/\r?\n/);
    const header = physicalLines[0]?.replace(/^\uFEFF/, '');
    if (!header || !sameColumns(parseCsvRecord(header), schema.headers)) {
      throw new InvalidSettlementHeaderError(input.billerCode);
    }

    const lines: SettlementLine[] = [];
    const quarantined: QuarantinedSettlementLine[] = [];
    for (let index = 1; index < physicalLines.length; index += 1) {
      const rawLine = physicalLines[index];
      if (!rawLine.trim()) {
        continue;
      }

      const lineNumber = index + 1;
      let columns: string[];
      try {
        columns = parseCsvRecord(rawLine);
      } catch (error: unknown) {
        quarantined.push({
          lineNumber,
          context: rawLine,
          reason: error instanceof Error ? error.message : String(error),
        });
        continue;
      }

      if (columns.length !== schema.headers.length) {
        quarantined.push({
          lineNumber,
          context: rawLine,
          reason: `Expected ${schema.headers.length} columns, received ${columns.length}`,
        });
        continue;
      }

      lines.push({
        billerCode: input.billerCode,
        lineNumber,
        paymentReference: valueAt(columns, schema.fields.paymentReference),
        billerTransactionId: valueAt(
          columns,
          schema.fields.billerTransactionId,
        ),
        customerReference: valueAt(columns, schema.fields.customerReference),
        amount: valueAt(columns, schema.fields.amount),
        currency: valueAt(columns, schema.fields.currency),
        status: valueAt(columns, schema.fields.status),
        reasonCode:
          schema.fields.reasonCode === undefined
            ? ''
            : valueAt(columns, schema.fields.reasonCode),
        processedAtUtc: valueAt(columns, schema.fields.processedAtUtc),
        rawLine,
      });
    }

    return { billerCode: input.billerCode, lines, quarantined };
  }
}

function parseCsvRecord(line: string): string[] {
  const fields: string[] = [];
  let value = '';
  let quoted = false;
  let closedQuote = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quoted) {
      if (character !== '"') {
        value += character;
      } else if (line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = false;
        closedQuote = true;
      }
      continue;
    }

    if (character === ',' && !quoted) {
      fields.push(value.trim());
      value = '';
      closedQuote = false;
      continue;
    }
    if (character === '"' && value.length === 0 && !closedQuote) {
      quoted = true;
      continue;
    }
    if (character === '"' || (closedQuote && character.trim() !== '')) {
      throw new Error('Malformed CSV quoting');
    }
    value += character;
  }

  if (quoted) {
    throw new Error('Malformed CSV record: unterminated quoted field');
  }
  fields.push(value.trim());
  return fields;
}

function sameColumns(actual: readonly string[], expected: readonly string[]): boolean {
  return (
    actual.length === expected.length &&
    actual.every((column, index) => column === expected[index])
  );
}

function valueAt(columns: readonly string[], index: number): string {
  return columns[index] ?? '';
}
