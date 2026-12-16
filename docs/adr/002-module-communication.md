# ADR-002: Module Communication, Pay-Bill Saga, and Transaction Boundaries

| Field | Value |
|---|---|
| **Status** | Proposed (requires 20-minute team meeting before `Accepted`) |
| **Date** | 2026-12-16 |
| **Task** | AR2 |
| **Owner** | Adham |
| **Reviewer** | Mohammed (Architecture lead) |
| **Related NFRs & Stories** | NFR-1, NFR-3, US-08, US-09, US-10, US-11, US-12, US-13, US-14, US-15, US-17, US-22, US-23, US-25, US-26, US-30, Hard Cases 1, 2, 3, 4, 5, 6 |
| **Related Diagram** | [arch-module-communication.mmd](../design/diagrams/arch-module-communication.mmd) |
| **Scope Boundary** | Architecture style and module layers are defined in [ADR-001](001-architecture-style.md) (`AR1`); table-to-module ownership is defined in [ADR-003](003-data-ownership.md) (`AR3`); message broker selection and event-driven deployment are deferred to `ADR-004` (`AR4`). |

---

## 1. Context

PayLink is built as a **Pragmatic Hybrid Modular Monolith** (`ADR-001` / `AR1`) running on Node.js 22, NestJS 10, TypeScript 5.7, and a single PostgreSQL 18 database (`ADR-003` / `AR3`). The system contains eight domain modules (`accounts-wallet`, `biller-catalog`, `payment-processing`, `biller-integration`, `fees-commissions`, `fraud-checks`, `notifications`, `reconciliation`) plus a shared kernel (`app/src/shared/`).

Current repository state relevant to this decision:
- **`A1` (Shared Kernel, `MERGED`):** `Money` (`decimal.js`), `DomainError` / `ErrorCode`, `ConfigService`, and validation decorators are implemented in `app/src/shared/`.
- **`A2` (Database Migrations, `MERGED`):** All 20 tables (including `payments`, `payment_state_history`, `ledger_entries`, `audit_records`) and append-only triggers are retained in the Prisma 7 SQL migration under `app/prisma/migrations/`.
- **`B1` (Fees & Commissions, implemented):** `app/src/modules/fees-commissions/` exposes `FeeCalculatorService` (`quoteFee`, `calculateAgentCommission`) via `index.ts`.
- **`B2` (Payment State Machine, implemented):** `app/src/modules/payment-processing/` exposes `PaymentStateService` (`createPayment`, `transition`, `getHistory`) enforcing the 8 states and 9 legal transitions with append-only `PaymentStateHistoryEntry` records.
- **Planned (`B4a`, `A5`, `C2a/C2b`, `D3`, `A7`, `AR4`):** Full pay-bill orchestration, wallet row locking, external biller adapters, asynchronous notifications, and reconciliation are not yet wired into `AppModule`.

---

## 2. Problem Statement

The pay-bill workflow spans multiple modules (`Payment Processing`, `Biller Catalog`, `Fees and Commissions`, `Fraud Checks`, `Accounts and Wallet`, `Biller Integration`, `Notifications`, `Reconciliation`) and shared `Audit Log` writes. We must decide how modules communicate so that:
1. Wallet holds, state changes, ledger entries, and audit records remain atomic and never allow negative balances or double charges (**NFR-1**).
2. Slow, failing, or silent external billers (10 s timeout → `Unknown`) never hold database locks/transactions open and never corrupt wallet balances (**NFR-3**).
3. Notification or queue failures never block or reverse a completed payment (**Q16**, **US-22**, **US-23**).
4. Module boundaries from `AR1` (`index.ts` public entries only) and table ownership from `AR3` are preserved, while leaving a clean evolution path for `AR4` broker-based delivery.

---

## 3. Decision Drivers and Constraints

