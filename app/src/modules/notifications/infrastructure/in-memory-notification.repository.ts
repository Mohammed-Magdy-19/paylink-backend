import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  CreateNotificationInput,
  NotificationRepositoryPort,
} from '../application/ports/notification-repository.port';
import { DEFAULT_NOTIFICATION_TEMPLATES } from '../domain/notification-template-renderer';
import type {
  NotificationRecord,
  NotificationStatus,
  NotificationTemplateDefinition,
} from '../domain/notification-types';

@Injectable()
export class InMemoryNotificationRepository
  implements NotificationRepositoryPort
{
  private readonly templates = new Map<string, NotificationTemplateDefinition>(
    DEFAULT_NOTIFICATION_TEMPLATES.map((t) => [t.code, t]),
  );
  private readonly records = new Map<string, NotificationRecord>();

  async findTemplate(
    code: string,
  ): Promise<NotificationTemplateDefinition | null> {
    return this.templates.get(code) ?? null;
  }

  async create(input: CreateNotificationInput): Promise<NotificationRecord> {
    const record: NotificationRecord = {
      id: randomUUID(),
      paymentId: input.paymentId,
      templateCode: input.templateCode,
      channel: input.channel,
      recipient: input.recipient,
      body: input.body,
      status: 'PENDING',
      retryCount: 0,
      sentAt: null,
      createdAt: new Date(),
    };
    this.records.set(record.id, record);
    return { ...record };
  }

  async updateDeliveryStatus(
    id: string,
    status: NotificationStatus,
    retryCount: number,
    sentAt: Date | null,
  ): Promise<NotificationRecord> {
    const existing = this.records.get(id);
    if (!existing) {
      throw new Error(`Notification not found: ${id}`);
    }
    const updated: NotificationRecord = {
      ...existing,
      status,
      retryCount,
      sentAt,
    };
    this.records.set(id, updated);
    return { ...updated };
  }

  async findByPaymentId(paymentId: string): Promise<NotificationRecord[]> {
    return Array.from(this.records.values())
      .filter((r) => r.paymentId === paymentId)
      .map((r) => ({ ...r }));
  }

  async findUndelivered(): Promise<NotificationRecord[]> {
    return Array.from(this.records.values())
      .filter((r) => r.status === 'UNDELIVERED')
      .map((r) => ({ ...r }));
  }
}
