import type { DataSource } from 'typeorm';
import type {
  WalletAccount,
  WalletRepository,
  WalletTransaction,
} from '../application/wallet-repository';
import type { LedgerPosting, LedgerRecord } from '../domain/ledger';
import { Money } from '../../../shared';

export class TypeOrmWalletRepository implements WalletRepository {
  constructor(private readonly dataSource: DataSource) {}

  transaction<T>(work: (transaction: WalletTransaction) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(work);
  }

  async findWalletByAccount(
    accountId: string,
    transaction: WalletTransaction,
  ): Promise<WalletAccount> {
    const rows = (await transaction.query(
      `SELECT id, account_id AS "accountId", biller_id AS "billerId", wallet_type AS "walletType"
       FROM wallets
       WHERE account_id = $1 AND wallet_type IN ('CUSTOMER', 'AGENT')
       ORDER BY created_at, id`,
      [accountId],
    )) as WalletAccount[];
    return exactlyOne(rows, `Wallet for account ${accountId}`);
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
    const rows = (await transaction.query(
      `SELECT id, account_id AS "accountId", biller_id AS "billerId", wallet_type AS "walletType"
       FROM wallets
      WHERE wallet_type = 'SYSTEM'
        AND account_id IS NULL
        AND biller_id IS NOT DISTINCT FROM $1
       ORDER BY created_at, id`,
      [billerId],
    )) as WalletAccount[];
    return exactlyOne(
      rows,
      billerId === null
        ? 'Global system wallet'
        : `Biller payable wallet for biller ${billerId}`,
    );
  }

  async readEntries(
    walletId: string,
    transaction: WalletTransaction,
  ): Promise<LedgerRecord[]> {
    const rows = (await transaction.query(
      `SELECT id, wallet_id AS "walletId", payment_id AS "paymentId",
              ledger_account AS "ledgerAccount", direction, amount::text AS amount,
              created_at AS "createdAt", actor_id AS "actorId", reason
       FROM ledger_entries
       WHERE wallet_id = $1
       ORDER BY created_at DESC, id DESC`,
      [walletId],
    )) as Array<{
      id: string;
      walletId: string;
      paymentId: string | null;
      ledgerAccount: LedgerRecord['ledgerAccount'];
      direction: LedgerRecord['direction'];
      amount: string;
      createdAt: Date | string;
      actorId: string;
      reason: string;
    }>;
    return rows.map((row) => ({
      ...row,
      amount: Money.fromString(row.amount),
      createdAt:
        row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : new Date(row.createdAt).toISOString(),
    }));
  }

  async append(
    postings: LedgerPosting[],
    transaction: WalletTransaction,
  ): Promise<void> {
    for (const posting of postings) {
      await transaction.query(
        `INSERT INTO ledger_entries
           (wallet_id, payment_id, ledger_account, direction, amount, actor_id, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          posting.walletId,
          posting.paymentId,
          posting.ledgerAccount,
          posting.direction,
          posting.amount.toString(),
          posting.actorId,
          posting.reason,
        ],
      );
    }
  }
}

function exactlyOne(rows: WalletAccount[], description: string): WalletAccount {
  if (rows.length !== 1) {
    throw new Error(`${description} must resolve to exactly one wallet; found ${rows.length}`);
  }
  return rows[0];
}
