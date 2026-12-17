import { Inject, Injectable } from '@nestjs/common';
import type { PaymentActivityReader } from '@modules/fraud-checks';
import { Money } from '../../../shared';
import {
  PAYMENT_PROCESSING_REPOSITORY,
  type PaymentProcessingRepository,
} from '../application/ports/payment-processing.repository.port';

@Injectable()
export class PaymentProcessingActivityReader implements PaymentActivityReader {
  constructor(
    @Inject(PAYMENT_PROCESSING_REPOSITORY)
    private readonly repository: PaymentProcessingRepository,
  ) {}

  getDailyBillTotal(
    accountId: string,
    dayStartUtc: Date,
    dayEndUtc: Date,
  ): Promise<Money> {
    return this.repository.getDailyBillTotal(accountId, dayStartUtc, dayEndUtc);
  }

  countRecentAttempts(
    accountId: string,
    windowStartUtc: Date,
    atUtc: Date,
  ): Promise<number> {
    return this.repository.countRecentAttempts(accountId, windowStartUtc, atUtc);
  }
}
