import { Injectable } from '@nestjs/common';
import type {
  ParsedSettlementFile,
  QuarantinedSettlementLine,
  SettlementLine,
} from './settlement-types';

const ALLOWED_STATUSES: Readonly<Record<string, readonly string[]>> = {
  AQUACO: ['SETTLED', 'REFUSED'],
  ELECTROCO: ['CONFIRMED', 'REFUSED'],
  NETCO: ['PAID', 'REJECTED'],
  TOPUPNET: ['success', 'failed'],
};

@Injectable()
export class SettlementValidator {
  validate(parsed: ParsedSettlementFile): ParsedSettlementFile {
    const lines: SettlementLine[] = [];
    const quarantined: QuarantinedSettlementLine[] = [...parsed.quarantined];

    for (const line of parsed.lines) {
      const reason = validateLine(line);
      if (reason) {
        quarantined.push({
          lineNumber: line.lineNumber,
          context: line.rawLine,
          reason,
        });
      } else {
        lines.push(line);
      }
    }

    return { billerCode: parsed.billerCode, lines, quarantined };
  }
}

function validateLine(line: SettlementLine): string | null {
  if (!line.paymentReference) {
    return 'Payment reference is required';
  }
  if (!line.billerTransactionId) {
    return 'Biller transaction ID is required';
  }
  if (!line.customerReference) {
    return 'Biller customer reference is required';
  }
  if (!/^(?:0|[1-9]\d*)\.\d{2}$/.test(line.amount) || line.amount === '0.00') {
    return 'Amount must be a positive EGP decimal with exactly two fractional digits';
  }
  if (line.currency !== 'EGP') {
    return 'Currency must be EGP';
  }
  if (!ALLOWED_STATUSES[line.billerCode ?? '']?.includes(line.status)) {
    return `Unsupported ${line.billerCode ?? 'unknown'} settlement status: ${line.status}`;
  }
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(
      line.processedAtUtc ?? '',
    ) ||
    Number.isNaN(Date.parse(line.processedAtUtc ?? ''))
  ) {
    return 'Settlement timestamp must be a valid UTC ISO-8601 timestamp';
  }
  return null;
}
