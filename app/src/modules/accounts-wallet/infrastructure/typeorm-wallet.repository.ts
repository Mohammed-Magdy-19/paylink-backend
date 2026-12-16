import type { DataSource, EntityManager } from 'typeorm';
import type { WalletAccount, WalletRepository } from '../application/wallet-repository';
import type { LedgerPosting, LedgerRecord } from '../domain/ledger';

export class TypeOrmWalletRepository implements WalletRepository {
  constructor(private readonly dataSource: DataSource) {}

  transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    throw new Error('not implemented');
  }

  findCustomerWallet(accountId: string, manager: EntityManager): Promise<WalletAccount> {
    throw new Error('not implemented');
  }

  findAgentWallet(accountId: string, manager: EntityManager): Promise<WalletAccount> {
    throw new Error('not implemented');
  }

  findSystemWallet(billerId: string | null, manager: EntityManager): Promise<WalletAccount> {
    throw new Error('not implemented');
  }

  readEntries(walletId: string, manager: EntityManager): Promise<LedgerRecord[]> {
    throw new Error('not implemented');
  }

  append(postings: LedgerPosting[], manager: EntityManager): Promise<void> {
    throw new Error('not implemented');
  }
}
