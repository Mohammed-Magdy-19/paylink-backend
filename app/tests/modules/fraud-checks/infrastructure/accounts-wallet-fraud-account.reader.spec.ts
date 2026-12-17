import {
  Account,
  AccountNotFoundError,
  AccountsRepository,
} from '@modules/accounts-wallet';
import type { TransactionContext } from '../../../../src/shared/db';
import { AccountsWalletFraudAccountReader } from '../../../../src/modules/fraud-checks/infrastructure/accounts-wallet-fraud-account.reader';

describe('AccountsWalletFraudAccountReader (infrastructure)', () => {
  it('reads verificationLevel and status from AccountsRepository and throws on missing account', async () => {
    const activeAccount = Account.registerCustomer({
      id: 'acc-1',
      phoneNumber: '01012345678',
      name: 'Customer One',
      createdAt: new Date('2026-12-17T00:00:00.000Z'),
    });
    const blockedVerified = Account.registerCustomer({
      id: 'acc-2',
      phoneNumber: '01012345679',
      name: 'Customer Two',
      createdAt: new Date('2026-12-17T00:00:00.000Z'),
    })
      .upgradeToVerified()
      .block();

    const accounts = new Map<string, Account>([
      ['acc-1', activeAccount],
      ['acc-2', blockedVerified],
    ]);

    const fakeRepo: AccountsRepository = {
      transaction: async <T>(
        work: (tx: TransactionContext) => Promise<T>,
      ): Promise<T> => work({} as TransactionContext),
      createCustomer: async () => {
        throw new Error('not used');
      },
      findById: async (accountId: string) => {
        const account = accounts.get(accountId);
        return account ? { account, walletId: 'wallet-1' } : null;
      },
      update: async () => {
        throw new Error('not used');
      },
    };

    const reader = new AccountsWalletFraudAccountReader(fakeRepo);

    expect(await reader.getAccountForFraudCheck('acc-1')).toEqual({
      accountId: 'acc-1',
      verificationLevel: 'BASIC',
      status: 'ACTIVE',
    });
    expect(await reader.getAccountForFraudCheck('acc-2')).toEqual({
      accountId: 'acc-2',
      verificationLevel: 'VERIFIED',
      status: 'BLOCKED',
    });

    await expect(reader.getAccountForFraudCheck('missing')).rejects.toThrow(
      AccountNotFoundError,
    );
  });
});
