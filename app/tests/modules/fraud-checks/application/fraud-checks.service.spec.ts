import {
  ConfigEntry,
  ConfigService,
  ErrorCode,
  InMemoryConfigStore,
  Money,
} from '../../../../src/shared';
import {
  AccountNotFoundError,
  VerificationLevel,
} from '@modules/accounts-wallet';
import {
  BlockedAccountHandler,
  DailyLimitHandler,
  FraudAccountReader,
  FraudAccountSnapshot,
  FraudChecksService,
  getCairoDayBoundsUtc,
  MaximumAmountHandler,
  MinimumAmountHandler,
  VelocityHandler,
} from '@modules/fraud-checks';
import { ConfigFraudConfigProvider } from '../../../../src/modules/fraud-checks/infrastructure/config-fraud-config.provider';
import {
  InMemoryPaymentActivityReader,
  InMemoryVelocityBlockStore,
} from '../../../../src/modules/fraud-checks/infrastructure/in-memory-payment-activity.reader';

const DEFAULT_ENTRIES: ConfigEntry[] = [
  { key: 'payment.single.min', value: '5.00', valueType: 'money' },
  { key: 'payment.single.max', value: '10000.00', valueType: 'money' },
  { key: 'payment.daily.basic', value: '5000.00', valueType: 'money' },
  { key: 'payment.daily.verified', value: '30000.00', valueType: 'money' },
  { key: 'velocity.max_attempts', value: '5', valueType: 'integer' },
  { key: 'velocity.window', value: '60', valueType: 'duration' },
  { key: 'velocity.block', value: '600', valueType: 'duration' },
];

class InMemoryFraudAccountReader implements FraudAccountReader {
  private readonly accounts = new Map<string, FraudAccountSnapshot>();

  setAccount(snapshot: FraudAccountSnapshot): void {
    this.accounts.set(snapshot.accountId, snapshot);
  }

  async getAccountForFraudCheck(
    accountId: string,
  ): Promise<FraudAccountSnapshot> {
    const found = this.accounts.get(accountId);
    if (!found) {
      throw new AccountNotFoundError(accountId);
    }
    return found;
  }
}

function createHarness(
  entries: readonly ConfigEntry[] = DEFAULT_ENTRIES,
  accountOverrides?: Partial<FraudAccountSnapshot>,
) {
  const configService = new ConfigService(new InMemoryConfigStore(entries));
  const accountReader = new InMemoryFraudAccountReader();
  accountReader.setAccount({
    accountId: 'acc-1',
    verificationLevel: 'BASIC',
    status: 'ACTIVE',
    ...accountOverrides,
  });
  accountReader.setAccount({
    accountId: 'acc-2',
    verificationLevel: 'BASIC',
    status: 'ACTIVE',
  });

  const activityReader = new InMemoryPaymentActivityReader();
  const blockStore = new InMemoryVelocityBlockStore();

  const service = new FraudChecksService(
    new ConfigFraudConfigProvider(configService),
    accountReader,
    activityReader,
    blockStore,
    [
      new MinimumAmountHandler(),
      new MaximumAmountHandler(),
      new DailyLimitHandler(),
      new VelocityHandler(),
      new BlockedAccountHandler(),
    ],
  );

  return { service, accountReader, activityReader, blockStore };
}

