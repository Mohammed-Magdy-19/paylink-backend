import { ErrorCode, customerMessageFor } from '../../../../src/shared';
import {
  ALL_PAYMENT_STATUSES,
  FINAL_PAYMENT_STATUSES,
  IllegalTransitionError,
  Payment,
  PaymentStateMachine,
  PaymentStatus,
  PaymentTransitionEvent,
} from '@modules/payment-processing';

describe('PaymentStateMachine & Payment entity (domain)', () => {
  const t0 = new Date('2026-12-16T10:00:00.000Z');
  const t1 = new Date('2026-12-16T10:00:01.000Z');
  const t2 = new Date('2026-12-16T10:00:02.000Z');
  const t3 = new Date('2026-12-16T10:00:12.000Z');
  const t4 = new Date('2026-12-16T10:01:12.000Z');
  const t5 = new Date('2026-12-16T10:01:13.000Z');

  it('defines exactly 8 payment states and 3 final states', () => {
    expect(ALL_PAYMENT_STATUSES).toHaveLength(8);
    expect(Object.values(PaymentStatus)).toEqual([
      'Initiated',
      'FundsHeld',
      'SentToBiller',
      'Completed',
      'Failed',
      'Unknown',
      'Refunded',
      'Rejected',
    ]);
    expect(Array.from(FINAL_PAYMENT_STATUSES).sort()).toEqual([
      'Completed',
      'Refunded',
      'Rejected',
    ]);
  });

  it('starts a new payment in Initiated with an initial history entry', () => {
    const payment = Payment.create('pay-1', t0);

    expect(payment.status).toBe(PaymentStatus.Initiated);
    expect(payment.history).toHaveLength(1);
    expect(payment.history[0].fromState).toBeNull();
    expect(payment.history[0].toState).toBe(PaymentStatus.Initiated);
    expect(payment.history[0].event).toBe(PaymentTransitionEvent.PAYMENT_CREATED);
    expect(payment.history[0].changedAt).toEqual(t0);
  });

  it.each([
    [
      PaymentStatus.Initiated,
      PaymentStatus.FundsHeld,
      PaymentTransitionEvent.FUNDS_HELD,
    ],
    [
      PaymentStatus.Initiated,
      PaymentStatus.Rejected,
      PaymentTransitionEvent.PAYMENT_REJECTED,
    ],
    [
      PaymentStatus.FundsHeld,
      PaymentStatus.SentToBiller,
      PaymentTransitionEvent.SENT_TO_BILLER,
    ],
    [
      PaymentStatus.SentToBiller,
      PaymentStatus.Completed,
      PaymentTransitionEvent.BILLER_CONFIRMED,
    ],
    [
      PaymentStatus.SentToBiller,
      PaymentStatus.Failed,
      PaymentTransitionEvent.BILLER_REFUSED,
    ],
    [
      PaymentStatus.SentToBiller,
      PaymentStatus.Unknown,
      PaymentTransitionEvent.BILLER_TIMED_OUT,
    ],
    [
      PaymentStatus.Unknown,
      PaymentStatus.Completed,
      PaymentTransitionEvent.BILLER_CONFIRMED,
    ],
    [
      PaymentStatus.Unknown,
      PaymentStatus.Failed,
      PaymentTransitionEvent.BILLER_REFUSED,
    ],
    [
      PaymentStatus.Unknown,
      PaymentStatus.Failed,
      PaymentTransitionEvent.RECONCILIATION_NOT_FOUND,
    ],
    [
      PaymentStatus.Failed,
      PaymentStatus.Refunded,
      PaymentTransitionEvent.HOLD_RELEASED,
    ],
  ])(
    'allows legal transition %s -> %s via %s',
    (from, to, event) => {
      expect(PaymentStateMachine.canTransition(from, to)).toBe(true);
      expect(() =>
        PaymentStateMachine.assertTransition(from, to, event),
      ).not.toThrow();
    },
  );

  it('rejects every transition not in the 9-transition specification (exhaustive 8x8 matrix)', () => {
    const allowedPairs = new Set<string>([
      'Initiated->FundsHeld',
      'Initiated->Rejected',
      'FundsHeld->SentToBiller',
      'SentToBiller->Completed',
      'SentToBiller->Failed',
      'SentToBiller->Unknown',
      'Unknown->Completed',
      'Unknown->Failed',
      'Failed->Refunded',
    ]);

    let allowedCount = 0;
    let rejectedCount = 0;

    for (const from of ALL_PAYMENT_STATUSES) {
      for (const to of ALL_PAYMENT_STATUSES) {
        const key = `${from}->${to}`;
        if (allowedPairs.has(key)) {
          expect(PaymentStateMachine.canTransition(from, to)).toBe(true);
          allowedCount += 1;
        } else {
          expect(PaymentStateMachine.canTransition(from, to)).toBe(false);
          expect(() => PaymentStateMachine.assertTransition(from, to)).toThrow(
            IllegalTransitionError,
          );
          rejectedCount += 1;
        }
      }
    }

    expect(allowedCount).toBe(9);
    expect(rejectedCount).toBe(55);
  });

  it('test_illegal_transitions_refused: refuses Unknown -> Refunded and transitions out of final states', () => {
    try {
      PaymentStateMachine.assertTransition(
        PaymentStatus.Unknown,
        PaymentStatus.Refunded,
        PaymentTransitionEvent.HOLD_RELEASED,
      );
      throw new Error('Expected IllegalTransitionError');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(IllegalTransitionError);
      if (error instanceof IllegalTransitionError) {
        expect(error.code).toBe(ErrorCode.ILLEGAL_TRANSITION);
        expect(customerMessageFor(error.code)).toBe(
          'This payment cannot be updated in its current state.',
        );
      }
    }

    for (const finalState of FINAL_PAYMENT_STATUSES) {
      for (const target of ALL_PAYMENT_STATUSES) {
        expect(() =>
          PaymentStateMachine.assertTransition(finalState, target),
        ).toThrow(IllegalTransitionError);
      }
    }
  });

  it('rejects a mismatched event for an otherwise valid state pair', () => {
    expect(() =>
      PaymentStateMachine.assertTransition(
        PaymentStatus.Initiated,
        PaymentStatus.FundsHeld,
        PaymentTransitionEvent.HOLD_RELEASED,
      ),
    ).toThrow(IllegalTransitionError);
  });

  it('records append-only immutable history and leaves state/history unchanged on illegal transitions', () => {
    const payment = Payment.create('pay-2', t0);
    payment.transition(
      PaymentStatus.FundsHeld,
      PaymentTransitionEvent.FUNDS_HELD,
      t1,
    );
    payment.transition(
      PaymentStatus.SentToBiller,
      PaymentTransitionEvent.SENT_TO_BILLER,
      t2,
    );
    payment.transition(
      PaymentStatus.Unknown,
      PaymentTransitionEvent.BILLER_TIMED_OUT,
      t3,
      '10s timeout',
    );

    expect(() =>
      payment.transition(
        PaymentStatus.Refunded,
        PaymentTransitionEvent.HOLD_RELEASED,
        t4,
      ),
    ).toThrow(IllegalTransitionError);

    expect(payment.status).toBe(PaymentStatus.Unknown);
    expect(payment.history).toHaveLength(4);

    payment.transition(
      PaymentStatus.Failed,
      PaymentTransitionEvent.RECONCILIATION_NOT_FOUND,
      t4,
      'Missing in settlement file',
    );
    payment.transition(
      PaymentStatus.Refunded,
      PaymentTransitionEvent.HOLD_RELEASED,
      t5,
      'Hold released',
    );

    expect(payment.status).toBe(PaymentStatus.Refunded);
    expect(payment.history).toHaveLength(6);
    expect(payment.history.map((entry) => entry.toState)).toEqual([
      PaymentStatus.Initiated,
      PaymentStatus.FundsHeld,
      PaymentStatus.SentToBiller,
      PaymentStatus.Unknown,
      PaymentStatus.Failed,
      PaymentStatus.Refunded,
    ]);

    // History list and entries are frozen / defensive copies.
    const snapshot = payment.history;
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot[0])).toBe(true);

    const leakedDate = snapshot[0].changedAt;
    leakedDate.setUTCFullYear(1999);
    expect(payment.history[0].changedAt).toEqual(t0);
  });
});
