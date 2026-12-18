import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ConfigService, ErrorCode, Money } from '../../../shared';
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
  Biller,
  BILLER_CATALOG_REPOSITORY,
  type BillerCatalogRepository,
} from '../../biller-catalog';
import {
  BILLER_ADAPTER_FACTORY,
  type BillerAdapterFactory,
  BillerError,
  type BillerStatusResult,
} from '../../biller-integration';
import { FeeCalculatorService } from '../../fees-commissions';
import { PaymentStateHistoryEntry } from '../domain/payment-state-history-entry';
import { PaymentStateMachine } from '../domain/payment-state-machine';
import { PaymentStatus } from '../domain/payment-status';
import { PaymentTransitionEvent } from '../domain/payment-transition-event';
import { refusalReasonText } from '../domain/refusal-reason-text';
import type { WalletLookupPort } from './pay-bill.service';
import {
  PAYMENT_PROCESSING_REPOSITORY,
  type PaymentProcessingRepository,
  type PaymentRecord,
  type PaymentWithHistory,
} from './ports/payment-processing.repository.port';
import {
  RETRY_ATTEMPT_REPOSITORY,
  type RetryAttemptRecord,
  type RetryAttemptRepository,
} from './ports/retry-attempt.repository.port';

export const RETRY_SCHEDULER_LOCK_KEY = 'c4:retry-scheduler';
const RETRY_ACTOR_ID = 'RETRY_SCHEDULER';

export interface RetryAttemptExecutionResult {
  readonly paymentId: string;
  readonly paymentReference: string;
  readonly attemptNumber: number;
  readonly outcome: string;
  readonly awaitingReconciliation: boolean;
}

export interface RetrySchedulerRunResult {
  readonly acquired: boolean;
  readonly processed: number;
  readonly results: readonly RetryAttemptExecutionResult[];
}

// US-13 (Hard Case 2): Scheduler-Agent-Supervisor with PostgreSQL advisory lock
// leader election. Unknown payments are re-queried at configured intervals
// (1, 5, 15 min) and never refunded automatically on timeout or ambiguity.
@Injectable()
export class RetrySchedulerService {
  private readonly logger = new Logger(RetrySchedulerService.name);

