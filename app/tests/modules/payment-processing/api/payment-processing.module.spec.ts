import { Test } from '@nestjs/testing';
import {
  IllegalTransitionError,
  PaymentProcessingModule,
  PaymentStateService,
  PaymentStatus,
  PaymentTransitionEvent,
} from '@modules/payment-processing';

describe('PaymentProcessingModule (Nest DI)', () => {
  it('resolves PaymentStateService and enforces state machine rules via DI', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PaymentProcessingModule],
    }).compile();

    const service = moduleRef.get(PaymentStateService);
    const t0 = new Date('2026-12-16T10:00:00.000Z');
    const t1 = new Date('2026-12-16T10:00:01.000Z');
    const t2 = new Date('2026-12-16T10:00:02.000Z');

    await service.createPayment({ paymentId: 'pay-di-1', at: t0 });
    await service.transition({
      paymentId: 'pay-di-1',
      toState: PaymentStatus.FundsHeld,
      event: PaymentTransitionEvent.FUNDS_HELD,
      at: t1,
    });

    await expect(
      service.transition({
        paymentId: 'pay-di-1',
        toState: PaymentStatus.Completed,
        event: PaymentTransitionEvent.BILLER_CONFIRMED,
        at: t2,
      }),
    ).rejects.toThrow(IllegalTransitionError);

    const history = await service.getHistory('pay-di-1');
    expect(history).toHaveLength(2);

    await moduleRef.close();
  });
});
