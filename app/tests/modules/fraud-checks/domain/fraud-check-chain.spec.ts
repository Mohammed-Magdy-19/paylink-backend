import { readdirSync, readFileSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { ErrorCode, Money } from '../../../../src/shared';
import {
  BaseFraudCheckHandler,
  BlockedAccountHandler,
  DailyLimitHandler,
  FraudCheckChain,
  FraudCheckContext,
  FraudCheckDecision,
  FraudLimitsConfig,
  FraudRuleName,
  MaximumAmountHandler,
  MinimumAmountHandler,
  VelocityHandler,
} from '@modules/fraud-checks';

const DOMAIN_ROOT = resolve(
  __dirname,
  '../../../../src/modules/fraud-checks/domain',
);

const FORBIDDEN_IMPORT_PATTERNS = [
  /@nestjs\//,
  /@prisma\//,
  /['"]typeorm['"]/,
  /['"]axios['"]/,
  /['"]cockatiel['"]/,
  /['"]decimal\.js['"]/,
  /['"]dinero\.js['"]/,
  /\.\.\/infrastructure/,
  /\.\.\/application/,
  /\.\.\/api/,
];

function collectTsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      return collectTsFiles(fullPath);
    }
    return fullPath.endsWith('.ts') ? [fullPath] : [];
  });
}

const DEFAULT_CONFIG: FraudLimitsConfig = {
  singleMin: Money.fromString('5.00'),
  singleMax: Money.fromString('10000.00'),
  dailyLimitBasic: Money.fromString('5000.00'),
  dailyLimitVerified: Money.fromString('30000.00'),
  velocityMaxAttempts: 5,
  velocityWindowSeconds: 60,
  velocityBlockSeconds: 600,
};

function makeContext(
  overrides: Partial<FraudCheckContext['input']> = {},
  configOverrides: Partial<FraudLimitsConfig> = {},
): FraudCheckContext {
  return {
    input: {
      accountId: 'acc-1',
      billAmount: Money.fromString('350.00'),
      at: new Date('2026-12-17T10:00:00.000Z'),
      verificationLevel: 'BASIC',
      accountStatus: 'ACTIVE',
      dailyTotal: Money.zero(),
      recentAttemptCount: 0,
      velocityBlockedUntil: null,
      ...overrides,
    },
    config: {
      ...DEFAULT_CONFIG,
      ...configOverrides,
    },
  };
}

describe('FraudCheckChain & handlers (domain)', () => {
  const minHandler = new MinimumAmountHandler();
  const maxHandler = new MaximumAmountHandler();
  const dailyHandler = new DailyLimitHandler();
  const velocityHandler = new VelocityHandler();
  const blockedHandler = new BlockedAccountHandler();

  describe('MinimumAmountHandler & MaximumAmountHandler', () => {
    it('rejects below min, accepts equal to min and within range, accepts equal to max, rejects above max', () => {
      expect(
        minHandler.handle(makeContext({ billAmount: Money.fromString('4.99') })),
      ).toEqual({
        passed: false,
        code: ErrorCode.BELOW_MIN_SINGLE,
        rule: 'MINIMUM_AMOUNT',
        reason: 'Payment rejected: below minimum single payment of 5.00 EGP.',
      });

      expect(
        minHandler.handle(makeContext({ billAmount: Money.zero() })),
      ).toMatchObject({ passed: false, code: ErrorCode.BELOW_MIN_SINGLE });

      expect(
        minHandler.handle(makeContext({ billAmount: Money.fromString('5.00') })),
      ).toEqual({ passed: true });

      expect(
        maxHandler.handle(
          makeContext({ billAmount: Money.fromString('10000.00') }),
        ),
      ).toEqual({ passed: true });

      expect(
        maxHandler.handle(
          makeContext({ billAmount: Money.fromString('10000.01') }),
        ),
      ).toEqual({
        passed: false,
        code: ErrorCode.ABOVE_MAX_SINGLE,
        rule: 'MAXIMUM_AMOUNT',
        reason:
          'Payment rejected: above maximum single payment of 10000.00 EGP.',
      });
    });
  });

  describe('DailyLimitHandler', () => {
    it('enforces basic (5000.00) and verified (30000.00) daily limits including current amount', () => {
      expect(
        dailyHandler.handle(
          makeContext({
            verificationLevel: 'BASIC',
            dailyTotal: Money.zero(),
            billAmount: Money.fromString('350.00'),
          }),
        ),
      ).toEqual({ passed: true });

      expect(
        dailyHandler.handle(
          makeContext({
            verificationLevel: 'BASIC',
            dailyTotal: Money.fromString('4500.00'),
            billAmount: Money.fromString('500.00'),
          }),
        ),
      ).toEqual({ passed: true });

      expect(
        dailyHandler.handle(
          makeContext({
            verificationLevel: 'BASIC',
            dailyTotal: Money.fromString('4500.00'),
            billAmount: Money.fromString('500.01'),
          }),
        ),
      ).toEqual({
        passed: false,
        code: ErrorCode.DAILY_LIMIT_EXCEEDED,
        rule: 'DAILY_LIMIT',
        reason: 'Payment rejected: daily limit exceeded.',
      });

      expect(
        dailyHandler.handle(
          makeContext({
            verificationLevel: 'VERIFIED',
            dailyTotal: Money.fromString('25000.00'),
            billAmount: Money.fromString('5000.00'),
          }),
        ),
      ).toEqual({ passed: true });

      expect(
        dailyHandler.handle(
          makeContext({
            verificationLevel: 'VERIFIED',
            dailyTotal: Money.fromString('25000.00'),
            billAmount: Money.fromString('5000.01'),
          }),
        ),
      ).toMatchObject({
        passed: false,
        code: ErrorCode.DAILY_LIMIT_EXCEEDED,
      });
    });
  });

  describe('VelocityHandler', () => {
    it('allows 5th attempt in window and blocks 6th attempt with blockDurationSeconds', () => {
      // 4 previous attempts -> current is 5th -> allowed
      expect(
        velocityHandler.handle(makeContext({ recentAttemptCount: 4 })),
      ).toEqual({ passed: true });

      // 5 previous attempts -> current is 6th -> blocked
      expect(
        velocityHandler.handle(makeContext({ recentAttemptCount: 5 })),
      ).toEqual({
        passed: false,
        code: ErrorCode.VELOCITY_BLOCKED,
        rule: 'VELOCITY',
        reason:
          'Too many payment attempts. Your account is blocked for 10 minutes.',
        blockDurationSeconds: 600,
      });
    });
  });

  describe('BlockedAccountHandler', () => {
    it('allows ACTIVE account, rejects BLOCKED account or active velocity block, allows expired velocity block', () => {
      const now = new Date('2026-12-17T10:00:00.000Z');
      expect(
        blockedHandler.handle(
          makeContext({ accountStatus: 'ACTIVE', at: now }),
        ),
      ).toEqual({ passed: true });

      expect(
        blockedHandler.handle(
          makeContext({ accountStatus: 'BLOCKED', at: now }),
        ),
      ).toEqual({
        passed: false,
        code: ErrorCode.ACCOUNT_BLOCKED,
        rule: 'BLOCKED_ACCOUNT',
        reason: 'Payment rejected: account blocked.',
      });

      expect(
        blockedHandler.handle(
          makeContext({
            accountStatus: 'ACTIVE',
            at: now,
            velocityBlockedUntil: new Date('2026-12-17T10:05:00.000Z'),
          }),
        ),
      ).toMatchObject({ passed: false, code: ErrorCode.ACCOUNT_BLOCKED });

      expect(
        blockedHandler.handle(
          makeContext({
            accountStatus: 'ACTIVE',
            at: now,
            velocityBlockedUntil: new Date('2026-12-17T10:00:00.000Z'),
          }),
        ),
      ).toEqual({ passed: true });
    });
  });

  describe('Chain of Responsibility execution and extensibility', () => {
    it('executes handlers in order, stops on first rejection, and supports adding new handlers', () => {
      const visited: string[] = [];

      class SpyHandler extends BaseFraudCheckHandler {
        constructor(
          readonly rule: FraudRuleName,
          private readonly shouldPass = true,
        ) {
          super();
        }

        protected evaluate(): FraudCheckDecision {
          visited.push(this.rule);
          if (!this.shouldPass) {
            return {
              passed: false,
              code: ErrorCode.DAILY_LIMIT_EXCEEDED,
              rule: this.rule,
              reason: 'Stopped at spy handler',
            };
          }
          return { passed: true };
        }
      }

      const chain = new FraudCheckChain([
        new SpyHandler('MINIMUM_AMOUNT', true),
        new SpyHandler('DAILY_LIMIT', false),
        new SpyHandler('BLOCKED_ACCOUNT', true),
      ]);

      const decision = chain.evaluate(makeContext());
      expect(decision).toEqual({
        passed: false,
        code: ErrorCode.DAILY_LIMIT_EXCEEDED,
        rule: 'DAILY_LIMIT',
        reason: 'Stopped at spy handler',
      });
      expect(visited).toEqual(['MINIMUM_AMOUNT', 'DAILY_LIMIT']);
    });

    it('domain layer has no framework or infrastructure imports', () => {
      const files = collectTsFiles(DOMAIN_ROOT);
      expect(files.length).toBeGreaterThan(0);

      const violations: string[] = [];
      for (const filePath of files) {
        const content = readFileSync(filePath, 'utf8');
        for (const pattern of FORBIDDEN_IMPORT_PATTERNS) {
          if (pattern.test(content)) {
            violations.push(`${filePath}: matched ${pattern.toString()}`);
          }
        }
      }

      expect(violations).toEqual([]);
    });
  });
});
