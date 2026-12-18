import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  OUTBOX_REPOSITORY,
  type OutboxRepositoryPort,
} from '../../../shared/events';
import {
  ACCOUNTS_REPOSITORY,
  type AccountsRepository,
  WALLET_REPOSITORY,
  WalletService,
  WalletTransaction,
} from '../../accounts-wallet';
import {
  Biller,
  BILLER_CATALOG_REPOSITORY,
  BillerCatalogRepository,
  BillerDisabledError,
  BillerNotFoundError,
  BillerServiceDefinition,
  CatalogFieldValidator,
} from '../../biller-catalog';
import {
  BILLER_ADAPTER_FACTORY,
  BillerAdapterFactory,
  BillerError,
} from '../../biller-integration';
import { FeeCalculatorService } from '../../fees-commissions';
import { FraudChecksService } from '../../fraud-checks';
import { ConfigService, DomainError, ErrorCode, Money } from '../../../shared';
import type { TransactionContext } from '../../../shared/db';
import {
  computePayloadHash,
  IDEMPOTENCY_TTL_MS,
  IdempotencyConflictError,
} from '../domain/idempotency';
import { PaymentStateHistoryEntry } from '../domain/payment-state-history-entry';
import { PaymentStateMachine } from '../domain/payment-state-machine';
import { FINAL_PAYMENT_STATUSES, PaymentStatus } from '../domain/payment-status';
import { PaymentTransitionEvent } from '../domain/payment-transition-event';
import { refusalReasonText } from '../domain/refusal-reason-text';
import { PaymentNotFoundError } from './payment-state.service';
import {
  PAYMENT_PROCESSING_REPOSITORY,
  PaymentProcessingRepository,
  PaymentRecord,
  PaymentWithHistory,
} from './ports/payment-processing.repository.port';
import {
  RETRY_ATTEMPT_REPOSITORY,
  type RetryAttemptRepository,
} from './ports/retry-attempt.repository.port';

export interface WalletLookupPort {
  findWalletByAccount(
    accountId: string,
    transaction: WalletTransaction,
  ): Promise<{ id: string; accountId: string | null; billerId: string | null; walletType: 'CUSTOMER' | 'AGENT' | 'SYSTEM' }>;
  findAgentWallet(
    accountId: string,
    transaction: WalletTransaction,
  ): Promise<{ id: string; accountId: string | null; billerId: string | null; walletType: 'CUSTOMER' | 'AGENT' | 'SYSTEM' }>;
  findSystemWallet(
    billerId: string | null,
    transaction: WalletTransaction,
  ): Promise<{ id: string; accountId: string | null; billerId: string | null; walletType: 'CUSTOMER' | 'AGENT' | 'SYSTEM' }>;
  lockWallet(walletId: string, transaction: WalletTransaction): Promise<void>;
}

export interface PayBillActor {
  readonly accountId: string;
  readonly role: 'customer' | 'agent' | 'admin' | 'support';
  readonly agentAccountId?: string;
}

export interface PayBillCommand {
  readonly idempotencyKey: string;
  readonly walletId: string;
  readonly billerId: string;
  readonly fields: Record<string, unknown>;
  readonly amount: string;
}

export interface PayBillResult {
  readonly httpStatus: 201 | 202;
  readonly statusUrl: string;
  readonly payment: PaymentRecord;
  readonly history: readonly PaymentStateHistoryEntry[];
}

@Injectable()
export class PayBillService {
  private readonly logger = new Logger(PayBillService.name);

  constructor(
    @Inject(PAYMENT_PROCESSING_REPOSITORY)
    private readonly repository: PaymentProcessingRepository,
    @Inject(BILLER_CATALOG_REPOSITORY)
    private readonly billerCatalog: BillerCatalogRepository,
    private readonly fieldValidator: CatalogFieldValidator,
    private readonly feeCalculator: FeeCalculatorService,
    private readonly walletService: WalletService,
    @Inject(WALLET_REPOSITORY)
    private readonly walletLookup: WalletLookupPort,
    @Inject(BILLER_ADAPTER_FACTORY)
    private readonly adapterFactory: BillerAdapterFactory,
    @Optional()
    private readonly eventEmitter?: EventEmitter2,
    @Optional()
    private readonly fraudChecks?: FraudChecksService,
    @Optional()
    @Inject(OUTBOX_REPOSITORY)
    private readonly outbox?: OutboxRepositoryPort,
    @Optional()
    @Inject(ACCOUNTS_REPOSITORY)
    private readonly accountsRepository?: AccountsRepository,
    @Optional()
    @Inject(RETRY_ATTEMPT_REPOSITORY)
    private readonly retryAttemptRepository?: RetryAttemptRepository,
    @Optional()
    private readonly configService?: ConfigService,
  ) {}

