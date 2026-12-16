export enum PaymentStatus {
  Initiated = 'Initiated',
  FundsHeld = 'FundsHeld',
  SentToBiller = 'SentToBiller',
  Completed = 'Completed',
  Failed = 'Failed',
  Unknown = 'Unknown',
  Refunded = 'Refunded',
  Rejected = 'Rejected',
}

export const ALL_PAYMENT_STATUSES: readonly PaymentStatus[] = Object.freeze([
  PaymentStatus.Initiated,
  PaymentStatus.FundsHeld,
  PaymentStatus.SentToBiller,
  PaymentStatus.Completed,
  PaymentStatus.Failed,
  PaymentStatus.Unknown,
  PaymentStatus.Refunded,
  PaymentStatus.Rejected,
]);

export const FINAL_PAYMENT_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  PaymentStatus.Completed,
  PaymentStatus.Rejected,
  PaymentStatus.Refunded,
]);
