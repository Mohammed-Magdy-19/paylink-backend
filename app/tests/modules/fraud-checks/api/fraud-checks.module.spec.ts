import { Test } from '@nestjs/testing';
import {
  Account,
  ACCOUNTS_REPOSITORY,
  AccountsRepository,
} from '@modules/accounts-wallet';
import {
  CONFIG_STORE,
  ConfigEntry,
  ErrorCode,
  InMemoryConfigStore,
  Money,
} from '../../../../src/shared';
import { PrismaService, TransactionContext } from '../../../../src/shared/db';
import {
  FraudChecksModule,
  FraudChecksService,
} from '@modules/fraud-checks';

const TEST_CONFIG_ENTRIES: ConfigEntry[] = [
  { key: 'payment.single.min', value: '5.00', valueType: 'money' },
  { key: 'payment.single.max', value: '10000.00', valueType: 'money' },
  { key: 'payment.daily.basic', value: '5000.00', valueType: 'money' },
  { key: 'payment.daily.verified', value: '30000.00', valueType: 'money' },
  { key: 'velocity.max_attempts', value: '5', valueType: 'integer' },
  { key: 'velocity.window', value: '60', valueType: 'duration' },
  { key: 'velocity.block', value: '600', valueType: 'duration' },
];

describe('FraudChecksModule (Nest DI)', () => {
  it('resolves FraudChecksService and evaluates configured limits with AccountsWallet integration', async () => {
    const account = Account.registerCustomer({
      id: 'acc-di-1',
      phoneNumber: '01099999999',
      name: 'DI Customer',
      createdAt: new Date('2026-12-17T00:00:00.000Z'),
    });

    const fakeAccountsRepo: AccountsRepository = {
      transaction: async <T>(
        work: (tx: TransactionContext) => Promise<T>,
      ): Promise<T> => work({} as TransactionContext),
      createCustomer: async () => {
        throw new Error('not used');
      },
      findById: async (id: string) =>
        id === account.id ? { account, walletId: 'w-1' } : null,
      update: async () => {
        throw new Error('not used');
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [FraudChecksModule],
    })
      .overrideProvider(PrismaService)
      .useValue({ onModuleDestroy: async () => undefined })
      .overrideProvider(CONFIG_STORE)
      .useValue(new InMemoryConfigStore(TEST_CONFIG_ENTRIES))
      .overrideProvider(ACCOUNTS_REPOSITORY)
      .useValue(fakeAccountsRepo)
      .compile();

    const fraudChecks = moduleRef.get(FraudChecksService);

    expect(
      await fraudChecks.evaluate({
        accountId: account.id,
        billAmount: Money.fromString('350.00'),
        at: new Date('2026-12-17T10:00:00.000Z'),
      }),
    ).toEqual({ passed: true });

    expect(
      await fraudChecks.evaluate({
        accountId: account.id,
        billAmount: Money.fromString('10000.01'),
        at: new Date('2026-12-17T10:00:00.000Z'),
      }),
    ).toMatchObject({
      passed: false,
      code: ErrorCode.ABOVE_MAX_SINGLE,
    });

    await moduleRef.close();
  });
});
