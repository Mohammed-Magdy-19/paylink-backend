import { Injectable } from '@nestjs/common';
import { Money } from '../../../shared';
import {
  PaymentActivityReader,
  VelocityBlockStore,
} from '../application/ports/fraud-checks.ports';

export interface RecordedPaymentActivity {
  readonly accountId: string;
  readonly billAmount: Money;
  readonly createdAt: Date;
  readonly countsTowardDailyLimit: boolean;
}

@Injectable()
export class InMemoryPaymentActivityReader implements PaymentActivityReader {
  private readonly records: RecordedPaymentActivity[] = [];

  record(activity: RecordedPaymentActivity): void {
    this.records.push(activity);
  }

  async getDailyBillTotal(
    accountId: string,
    dayStartUtc: Date,
    dayEndUtc: Date,
  ): Promise<Money> {
    let total = Money.zero();
    for (const entry of this.records) {
      if (
        entry.accountId === accountId &&
        entry.countsTowardDailyLimit &&
        entry.createdAt.getTime() >= dayStartUtc.getTime() &&
        entry.createdAt.getTime() < dayEndUtc.getTime()
      ) {
        total = total.add(entry.billAmount);
      }
    }
    return total;
  }

  async countRecentAttempts(
    accountId: string,
    windowStartUtc: Date,
    atUtc: Date,
  ): Promise<number> {
    let count = 0;
    for (const entry of this.records) {
      const ts = entry.createdAt.getTime();
      if (
        entry.accountId === accountId &&
        ts >= windowStartUtc.getTime() &&
        ts <= atUtc.getTime()
      ) {
        count += 1;
      }
    }
    return count;
  }
}

@Injectable()
export class InMemoryVelocityBlockStore implements VelocityBlockStore {
  private readonly blockedUntilByAccount = new Map<string, Date>();

  async getBlockedUntil(accountId: string): Promise<Date | null> {
    return this.blockedUntilByAccount.get(accountId) ?? null;
  }

  async recordBlock(accountId: string, blockedUntil: Date): Promise<void> {
    this.blockedUntilByAccount.set(accountId, blockedUntil);
  }
}
