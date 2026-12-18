import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { createHash } from 'node:crypto';
import { ErrorCode, Money } from '../../../shared';
import type { TransactionContext } from '../../../shared/db';
import {
  OUTBOX_REPOSITORY,
  type OutboxRepositoryPort,
} from '../../../shared/events';
import {
  ACCOUNTS_REPOSITORY,
  type AccountsRepository,
  WALLET_REPOSITORY,
  WalletService,
} from '../../accounts-wallet';
import {
  BILLER_CATALOG_REPOSITORY,
  type BillerCatalogRepository,
} from '../../biller-catalog';
import { FeeCalculatorService } from '../../fees-commissions';
import { PaymentStateHistoryEntry } from '../domain/payment-state-history-entry';
import { PaymentStateMachine } from '../domain/payment-state-machine';
import { FINAL_PAYMENT_STATUSES, PaymentStatus } from '../domain/payment-status';
import { PaymentTransitionEvent } from '../domain/payment-transition-event';
import { refusalReasonText } from '../domain/refusal-reason-text';
import { PaymentNotFoundError } from './payment-state.service';
import {
  PAYMENT_CALLBACK_REPOSITORY,
  type PaymentCallbackRepository,
} from './ports/payment-callback.repository.port';
import {
  PAYMENT_PROCESSING_REPOSITORY,
  type PaymentProcessingRepository,
  type PaymentRecord,
} from './ports/payment-processing.repository.port';
import type { WalletLookupPort } from './pay-bill.service';

export const TOPUPNET_CALLBACK_CONSUMER_GROUP = 'topupnet-callbacks';

const CALLBACK_ACTOR_ID = 'TOPUPNET_CALLBACK';

export interface TopUpNetCallbackCommand {
  readonly callbackId: string;
  readonly paymentReference: string;
  readonly billerTxId: string;
  readonly amount: string;
  readonly currency: string;
  readonly status: 'success' | 'failed';
  readonly reasonCode?: string | null;
  readonly completedAtUtc: string;
}

export type TopUpNetCallbackOutcome =
  | 'PROCESSED'
  | 'DUPLICATE'
  | 'IGNORED_FINAL';

export interface TopUpNetCallbackResult {
  readonly outcome: TopUpNetCallbackOutcome;
  readonly paymentId: string;
  readonly paymentReference: string;
  readonly paymentStatus: PaymentStatus;
}

// US-14 (Hard Case 6): async callback correlated by payment reference. The
// processed_events claim, the state transition, the ledger postings and the
// callback log all commit in one transaction; a duplicate changes nothing.
@Injectable()
export class TopUpNetCallbackService {
  private readonly logger = new Logger(TopUpNetCallbackService.name);

  constructor(
    @Inject(PAYMENT_PROCESSING_REPOSITORY)
    private readonly repository: PaymentProcessingRepository,
    @Inject(PAYMENT_CALLBACK_REPOSITORY)
    private readonly callbackRepository: PaymentCallbackRepository,
    @Inject(BILLER_CATALOG_REPOSITORY)
    private readonly billerCatalog: BillerCatalogRepository,
    private readonly feeCalculator: FeeCalculatorService,
    private readonly walletService: WalletService,
    @Inject(WALLET_REPOSITORY)
    private readonly walletLookup: WalletLookupPort,
    @Optional()
    private readonly eventEmitter?: EventEmitter2,
    @Optional()
    @Inject(OUTBOX_REPOSITORY)
    private readonly outbox?: OutboxRepositoryPort,
    @Optional()
    @Inject(ACCOUNTS_REPOSITORY)
    private readonly accountsRepository?: AccountsRepository,
  ) {}

