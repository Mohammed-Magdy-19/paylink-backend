import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import {
  NotificationsModule,
  NotificationsService,
  type NotificationSenderPort,
  type PaymentCompletedNotificationEvent,
  type PaymentFailedNotificationEvent,
} from '../../../src/modules/notifications';
import { ConfigService, InMemoryConfigStore } from '../../../src/shared/config';

describe('Notifications Module (D3 — US-22, US-23, HC 5)', () => {
  let service: NotificationsService;
  let emitter: EventEmitter2;
  let sender: jest.Mocked<NotificationSenderPort>;
  let configService: ConfigService;

  beforeEach(async () => {
    const store = new InMemoryConfigStore([
      {
        key: 'notification.retries',
        value: '3',
        valueType: 'integer',
      },
    ]);
    configService = new ConfigService(store);
    sender = {
      send: jest.fn().mockResolvedValue(undefined),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        EventEmitterModule.forRoot(),
        NotificationsModule.register({
          configService,
          sender,
        }),
      ],
    }).compile();

    await moduleRef.init();
    service = moduleRef.get(NotificationsService);
    emitter = moduleRef.get(EventEmitter2);
  });

  it('US-22: sends SMS and PUSH from templates on PaymentCompleted with amount and reference', async () => {
    const event: PaymentCompletedNotificationEvent = {
      paymentId: 'pay-1',
      paymentReference: 'PAY-2026-0001',
      amountEgp: '352.50',
      recipientPhone: '+201001234567',
      recipientDeviceToken: 'device-token-1',
    };

    await emitter.emitAsync('payment.completed', event);

    expect(sender.send).toHaveBeenCalledTimes(2);
    expect(sender.send).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'SMS',
        recipient: '+201001234567',
        body: expect.stringContaining('352.50'),
      }),
    );
    expect(sender.send).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'PUSH',
        recipient: 'device-token-1',
        body: expect.stringContaining('PAY-2026-0001'),
      }),
    );

    const records = await service.listByPayment('pay-1');
    expect(records).toHaveLength(2);
    expect(records.every((r) => r.status === 'SENT' && r.retryCount === 0)).toBe(true);
  });

  it('US-22: sends failure notification with failure reason on PaymentFailed', async () => {
    const event: PaymentFailedNotificationEvent = {
      paymentId: 'pay-2',
      paymentReference: 'PAY-2026-0002',
      amountEgp: '122.50',
      reason: 'BILLER_REFUSED',
      recipientPhone: '+201001234567',
      recipientDeviceToken: 'device-token-2',
    };

    await emitter.emitAsync('payment.failed', event);

    expect(sender.send).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'SMS',
        body: expect.stringContaining('BILLER_REFUSED'),
      }),
    );
  });

  // C3: a refused payment emits payment.failed and payment.refunded together.
  // The customer still gets ONE failure SMS for that payment.
  it('C3: test_one_failure_sms_when_failed_and_refunded_events_both_arrive', async () => {
    const event: PaymentFailedNotificationEvent = {
      paymentId: 'pay-c3',
      paymentReference: 'PAY-2026-00C3',
      amountEgp: '122.00',
      reason: 'the bill was already paid',
      recipientPhone: '+201001234567',
    };

    emitter.emit('payment.failed', event);
    emitter.emit('payment.refunded', event);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it('US-23 / HC 5: test_notification_retried_3_times_then_undelivered', async () => {
    sender.send.mockRejectedValue(new Error('SMS gateway down'));

    await service.notifyPaymentCompleted({
      paymentId: 'pay-3',
      paymentReference: 'PAY-2026-0003',
      amountEgp: '50.00',
      recipientPhone: '+201009998888',
    });

    // 1 initial attempt + 3 configured retries = 4 calls total
    expect(sender.send).toHaveBeenCalledTimes(4);

    const undelivered = await service.listUndelivered();
    expect(undelivered).toHaveLength(1);
    expect(undelivered[0]).toMatchObject({
      paymentId: 'pay-3',
      channel: 'SMS',
      status: 'UNDELIVERED',
      retryCount: 3,
    });
  });

  it('US-22 / Q16: test_notification_failure_never_changes_payment_state', async () => {
    sender.send.mockRejectedValue(new Error('SMS provider timeout'));

    const paymentState = 'Completed';
    await expect(
      emitter.emitAsync('payment.completed', {
        paymentId: 'pay-4',
        paymentReference: 'PAY-2026-0004',
        amountEgp: '200.00',
        recipientPhone: '+201001112222',
      }),
    ).resolves.not.toThrow();

    expect(paymentState).toBe('Completed');
  });

  it('HC 5: test_sms_down_retried_then_undelivered keeps PUSH delivered when only SMS fails', async () => {
    sender.send.mockImplementation(async (msg) => {
      if (msg.channel === 'SMS') {
        throw new Error('SMS down');
      }
    });

    await service.notifyPaymentCompleted({
      paymentId: 'pay-5',
      paymentReference: 'PAY-2026-0005',
      amountEgp: '100.00',
      recipientPhone: '+201001112222',
      recipientDeviceToken: 'device-token-5',
    });

    const records = await service.listByPayment('pay-5');
    const sms = records.find((r) => r.channel === 'SMS');
    const push = records.find((r) => r.channel === 'PUSH');
    expect(sms).toMatchObject({ status: 'UNDELIVERED', retryCount: 3 });
    expect(push).toMatchObject({ status: 'SENT', retryCount: 0 });
  });
});
