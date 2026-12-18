export interface ClaimCheck {
  readonly fileId: string;
  readonly checksum: string;
  readonly path: string;
}

export interface ParsedSettlementFile {
  readonly billerCode?: string;
  readonly lines: readonly SettlementLine[];
  readonly quarantined: readonly QuarantinedSettlementLine[];
}

export interface SettlementLine {
  readonly billerCode?: string;
  readonly lineNumber: number;
  readonly paymentReference: string;
  readonly billerTransactionId?: string;
  readonly customerReference?: string;
  readonly amount: string;
  readonly currency: string;
  readonly status: string;
  readonly reasonCode?: string;
  readonly processedAtUtc?: string;
  readonly rawLine: string;
}

export interface QuarantinedSettlementLine {
  readonly lineNumber: number;
  readonly context: string;
  readonly reason: string;
}

export interface ReconciliationPayment {
  readonly id: string;
  readonly reference: string;
  readonly status: string;
  readonly billAmount: string;
}

export interface MatchedSettlementLine {
  readonly line: SettlementLine;
  readonly payment: ReconciliationPayment | null;
}

export interface MissingReconciliationPayment extends ReconciliationPayment {
  readonly retryAttemptsExhausted: boolean;
}

export type ReconciliationMutationOutcome =
  | 'SETTLED'
  | 'REFUSED'
  | 'NOT_SETTLED';

export interface PaymentResolution {
  readonly paymentId: string;
  readonly outcome: ReconciliationMutationOutcome;
  readonly requiredTransitions: readonly string[];
}

export interface ReconciliationItem {
  readonly externalReference: string;
  readonly paymentId: string | null;
  readonly classification: string;
  readonly reviewRequired: boolean;
  readonly paymentMutation: PaymentResolution | null;
  readonly lineNumber?: number;
  readonly reason?: string;
}

export interface ClassifiedSettlement {
  readonly items: readonly ReconciliationItem[];
  readonly quarantined: readonly QuarantinedSettlementLine[];
  readonly paymentResolutions: readonly PaymentResolution[];
}