  async payBill(
    actor: PayBillActor,
    command: PayBillCommand,
    now: Date = new Date(),
  ): Promise<PayBillResult> {
    const payloadHash = computePayloadHash({
      walletId: command.walletId,
      billerId: command.billerId,
      amount: command.amount,
      fields: command.fields,
    });

    const biller = await this.getEnabledBillerOrThrow(command.billerId);
    const service = this.getEnabledServiceOrThrow(biller);
    const validatedFields = this.fieldValidator.validate(
      service.fields,
      command.fields,
    );

    const adapter = this.adapterFactory.resolve(biller.code);
    if (!(await adapter.isAvailable())) {
      throw new BillerError(ErrorCode.BILLER_UNAVAILABLE, {
        billerCode: biller.code,
        operation: 'pay',
      });
    }

    const billMoney = Money.fromString(command.amount);
    const feeQuote = await this.feeCalculator.quoteFee({
      serviceType: service.serviceType,
      billerCode: biller.code,
      billAmount: billMoney,
      at: now,
    });

    const agentAccountId =
      actor.role === 'agent' ? (actor.agentAccountId ?? actor.accountId) : null;

    // Tx 1: Reserve idempotency key, create payment, hold funds, move to SentToBiller.
    const tx1Outcome = await this.repository.transaction(async (tx) => {
      const reservation = await this.repository.reserveIdempotencyKey(
        {
          accountId: actor.accountId,
          idempotencyKey: command.idempotencyKey,
          payloadHash,
          now,
          expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
        },
        tx,
      );

      if (reservation.outcome === 'CONFLICT') {
        throw new IdempotencyConflictError();
      }

      if (reservation.outcome === 'REPLAY' && reservation.record.paymentId) {
        const existing = await this.repository.findById(
          reservation.record.paymentId,
          tx,
        );
        if (existing) {
          return { kind: 'REPLAY' as const, existing };
        }
      }

      const customerWallet = await this.walletLookup.findWalletByAccount(
        actor.accountId,
        tx,
      );
      if (customerWallet.id !== command.walletId) {
        throw new ForbiddenException(
          'Wallet does not belong to the authenticated account',
        );
      }

      // A5 row lock inside Tx 1 serializes concurrent payments for this wallet
      // before fraud activity checks and balance hold.
      await this.walletLookup.lockWallet(customerWallet.id, tx);

      const fraudDecision = this.fraudChecks
        ? await this.fraudChecks.evaluate({
            accountId: actor.accountId,
            billAmount: billMoney,
            at: now,
          })
        : null;

      const paymentId = globalThis.crypto.randomUUID();
      const reference = `PAY-${paymentId.slice(0, 8).toUpperCase()}`;
      const payment: PaymentRecord = {
        id: paymentId,
        reference,
        idempotencyKey: command.idempotencyKey,
        customerAccountId: actor.accountId,
        agentAccountId,
        billerServiceId: service.id,
        billAmount: billMoney.toString(),
        feeAmount: feeQuote.fee.toString(),
        totalAmount: feeQuote.total.toString(),
        status: PaymentStatus.Initiated,
        createdAt: now,
      };

      const initialHistory = PaymentStateHistoryEntry.create({
        id: globalThis.crypto.randomUUID(),
        paymentId,
        fromState: null,
        toState: PaymentStatus.Initiated,
        event: PaymentTransitionEvent.PAYMENT_CREATED,
        reason: null,
        changedAt: now,
      });

      await this.repository.createPayment(payment, initialHistory, tx);
      await this.repository.attachPaymentToIdempotency(
        reservation.record.id,
        paymentId,
        tx,
      );

      if (fraudDecision && !fraudDecision.passed) {
        await this.recordTransition(
          paymentId,
          PaymentStatus.Initiated,
          PaymentStatus.Rejected,
          PaymentTransitionEvent.PAYMENT_REJECTED,
          `${fraudDecision.code}: ${fraudDecision.reason}`,
          now,
          tx,
        );
        const rejected = await this.repository.findById(paymentId, tx);
        return { kind: 'REJECTED' as const, result: rejected! };
      }

      try {
        await this.walletService.hold(
          {
            customerWalletId: customerWallet.id,
            amount: feeQuote.total.toString(),
            actorId: actor.accountId,
            actorRole: actor.role,
            paymentId,
          },
          tx,
        );
      } catch (error: unknown) {
        if (
          error instanceof DomainError &&
          error.code === ErrorCode.INSUFFICIENT_FUNDS
        ) {
          await this.recordTransition(
            paymentId,
            PaymentStatus.Initiated,
            PaymentStatus.Rejected,
            PaymentTransitionEvent.PAYMENT_REJECTED,
            ErrorCode.INSUFFICIENT_FUNDS,
            now,
            tx,
          );
          const rejected = await this.repository.findById(paymentId, tx);
          return { kind: 'REJECTED' as const, result: rejected! };
        }
        throw error;
      }

      await this.recordTransition(
        paymentId,
        PaymentStatus.FundsHeld === PaymentStatus.FundsHeld
          ? PaymentStatus.Initiated
          : PaymentStatus.Initiated,
        PaymentStatus.FundsHeld,
        PaymentTransitionEvent.FUNDS_HELD,
        null,
        now,
        tx,
      );
      await this.recordTransition(
        paymentId,
        PaymentStatus.FundsHeld,
        PaymentStatus.SentToBiller,
        PaymentTransitionEvent.SENT_TO_BILLER,
        null,
        now,
        tx,
      );

      return {
        kind: 'SENT' as const,
        paymentId,
        reference,
        customerWalletId: customerWallet.id,
      };
    });

    if (tx1Outcome.kind === 'REPLAY') {
      return toPayBillResult(tx1Outcome.existing);
    }
    if (tx1Outcome.kind === 'REJECTED') {
      return toPayBillResult(tx1Outcome.result);
    }

    // Step 2: External biller call strictly outside any database transaction.
    const billerOutcome = await adapter.pay({
      billerCode: biller.code,
      paymentReference: tx1Outcome.reference,
      idempotencyKey: command.idempotencyKey,
      fields: validatedFields,
      amount: billMoney,
    });

    // Step 3: Tx 2 (Confirm / Compensate / Unknown)
    const afterStep3 = await this.repository.transaction(async (tx) => {
      if (billerOutcome.status === 'CONFIRMED') {
        const commission = agentAccountId
          ? await this.feeCalculator.calculateAgentCommission(feeQuote.fee)
          : Money.zero();

        const billerPayableWallet = await this.walletLookup.findSystemWallet(
          biller.id,
          tx,
        );
        const systemWallet = await this.walletLookup.findSystemWallet(null, tx);
        const agentWallet =
          agentAccountId && !commission.isZero()
            ? await this.walletLookup.findAgentWallet(agentAccountId, tx)
            : undefined;

        await this.recordTransition(
          tx1Outcome.paymentId,
          PaymentStatus.SentToBiller,
          PaymentStatus.Completed,
          PaymentTransitionEvent.BILLER_CONFIRMED,
          billerOutcome.billerTransactionId,
          now,
          tx,
        );

        await this.walletService.charge(
          {
            customerWalletId: tx1Outcome.customerWalletId,
            billerPayableWalletId: billerPayableWallet.id,
            systemWalletId: systemWallet.id,
            agentWalletId: agentWallet?.id,
            totalAmount: feeQuote.total.toString(),
            billAmount: billMoney.toString(),
            feeAmount: feeQuote.fee.toString(),
            commissionAmount: commission.isZero()
              ? undefined
              : commission.toString(),
            actorId: actor.accountId,
            actorRole: actor.role,
            paymentId: tx1Outcome.paymentId,
          },
          tx,
        );
      } else if (
        billerOutcome.status === 'REFUSED' ||
        billerOutcome.status === 'UNAVAILABLE'
      ) {
        const reason =
          billerOutcome.status === 'REFUSED'
            ? billerOutcome.reason
            : ErrorCode.BILLER_UNAVAILABLE;

        await this.recordTransition(
          tx1Outcome.paymentId,
          PaymentStatus.SentToBiller,
          PaymentStatus.Failed,
          PaymentTransitionEvent.BILLER_REFUSED,
          reason,
          now,
          tx,
        );
        await this.recordTransition(
          tx1Outcome.paymentId,
          PaymentStatus.Failed,
          PaymentStatus.Refunded,
          PaymentTransitionEvent.HOLD_RELEASED,
          reason,
          now,
          tx,
        );

        await this.walletService.release(
          {
            customerWalletId: tx1Outcome.customerWalletId,
            amount: feeQuote.total.toString(),
            actorId: actor.accountId,
            actorRole: actor.role,
            paymentId: tx1Outcome.paymentId,
          },
          tx,
        );
      } else if (billerOutcome.status === 'UNKNOWN') {
        await this.recordTransition(
          tx1Outcome.paymentId,
          PaymentStatus.SentToBiller,
          PaymentStatus.Unknown,
          PaymentTransitionEvent.BILLER_TIMED_OUT,
          ErrorCode.PAYMENT_PROCESSING,
          now,
          tx,
        );
        if (this.retryAttemptRepository) {
          if (!this.configService) {
            throw new Error(
              'ConfigService is required to schedule retry attempts',
            );
          }
          const retryKeys = [
            'biller.retry.first',
            'biller.retry.second',
            'biller.retry.third',
          ] as const;
          const delaysSeconds = await Promise.all(
            retryKeys.map((key) => this.configService!.getDurationSeconds(key)),
          );
          await this.retryAttemptRepository.scheduleAttempts(
            delaysSeconds.map((delaySeconds, index) => ({
              id: globalThis.crypto.randomUUID(),
              paymentId: tx1Outcome.paymentId,
              attemptNumber: index + 1,
              scheduledAt: new Date(now.getTime() + delaySeconds * 1000),
              executedAt: null,
              outcome: null,
            })),
            tx,
          );
        }
      }
      // ACCEPTED: stays in SentToBiller with funds held.

      return (await this.repository.findById(tx1Outcome.paymentId, tx))!;
    });

    await this.emitPostCommitEvent(afterStep3);
    return toPayBillResult(afterStep3);
  }

