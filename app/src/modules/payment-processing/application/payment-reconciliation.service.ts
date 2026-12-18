import { Inject, Injectable } from '@nestjs/common';
import { Money } from '../../../shared';
import type { TransactionContext } from '../../../shared/db';
import {
  WALLET_REPOSITORY,
  WalletService,
  type WalletRepository,
} from '../../accounts-wallet';
import {
  BILLER_CATALOG_REPOSITORY,
  type Biller,
  type BillerCatalogRepository,
} from '../../biller-catalog';
import { FeeCalculatorService } from '../../fees-commissions';
import { PaymentStateHistoryEntry } from '../domain/payment-state-history-entry';
import { PaymentStateMachine } from '../domain/payment-state-machine';
import { PaymentStatus } from '../domain/payment-status';
import { PaymentTransitionEvent } from '../domain/payment-transition-event';
import {
  PAYMENT_PROCESSING_REPOSITORY,
  type PaymentProcessingRepository,
  type PaymentRecord,
} from './ports/payment-processing.repository.port';
import {
  RETRY_ATTEMPT_REPOSITORY,
  type RetryAttemptRepository,
} from './ports/retry-attempt.repository.port';

export type ReconciliationOutcome = 'SETTLED' | 'REFUSED' | 'NOT_SETTLED';

export interface PaymentReconciliationInput {
  readonly paymentId: string;
  readonly outcome: ReconciliationOutcome;
  readonly actorId?: string;
  readonly reason?: string;
}

export class PaymentReconciliationNotReadyError extends Error {
  constructor(paymentId: string) {
    super(
      `Payment ${paymentId} is not ready to be resolved as absent from settlement`,
    );
    this.name = 'PaymentReconciliationNotReadyError';
  }
}

export class PaymentServiceNotFoundForReconciliationError extends Error {
  constructor(serviceId: string) {
    super(`No enabled biller found for payment service ${serviceId}`);
    this.name = 'PaymentServiceNotFoundForReconciliationError';
  }
}

const RECONCILIATION_ACTOR_ID = 'A7_RECONCILIATION';

@Injectable()
export class PaymentReconciliationService {
  constructor(
    @Inject(PAYMENT_PROCESSING_REPOSITORY)
    private readonly payments: PaymentProcessingRepository,
    @Inject(WALLET_REPOSITORY)
    private readonly walletLookup: WalletRepository,
    @Inject(BILLER_CATALOG_REPOSITORY)
    private readonly billerCatalog: BillerCatalogRepository,
    @Inject(RETRY_ATTEMPT_REPOSITORY)
    private readonly retryAttempts: RetryAttemptRepository,
    private readonly walletService: WalletService,
    private readonly feeCalculator: FeeCalculatorService,
  ) {}

  async resolve(input: PaymentReconciliationInput): Promise<void> {
    const now = new Date();
    const actorId = input.actorId ?? RECONCILIATION_ACTOR_ID;
    const reason = input.reason ?? defaultReason(input.outcome);

    await this.payments.transaction(async (tx) => {
      await this.payments.lockPayment(input.paymentId, tx);
      const current = await this.payments.findById(input.paymentId, tx);
      if (!current) {
        throw new Error(`Payment not found: ${input.paymentId}`);
      }

      const { payment } = current;
      if (isAlreadyResolved(payment.status, input.outcome)) {
        return;
      }

      if (
        input.outcome === 'NOT_SETTLED' &&
        (payment.status !== PaymentStatus.Unknown ||
          !current.history.some(
            (entry) =>
              entry.event ===
              PaymentTransitionEvent.AWAITING_RECONCILIATION,
          ))
      ) {
        throw new PaymentReconciliationNotReadyError(payment.id);
      }

      if (
        input.outcome === 'SETTLED' &&
        payment.status !== PaymentStatus.Unknown &&
        payment.status !== PaymentStatus.SentToBiller
      ) {
        return;
      }

      if (
        input.outcome === 'REFUSED' &&
        payment.status !== PaymentStatus.Unknown &&
        payment.status !== PaymentStatus.SentToBiller
      ) {
        return;
      }

      if (input.outcome === 'SETTLED') {
        await this.completePayment(payment, actorId, reason, now, tx);
      } else {
        await this.refundPayment(
          payment,
          input.outcome,
          actorId,
          reason,
          now,
          tx,
        );
      }

      await this.retryAttempts.cancelPendingForPayment(
        payment.id,
        now,
        'CANCELLED_BY_RECONCILIATION',
        tx,
      );
    });
  }

