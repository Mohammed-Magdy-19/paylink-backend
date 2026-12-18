import { Injectable } from '@nestjs/common';
import type {
  ClassifiedSettlement,
  MatchedSettlementLine,
  MissingReconciliationPayment,
  PaymentResolution,
  ReconciliationItem,
} from './settlement-types';

@Injectable()
export class SettlementClassifier {
  classify(input: {
    readonly matched: readonly MatchedSettlementLine[];
    readonly missingAwaitingReconciliation: readonly MissingReconciliationPayment[];
    readonly quarantined?: ClassifiedSettlement['quarantined'];
  }): ClassifiedSettlement {
    const items: ReconciliationItem[] = [];
    const paymentResolutions: PaymentResolution[] = [];

    for (const { line, payment } of input.matched) {
      if (!payment) {
        items.push({
          externalReference: line.paymentReference,
          paymentId: null,
          classification: 'UNMATCHED_SETTLEMENT',
          reviewRequired: true,
          paymentMutation: null,
          lineNumber: line.lineNumber,
          reason: 'Settlement reference does not exist in PayLink',
        });
        continue;
      }

      if (payment.status === 'Failed' || payment.billAmount !== line.amount) {
        items.push({
          externalReference: line.paymentReference,
          paymentId: payment.id,
          classification: 'SETTLEMENT_DIFFERENCE',
          reviewRequired: true,
          paymentMutation: null,
          lineNumber: line.lineNumber,
          reason:
            payment.status === 'Failed'
              ? 'PayLink payment is Failed but appears in biller settlement'
              : 'Biller settlement amount differs from PayLink bill amount',
        });
        continue;
      }

      const outcome = settlementOutcome(line.billerCode, line.status);
      if (!outcome) {
        items.push({
          externalReference: line.paymentReference,
          paymentId: payment.id,
          classification: 'SETTLEMENT_DIFFERENCE',
          reviewRequired: true,
          paymentMutation: null,
          lineNumber: line.lineNumber,
          reason: 'Settlement status cannot resolve this payment state',
        });
        continue;
      }

      if (
        payment.status !== 'Unknown' &&
        payment.status !== 'SentToBiller' &&
        !(
          (payment.status === 'Completed' && outcome === 'SETTLED') ||
          (payment.status === 'Refunded' && outcome === 'REFUSED')
        )
      ) {
        items.push({
          externalReference: line.paymentReference,
          paymentId: payment.id,
          classification: 'SETTLEMENT_DIFFERENCE',
          reviewRequired: true,
          paymentMutation: null,
          lineNumber: line.lineNumber,
          reason: 'Settlement status conflicts with the PayLink payment state',
        });
        continue;
      }

      const resolution =
        payment.status === 'Unknown' || payment.status === 'SentToBiller'
          ? makeResolution(payment.id, outcome)
          : null;
      if (resolution) {
        paymentResolutions.push(resolution);
      }
      items.push({
        externalReference: line.paymentReference,
        paymentId: payment.id,
        classification:
          outcome === 'SETTLED' ? 'SETTLED' : 'BILLER_REFUSED',
        reviewRequired: false,
        paymentMutation: resolution,
        lineNumber: line.lineNumber,
      });
    }

    for (const payment of input.missingAwaitingReconciliation) {
      if (payment.status === 'Unknown' && payment.retryAttemptsExhausted) {
        const resolution = makeResolution(payment.id, 'NOT_SETTLED');
        paymentResolutions.push(resolution);
        items.push({
          externalReference: payment.reference,
          paymentId: payment.id,
          classification: 'NOT_SETTLED',
          reviewRequired: false,
          paymentMutation: resolution,
          reason: 'Payment is absent after all configured status inquiries',
        });
      } else {
        items.push({
          externalReference: payment.reference,
          paymentId: payment.id,
          classification:
            payment.status === 'SentToBiller'
              ? 'SETTLEMENT_DIFFERENCE'
              : 'AWAITING_RECONCILIATION',
          reviewRequired: true,
          paymentMutation: null,
          reason:
            payment.status === 'SentToBiller'
              ? 'Payment sent to biller is absent from its settlement file'
              : 'Payment has not exhausted its configured status inquiries',
        });
      }
    }

    return {
      items,
      quarantined: input.quarantined ?? [],
      paymentResolutions,
    };
  }
}

function makeResolution(
  paymentId: string,
  outcome: PaymentResolution['outcome'],
): PaymentResolution {
  const requiredTransitions =
    outcome === 'SETTLED'
      ? ['Completed']
      : outcome === 'NOT_SETTLED'
        ? ['Failed', 'Refunded']
        : ['Failed', 'Refunded'];
  return { paymentId, outcome, requiredTransitions };
}

function settlementOutcome(
  billerCode: string | undefined,
  status: string,
): PaymentResolution['outcome'] | null {
  if (
    (billerCode === undefined &&
      ['SETTLED', 'CONFIRMED', 'PAID', 'success'].includes(status)) ||
    (billerCode === 'AQUACO' && status === 'SETTLED') ||
    (billerCode === 'ELECTROCO' && status === 'CONFIRMED') ||
    (billerCode === 'NETCO' && status === 'PAID') ||
    (billerCode === 'TOPUPNET' && status === 'success')
  ) {
    return 'SETTLED';
  }
  if (
    (billerCode === undefined &&
      ['REFUSED', 'REJECTED', 'failed'].includes(status)) ||
    (billerCode === 'AQUACO' && status === 'REFUSED') ||
    (billerCode === 'ELECTROCO' && status === 'REFUSED') ||
    (billerCode === 'NETCO' && status === 'REJECTED') ||
    (billerCode === 'TOPUPNET' && status === 'failed')
  ) {
    return 'REFUSED';
  }
  return null;
}
