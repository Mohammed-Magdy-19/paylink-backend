import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  WALLET_REPOSITORY,
  WalletService,
} from '../../accounts-wallet';
import {
  BILLER_CATALOG_REPOSITORY,
  BillerCatalogRepository,
} from '../../biller-catalog';
import {
  NotificationsService,
  type NotificationRecord,
} from '../../notifications';
import {
  AuditService,
  type AuditActorRole,
  type AuditLogRecord,
} from '../../../shared/db';
import { PaymentStatus } from '../domain/payment-status';
import type { PaymentStateHistoryEntry } from '../domain/payment-state-history-entry';
import type { WalletLookupPort } from './pay-bill.service';
import { PaymentNotFoundError } from './payment-state.service';
import {
  PAYMENT_CALLBACK_REPOSITORY,
  type BillerCallbackRecord,
  type PaymentCallbackRepository,
} from './ports/payment-callback.repository.port';
import {
  PAYMENT_PROCESSING_REPOSITORY,
  type PaymentProcessingRepository,
  type PaymentRecord,
} from './ports/payment-processing.repository.port';
import {
  REFUND_REQUEST_REPOSITORY,
  type RefundRequestRecord,
  type RefundRequestRepository,
} from './ports/refund-request.repository.port';

export class RefundRequestNotFoundError extends Error {
  constructor(refundRequestId: string) {
    super(`Refund request not found: ${refundRequestId}`);
    this.name = 'RefundRequestNotFoundError';
  }
}

export interface SupportSearchActor {
  readonly accountId: string;
  readonly role: AuditActorRole;
}

export interface SupportPaymentLedgerItem {
  readonly id: string;
  readonly walletId: string;
  readonly ledgerAccount: string;
  readonly direction: string;
  readonly amount: string;
  readonly reason: string;
  readonly createdAt: string;
}

export interface SupportPaymentHistoryResult {
  readonly payment: PaymentRecord;
  readonly history: readonly PaymentStateHistoryEntry[];
  readonly ledgerEntries: readonly SupportPaymentLedgerItem[];
  readonly auditRecords: readonly AuditLogRecord[];
  readonly notifications: readonly NotificationRecord[];
  readonly callbacks: readonly BillerCallbackRecord[];
  readonly retryAttempts: readonly unknown[];
}

@Injectable()
export class SupportPaymentsService {
  constructor(
    @Inject(PAYMENT_PROCESSING_REPOSITORY)
    private readonly paymentRepo: PaymentProcessingRepository,
    @Inject(REFUND_REQUEST_REPOSITORY)
    private readonly refundRepo: RefundRequestRepository,
    private readonly walletService: WalletService,
    @Inject(WALLET_REPOSITORY)
    private readonly walletLookup: WalletLookupPort,
    @Inject(BILLER_CATALOG_REPOSITORY)
    private readonly billerCatalog: BillerCatalogRepository,
    private readonly auditService: AuditService,
    @Optional()
    private readonly notificationsService?: NotificationsService,
    @Optional()
    @Inject(PAYMENT_CALLBACK_REPOSITORY)
    private readonly callbackRepository?: PaymentCallbackRepository,
  ) {}

  async searchByReference(
    reference: string,
  ): Promise<SupportPaymentHistoryResult> {
    const found = await this.paymentRepo.findByReference(reference);
    if (!found) {
      throw new PaymentNotFoundError(reference);
    }

    const [walletHistory, auditRecords, notifications, callbacks] =
      await Promise.all([
        this.walletService
          .getHistory(found.payment.customerAccountId)
          .catch(() => []),
        this.auditService.findByRelatedReference(found.payment.id),
        this.notificationsService
          ? this.notificationsService.listByPayment(found.payment.id)
          : Promise.resolve([]),
        this.callbackRepository
          ? this.callbackRepository.listByPaymentId(found.payment.id)
          : Promise.resolve([]),
      ]);

    const ledgerEntries: SupportPaymentLedgerItem[] = walletHistory
      .filter((entry) => entry.paymentId === found.payment.id)
      .map((entry) => ({
        id: entry.id,
        walletId: entry.walletId,
        ledgerAccount: entry.ledgerAccount,
        direction: entry.direction,
        amount: entry.amount.toString(),
        reason: entry.reason,
        createdAt: entry.createdAt,
      }));

    return {
      payment: found.payment,
      history: found.history,
      ledgerEntries,
      auditRecords,
      notifications,
      callbacks,
      retryAttempts: [],
    };
  }