  constructor(
    @Inject(PAYMENT_PROCESSING_REPOSITORY)
    private readonly paymentRepository: PaymentProcessingRepository,
    @Inject(RETRY_ATTEMPT_REPOSITORY)
    private readonly retryRepository: RetryAttemptRepository,
    @Inject(BILLER_CATALOG_REPOSITORY)
    private readonly billerCatalog: BillerCatalogRepository,
    private readonly feeCalculator: FeeCalculatorService,
    private readonly walletService: WalletService,
    @Inject(WALLET_REPOSITORY)
    private readonly walletLookup: WalletLookupPort,
    @Inject(BILLER_ADAPTER_FACTORY)
    private readonly adapterFactory: BillerAdapterFactory,
    private readonly configService: ConfigService,
    @Optional()
    private readonly eventEmitter?: EventEmitter2,
    @Optional()
    @Inject(OUTBOX_REPOSITORY)
    private readonly outbox?: OutboxRepositoryPort,
    @Optional()
    @Inject(ACCOUNTS_REPOSITORY)
    private readonly accountsRepository?: AccountsRepository,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async handleScheduledTick(): Promise<void> {
    await this.runDue(new Date());
  }

  async runDue(now: Date = new Date()): Promise<RetrySchedulerRunResult> {
    void this.configService;
    const lockResult = await this.retryRepository.runWithAdvisoryLock(
      RETRY_SCHEDULER_LOCK_KEY,
      async () => {
        const dueAttempts = await this.retryRepository.findDueAttempts(now);
        const results: RetryAttemptExecutionResult[] = [];

        for (const attempt of dueAttempts) {
          const result = await this.executeAttempt(attempt, now);
          if (result) {
            results.push(result);
          }
        }

        return results;
      },
    );

    if (!lockResult.ran) {
      return { acquired: false, processed: 0, results: [] };
    }

    const results = lockResult.value ?? [];
    return {
      acquired: true,
      processed: results.length,
      results,
    };
  }

  async listAwaitingReconciliation(): Promise<readonly PaymentRecord[]> {
    return this.paymentRepository.findAwaitingReconciliation();
  }

  private async executeAttempt(
    attempt: RetryAttemptRecord,
    now: Date,
  ): Promise<RetryAttemptExecutionResult | null> {
    const found = await this.paymentRepository.findById(attempt.paymentId);
    if (!found || found.payment.status !== PaymentStatus.Unknown) {
      return null;
    }

    const biller = await this.findBillerForService(found.payment.billerServiceId);
    if (!biller) {
      this.logger.warn(
        `No biller found for service ${found.payment.billerServiceId} on payment ${found.payment.reference}`,
      );
      return null;
    }

    // Agent: query biller status strictly outside any database transaction.
    let statusResult: BillerStatusResult | null = null;
    let errorOutcome: string | null = null;
    try {
      const adapter = this.adapterFactory.resolve(biller.code);
      statusResult = await adapter.queryStatus({
        billerCode: biller.code,
        paymentReference: found.payment.reference,
      });
    } catch (error: unknown) {
      errorOutcome =
        error instanceof BillerError ? error.code : ErrorCode.BILLER_UNAVAILABLE;
    }

    const txResult = await this.paymentRepository.transaction(async (tx) => {
      const current = await this.paymentRepository.findById(
        attempt.paymentId,
        tx,
      );
      if (!current || current.payment.status !== PaymentStatus.Unknown) {
        return null;
      }

      const { payment } = current;
      const allAttempts = await this.retryRepository.listByPaymentId(
        payment.id,
        tx,
      );
      const totalAttempts = allAttempts.length || 3;

      if (errorOutcome !== null || statusResult?.status === 'PENDING') {
        const outcome = errorOutcome ?? 'PENDING';
        await this.retryRepository.markExecuted(attempt.id, now, outcome, tx);
        await this.recordTransition(
          payment.id,
          PaymentStatus.Unknown,
          PaymentStatus.Unknown,
          PaymentTransitionEvent.RETRY_ATTEMPT,
          `Attempt ${attempt.attemptNumber}/${totalAttempts}: ${outcome}`,
          now,
          tx,
        );

        const updatedAttempts = await this.retryRepository.listByPaymentId(
          payment.id,
          tx,
        );
        const allExecuted =
          updatedAttempts.length > 0 &&
          updatedAttempts.every((item) => item.executedAt !== null);

        let awaitingReconciliation = false;
        if (allExecuted) {
          awaitingReconciliation = true;
          await this.recordTransition(
            payment.id,
            PaymentStatus.Unknown,
            PaymentStatus.Unknown,
            PaymentTransitionEvent.AWAITING_RECONCILIATION,
            `Awaiting reconciliation after ${totalAttempts} retry attempts`,
            now,
            tx,
          );
        }

        const refreshed = await this.paymentRepository.findById(payment.id, tx);
        return {
          paymentWithHistory: refreshed!,
          outcome,
          awaitingReconciliation,
          resolved: false,
        };
      }

      if (statusResult?.status === 'CONFIRMED') {
        await this.recordTransition(
          payment.id,
          PaymentStatus.Unknown,
          PaymentStatus.Unknown,
          PaymentTransitionEvent.RETRY_ATTEMPT,
          `Attempt ${attempt.attemptNumber}/${totalAttempts}: CONFIRMED`,
          now,
          tx,
        );
        await this.recordTransition(
          payment.id,
          PaymentStatus.Unknown,
          PaymentStatus.Completed,
          PaymentTransitionEvent.BILLER_CONFIRMED,
          statusResult.billerTransactionId ?? null,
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
        const feeMoney = Money.fromString(payment.feeAmount);
        const commission = payment.agentAccountId
          ? await this.feeCalculator.calculateAgentCommission(feeMoney)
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
            actorId: RETRY_ACTOR_ID,
            actorRole: 'system',
            paymentId: payment.id,
          },
          tx,
        );

        await this.retryRepository.markExecuted(
          attempt.id,
          now,
          'CONFIRMED',
          tx,
        );
        await this.retryRepository.cancelPendingForPayment(
          payment.id,
          now,
          'CANCELLED',
          tx,
        );

        const refreshed = await this.paymentRepository.findById(payment.id, tx);
        return {
          paymentWithHistory: refreshed!,
          outcome: 'CONFIRMED',
          awaitingReconciliation: false,
          resolved: true,
        };
      }

      if (statusResult?.status === 'REFUSED') {
        const reason = statusResult.reason;
        await this.recordTransition(
          payment.id,
          PaymentStatus.Unknown,
          PaymentStatus.Unknown,
          PaymentTransitionEvent.RETRY_ATTEMPT,
          `Attempt ${attempt.attemptNumber}/${totalAttempts}: REFUSED (${reason})`,
          now,
          tx,
        );
        await this.recordTransition(
          payment.id,
          PaymentStatus.Unknown,
          PaymentStatus.Failed,
          PaymentTransitionEvent.BILLER_REFUSED,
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
            actorId: RETRY_ACTOR_ID,
            actorRole: 'system',
            paymentId: payment.id,
          },
          tx,
        );

        await this.retryRepository.markExecuted(attempt.id, now, 'REFUSED', tx);
        await this.retryRepository.cancelPendingForPayment(
          payment.id,
          now,
          'CANCELLED',
          tx,
        );

        const refreshed = await this.paymentRepository.findById(payment.id, tx);
        return {
          paymentWithHistory: refreshed!,
          outcome: 'REFUSED',
          awaitingReconciliation: false,
          resolved: true,
        };
      }

      return null;
    });

