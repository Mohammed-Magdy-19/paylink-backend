import {
  IllegalTransitionError,
  PaymentNotFoundError,
  PaymentStateService,
  PaymentStatus,
  PaymentTransitionEvent,
} from '@modules/payment-processing';
import { InMemoryPaymentStateRepository } from '../../../../src/modules/payment-processing/infrastructure/in-memory-payment-state.repository';

describe('PaymentStateService (application)', () => {
  const t0 = new Date('2026-12-16T10:00:00.000Z');
  const t1 = new Date('2026-12-16T10:00:01.000Z');
  const t2 = new Date('2026-12-16T10:00:02.000Z');
  const t3 = new Date('2026-12-16T10:00:03.000Z');

  it('creates a payment in Initiated and appends history across valid transitions', async () => {
    const repository = new InMemoryPaymentStateRepository();
    const service = new PaymentStateService(repository);

    const created = await service.createPayment({
      paymentId: 'pay-app-1',
      at: t0,
    });
    expect(created.status).toBe(PaymentStatus.Initiated);

    await service.transition({
      paymentId: 'pay-app-1',
      toState: PaymentStatus.FundsHeld,
      event: PaymentTransitionEvent.FUNDS_HELD,
      at: t1,
    });
    await service.transition({
      paymentId: 'pay-app-1',
      toState: PaymentStatus.SentToBiller,
      event: PaymentTransitionEvent.SENT_TO_BILLER,
      at: t2,
    });
    const completed = await service.transition({
      paymentId: 'pay-app-1',
      toState: PaymentStatus.Completed,
      event: PaymentTransitionEvent.BILLER_CONFIRMED,
      at: t3,
    });

    expect(completed.status).toBe(PaymentStatus.Completed);

    const history = await service.getHistory('pay-app-1');
    expect(history).toHaveLength(4);
    expect(
      history.map((entry) => ({
        from: entry.fromState,
        to: entry.toState,
        event: entry.event,
      })),
    ).toEqual([
      {
        from: null,
        to: PaymentStatus.Initiated,
        event: PaymentTransitionEvent.PAYMENT_CREATED,
      },
      {
        from: PaymentStatus.Initiated,
        to: PaymentStatus.FundsHeld,
        event: PaymentTransitionEvent.FUNDS_HELD,
      },
      {
        from: PaymentStatus.FundsHeld,
        to: PaymentStatus.SentToBiller,
        event: PaymentTransitionEvent.SENT_TO_BILLER,
      },
      {
        from: PaymentStatus.SentToBiller,
        to: PaymentStatus.Completed,
        event: PaymentTransitionEvent.BILLER_CONFIRMED,
      },
    ]);
  });

  it('does not append history when an illegal transition is attempted', async () => {
    const repository = new InMemoryPaymentStateRepository();
    const service = new PaymentStateService(repository);

    await service.createPayment({ paymentId: 'pay-app-2', at: t0 });
    await service.transition({
      paymentId: 'pay-app-2',
      toState: PaymentStatus.Rejected,
      event: PaymentTransitionEvent.PAYMENT_REJECTED,
      at: t1,
      reason: 'Insufficient funds',
    });

    await expect(
      service.transition({
        paymentId: 'pay-app-2',
        toState: PaymentStatus.FundsHeld,
        event: PaymentTransitionEvent.FUNDS_HELD,
        at: t2,
      }),
    ).rejects.toThrow(IllegalTransitionError);

    const history = await service.getHistory('pay-app-2');
    expect(history).toHaveLength(2);
    expect(history[1].toState).toBe(PaymentStatus.Rejected);
    expect(history[1].reason).toBe('Insufficient funds');
  });

  it('enforces append-only repository contract (no update or delete methods)', async () => {
    const repository = new InMemoryPaymentStateRepository();
    const service = new PaymentStateService(repository);

    await service.createPayment({ paymentId: 'pay-app-3', at: t0 });
    const historyBefore = await service.getHistory('pay-app-3');

    expect(Object.isFrozen(historyBefore)).toBe(true);
    expect(Object.isFrozen(historyBefore[0])).toBe(true);
    expect('updateHistory' in repository).toBe(false);
    expect('deleteHistory' in repository).toBe(false);

    await expect(
      service.transition({
        paymentId: 'missing-payment',
        toState: PaymentStatus.FundsHeld,
        event: PaymentTransitionEvent.FUNDS_HELD,
        at: t1,
      }),
    ).rejects.toThrow(PaymentNotFoundError);
  });
});
