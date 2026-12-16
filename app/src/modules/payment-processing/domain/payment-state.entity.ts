import { PaymentStateHistoryEntry } from './payment-state-history-entry';
import { PaymentStateMachine } from './payment-state-machine';
import { PaymentStatus } from './payment-status';
import { PaymentTransitionEvent } from './payment-transition-event';

export class Payment {
  private _status: PaymentStatus;
  private readonly _history: PaymentStateHistoryEntry[];

  private constructor(
    public readonly id: string,
    initialStatus: PaymentStatus,
    initialHistory: PaymentStateHistoryEntry[],
  ) {
    this._status = initialStatus;
    this._history = initialHistory;
  }

  static create(
    id: string,
    at: Date,
    reason: string | null = null,
    historyId = globalThis.crypto.randomUUID(),
  ): Payment {
    const initialEntry = PaymentStateHistoryEntry.create({
      id: historyId,
      paymentId: id,
      fromState: null,
      toState: PaymentStatus.Initiated,
      event: PaymentTransitionEvent.PAYMENT_CREATED,
      reason,
      changedAt: at,
    });

    return new Payment(id, PaymentStatus.Initiated, [initialEntry]);
  }

  get status(): PaymentStatus {
    return this._status;
  }

  get history(): readonly PaymentStateHistoryEntry[] {
    return Object.freeze([...this._history]);
  }

  transition(
    toState: PaymentStatus,
    event: PaymentTransitionEvent,
    at: Date,
    reason: string | null = null,
    historyId = globalThis.crypto.randomUUID(),
  ): PaymentStateHistoryEntry {
    PaymentStateMachine.assertTransition(this._status, toState, event);

    const entry = PaymentStateHistoryEntry.create({
      id: historyId,
      paymentId: this.id,
      fromState: this._status,
      toState,
      event,
      reason,
      changedAt: at,
    });

    this._status = toState;
    this._history.push(entry);
    return entry;
  }
}
