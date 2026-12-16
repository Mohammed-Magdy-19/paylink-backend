import { DomainError, ErrorCode } from '../../../shared';
import { FINAL_PAYMENT_STATUSES, PaymentStatus } from './payment-status';
import { PaymentTransitionEvent } from './payment-transition-event';

export class IllegalTransitionError extends DomainError {
  constructor(message: string) {
    super(ErrorCode.ILLEGAL_TRANSITION, message);
    this.name = 'IllegalTransitionError';
  }
}

interface AllowedTarget {
  readonly to: PaymentStatus;
  readonly events: readonly PaymentTransitionEvent[];
}

const ALLOWED_TRANSITIONS: Readonly<
  Record<PaymentStatus, readonly AllowedTarget[]>
> = {
  [PaymentStatus.Initiated]: [
    {
      to: PaymentStatus.FundsHeld,
      events: [PaymentTransitionEvent.FUNDS_HELD],
    },
    {
      to: PaymentStatus.Rejected,
      events: [PaymentTransitionEvent.PAYMENT_REJECTED],
    },
  ],
  [PaymentStatus.FundsHeld]: [
    {
      to: PaymentStatus.SentToBiller,
      events: [PaymentTransitionEvent.SENT_TO_BILLER],
    },
  ],
  [PaymentStatus.SentToBiller]: [
    {
      to: PaymentStatus.Completed,
      events: [PaymentTransitionEvent.BILLER_CONFIRMED],
    },
    {
      to: PaymentStatus.Failed,
      events: [PaymentTransitionEvent.BILLER_REFUSED],
    },
    {
      to: PaymentStatus.Unknown,
      events: [PaymentTransitionEvent.BILLER_TIMED_OUT],
    },
  ],
  [PaymentStatus.Unknown]: [
    {
      to: PaymentStatus.Completed,
      events: [PaymentTransitionEvent.BILLER_CONFIRMED],
    },
    {
      to: PaymentStatus.Failed,
      events: [
        PaymentTransitionEvent.BILLER_REFUSED,
        PaymentTransitionEvent.RECONCILIATION_NOT_FOUND,
      ],
    },
  ],
  [PaymentStatus.Failed]: [
    {
      to: PaymentStatus.Refunded,
      events: [PaymentTransitionEvent.HOLD_RELEASED],
    },
  ],
  [PaymentStatus.Completed]: [],
  [PaymentStatus.Rejected]: [],
  [PaymentStatus.Refunded]: [],
};

export class PaymentStateMachine {
  static canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
    const targets = ALLOWED_TRANSITIONS[from];
    return targets.some((target) => target.to === to);
  }

  static assertTransition(
    from: PaymentStatus,
    to: PaymentStatus,
    event?: PaymentTransitionEvent,
  ): void {
    if (FINAL_PAYMENT_STATUSES.has(from)) {
      throw new IllegalTransitionError(
        `Illegal payment transition from final state ${from} to ${to}`,
      );
    }

    if (from === PaymentStatus.Unknown && to === PaymentStatus.Refunded) {
      throw new IllegalTransitionError(
        'Illegal payment transition from Unknown to Refunded: Unknown payments cannot be refunded automatically',
      );
    }

    const match = ALLOWED_TRANSITIONS[from].find((target) => target.to === to);
    if (!match) {
      throw new IllegalTransitionError(
        `Illegal payment transition from ${from} to ${to}`,
      );
    }

    if (event !== undefined && !match.events.includes(event)) {
      throw new IllegalTransitionError(
        `Illegal event ${event} for payment transition from ${from} to ${to}`,
      );
    }
  }
}
