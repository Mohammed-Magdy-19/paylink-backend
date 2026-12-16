import { Inject, Injectable } from '@nestjs/common';
import { Payment } from '../domain/payment-state.entity';
import { PaymentStateHistoryEntry } from '../domain/payment-state-history-entry';
import { PaymentStatus } from '../domain/payment-status';
import { PaymentTransitionEvent } from '../domain/payment-transition-event';
import {
  PAYMENT_STATE_REPOSITORY,
  PaymentStateRepository,
} from './ports/payment-state.repository.port';

export interface CreatePaymentInput {
  readonly paymentId: string;
  readonly at: Date;
  readonly reason?: string | null;
}

export interface TransitionPaymentInput {
  readonly paymentId: string;
  readonly toState: PaymentStatus;
  readonly event: PaymentTransitionEvent;
  readonly at: Date;
  readonly reason?: string | null;
}

export interface TransitionPaymentResult {
  readonly paymentId: string;
  readonly status: PaymentStatus;
  readonly historyEntry: PaymentStateHistoryEntry;
}

export class PaymentNotFoundError extends Error {
  constructor(paymentId: string) {
    super(`Payment not found: ${paymentId}`);
    this.name = 'PaymentNotFoundError';
  }
}

@Injectable()
export class PaymentStateService {
  constructor(
    @Inject(PAYMENT_STATE_REPOSITORY)
    private readonly repository: PaymentStateRepository,
  ) {}

  async createPayment(input: CreatePaymentInput): Promise<Payment> {
    const payment = Payment.create(
      input.paymentId,
      input.at,
      input.reason ?? null,
    );
    await this.repository.saveNew(payment);
    return payment;
  }

  async transition(
    input: TransitionPaymentInput,
  ): Promise<TransitionPaymentResult> {
    const payment = await this.repository.findById(input.paymentId);
    if (!payment) {
      throw new PaymentNotFoundError(input.paymentId);
    }

    const historyEntry = payment.transition(
      input.toState,
      input.event,
      input.at,
      input.reason ?? null,
    );

    await this.repository.appendTransition(payment, historyEntry);

    return {
      paymentId: payment.id,
      status: payment.status,
      historyEntry,
    };
  }

  async getHistory(
    paymentId: string,
  ): Promise<readonly PaymentStateHistoryEntry[]> {
    return this.repository.getHistory(paymentId);
  }
}
