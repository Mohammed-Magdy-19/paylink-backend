import { Injectable } from '@nestjs/common';
import type {
  MatchedSettlementLine,
  MissingReconciliationPayment,
  ReconciliationPayment,
  SettlementLine,
} from './settlement-types';

export interface SettlementPaymentLookup {
  findByReference(
    reference: string,
  ): Promise<
    | ReconciliationPayment
    | { readonly payment: ReconciliationPayment }
    | null
  >;
  findAwaitingReconciliation?(): Promise<
    readonly ReconciliationPayment[]
  >;
  findSentToBillerByServiceIds?(
    serviceIds: readonly string[],
  ): Promise<readonly ReconciliationPayment[]>;
}

@Injectable()
export class SettlementMatcher {
  constructor(private readonly payments: SettlementPaymentLookup) {}

  async match(
    lines: readonly SettlementLine[],
    billerServiceIds: readonly string[] = [],
  ): Promise<{
    readonly matched: readonly MatchedSettlementLine[];
    readonly missingAwaitingReconciliation: readonly MissingReconciliationPayment[];
  }> {
    const results = await Promise.all(
      lines.map(async (line) => ({
        line,
        result: await this.payments.findByReference(line.paymentReference),
      })),
    );
    const matched = results.map(({ line, result }) => ({
      line,
      payment: result
        ? 'payment' in result
          ? result.payment
          : result
        : null,
    }));
    const reportedReferences = new Set(
      lines.map((line) => line.paymentReference),
    );
    const awaiting =
      this.payments.findAwaitingReconciliation === undefined
        ? []
        : await this.payments.findAwaitingReconciliation();
    const sentToBiller =
      this.payments.findSentToBillerByServiceIds === undefined
        ? []
        : await this.payments.findSentToBillerByServiceIds(
            billerServiceIds,
          );
    const missingAwaitingReconciliation = [
      ...awaiting
        .filter((payment) => payment.status === 'Unknown')
        .map((payment) => ({
          ...payment,
          retryAttemptsExhausted: true,
        })),
      ...sentToBiller
        .filter((payment) => payment.status === 'SentToBiller')
        .map((payment) => ({
          ...payment,
          retryAttemptsExhausted: false,
        })),
    ]
      .filter(
        (payment) =>
          !reportedReferences.has(payment.reference),
      );

    return { matched, missingAwaitingReconciliation };
  }
}
