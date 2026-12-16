import type { EntityManager } from 'typeorm';
import type { LedgerPosting, LedgerRecord } from '../domain/ledger';

export const WALLET_REPOSITORY = Symbol('WALLET_REPOSITORY');

export interface WalletTransaction {
  manager: EntityManager;
}

export interface WalletAccount {
  id: string;
  accountId: string | null;
  billerId: string | null;
  walletType: 'CUSTOMER' | 'AGENT' | 'SYSTEM';
}

export interface WalletRepository {
  transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T>;
  findCustomerWallet(accountId: string, manager: EntityManager): Promise<WalletAccount>;
  findAgentWallet(accountId: string, manager: EntityManager): Promise<WalletAccount>;
  findSystemWallet(billerId: string | null, manager: EntityManager): Promise<WalletAccount>;
  readEntries(walletId: string, manager: EntityManager): Promise<LedgerRecord[]>;
  append(postings: LedgerPosting[], manager: EntityManager): Promise<void>;
}