  private async completePayment(
    payment: PaymentRecord,
    actorId: string,
    reason: string,
    now: Date,
    tx: TransactionContext,
  ): Promise<void> {
    const biller = await this.findBiller(payment.billerServiceId);
    await this.recordTransition(
      payment.id,
      payment.status,
      PaymentStatus.Completed,
      PaymentTransitionEvent.BILLER_CONFIRMED,
      reason,
      now,
      tx,
    );

    const customerWallet = await this.walletLookup.findWalletByAccount(
      payment.customerAccountId,
      tx,
    );
    const billerPayableWallet = await this.walletLookup.findSystemWallet(
      biller.id,
      tx,
    );
    const systemWallet = await this.walletLookup.findSystemWallet(null, tx);
    const fee = Money.fromString(payment.feeAmount);
    const commission = payment.agentAccountId
      ? await this.feeCalculator.calculateAgentCommission(fee)
      : Money.zero();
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
        actorId,
        actorRole: 'system',
        paymentId: payment.id,
      },
      tx,
    );
  }

  private async refundPayment(
    payment: PaymentRecord,
    outcome: Exclude<ReconciliationOutcome, 'SETTLED'>,
    actorId: string,
    reason: string,
    now: Date,
    tx: TransactionContext,
  ): Promise<void> {
    const failureEvent =
      outcome === 'NOT_SETTLED'
        ? PaymentTransitionEvent.RECONCILIATION_NOT_FOUND
        : PaymentTransitionEvent.BILLER_REFUSED;

    await this.recordTransition(
      payment.id,
      payment.status,
      PaymentStatus.Failed,
      failureEvent,
      reason,
      now,
      tx,
    );
    await this.recordTransition(
      payment.id,
      PaymentStatus.Failed,
      PaymentStatus.Refunded,
      PaymentTransitionEvent.HOLD_RELEASED,
      reason,
      now,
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
        actorId,
        actorRole: 'system',
        paymentId: payment.id,
      },
      tx,
    );
  }

  private async findBiller(serviceId: string): Promise<Biller> {
    const billers = await this.billerCatalog.findAllEnabled();
    const biller = billers.find((candidate) =>
      candidate.services.some((service) => service.id === serviceId),
    );
    if (!biller) {
      throw new PaymentServiceNotFoundForReconciliationError(serviceId);
    }
    return biller;
  }

  private async recordTransition(
    paymentId: string,
    fromState: PaymentStatus,
    toState: PaymentStatus,
    event: PaymentTransitionEvent,
    reason: string,
    now: Date,
    tx: TransactionContext,
  ): Promise<void> {
    PaymentStateMachine.assertTransition(fromState, toState, event);
    await this.payments.appendTransition(
      paymentId,
      toState,
      PaymentStateHistoryEntry.create({
        id: globalThis.crypto.randomUUID(),
        paymentId,
        fromState,
        toState,
        event,
        reason,
        changedAt: now,
      }),
      tx,
    );
  }
}

function isAlreadyResolved(
  status: PaymentStatus,
  outcome: ReconciliationOutcome,
): boolean {
  return (
    (status === PaymentStatus.Completed && outcome === 'SETTLED') ||
    (status === PaymentStatus.Refunded &&
      (outcome === 'REFUSED' || outcome === 'NOT_SETTLED'))
  );
}

function defaultReason(outcome: ReconciliationOutcome): string {
  switch (outcome) {
    case 'SETTLED':
      return 'Confirmed in settlement file';
    case 'REFUSED':
      return 'Refused in settlement file';
    case 'NOT_SETTLED':
      return 'Absent from settlement after retry exhaustion';
  }
}