- **Correctness (`NFR-1`, Hard Cases 1 & 4):** Every payment state change that moves money (`Initiated → FundsHeld`, `Completed`, `Failed → Refunded`) must commit atomically with its `LEDGER_ENTRY` and `AUDIT_RECORD` rows in a single local PostgreSQL transaction, using `SELECT ... FOR UPDATE` on the wallet row.
- **Resilience (`NFR-3`, Hard Cases 2, 3, 5, 6):** External biller HTTP/SOAP calls must execute **outside** database transactions so slow or unreachable billers do not exhaust DB connections or hold row locks. `Unknown` payments must **never** be automatically refunded (`US-11`, `Q11`).
- **Modifiability & Encapsulation (`AR1`, `AR3`, `NFR-4`):** Modules communicate strictly through their public `index.ts` exports (`@modules/<name>`). No module reads or joins another module's tables directly.
- **Testability (`NFR-6`):** Domain and application orchestration must be testable in-memory without a running broker or external billers.
- **Scope Boundary (`AR4`):** `AR2` must establish event boundaries without prematurely introducing RabbitMQ, BullMQ, Kafka, Redis Streams, or an outbox implementation.

---

## 4. Options Considered

### Option A – Direct synchronous communication everywhere
Modules call each other exclusively via synchronous TypeScript method calls through `@modules/<name>` (`index.ts`), including calling `Notifications` and `Reconciliation` inline during `payBill`.
- **Pros:** Simplest call stack, easy to trace and unit-test, immediate consistency on local DB operations.
- **Cons:** Couples the critical payment response path to notification delivery latency and failure modes; harder to scale or move side effects to background workers in `AR4` without refactoring callers.

### Option B – In-process domain events everywhere
All inter-module communication (including fraud checks, wallet holds, biller calls, and confirmation ledger writes) happens through in-process pub/sub events.
- **Pros:** Very loose compile-time coupling between modules; uniform event-driven style.
- **Cons:** Obscures control flow and error handling on the money path; makes it difficult to guarantee that hold, biller call, confirmation, and compensation execute in the exact `Q20` order within deterministic local ACID transactions; hard to enforce synchronous `ErrorCode` responses to `POST /payments`.

### Option C – Message broker for everything
Every inter-module interaction—including fraud checks, wallet holds, and confirmation—is sent as an asynchronous message through a message broker.
- **Pros:** High decoupling and horizontal scalability between stages; natural backpressure.
- **Cons:** Breaks single-database ACID guarantees (`NFR-1`) across state change + ledger + audit writes, introduces distributed saga complexity for every internal step, adds heavy operational overhead in Docker Compose for a 3-week project, and makes synchronous `201`/`422` API responses awkward.

### Option D – Direct database table access
Modules query and join tables owned by other modules directly (e.g., `Payment Processing` directly inserting into `ledger_entries` or `Fraud Checks` querying `accounts` and `payments` SQL tables directly).
- **Pros:** Minimal boilerplate and single-query convenience for cross-cutting reads.
- **Cons:** Directly violates `AR1` and `AR3` (`AGENTS.md` rule 7); bypasses module invariants (e.g., append-only ledger rules and `PaymentStateMachine`); tightly couples modules to internal schemas and breaks `NFR-4` modifiability.

### Option E – Hybrid: Orchestrated Saga (Sync) + Post-Commit Choreography (Events) *(Plan Proposal)*
`Payment Processing` orchestrates the critical money path synchronously through module public interfaces (`index.ts`) using short-lived local PostgreSQL transactions, while non-critical side effects (`Notifications`, `Reconciliation` triggers) react asynchronously to domain events emitted **only after** the database transaction commits.

---

## 5. Comparison of Alternatives