  async getPaymentByReference(
    actor: PayBillActor,
    reference: string,
  ): Promise<PaymentWithHistory> {
    const found = await this.repository.findByReference(reference);
    if (!found) {
      throw new PaymentNotFoundError(reference);
    }

    if (
      (actor.role === 'customer' || actor.role === 'agent') &&
      found.payment.customerAccountId !== actor.accountId &&
      found.payment.agentAccountId !== actor.accountId
    ) {
      throw new ForbiddenException(
        'You do not have permission to access this payment',
      );
    }

    return found;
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

  private async getEnabledBillerOrThrow(billerId: string): Promise<Biller> {
    const biller = await this.billerCatalog.findById(billerId);
    if (!biller) {
      throw new BillerNotFoundError(billerId);
    }
    if (!biller.enabled) {
      throw new BillerDisabledError(billerId);
    }
    return biller;
  }

  private getEnabledServiceOrThrow(biller: Biller): BillerServiceDefinition {
    const service = biller.services.find((s) => s.enabled);
    if (!service) {
      throw new BillerDisabledError(biller.id);
    }
    return service;
  }

  private async emitPostCommitEvent(result: PaymentWithHistory): Promise<void> {
    if (!this.eventEmitter) {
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
      // The raw biller reason stays in the payment history; the customer gets
      // plain words and the phone to send them to.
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
        {
          eventType: 'payment.failed',
          payload: refusalPayload,
        },
        {
          eventType: 'payment.refunded',
          payload: refusalPayload,
        },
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

  // The payment already committed, so a failed lookup must never change its
  // outcome: the customer just gets no SMS and support sees the warning.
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

function toPayBillResult(data: PaymentWithHistory): PayBillResult {
  const httpStatus = FINAL_PAYMENT_STATUSES.has(data.payment.status)
    ? 201
    : 202;
  return {
    httpStatus,
    statusUrl: `/payments/${data.payment.reference}`,
    payment: data.payment,
    history: data.history,
  };
}