  async requestRefund(
    actor: SupportSearchActor,
    paymentReference: string,
    reason: string,
    now: Date = new Date(),
  ): Promise<RefundRequestRecord> {
    return this.paymentRepo.transaction(async (tx) => {
      const found = await this.paymentRepo.findByReference(paymentReference, tx);
      if (!found) {
        throw new PaymentNotFoundError(paymentReference);
      }

      if (found.payment.customerAccountId !== actor.accountId) {
        throw new ForbiddenException(
          'Customers may only request refunds for their own payments',
        );
      }

      if (found.payment.status !== PaymentStatus.Completed) {
        throw new UnprocessableEntityException(
          `Refunds are only allowed for Completed payments (current status: ${found.payment.status})`,
        );
      }

      const existing = await this.refundRepo.findByPaymentId(
        found.payment.id,
        tx,
      );
      if (existing) {
        throw new ConflictException(
          `A refund request already exists for payment ${paymentReference}`,
        );
      }

      const created = await this.refundRepo.create(
        {
          id: globalThis.crypto.randomUUID(),
          paymentId: found.payment.id,
          requestedBy: actor.accountId,
          reason,
          createdAt: now,
        },
        tx,
      );

      await this.auditService.append(
        {
          actorId: actor.accountId,
          actorRole: actor.role,
          action: 'REFUND_REQUESTED',
          entityType: 'refund_request',
          entityId: created.id,
          correlationId: found.payment.id,
          reason,
          relatedReference: found.payment.id,
          afterValue: 'PENDING',
        },
        tx,
      );

      return created;
    });
  }

  async approveRefund(
    actor: SupportSearchActor,
    refundRequestId: string,
    reason: string,
  ): Promise<RefundRequestRecord> {
    return this.paymentRepo.transaction(async (tx) => {
      const existing = await this.refundRepo.findById(refundRequestId, tx);
      if (!existing) {
        throw new RefundRequestNotFoundError(refundRequestId);
      }

      if (existing.status !== 'PENDING') {
        throw new ConflictException(
          `Refund request ${refundRequestId} is already ${existing.status}`,
        );
      }

      const foundPayment = await this.paymentRepo.findById(existing.paymentId, tx);
      if (!foundPayment) {
        throw new PaymentNotFoundError(existing.paymentId);
      }

      if (foundPayment.payment.status !== PaymentStatus.Completed) {
        throw new UnprocessableEntityException(
          `Cannot approve refund for payment in status ${foundPayment.payment.status}`,
        );
      }

      const updated = await this.refundRepo.transitionStatus(
        {
          id: existing.id,
          expectedStatus: 'PENDING',
          newStatus: 'APPROVED',
          reviewedBy: actor.accountId,
          reason,
        },
        tx,
      );
      if (!updated) {
        throw new ConflictException(
          `Refund request ${refundRequestId} has already been reviewed`,
        );
      }

      const billerId = await this.findBillerIdByServiceId(
        foundPayment.payment.billerServiceId,
      );
      const customerWallet = await this.walletLookup.findWalletByAccount(
        foundPayment.payment.customerAccountId,
        tx,
      );
      const billerPayableWallet = await this.walletLookup.findSystemWallet(
        billerId,
        tx,
      );
      const systemWallet = await this.walletLookup.findSystemWallet(null, tx);

      await this.walletService.refundCompleted(
        {
          customerWalletId: customerWallet.id,
          billerPayableWalletId: billerPayableWallet.id,
          systemWalletId: systemWallet.id,
          billAmount: foundPayment.payment.billAmount,
          feeAmount: foundPayment.payment.feeAmount,
          actorId: actor.accountId,
          actorRole: actor.role,
          paymentId: foundPayment.payment.id,
          reason: `Refund approved (${updated.id}): ${reason}`,
        },
        tx,
      );

      await this.auditService.append(
        {
          actorId: actor.accountId,
          actorRole: actor.role,
          action: 'REFUND_APPROVED',
          entityType: 'refund_request',
          entityId: updated.id,
          correlationId: foundPayment.payment.id,
          reason,
          relatedReference: foundPayment.payment.id,
          beforeValue: 'PENDING',
          afterValue: 'APPROVED',
        },
        tx,
      );

      return updated;
    });
  }

  async rejectRefund(
    actor: SupportSearchActor,
    refundRequestId: string,
    reason: string,
  ): Promise<RefundRequestRecord> {
    return this.paymentRepo.transaction(async (tx) => {
      const existing = await this.refundRepo.findById(refundRequestId, tx);
      if (!existing) {
        throw new RefundRequestNotFoundError(refundRequestId);
      }

      if (existing.status !== 'PENDING') {
        throw new ConflictException(
          `Refund request ${refundRequestId} is already ${existing.status}`,
        );
      }

      const updated = await this.refundRepo.transitionStatus(
        {
          id: existing.id,
          expectedStatus: 'PENDING',
          newStatus: 'REJECTED',
          reviewedBy: actor.accountId,
          reason,
        },
        tx,
      );
      if (!updated) {
        throw new ConflictException(
          `Refund request ${refundRequestId} has already been reviewed`,
        );
      }

      await this.auditService.append(
        {
          actorId: actor.accountId,
          actorRole: actor.role,
          action: 'REFUND_REJECTED',
          entityType: 'refund_request',
          entityId: updated.id,
          correlationId: existing.paymentId,
          reason,
          relatedReference: existing.paymentId,
          beforeValue: 'PENDING',
          afterValue: 'REJECTED',
        },
        tx,
      );

      return updated;
    });
  }

  private async findBillerIdByServiceId(
    billerServiceId: string,
  ): Promise<string | null> {
    const billers = await this.billerCatalog.findAllEnabled();
    const owner = billers.find((biller) =>
      biller.services.some((service) => service.id === billerServiceId),
    );
    return owner?.id ?? null;
  }
}