| Criterion | Option A (Sync Everywhere) | Option B (Events Everywhere) | Option C (Broker Everything) | Option D (Direct DB Access) | Option E (Hybrid: Sync Saga + Post-Commit Events) |
|---|---|---|---|---|---|
| **Transaction safety on money path (`NFR-1`)** | **High** (explicit local DB tx) | **Low** (tx boundaries fragmented across handlers) | **Low** (no shared local ACID tx) | **Medium** (ACID possible, but invariants bypassed) | **High** (explicit Hold Tx & Confirm/Compensate Tx) |
| **Coupling between modules** | Medium (sync coupling to side effects) | Low | Low | **Very High** (schema-level coupling) | **Low–Medium** (public interfaces on money path; decoupled side effects) |
| **Failure isolation (`NFR-3`)** | Low (slow notifications affect pay path) | Medium | High | Low | **High** (biller I/O outside DB tx; notification failures isolated) |
| **Readiness for future broker (`AR4`)** | Low | Medium (must separate money vs. side-effect events) | High (already on broker) | Low | **High** (post-commit events map directly to `AR4` broker/outbox) |
| **Testability (`NFR-6`)** | High | Medium | Low (needs broker in tests) | Low (needs full DB schema) | **High** (mockable ports on money path + unit-testable event listeners) |
| **Operational complexity** | Low | Low | **High** (broker required for every step) | Low | **Low** (in-process events first; broker added cleanly in `AR4`) |

---

## 6. Patterns Considered (`docs/phase-2-plan.md` §6)

| Pattern | Classification | Role in AR2 |
|---|---|---|
| **Saga (orchestrated)** | **Core** | `Payment Processing` coordinates the pay-bill steps and explicit business compensations (hold release on definitive failure; never auto-compensate `Unknown`). |
| **Choreography** | **Core** | Side effects (`Notifications`, `Reconciliation`) react independently to post-commit payment events without coupling back into the money path. |
| **Publisher-Subscriber** | **Core** | `Payment Processing` publishes `PaymentCompleted`, `PaymentFailed`, and `PaymentRefunded` after transaction commit. |
| **Asynchronous Request-Reply** | **Core** | `POST /payments` returns `201` on terminal completion or `202` with status URL when `SentToBiller` (async `TopUpNet`) or `Unknown` (`PAYMENT_PROCESSING`). |
| **Locking and Semaphores** | **Core** | `SELECT ... FOR UPDATE` on wallet rows inside the Hold Tx (`A5`, `NFR-1`, Hard Case 4). |
| **Anti-Corruption Layer** | **Core** | `Biller Integration` translates external protocols/errors into canonical results outside DB transactions (`NFR-3`, `NFR-4`). |
| **Idempotent Consumer** | **Core** | Deduplicates callbacks (`C5`) and future broker consumers (`D5a`/`D5b`) without duplicating state transitions. |
| **Distributed 2PC / XA** | **Considered** | Rejected: unnecessary with a single PostgreSQL 18 database and unsuitable for external HTTP/SOAP billers. |
| **Event Sourcing (full)** | **Considered** | Rejected per `ADR-003`: append-only `ledger_entries`, `payment_state_history`, and `audit_records` provide full auditability without full event-replay overhead. |

---

## 7. Decision

We adopt **Option E (Hybrid Communication Approach)**:
1. **Orchestrated Saga on the money path:** `Payment Processing` (`B4a`/`B4b`) owns and orchestrates the pay-bill flow via synchronous calls to each module's public entry (`@modules/<name>` → `index.ts`).
2. **Short-lived, explicit local DB transactions:** `PrismaService.runInTransaction` wraps Prisma `$transaction` and supplies an opaque, ORM-agnostic `TransactionContext`. `withTransaction(existingTx, fn)` joins a caller's context or opens a transaction for standalone work. Module ports expose only this context, never Prisma client or adapter types. Database transactions wrap only local state/ledger/audit writes (`Hold Tx`, `Confirm Tx`, `Compensate/Refund Tx`). External biller calls **never** run inside an open database transaction.
3. **Post-commit Choreography for side effects:** Domain events (`PaymentCompleted`, `PaymentFailed`, `PaymentRefunded`) are emitted **only after** the corresponding PostgreSQL transaction commits, and are consumed asynchronously by `Notifications` and `Reconciliation`.
4. **Strict Rejection of Direct Table Access:** Option D is rejected; cross-module reads and writes must go through the owning module's public interface (`ADR-003`). Option C is rejected for the money path to preserve single-database ACID guarantees (`NFR-1`).

---

## 8. Detailed Communication Approach

