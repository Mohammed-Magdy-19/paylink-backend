import { PaymentStatus } from './payment-status';
import { PaymentTransitionEvent } from './payment-transition-event';

export interface CreateHistoryEntryInput {
  readonly id: string;
  readonly paymentId: string;
  readonly fromState: PaymentStatus | null;
  readonly toState: PaymentStatus;
  readonly event: PaymentTransitionEvent;
  readonly reason: string | null;
  readonly changedAt: Date;
}

export class PaymentStateHistoryEntry {
  readonly id: string;
  readonly paymentId: string;
  readonly fromState: PaymentStatus | null;
  readonly toState: PaymentStatus;
  readonly event: PaymentTransitionEvent;
  readonly reason: string | null;
  private readonly _changedAt: Date;

  private constructor(input: CreateHistoryEntryInput) {
    this.id = input.id;
    this.paymentId = input.paymentId;
    this.fromState = input.fromState;
    this.toState = input.toState;
    this.event = input.event;
    this.reason = input.reason;
    this._changedAt = new Date(input.changedAt.getTime());
    Object.freeze(this);
  }

  get changedAt(): Date {
    return new Date(this._changedAt.getTime());
  }

  static create(input: CreateHistoryEntryInput): PaymentStateHistoryEntry {
    return new PaymentStateHistoryEntry(input);
  }
}