  async handleCallback(
    callback: TopUpNetCallbackCommand,
    now: Date = new Date(),
  ): Promise<TopUpNetCallbackResult> {
    const payloadHash = hashCallbackPayload(callback);

    const txOutcome = await this.repository.transaction(async (tx) => {
      const found = await this.repository.findByReference(
        callback.paymentReference,
        tx,
      );
      if (!found) {
        throw new PaymentNotFoundError(callback.paymentReference);
      }

      const { payment } = found;
      const callbackRecord = {
        id: globalThis.crypto.randomUUID(),
        paymentId: payment.id,
        billerReference: callback.billerTxId ?? callback.callbackId,
        externalStatus: callback.status,
        payloadHash,
        receivedAt: now,
      };

      // A final payment never transitions again; log the callback and stop.
      if (FINAL_PAYMENT_STATUSES.has(payment.status)) {
        await this.callbackRepository.recordCallback(
          { ...callbackRecord, processed: false },
          tx,
        );
        return {
          outcome: 'IGNORED_FINAL' as const,
          payment,
          history: found.history,
        };
      }

      const claimed = await this.callbackRepository.claimProcessedEvent(
        {
          eventId: callback.callbackId,
          consumerGroup: TOPUPNET_CALLBACK_CONSUMER_GROUP,
          aggregateId: payment.id,
          version: 1,
          processedAt: now,
        },
        tx,
      );
      if (!claimed) {
        await this.callbackRepository.recordCallback(
          { ...callbackRecord, processed: false },
          tx,
        );
        return {
          outcome: 'DUPLICATE' as const,
          payment,
          history: found.history,
        };
      }

      if (callback.status === 'success') {
        await this.applySuccess(payment, callback, now, tx);
      } else {
        await this.applyFailure(payment, callback, now, tx);
      }

      await this.callbackRepository.recordCallback(
        { ...callbackRecord, processed: true },
        tx,
      );
      const updated = (await this.repository.findById(payment.id, tx))!;
      return {
        outcome: 'PROCESSED' as const,
        payment: updated.payment,
        history: updated.history,
      };
    });

    if (txOutcome.outcome === 'PROCESSED') {
      await this.emitPostCommitEvent(txOutcome.payment, txOutcome.history);
    }

    return {
      outcome: txOutcome.outcome,
      paymentId: txOutcome.payment.id,
      paymentReference: txOutcome.payment.reference,
      paymentStatus: txOutcome.payment.status,
    };
  }

  private async applySuccess(
    payment: PaymentRecord,
    callback: TopUpNetCallbackCommand,
    at: Date,
    tx: TransactionContext,
  ): Promise<void> {
    const fromState = payment.status;
    await this.recordTransition(
      payment.id,
      fromState,
      PaymentStatus.Completed,
      PaymentTransitionEvent.BILLER_CONFIRMED,
      callback.billerTxId,
      at,
      tx,
    );

    const commission = payment.agentAccountId
      ? await this.feeCalculator.calculateAgentCommission(
          Money.fromString(payment.feeAmount),
        )
      : Money.zero();
    const billerId = await this.findBillerIdByServiceId(
      payment.billerServiceId,
    );
    const customerWallet = await this.walletLookup.findWalletByAccount(
      payment.customerAccountId,
      tx,
    );
    const billerPayableWallet = await this.walletLookup.findSystemWallet(
      billerId,
      tx,
    );
    const systemWallet = await this.walletLookup.findSystemWallet(null, tx);
    const agentWallet =
      payment.agentAccountId && !commission.isZero()
        ? await this.walletLookup.findAgentWallet(payment.agentAccountId, tx)
        : undefined;

    await this.walletService.charge(
      {
        customerWalletId: customerWallet.id,
        billerPayableWalletId: billerPayableWallet.id,
        systemWalletId: systemWallet.id,
        agentWalletId: agentWallet?.id,
        totalAmount: payment.totalAmount,
        billAmount: payment.billAmount,
        feeAmount: payment.feeAmount,
        commissionAmount: commission.isZero()
          ? undefined
          : commission.toString(),
        actorId: CALLBACK_ACTOR_ID,
        actorRole: 'system',
        paymentId: payment.id,
      },
      tx,
    );
  }