| Caller | Target (`@modules/<name>` or Shared) | Mechanism | Inside DB Tx? | Purpose |
|---|---|---|---|---|
| `API / Controller` | `payment-processing` | Sync call | No | Submit pay-bill request (`POST /payments`) with idempotency key |
| `payment-processing` | `accounts-wallet` | Sync call | No | Read account verification level & status (`Q20`) |
| `payment-processing` | `biller-catalog` | Sync call | No | Verify biller/service active & required fields (`Q15`) |
| `payment-processing` | `biller-integration` | Sync call | No | Live bill inquiry (`ElectroCo`, `AquaCo`) |
| `payment-processing` | `fees-commissions` | Sync call | No | `FeeCalculatorService.quoteFee(...)` (`B1`, implemented) |
| `payment-processing` | `fraud-checks` | Sync call | No | Evaluate min/max, daily limit, velocity, blocked account (`B3`, `Q20`) |
| `payment-processing` | `accounts-wallet` + `Audit Log` | Sync call | **Yes (Tx 1: Hold)** | Lock wallet row (`SELECT ... FOR UPDATE`), hold `totalAmount`, transition `Initiated → FundsHeld`, write audit |
| `payment-processing` | `biller-integration` | Sync call | **No (outside Tx)** | Submit payment to external biller with 10 s timeout |
| `payment-processing` | `accounts-wallet` + `fees-commissions` + `Audit Log` | Sync call | **Yes (Tx 2a: Confirm)** | Compute agent commission (`calculateAgentCommission`), transition `→ Completed`, post ledger entries, write audit |
| `payment-processing` | `accounts-wallet` + `Audit Log` | Sync call | **Yes (Tx 2b: Compensate)** | Transition `→ Failed → Refunded`, release hold (`bill + fee`), write audit |
| `payment-processing` | `notifications`, `reconciliation` | **Async post-commit event** | **No (after commit)** | Emit `PaymentCompleted`, `PaymentFailed`, `PaymentRefunded` |

---

## 9. Pay-Bill Saga Steps and Compensations

### Step 0 – Idempotency & Pre-Checks (before Hold Tx)
1. Check `IdempotencyRecord` for `(accountId, idempotencyKey)` within 24 h (`US-10`, `Q9`).
2. Read account verification level (`accounts-wallet`), verify biller/service is enabled (`biller-catalog`), run live bill inquiry if supported (`biller-integration`), compute fee & total (`fees-commissions`, `B1`), and run `Fraud Checks` (`B3`, `Q20`). Any failure rejects before holding funds (`Initiated → Rejected`, final).

### Step 1 – Hold Funds (Local DB Transaction 1)
- `Payment Processing` starts **Tx 1** and calls `Accounts and Wallet` (`index.ts`) to lock the wallet row (`SELECT ... FOR UPDATE`), verify `available >= totalAmount`, append `CUSTOMER_AVAILABLE` `DEBIT` and `CUSTOMER_HELD` `CREDIT` (`352.50 EGP`), transition `Initiated → FundsHeld` (`PaymentStateService`), and write the synchronous `AuditRecord`.
- If balance is insufficient, Tx 1 rolls back cleanly and the payment moves to `Rejected` (`INSUFFICIENT_FUNDS`) with no ledger entry and no biller call.
- **Compensating action:** Once Tx 1 commits, only a new compensating business transaction (`Failed → Refunded` releasing the hold) can undo it.

### Step 2 – Call the Biller (Outside Any DB Transaction)
- Transition `FundsHeld → SentToBiller` is persisted before the external call.
- `Payment Processing` calls `Biller Integration` (`index.ts`), which invokes the biller adapter (`ElectroCo` JSON, `AquaCo` XML, `TopUpNet` async) using the unique `paymentRef` and a 10 s timeout.
- **Money-safety rule:** A biller payment submission is **never** retried blindly (`phase-2-plan.md` §6.1). Only inquiries, status re-queries, and notifications may retry; resubmission is only permitted with the exact same `biller_reference`.

