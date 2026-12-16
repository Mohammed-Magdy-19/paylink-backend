import type { TransactionContext } from '../../../shared/db';
import type { Account } from '../domain/account';

export const ACCOUNTS_REPOSITORY = Symbol('ACCOUNTS_REPOSITORY');

export interface CustomerRegistration {
  readonly phoneNumber: string;
  readonly name: string;
}

export interface StoredAccount {
  readonly account: Account;
  readonly walletId: string | null;
}

export interface AccountsRepository {
  transaction<T>(
    work: (transaction: TransactionContext) => Promise<T>,
  ): Promise<T>;
  createCustomer(
    registration: CustomerRegistration,
    transaction: TransactionContext,
  ): Promise<StoredAccount>;
  findById(
    accountId: string,
    transaction: TransactionContext,
  ): Promise<StoredAccount | null>;
  update(
    account: Account,
    transaction: TransactionContext,
  ): Promise<StoredAccount>;
}