  private async applyFailure(
    payment: PaymentRecord,
    callback: TopUpNetCallbackCommand,
    at: Date,
    tx: TransactionContext,
  ): Promise<void> {
    const reason =
      callback.reasonCode && callback.reasonCode.trim().length > 0
        ? callback.reasonCode
        : ErrorCode.BILLER_REFUSED;
    const fromState = payment.status;
    await this.recordTransition(
      payment.id,
      fromState,
      PaymentStatus.Failed,
      PaymentTransitionEvent.BILLER_REFUSED,
      reason,
      at,
      tx,
    );
    await this.recordTransition(
      payment.id,
      PaymentStatus.Failed,
      PaymentStatus.Refunded,
      PaymentTransitionEvent.HOLD_RELEASED,
      reason,
      at,
      tx,
    );

    const customerWallet = await this.walletLookup.findWalletByAccount(
      payment.customerAccountId,
      tx,
    );
    await this.walletService.release(
      {
        customerWalletId: customerWallet.id,
        amount: payment.totalAmount,
        actorId: CALLBACK_ACTOR_ID,
        actorRole: 'system',
        paymentId: payment.id,
      },
      tx,
    );
  }

  private async recordTransition(
    paymentId: string,
    fromState: PaymentStatus,
    toState: PaymentStatus,
    event: PaymentTransitionEvent,
    reason: string | null,
    at: Date,
    tx: TransactionContext,
  ): Promise<void> {
    PaymentStateMachine.assertTransition(fromState, toState, event);
    const entry = PaymentStateHistoryEntry.create({
      id: globalThis.crypto.randomUUID(),
      paymentId,
      fromState,
      toState,
      event,
      reason,
      changedAt: at,
    });
    await this.repository.appendTransition(paymentId, toState, entry, tx);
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

  private async emitPostCommitEvent(
    payment: PaymentRecord,
    history: readonly PaymentStateHistoryEntry[],
  ): Promise<void> {
    if (!this.eventEmitter) {
      return;
    }

    const version = history.length || 1;
    const eventsToPublish: Array<{
      eventType: string;
      payload: Record<string, unknown>;
    }> = [];

    if (payment.status === PaymentStatus.Completed) {
      eventsToPublish.push({
        eventType: 'payment.completed',
        payload: {
          paymentId: payment.id,
          paymentReference: payment.reference,
          amountEgp: payment.totalAmount,
          recipientPhone: await this.findCustomerPhone(payment.customerAccountId),
        },
      });
    } else if (payment.status === PaymentStatus.Refunded) {
      const rawReason =
        history[history.length - 1]?.reason ?? ErrorCode.BILLER_REFUSED;
      const refusalPayload = {
        paymentId: payment.id,
        paymentReference: payment.reference,
        amountEgp: payment.totalAmount,
        reason: refusalReasonText(rawReason),
        recipientPhone: await this.findCustomerPhone(payment.customerAccountId),
      };
      eventsToPublish.push(
        { eventType: 'payment.failed', payload: refusalPayload },
        { eventType: 'payment.refunded', payload: refusalPayload },
      );
    }

    for (const event of eventsToPublish) {
      if (this.outbox) {
        void this.outbox
          .enqueue({
            aggregateType: 'Payment',
            aggregateId: payment.id,
            eventType: event.eventType,
            version,
            payload: event.payload,
          })
          .catch(() => undefined);
      }
      this.eventEmitter.emit(event.eventType, event.payload);
    }
  }

  private async findCustomerPhone(accountId: string): Promise<string | undefined> {
    const accounts = this.accountsRepository;
    if (!accounts) {
      return undefined;
    }
    try {
      const stored = await accounts.transaction((tx) =>
        accounts.findById(accountId, tx),
      );
      return stored?.account.phoneNumber;
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.warn(`No phone number for account ${accountId}: ${detail}`);
      return undefined;
    }
  }
}

function hashCallbackPayload(callback: TopUpNetCallbackCommand): string {
  const canonical = JSON.stringify({
    callbackId: callback.callbackId,
    paymentReference: callback.paymentReference,
    billerTxId: callback.billerTxId,
    amount: callback.amount,
    currency: callback.currency,
    status: callback.status,
    reasonCode: callback.reasonCode ?? null,
    completedAtUtc: callback.completedAtUtc,
  });
  return createHash('sha256').update(canonical).digest('hex');
}