### Step 3 – Handle the Biller Result
- **Successful result (confirmed within 10 s):** Proceed to **Step 4 (Confirm Payment)**.
- **Definitive failure (biller refuses with error code):** Run **Tx 2b (Compensation)** — transition `SentToBiller → Failed`, then `Failed → Refunded`, releasing the entire held amount (`bill + fee`, `Q13`) from `CUSTOMER_HELD` back to `CUSTOMER_AVAILABLE`, with a synchronous `AuditRecord` and no fee income or agent commission (`US-17`).
- **Unknown result (10 s timeout expires):** Run **Tx 2c** — transition `SentToBiller → Unknown` with **no ledger entries** (`352.50 EGP` remains in `CUSTOMER_HELD`). **Never** refunded automatically (`US-11`, `Q11`). Resolved later via scheduled status re-queries (`1, 5, 15 min`, `US-13`), async callback (`TopUpNet`, `US-14`), or nightly `Reconciliation` (`US-26`), which then triggers either Tx 2a (`Unknown → Completed`) or Tx 2b (`Unknown → Failed → Refunded`).

### Step 4 – Confirm Payment (Local DB Transaction 2a)
- `Payment Processing` starts **Tx 2a**, transitions `SentToBiller` (or `Unknown`) `→ Completed`, calls `Accounts and Wallet` to post `CUSTOMER_HELD` `DEBIT` (`-352.50`), `BILLER_PAYABLE` `CREDIT` (`+350.00`), `PAYLINK_FEE_INCOME` `CREDIT` (`+2.50`), and—if agent-assisted and `fee > 0` (`Q6`, `Q17`)—`COMMISSION_EXPENSE` `DEBIT` (`-1.00`) + `AGENT_WALLET` `CREDIT` (`+1.00`), plus the synchronous `AuditRecord`.
- Only **after** Tx 2a (or Tx 2b) commits are post-commit domain events emitted.

### Saga Compensation Table

| Saga Step | Action | Possible Failure | Compensation / Recovery |
|---|---|---|---|
| **Step 0: Pre-checks** | Idempotency, inquiry, fee quote, fraud checks | Conflict, disabled biller, bill not found, fraud/limit failure | Stop before hold; `Initiated → Rejected` (if payment created); no ledger entries |
| **Step 1: Hold funds (Tx 1)** | Lock wallet, debit available / credit held, `Initiated → FundsHeld`, audit | Insufficient funds or DB error | **DB Transaction Rollback** (no hold committed); mark `Initiated → Rejected` (`INSUFFICIENT_FUNDS`), no biller call |
| **Step 2: Biller call (no Tx)** | `FundsHeld → SentToBiller`, submit payment to biller via ACL | Biller refuses (definitive error) | **Compensating Action (Tx 2b):** `SentToBiller → Failed → Refunded`; release `bill + fee` hold to `CUSTOMER_AVAILABLE` + audit |
| **Step 2: Biller call (no Tx)** | Submit payment to biller via ACL | 10 s timeout / network silence | **No auto-compensation:** **Tx 2c** `SentToBiller → Unknown` (hold stays); resolve via status re-query (`1/5/15 min`), callback, or `Reconciliation` |
| **Step 4: Confirm payment (Tx 2a)** | `→ Completed`, settle ledger + fee + agent commission + audit | DB transaction failure / deadlock | **DB Transaction Rollback** (all confirmation writes abort together; payment remains `SentToBiller`/`Unknown` and hold stays intact for safe recovery) |

---

## 10. Transaction Boundaries

