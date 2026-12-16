# Pattern Note: Adapter (Prisma wallet persistence)

| Field | Value |
|---|---|
| **Pattern** | Adapter (persistence adapter behind a repository port) |
| **Task** | Prisma 7 migration / A4 persistence |
| **Author** | Mahmoud Khaled Anwar |
| **Module folder** | `app/src/modules/accounts-wallet/infrastructure/` |
| **Related stories & NFRs** | US-03, US-04, US-05, US-12, NFR-1, NFR-6, Q25–Q28, Q41 |

---

## 1. Problem

The wallet domain and application service need append-only ledger inserts, derived-balance reads, wallet lookup and history without depending on an ORM. The A4 implementation used TypeORM; the Prisma 7 migration must replace that persistence adapter while keeping the repository port, exact-money conversion, caller-owned transaction behavior and database append-only guards.

## 2. Code before

At baseline commit `d216460`, the adapter used TypeORM's `DataSource` and transaction-scoped SQL queries:

```typescript
export class TypeOrmWalletRepository implements WalletRepository {
  constructor(private readonly dataSource: DataSource) {}

  transaction<T>(work: (transaction: WalletTransaction) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(work);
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
        [posting.walletId, posting.paymentId, posting.ledgerAccount,
          posting.direction, posting.amount.toString(), posting.actorId, posting.reason],
      );
    }
  }
}
```

The SQL implementation was already append-only, but its transaction type and lifecycle were tied to the TypeORM data source.

## 3. AI refactoring prompt and answer summary

- **Prompt used:** The user task P-39, Part 3.2 and Part 3.4, specified replacing `TypeormWalletRepository` with `PrismaWalletRepository`; insert/read only with no ledger `update` or `delete`; exact Decimal-to-Money string conversion; preserving `findSystemWallet`; and testing caller-supplied transaction rollback and database append-only rejection. The user prompt did not specify a separate role or output format; the full prompt is recorded in P-39.
- **AI answer summary:** Added `PrismaWalletRepository` behind the existing `WalletRepository` port. It resolves the opaque transaction context inside infrastructure, uses Prisma reads and creates only, maps Decimal through a fixed two-decimal string into `Money`, and retains system-wallet selection. The migration and integration tests verify rollback and raw database `UPDATE`/`DELETE` rejection.

## 4. Critique

1. The repository deliberately does not add a wallet row lock. Concurrent holds can overdraw until A5 adds locking; this limitation remains explicit in the A4 OPEN items.
2. `Decimal.toFixed(2)` is correct only while the persisted monetary columns remain `NUMERIC(18,2)`. The schema and PostgreSQL migration preserve that A2 precision, and migration tests assert it.
3. The transaction context is opaque at module ports, but the infrastructure adapter still depends on the shared database layer to unwrap it. This keeps Prisma transaction types out of domain/application interfaces while avoiding duplicate transaction implementations.
4. The integration tests use direct SQL fixtures for database-level append-only checks. This is intentional: the invariant must be enforced by PostgreSQL, not merely by the adapter API.

## 5. Final code and folder mapping

| Pattern | Module folder | Key files |
|---|---|---|
| Adapter | `app/src/modules/accounts-wallet/infrastructure/` | `prisma-wallet.repository.ts`, `application/wallet-repository.ts`, `shared/db/prisma.service.ts`, `shared/db/transaction-context.ts` |

- **Port and application:** `wallet-repository.ts` retains the wallet persistence port and `wallet.service.ts` joins a supplied `TransactionContext` or opens its own transaction for standalone operations.
- **Infrastructure:** `prisma-wallet.repository.ts` performs inserts and reads only; it uses `getPrismaTransaction`, preserves system-wallet selection and converts Decimal values without floating-point arithmetic.
- **Shared database:** `app/src/shared/db/` owns Prisma lifecycle and the ORM-agnostic transaction context.
- **Baseline:** TypeORM adapter and passing A4 behavior were present at `d216460`.
- **After:** Prisma wallet persistence was added in `23d6698`; TypeORM runtime and migration files were removed in `3ea09a2`. The full suite passes with 448 tests and 92.53% wallet-domain line coverage.