describe('FraudChecksService (application)', () => {
  it('test_limits_reject_with_reason: enforces configured min, max, and Africa/Cairo daily limits', async () => {
    const { service, activityReader, accountReader } = createHarness();
    // 2026-12-17 00:30:00 Cairo (UTC+2) = 2026-12-16T22:30:00.000Z
    const cairoMorningUtc = new Date('2026-12-16T22:30:00.000Z');
    const previousCairoDayUtc = new Date('2026-12-16T21:59:59.000Z');

    // Previous Cairo day and other account payments must not count
    activityReader.record({
      accountId: 'acc-1',
      billAmount: Money.fromString('4900.00'),
      createdAt: previousCairoDayUtc,
      countsTowardDailyLimit: true,
    });
    activityReader.record({
      accountId: 'acc-2',
      billAmount: Money.fromString('4900.00'),
      createdAt: cairoMorningUtc,
      countsTowardDailyLimit: true,
    });
    // Failed/Rejected payments do not count toward daily total (Q2)
    activityReader.record({
      accountId: 'acc-1',
      billAmount: Money.fromString('4900.00'),
      createdAt: cairoMorningUtc,
      countsTowardDailyLimit: false,
    });

    // Today's counted payment of 4800.00 leaves 200.00 remaining for BASIC (5000.00)
    activityReader.record({
      accountId: 'acc-1',
      billAmount: Money.fromString('4800.00'),
      createdAt: new Date('2026-12-16T22:10:00.000Z'),
      countsTowardDailyLimit: true,
    });

    expect(
      await service.evaluate({
        accountId: 'acc-1',
        billAmount: Money.fromString('200.00'),
        at: cairoMorningUtc,
      }),
    ).toEqual({ passed: true });

    expect(
      await service.evaluate({
        accountId: 'acc-1',
        billAmount: Money.fromString('200.01'),
        at: cairoMorningUtc,
      }),
    ).toEqual({
      passed: false,
      code: ErrorCode.DAILY_LIMIT_EXCEEDED,
      rule: 'DAILY_LIMIT',
      reason: 'Payment rejected: daily limit exceeded.',
    });

    // Upgrade to VERIFIED -> 30000.00 limit allows 200.01
    accountReader.setAccount({
      accountId: 'acc-1',
      verificationLevel: 'VERIFIED' as VerificationLevel,
      status: 'ACTIVE',
    });
    expect(
      await service.evaluate({
        accountId: 'acc-1',
        billAmount: Money.fromString('200.01'),
        at: cairoMorningUtc,
      }),
    ).toEqual({ passed: true });
  });

  it('test_velocity_blocks_for_10_minutes: blocks 6th attempt in 60s, isolates accounts, and unblocks after 10 minutes', async () => {
    const { service, activityReader } = createHarness();
    const t0 = new Date('2026-12-17T10:00:00.000Z');

    // Attempt outside 60s window does not count
    activityReader.record({
      accountId: 'acc-1',
      billAmount: Money.fromString('10.00'),
      createdAt: new Date(t0.getTime() - 61_000),
      countsTowardDailyLimit: false,
    });

    // 4 attempts inside 60s window -> 5th attempt passes
    for (let i = 1; i <= 4; i += 1) {
      activityReader.record({
        accountId: 'acc-1',
        billAmount: Money.fromString('10.00'),
        createdAt: new Date(t0.getTime() - i * 5_000),
        countsTowardDailyLimit: false,
      });
    }
    expect(
      await service.evaluate({
        accountId: 'acc-1',
        billAmount: Money.fromString('10.00'),
        at: t0,
      }),
    ).toEqual({ passed: true });

    // Record the 5th attempt -> 6th attempt is blocked for 10 minutes
    activityReader.record({
      accountId: 'acc-1',
      billAmount: Money.fromString('10.00'),
      createdAt: t0,
      countsTowardDailyLimit: false,
    });

    const sixthAttemptAt = new Date(t0.getTime() + 1_000);
    expect(
      await service.evaluate({
        accountId: 'acc-1',
        billAmount: Money.fromString('10.00'),
        at: sixthAttemptAt,
      }),
    ).toEqual({
      passed: false,
      code: ErrorCode.VELOCITY_BLOCKED,
      rule: 'VELOCITY',
      reason:
        'Too many payment attempts. Your account is blocked for 10 minutes.',
      blockDurationSeconds: 600,
    });

    // acc-2 is unaffected
    expect(
      await service.evaluate({
        accountId: 'acc-2',
        billAmount: Money.fromString('10.00'),
        at: sixthAttemptAt,
      }),
    ).toEqual({ passed: true });

    // Even after 60s window clears (5 minutes later), acc-1 remains blocked until 10 minutes pass
    expect(
      await service.evaluate({
        accountId: 'acc-1',
        billAmount: Money.fromString('10.00'),
        at: new Date(sixthAttemptAt.getTime() + 5 * 60_000),
      }),
    ).toMatchObject({ passed: false, code: ErrorCode.ACCOUNT_BLOCKED });

    // After 10 minutes have passed, acc-1 is allowed again
    expect(
      await service.evaluate({
        accountId: 'acc-1',
        billAmount: Money.fromString('10.00'),
        at: new Date(sixthAttemptAt.getTime() + 600_000),
      }),
    ).toEqual({ passed: true });
  });

  it('rejects blocked accounts and propagates missing config or account lookup errors', async () => {
    const blockedHarness = createHarness(DEFAULT_ENTRIES, {
      status: 'BLOCKED',
    });
    expect(
      await blockedHarness.service.evaluate({
        accountId: 'acc-1',
        billAmount: Money.fromString('100.00'),
        at: new Date('2026-12-17T10:00:00.000Z'),
      }),
    ).toEqual({
      passed: false,
      code: ErrorCode.ACCOUNT_BLOCKED,
      rule: 'BLOCKED_ACCOUNT',
      reason: 'Payment rejected: account blocked.',
    });

    // Missing account -> technical error (not passed)
    await expect(
      blockedHarness.service.evaluate({
        accountId: 'missing-acc',
        billAmount: Money.fromString('100.00'),
        at: new Date('2026-12-17T10:00:00.000Z'),
      }),
    ).rejects.toThrow(AccountNotFoundError);

    // Missing config key -> technical error (not passed)
    const missingConfigHarness = createHarness(
      DEFAULT_ENTRIES.filter((entry) => entry.key !== 'payment.daily.basic'),
    );
    await expect(
      missingConfigHarness.service.evaluate({
        accountId: 'acc-1',
        billAmount: Money.fromString('100.00'),
        at: new Date('2026-12-17T10:00:00.000Z'),
      }),
    ).rejects.toThrow('Missing configuration key: payment.daily.basic');
  });

  it('computes Africa/Cairo calendar day bounds in UTC accurately', () => {
    const { dayStartUtc, dayEndUtc } = getCairoDayBoundsUtc(
      new Date('2026-12-16T22:30:00.000Z'),
    );
    expect(dayStartUtc.toISOString()).toBe('2026-12-16T22:00:00.000Z');
    expect(dayEndUtc.toISOString()).toBe('2026-12-17T22:00:00.000Z');
  });
});
