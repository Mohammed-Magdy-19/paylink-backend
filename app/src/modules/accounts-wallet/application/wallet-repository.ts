import type { TransactionContext } from '../../../shared/db';
import type { LedgerPosting, LedgerRecord } from '../domain/ledger';

export const WALLET_REPOSITORY = Symbol('WALLET_REPOSITORY');

export type WalletTransaction = TransactionContext;

export interface WalletAccount {
  id: string;
  accountId: string | null;
  billerId: string | null;
  walletType: 'CUSTOMER' | 'AGENT' | 'SYSTEM';
}

export interface WalletRepository {
  transaction<T>(work: (transaction: WalletTransaction) => Promise<T>): Promise<T>;
  findWalletByAccount(accountId: string, transaction: WalletTransaction): Promise<WalletAccount>;
  findAgentWallet(accountId: string, transaction: WalletTransaction): Promise<WalletAccount>;
  findSystemWallet(billerId: string | null, transaction: WalletTransaction): Promise<WalletAccount>;
  lockWallet(walletId: string, transaction: WalletTransaction): Promise<void>;
  readEntries(walletId: string, transaction: WalletTransaction): Promise<LedgerRecord[]>;
  append(postings: LedgerPosting[], transaction: WalletTransaction): Promise<void>;
}
