// Canonical biller model (Anti-Corruption Layer). The rest of PayLink speaks
// only these types; no biller DTO, status string or raw biller code crosses the
// Biller Integration boundary (ADR-001 section 5, plan section 4.4).

import { Money } from '../../../shared/money/money';
import { BillerRefusalReason } from './biller-error-code';

// A biller code is chosen by configuration, so it is an open string and not a
// closed union: adding a biller must not change this file (US-29, NFR-4).
export type BillerCode = string;

// Customer input fields keyed by the biller catalog field key, for example
// meterNumber or phoneNumber. The catalog validates them before an adapter
// sees them (plan section 8.5); an adapter maps them to its own protocol.
export type BillerFields = Readonly<Record<string, string>>;

export interface BillerInquiryRequest {
  readonly billerCode: BillerCode;
  readonly fields: BillerFields;
}

export interface BillerInquiryResult {
  readonly billerCode: BillerCode;
  // The biller's own reference for the bill; opaque to PayLink.
  readonly billReference: string;
  // Null when the biller does not return a name.
  readonly customerName: string | null;
  readonly amountDue: Money;
}

// A payment is resubmitted only with the same paymentReference and
// idempotencyKey (AGENTS.md rule 9, Q38).
export interface BillerPayRequest {
  readonly billerCode: BillerCode;
  readonly paymentReference: string;
  readonly idempotencyKey: string;
  readonly fields: BillerFields;
  readonly amount: Money;
}

// pay never throws for a biller result: the outcome is explicit, so a caller
// cannot catch an error and retry the submission (Q36).
export type BillerPayOutcome =
  // The biller completed the payment.
  | { readonly status: 'CONFIRMED'; readonly billerTransactionId: string }
  // The biller accepted the payment and will confirm later (asynchronous).
  | { readonly status: 'ACCEPTED'; readonly billerTransactionId: string }
  // The biller refused the payment. The payment may be failed and refunded.
  | { readonly status: 'REFUSED'; readonly reason: BillerRefusalReason }
  // The biller certainly did not accept the submission (Q37). Safe to refuse.
  | { readonly status: 'UNAVAILABLE' }
  // The submission may have reached the biller. Never refund automatically.
  | { readonly status: 'UNKNOWN' };

export type BillerPayStatus = BillerPayOutcome['status'];

export interface BillerStatusRequest {
  readonly billerCode: BillerCode;
  readonly paymentReference: string;
}

export type BillerStatusResult =
  | { readonly status: 'CONFIRMED'; readonly billerTransactionId: string }
  | { readonly status: 'REFUSED'; readonly reason: BillerRefusalReason }
  // The biller has the payment but has not decided yet.
  | { readonly status: 'PENDING' }
  // The biller has no record of this paymentReference.
  | { readonly status: 'NOT_FOUND' };
