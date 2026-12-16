# Pattern Note: Locking and Semaphores (A5 Wallet Row Lock)

| Field | Value |
|---|---|
| **Pattern** | Locking and Semaphores — pessimistic wallet row lock |
| **Task** | A5 |
| **Author** | Mahmoud Khaled Anwar |
| **Module folder** | `app/src/modules/accounts-wallet/` |
| **Related stories & NFRs** | US-30, HC 4, NFR-1 |

---

## 1. Problem

Two transactions can read the same available ledger balance before either appends its hold. With a wallet funded for one 352.50 EGP payment, both transactions could therefore pass the domain funds check and create holds, making the derived available balance negative. HC 4 requires the wallet's persisted ledger balance to stay non-negative, including during a burst of 100 simultaneous payment attempts.

## 2. Code before

At baseline commit `bd22b51`, `WalletService.hold` read ledger entries and checked the derived balance without synchronizing transactions:

```typescript
const entries = await this.repository.readEntries(input.customerWalletId, manager);
const available = deriveBalances(entries, input.customerWalletId).available;
const postings = createHold({ ...input, available });
await this.repository.append(postings, manager);
```

The check was exact decimal arithmetic, but two transactions could observe the same pre-hold entries.

## 3. AI refactoring prompt and answer summary

- **Prompt used:** Implement A5 with repository-only parameterized PostgreSQL `SELECT ... FOR UPDATE` through the active `TransactionContext`; acquire the wallet lock before reading ledger entries in the hold flow; preserve the repository contract boundaries, pure domain, and transaction joining; prove the behavior with PostgreSQL 18 Testcontainers and concurrent `Promise.allSettled` tests; do not broaden the change beyond wallet debit/hold serialization.
- **Answer summary:** Added `lockWallet` to the wallet repository port and implemented it in `PrismaWalletRepository` with `$queryRaw` against the transaction client. `WalletService` locks the customer wallet before deriving funds for holds, charges, and releases, and locks an agent wallet before checking agent-cash top-up funding. The lock and appended entries remain in the same caller-owned or service-owned transaction.

## 4. Critique

1. The original implementation had no serialization point between reading the ledger and appending a hold. The RED integration run reproduced the defect: both two-way attempts succeeded, and 10 of 100 simultaneous attempts succeeded against funds for one payment.
2. PostgreSQL Testcontainers is required evidence here; an in-memory database cannot prove row-lock behavior. The integration test adds a temporary insert delay to ensure concurrent transactions overlap before appending.
3. The semaphore mentioned alongside this pattern applies to the per-biller bulkhead in C2b. A5 implements only the wallet row lock; the catalogue remains `DOING` until B4b and C2b finish their parts.

## 5. Final code and folder mapping

`PrismaWalletRepository.lockWallet` performs the row lock using the active transaction and checks that the requested wallet exists:

```typescript
const client = getPrismaTransaction(transaction);
const rows = await client.$queryRaw<Array<{ id: string }>>`
  SELECT id FROM wallets WHERE id = ${walletId}::uuid FOR UPDATE
`;
if (rows.length !== 1) {
  throw new Error(`Wallet ${walletId} must resolve to exactly one row; found ${rows.length}`);
}
```

The service takes the lock before the balance read:

```typescript
await this.repository.lockWallet(input.customerWalletId, manager);
const entries = await this.repository.readEntries(input.customerWalletId, manager);
const available = deriveBalances(entries, input.customerWalletId).available;
const postings = createHold({ ...input, available });
await this.repository.append(postings, manager);
```

PostgreSQL holds the row lock until the transaction commits or rolls back. A competing hold therefore reads the committed ledger only after the first transaction finishes; it then fails with `INSUFFICIENT_FUNDS` instead of appending an overdrawing hold.

| Pattern | Module folder | Key files |
|---|---|---|
| Pessimistic row lock | `app/src/modules/accounts-wallet/` | `application/wallet-repository.ts`, `application/wallet.service.ts`, `infrastructure/prisma-wallet.repository.ts`, `app/tests/modules/accounts-wallet/wallet.concurrency.spec.ts` |

- **Before:** A4 baseline at `bd22b51`.
- **Test:** failing concurrency evidence committed at `2d7cbe8`.
- **After:** row-lock implementation committed at `4e9f1ce`; the shared test helper refactor is `39132d7`.
