import { Injectable, Logger } from '@nestjs/common';
import type {
  NotificationSenderPort,
  SendNotificationMessage,
} from '../application/ports/notification-sender.port';

@Injectable()
export class SimulatedNotificationSender implements NotificationSenderPort {
  private readonly logger = new Logger(SimulatedNotificationSender.name);

  async send(message: SendNotificationMessage): Promise<void> {
    this.logger.log(
      `[${message.channel}] -> ${message.recipient} (${message.paymentReference}): ${message.body}`,
    );
  }
}
