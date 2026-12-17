import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/db';
import type {
  CreateNotificationInput,
  NotificationRepositoryPort,
} from '../application/ports/notification-repository.port';
import type {
  NotificationChannel,
  NotificationRecord,
  NotificationStatus,
  NotificationTemplateDefinition,
} from '../domain/notification-types';

@Injectable()
export class PrismaNotificationRepository
  implements NotificationRepositoryPort
{
  constructor(private readonly prisma: PrismaService) {}

  async findTemplate(
    code: string,
  ): Promise<NotificationTemplateDefinition | null> {
    const row = await this.prisma.notificationTemplate.findUnique({
      where: { code },
    });
    if (!row) {
      return null;
    }
    return {
      code: row.code,
      channel: row.channel as NotificationChannel,
      bodyTemplate: row.bodyTemplate,
    };
  }

  async create(input: CreateNotificationInput): Promise<NotificationRecord> {
    const row = await this.prisma.notification.create({
      data: {
        paymentId: input.paymentId,
        templateCode: input.templateCode,
        channel: input.channel,
        recipient: input.recipient,
        status: 'PENDING',
        retryCount: 0,
      },
    });
    return {
      id: row.id,
      paymentId: row.paymentId,
      templateCode: row.templateCode,
      channel: row.channel as NotificationChannel,
      recipient: row.recipient,
      body: input.body,
      status: row.status as NotificationStatus,
      retryCount: row.retryCount,
      sentAt: row.sentAt,
      createdAt: row.createdAt,
    };
  }

  async updateDeliveryStatus(
    id: string,
    status: NotificationStatus,
    retryCount: number,
    sentAt: Date | null,
  ): Promise<NotificationRecord> {
    const row = await this.prisma.notification.update({
      where: { id },
      data: { status, retryCount, sentAt },
    });
    return {
      id: row.id,
      paymentId: row.paymentId,
      templateCode: row.templateCode,
      channel: row.channel as NotificationChannel,
      recipient: row.recipient,
      body: '',
      status: row.status as NotificationStatus,
      retryCount: row.retryCount,
      sentAt: row.sentAt,
      createdAt: row.createdAt,
    };
  }

  async findByPaymentId(paymentId: string): Promise<NotificationRecord[]> {
    const rows = await this.prisma.notification.findMany({
      where: { paymentId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      paymentId: row.paymentId,
      templateCode: row.templateCode,
      channel: row.channel as NotificationChannel,
      recipient: row.recipient,
      body: '',
      status: row.status as NotificationStatus,
      retryCount: row.retryCount,
      sentAt: row.sentAt,
      createdAt: row.createdAt,
    }));
  }

  async findUndelivered(): Promise<NotificationRecord[]> {
    const rows = await this.prisma.notification.findMany({
      where: { status: 'UNDELIVERED' },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      paymentId: row.paymentId,
      templateCode: row.templateCode,
      channel: row.channel as NotificationChannel,
      recipient: row.recipient,
      body: '',
      status: row.status as NotificationStatus,
      retryCount: row.retryCount,
      sentAt: row.sentAt,
      createdAt: row.createdAt,
    }));
  }
}