1. **No giant saga transaction:** A single PostgreSQL transaction never spans the external biller HTTP/SOAP call.
2. **Hold Tx (Tx 1):** `Payment Processing` starts the transaction through `PrismaService.runInTransaction` and passes its `TransactionContext` to owner interfaces. The transition `Initiated → FundsHeld`, `PaymentStateHistory` append, `LedgerEntry` hold postings, and synchronous `AuditRecord` commit atomically.
3. **Biller I/O (Outside Tx):** `FundsHeld → SentToBiller` is committed before calling `Biller Integration`; the 10 s timeout runs without holding any DB connection or wallet lock.
4. **Confirmation Tx (Tx 2a) / Compensation Tx (Tx 2b):** Each caller-owned transaction passes the same opaque `TransactionContext` to module operations. The final state transition (`→ Completed` or `→ Failed → Refunded`), `PaymentStateHistory` append, settlement or release `LedgerEntry` rows, and synchronous `AuditRecord` commit atomically.
5. **Post-Commit Events:** `PaymentCompleted`, `PaymentFailed`, and `PaymentRefunded` are published **only after** the database transaction commits, guaranteeing consumers never observe uncommitted or rolled-back payment states.

---

## 11. Event-Driven Side Effects (Orchestration vs. Choreography)

- **Orchestration (`Payment Processing`):** Owns the money-critical saga, explicit error codes, compensations, and transaction boundaries.
- **Choreography (`Notifications`, `Reconciliation`):** Subscribe to post-commit events (`PaymentCompleted`, `PaymentFailed`, `PaymentRefunded`).
  - `Notifications` renders SMS/push templates and retries delivery up to 3 times before marking `UNDELIVERED` (`US-22`, `US-23`, Hard Case 5). Notification failures **never** alter payment state (`Q16`).
  - `Reconciliation` tracks payment outcomes for daily settlement matching (`US-26`, Hard Case 7).
- **`AR4` Compatibility (without implementing `AR4`):** In `D3`, events are dispatched in-process (`@nestjs/event-emitter` / Observer). In `AR4` / `D5a` / `D5b`, the same post-commit event contracts can be persisted to a transactional outbox and delivered via a message broker without changing the orchestration or money-safety rules.

---

## 12. Consequences

### Positive
- Guarantees `NFR-1` atomicity on every money movement while keeping DB locks short and isolated from slow billers (`NFR-3`).
- Preserves `AR1` public interfaces (`index.ts`) and `AR3` single-owner table boundaries.
- Keeps `B1` (`fees-commissions`) and `B2` (`payment-processing` state machine) pure and unit-testable without a broker (`NFR-6`).
- Provides a clean seam for `AR4` broker evolution without rewriting the pay-bill saga.

### Negative / Trade-offs
- Requires an explicit transaction-context mechanism (`Q27`) so `Payment Processing` can start Tx 1 / Tx 2a / Tx 2b while `Accounts and Wallet` and `Audit Log` join the same transaction without leaking ORM internals across module boundaries.
- Until `AR4` adds a transactional outbox, an in-process crash between DB commit and in-process event dispatch could drop a notification event (acceptable for `D3`, resolved in `AR4`/`D5a`).

---

## 13. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Holding a DB transaction across a slow biller call | Enforced by Tx 1 / Tx 2 split; code reviews and integration tests verify biller calls run outside DB transactions. |
| Duplicate callbacks or retries double-charging or double-refunding | `PaymentStateMachine` (`B2`) refuses illegal transitions out of `Completed`/`Refunded`, and `Idempotent Consumer` (`C5`) deduplicates callbacks. |
| Transaction-context coupling across modules (`Q27`) | Resolved: `shared/db` owns the ORM-agnostic `TransactionContext` and helpers backed by Prisma `$transaction`; repositories unwrap it internally. |

---

## 14. Status & Open Questions

- **Status:** `Proposed` (Q27 resolved; AR4 broker/outbox decision remains open).
- **Resolved Q27 (2026-12-16):** `Payment Processing` owns the application transaction boundary and uses `PrismaService.runInTransaction`, backed by Prisma `$transaction`. It passes the opaque `TransactionContext` through public module operations; `Accounts and Wallet` joins it. `withTransaction(existingTx, fn)` uses the supplied context or opens a new transaction when none is supplied. No ORM type crosses the module port.
- **Open Question 2 (`AR4`):** Confirm whether `AR4` introduces a transactional outbox table owned by `Payment Processing` alongside the message broker (RabbitMQ vs. BullMQ) for `D5a`/`D5b`.
