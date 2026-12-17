import { Inject, Injectable } from '@nestjs/common';
import {
  AccountNotFoundError,
  ACCOUNTS_REPOSITORY,
  type AccountsRepository,
} from '@modules/accounts-wallet';
import {
  FraudAccountReader,
  FraudAccountSnapshot,
} from '../application/ports/fraud-checks.ports';

@Injectable()
export class AccountsWalletFraudAccountReader implements FraudAccountReader {
  constructor(
    @Inject(ACCOUNTS_REPOSITORY)
    private readonly accountsRepository: AccountsRepository,
  ) {}

  async getAccountForFraudCheck(
    accountId: string,
  ): Promise<FraudAccountSnapshot> {
    const stored = await this.accountsRepository.transaction((transaction) =>
      this.accountsRepository.findById(accountId, transaction),
    );
    if (!stored) {
      throw new AccountNotFoundError(accountId);
    }

    return {
      accountId: stored.account.id,
      verificationLevel: stored.account.verificationLevel,
      status: stored.account.status,
    };
  }
}