    if (!txResult) {
      return null;
    }

    if (txResult.resolved) {
      await this.emitPostCommitEvent(txResult.paymentWithHistory);
    }

    return {
      paymentId: found.payment.id,
      paymentReference: found.payment.reference,
      attemptNumber: attempt.attemptNumber,
      outcome: txResult.outcome,
      awaitingReconciliation: txResult.awaitingReconciliation,
    };
  }

  private async findBillerForService(
    billerServiceId: string,
  ): Promise<Biller | null> {
    const billers = await this.billerCatalog.findAllEnabled();
    return (
      billers.find((biller) =>
        biller.services.some((service) => service.id === billerServiceId),
      ) ?? null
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
    if (fromState !== toState) {
      PaymentStateMachine.assertTransition(fromState, toState, event);
    }
    const entry = PaymentStateHistoryEntry.create({
      id: globalThis.crypto.randomUUID(),
      paymentId,
      fromState,
      toState,
      event,
      reason,
      changedAt: at,
    });
    await this.paymentRepository.appendTransition(paymentId, toState, entry, tx);
  }

  private async emitPostCommitEvent(result: PaymentWithHistory): Promise<void> {
    if (!this.eventEmitter && !this.outbox) {
      return;
    }

    const { payment } = result;
    const version = result.history.length || 1;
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
        },
      });
    } else if (payment.status === PaymentStatus.Refunded) {
      const refusalPayload = {
        paymentId: payment.id,
        paymentReference: payment.reference,
        amountEgp: payment.totalAmount,
        reason: refusalReasonText(
          result.history[result.history.length - 1]?.reason ?? null,
        ),
        recipientPhone: await this.findCustomerPhone(payment.customerAccountId),
      };
      eventsToPublish.push(
        { eventType: 'payment.failed', payload: refusalPayload },
        { eventType: 'payment.refunded', payload: refusalPayload },
      );
    }

    for (const evt of eventsToPublish) {
      if (this.outbox) {
        void this.outbox
          .enqueue({
            aggregateType: 'Payment',
            aggregateId: payment.id,
            eventType: evt.eventType,
            version,
            payload: evt.payload,
          })
          .catch(() => undefined);
      }
      this.eventEmitter?.emit(evt.eventType, evt.payload);
    }
  }

  private async findCustomerPhone(accountId: string): Promise<string | undefined> {
    if (!this.accountsRepository) {
      return undefined;
    }
    try {
      const stored = await this.accountsRepository.transaction((tx) =>
        this.accountsRepository!.findById(accountId, tx),
      );
      return stored?.account.phoneNumber;
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.warn(`No phone number for account ${accountId}: ${detail}`);
      return undefined;
    }
  }
}
