import { Injectable } from '@nestjs/common';
import {
  getPrismaTransaction,
  PrismaService,
  runInTransaction,
} from '../../../shared/db';
import { Money } from '../../../shared';
import type {
  WalletAccount,
  WalletRepository,
  WalletTransaction,
} from '../application/wallet-repository';
import type { LedgerPosting, LedgerRecord } from '../domain/ledger';

@Injectable()
export class PrismaWalletRepository implements WalletRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(work: (transaction: WalletTransaction) => Promise<T>): Promise<T> {
    return runInTransaction(this.prisma, work);
  }

  async findWalletByAccount(
    accountId: string,
    transaction: WalletTransaction,
  ): Promise<WalletAccount> {
    const client = getPrismaTransaction(transaction);
    const rows = await client.wallet.findMany({
      where: {
        accountId,
        walletType: { in: ['CUSTOMER', 'AGENT'] },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        accountId: true,
        billerId: true,
        walletType: true,
      },
    });
    return exactlyOne(rows.map(toWalletAccount), `Wallet for account ${accountId}`);
  }

  async findAgentWallet(
    accountId: string,
    transaction: WalletTransaction,
  ): Promise<WalletAccount> {
    const wallet = await this.findWalletByAccount(accountId, transaction);
    if (wallet.walletType !== 'AGENT') {
      throw new Error(`Account ${accountId} does not own an agent wallet`);
    }
    return wallet;
  }

  async findSystemWallet(
    billerId: string | null,
    transaction: WalletTransaction,
  ): Promise<WalletAccount> {
    const client = getPrismaTransaction(transaction);
    const rows = await client.wallet.findMany({
      where: {
        walletType: 'SYSTEM',
        accountId: null,
        billerId,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        accountId: true,
        billerId: true,
        walletType: true,
      },
    });
    return exactlyOne(
      rows.map(toWalletAccount),
      billerId === null
        ? 'Global system wallet'
        : `Biller payable wallet for biller ${billerId}`,
    );
  }

  async lockWallet(walletId: string, transaction: WalletTransaction): Promise<void> {
    const client = getPrismaTransaction(transaction);
    const rows = await client.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM wallets WHERE id = ${walletId}::uuid FOR UPDATE
    `;
    if (rows.length !== 1) {
      throw new Error(`Wallet ${walletId} must resolve to exactly one row; found ${rows.length}`);
    }
  }

  async readEntries(
    walletId: string,
    transaction: WalletTransaction,
  ): Promise<LedgerRecord[]> {
    const client = getPrismaTransaction(transaction);
    const rows = await client.ledgerEntry.findMany({
      where: { walletId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      walletId: row.walletId,
      paymentId: row.paymentId,
      ledgerAccount: parseLedgerAccount(row.ledgerAccount),
      direction: parseDirection(row.direction),
      amount: Money.fromString(row.amount.toFixed(2)),
      createdAt: row.createdAt.toISOString(),
      actorId: row.actorId,
      reason: row.reason,
    }));
  }

  async append(
    postings: LedgerPosting[],
    transaction: WalletTransaction,
  ): Promise<void> {
    const client = getPrismaTransaction(transaction);
    for (const posting of postings) {
      await client.ledgerEntry.create({
        data: {
          walletId: posting.walletId,
          paymentId: posting.paymentId,
          ledgerAccount: posting.ledgerAccount,
          direction: posting.direction,
          amount: posting.amount.toString(),
          actorId: posting.actorId,
          reason: posting.reason,
        },
      });
    }
  }
}

function toWalletAccount(row: {
  id: string;
  accountId: string | null;
  billerId: string | null;
  walletType: string;
}): WalletAccount {
  if (
    row.walletType !== 'CUSTOMER' &&
    row.walletType !== 'AGENT' &&
    row.walletType !== 'SYSTEM'
  ) {
    throw new Error(`Unsupported wallet type in database: ${row.walletType}`);
  }

  return {
    id: row.id,
    accountId: row.accountId,
    billerId: row.billerId,
    walletType: row.walletType,
  };
}

function exactlyOne(rows: WalletAccount[], description: string): WalletAccount {
  if (rows.length !== 1) {
    throw new Error(`${description} must resolve to exactly one wallet; found ${rows.length}`);
  }
  return rows[0];
}

function parseLedgerAccount(value: string): LedgerRecord['ledgerAccount'] {
  switch (value) {
    case 'CUSTOMER_AVAILABLE':
    case 'CUSTOMER_HELD':
    case 'BILLER_PAYABLE':
    case 'PAYLINK_FEE_INCOME':
    case 'AGENT_WALLET':
    case 'COMMISSION_EXPENSE':
      return value;
    default:
      throw new Error(`Unsupported ledger account in database: ${value}`);
  }
}

function parseDirection(value: string): LedgerRecord['direction'] {
  switch (value) {
    case 'DEBIT':
    case 'CREDIT':
      return value;
    default:
      throw new Error(`Unsupported ledger direction in database: ${value}`);
  }
}
