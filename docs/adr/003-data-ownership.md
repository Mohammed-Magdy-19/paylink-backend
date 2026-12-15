# ADR-003: Data Ownership

| Field | Value |
|---|---|
| **Status** | Proposed (team meeting required before Accepted) |
| **Date** | 2026-12-15 |
| **Task** | AR3 |
| **Owner** | Mahmoud |
| **Reviewers** | Adham (Track B); Mohammed (Architecture lead) |
| **Related NFRs and stories** | NFR-1, NFR-4, US-05, US-09–US-12, US-20, US-25, US-29, US-30 |
| **Related diagram** | [arch-data-ownership.mmd](../design/diagrams/arch-data-ownership.mmd) |
| **Scope boundary** | Module communication details remain for ADR-002 (AR2); this ADR does not choose a communication mechanism. |

---

## 1. Context

PayLink stores customer money and depends on external billers. Data ownership must make it clear which module can change each table without breaking money invariants or making a new biller a change across the application.

- **NFR-1 / correctness:** the funds hold and its payment state change, and every later payment state change with its ledger entries, must commit in one ACID database transaction. A single database is the proposed boundary; multiple independent writers or databases must not split that invariant.
- **NFR-4 / modifiability:** adding a biller must change only Biller Integration and configuration. This ADR interprets “touches” as application-code changes; the team must confirm whether catalog seed/data changes are also in scope.
- **AGENTS.md rules 7, 8 and 11:** modules use another module only through its public `index.ts` and do not read its tables; state and ledger changes commit together; wallet balances and ledger data are never cached.

The plan's proposal is one PostgreSQL database with one owner per table, ID-only references between modules, no cross-module joins in code, and owner query interfaces for reads. This is a proposal for the 20-minute meeting, not an accepted decision.

### A2 schema evidence

The merged A2 migrations create 20 tables, matching the 20 entities in `er-diagram.mmd`. This ADR and its diagram use the ER entity names exactly; the physical migration names are plural snake case. The migrations also define:

- Required and query indexes, including payment reference and account/idempotency uniqueness; customer-payment and wallet-ledger history; payment state history; unknown payments; due retry attempts; callback, notification, settlement, reconciliation, refund and audit lookups.
- Database append-only guards against `UPDATE` and `DELETE` on `ledger_entries`, `payment_state_history` and `audit_records`.
- Foreign keys across module ownership boundaries. The decision below preserves these constraints in the single-database design without granting a module access to another module's rows.

The live migration code uses TypeORM `QueryRunner`/`EntityManager` APIs. The ownership model is ORM-agnostic. The conflict with Prisma references elsewhere is recorded as OPEN in Q28; this ADR does not change those sources or packages.

## 2. Options Considered

The qualitative ratings below are **Assumptions**, not measured results. Delivery-risk ratings assume four people and three weeks, as in plan §5.1. Compose-weight ratings assume one runnable service/database per module for option C.

| Criterion | A. Shared schema, any module may read any table | B. One PostgreSQL database, one owner per table, public owner interfaces | C. Database per module/service |
|---|---|---|---|
| **NFR-1: correctness** | Medium risk: one database can provide ACID, but arbitrary writers can bypass ledger/state invariants. | Strongest fit: the payment workflow can use one database transaction while one module owns each write. | Weak fit: state and ledger span databases; distributed coordination or a saga cannot provide the required single ACID commit. |
| **NFR-4: modifiability** | Weak: a new biller can lead to changes in catalog, payment, reporting and integration code. | Strong: a new adapter stays in Biller Integration; catalog/config data is reached through owner interfaces. | Potentially strong for adapter code, but more service contracts and operational changes are involved. |
| **Migration simplicity** | Simplest initially: one shared schema and unrestricted queries. Ownership and later changes become hard to reason about. | Moderate: one migration stream and database, with explicit ownership and cross-owner FKs. | Lowest: multiple schemas/databases, migration ordering and compatibility must be coordinated. |
| **Reporting needs** | Easiest SQL joins for Reconciliation and support search. | More interface calls or a query aggregator; no cross-module joins in application code. Light CQRS is Stretch. | Hardest: distributed reads and aggregation across databases. |
| **Readiness for a service split** | Low: direct table coupling makes extraction expensive. | Medium: ownership and public interfaces create seams; shared database/FKs still need migration. | High: isolation is present from the start. |
| **Delivery risk (4 people, 3 weeks)** | Low initially, but ownership drift and data-invariant risk grow. | Medium: interface and transaction coordination require discipline but are bounded. | High: distributed transaction and operations burden exceeds the project window. |
| **Docker Compose weight** | Low: one application and one PostgreSQL service. | Low: one application and one PostgreSQL service. | High: multiple application/database services, health checks and configuration. |

### Option A — one shared schema, unrestricted access

- **Pros:** simplest initial SQL and migrations; simplest multi-table support and reconciliation queries; a single database can use ACID transactions (**NFR-1**).
- **Cons:** any module can become a writer or reader of any table, weakening invariants and making table changes risky. A biller change can leak into unrelated code (**NFR-4**). Ownership is difficult to enforce and a future service split is costly.

### Option B — one database, exact ownership, public interfaces (proposed)

- **Pros:** preserves a single database transaction for payment state and ledger changes (**NFR-1**); constrains biller-specific changes to Biller Integration plus configuration (**NFR-4**); keeps migrations and Compose light; owner query interfaces support reporting without foreign-table reads.
- **Cons:** report/search queries require API composition and careful owner interfaces; transaction context must join module-owned writes into one database transaction; cross-module FKs remain a future split concern. These add moderate coordination and test work.

### Option C — database per module/service

- **Pros:** strongest deployment and data isolation, with the clearest initial service-split path; Biller Integration can be deployed independently (**NFR-4**).
- **Cons:** payment state and ledger writes cannot share one local ACID transaction across databases (**NFR-1**); reconciliation and support queries need distributed aggregation; migrations, Compose health and operations multiply. Delivery risk is high for this team and schedule.

## 3. Patterns Considered

| Pattern | Classification | Relation to this proposal |
|---|---|---|
| Append-only (Event Sourcing principle) | **Core** | Keep the A2 append-only guards for `LEDGER_ENTRY`, `PAYMENT_STATE_HISTORY` and `AUDIT_RECORD`. Accounts and Wallet is the sole ledger writer. |
| Event Sourcing (full) | **Considered — rejected** | The append-only ledger, payment history and audit record provide audit evidence without rebuilding all state from events. Full rebuild and schema-evolution cost is too high for the three-week delivery window. |
| External Configuration Store | **Core** | `CONFIG_ENTRY` belongs to Shared Kernel / `shared/config`; limits, fees, timeouts and retry settings remain runtime configuration rather than module-owned constants. |
| Index Table | **Core** | Keep the A2 indexes and unique constraints needed by owner queries, idempotency, due retries and reporting. An index is not permission to read another owner's table. |
| CQRS (light) | **Stretch (B5)** | Reconciliation and support search can compose owner query interfaces. A dedicated read/query composition is considered only if B5 remains in scope and time permits. |
| Materialized View | **Stretch** | Consider only if D7 shows ledger `SUM` or report queries miss the performance target; never replace the ledger as source of truth. |
| Cache-Aside | **Stretch** | Could be considered for configuration or catalog reads if measured bottlenecks justify it. Never cache wallet balances or ledger data. |
| Replication | **Considered** | Read replica/reporting and multi-zone database are not needed in local Compose; revisit with measured availability/reporting needs (AR6/AR7). |
| Sharding by `account_id` | **Considered** | The plan says one PostgreSQL node should handle the 100 payments/s target. This is an **Assumption** until D7/AR6 provide load evidence; do not shard now. |

## 4. Decision (Proposed)

Choose **Option B** for the Phase 2 modular monolith: one PostgreSQL database, exactly one owner for every A2 table, and module-to-module access only through the owner's public `index.ts`. Cross-module references carry IDs; application code does not join tables owned by different modules. Each table has one writer. Read-only access is also through the owner, never through a direct foreign-table query.

### Table-to-module ownership map

All 20 A2/ER tables are assigned once. `Fraud Checks` currently owns no A2 table.

| Owner | ER table names |
|---|---|
| **Accounts and Wallet** | `ACCOUNT`, `WALLET`, `LEDGER_ENTRY` |
| **Biller Catalog** | `BILLER`, `BILLER_SERVICE`, `BILLER_FIELD` |
| **Payment Processing** | `PAYMENT`, `PAYMENT_STATE_HISTORY`, `IDEMPOTENCY_RECORD`, `REFUND_REQUEST` |
| **Biller Integration** | `BILLER_CALLBACK`, `RETRY_ATTEMPT` |
| **Fees and Commissions** | `FEE_RULE`, `PROMOTION` |
| **Notifications** | `NOTIFICATION_TEMPLATE`, `NOTIFICATION` |
| **Fraud Checks** | *(no table in A2)* |
| **Reconciliation** | `SETTLEMENT_FILE`, `RECONCILIATION_ITEM` |
| **Shared Kernel** | `AUDIT_RECORD` (`shared/db` audit repository); `CONFIG_ENTRY` (`shared/config`) |

### Ownership rules and named ambiguities

| Data/table | Owner and write rule |
|---|---|
| Ledger entries | **Accounts and Wallet** is the only writer of `LEDGER_ENTRY`. It appends entries only; it never edits or deletes them. `PAYMENT` is owned by Payment Processing; the ledger's payment reference is an ID, not permission to read payment rows. |
| Payment state and history | **Payment Processing** owns `PAYMENT` and the append-only `PAYMENT_STATE_HISTORY`; only legal transitions in `state-transitions.md` are recorded. |
| API idempotency | **Payment Processing** owns `IDEMPOTENCY_RECORD` and the idempotency key on `PAYMENT`; one owner handles key reservation and payment association. |
| Audit log | **Shared Kernel / `shared/db` audit repository** owns `AUDIT_RECORD`. Modules submit audit facts through that public service; they do not write the table directly. Its append-only trigger remains in force. |
| Configuration | **Shared Kernel / `shared/config`** owns `CONFIG_ENTRY` and its writes. Modules consume typed configuration through the public config interface. |
| Retry history/jobs | **Biller Integration** owns existing `RETRY_ATTEMPT`. The plan's C4 row names a future `retry_jobs` table, absent from A2; if C4 adds it, Biller Integration owns it. **OPEN:** C4 must decide whether to add `retry_jobs` or use/extend `RETRY_ATTEMPT`, and reconcile the names. |
| `processed_events` | No such table exists in A2. **Proposed owner: Biller Integration** for the C5 callback-deduplication use case only; its existing callback state is in `BILLER_CALLBACK`. **OPEN:** AR4/D5a/D5b must decide where broker-consumer deduplication is stored; it must not turn this integration-owned table into a shared write surface. |
| Outbox | No outbox table exists in A2. If AR4 selects a transactional outbox, **Payment Processing** owns the producer's outbox and its writes in the payment transaction. **OPEN:** AR4 confirms whether the table is needed, its exact shape/name and its migration task. |
| Fraud inputs and reports | Fraud Checks owns no A2 table. It requests account/payment facts through Accounts and Wallet / Payment Processing interfaces. Reconciliation and support search likewise call owner query interfaces and compose results; no code performs cross-module joins. Light CQRS remains Stretch. |

### Transaction boundary and cross-module foreign keys

**Proposed boundary owner:** Payment Processing owns the application transaction boundary for the payment state change and corresponding ledger entries. It starts the transaction; Accounts and Wallet's public ledger operation joins the caller's transaction and must not start, commit or roll back an independent transaction. The state transition and ledger append either commit together or both roll back. Where an audit write belongs to that use case, it must join the same transaction, consistent with the proposed architecture pack.

The ownership rule is ORM-agnostic. In the current TypeORM migration/runtime, a caller can pass the transaction-scoped `QueryRunner`/`EntityManager` context to the owner's public operation. The exact public interface and context-passing mechanism are **OPEN for ADR-002 (AR2)**; this ADR does not choose direct calls, events or another module-communication design.

**Proposed FK policy:** retain the database-level foreign keys already present across module boundaries while PayLink uses one PostgreSQL database. They protect referential integrity and support NFR-1. A foreign key does not grant application code cross-module read or write access, and does not permit a cross-module join. The cost is tighter schema coupling during a future service split. **OPEN for the meeting:** confirm retaining these constraints for this phase and decide whether any should be removed as an explicit service-split migration.

## 5. Consequences

### Positive

- One ACID database boundary supports the NFR-1 state-plus-ledger invariant without a distributed transaction.
- One writer and a public owner interface make module boundaries reviewable and support the NFR-4 “new biller” change boundary.
- Existing A2 tables, indexes, uniqueness constraints, append-only triggers and cross-table FKs can be retained; ownership does not require an immediate migration rewrite.
- Reconciliation and support search can read broadly through owner query interfaces without foreign-table reads or application-level cross-module joins.

### Costs, migration and test impact

- **A3 (Accounts):** account and wallet CRUD belongs to Accounts and Wallet. Registration and blocking tests should prove other modules consume account data through the public interface; no direct reads of `accounts` or `wallets`.
- **A4 (Wallet and ledger):** ledger writes are exclusive to Accounts and Wallet. Tests must cover append-only rejection, derived balances, and rollback when either the state change or ledger append fails. The payment integration test must prove both changes share one transaction and concurrency locking still prevents overdraw.
- **B0 (Biller Catalog):** Biller Catalog alone owns biller/service/field rows. Payment Processing and Biller Integration use catalog public queries; adding a biller must not require Biller Catalog code changes unless the team confirms that NFR-4 includes more than integration/configuration code.
- A2 already has the required indexes and append-only triggers. No migration changes are part of AR3. The missing future tables (`retry_jobs`, `processed_events`, outbox) require named owners and migration decisions before their respective tasks; do not imply that they are in the 20-table A2 schema.
- Query composition can add latency and more tests. If measured needs justify it, B5 may introduce light CQRS; Materialized Views and replication remain contingent on measured evidence.
- Retaining cross-module FKs improves integrity now but delays independent service databases; extraction will require coordinated migration and application changes.

## 6. Assumptions and Open Questions

### Assumptions to validate

1. **NFR-4 scope:** “touches only Biller Integration and configuration” means application-code changes, not necessarily writing biller catalog seed/configuration data. Validate with C6 and the team.
2. **Qualitative option ratings:** the relative migration, reporting, delivery-risk and Compose ratings in §2 are team estimates, not measured results.
3. **Single-node capacity:** the plan's claim that one PostgreSQL node can handle 100 payments/s remains unverified until D7/AR6.

### Open items for the 20-minute team meeting

1. **Q25 — owner map:** ratify the proposed one-owner assignments for all 20 tables, including the Shared Kernel ownership of audit/configuration and zero A2 tables for Fraud Checks.
2. **Q26 — foreign keys:** ratify retaining cross-module FKs for this single-database phase, with removal considered only as a deliberate service-split migration.
3. **Q27 — transaction scope:** ratify Payment Processing as the application transaction-boundary owner and settle the shared transaction context in AR2; this ADR does not decide the module communication mechanism.
4. **Q28 — ORM sources:** the user directs this ADR to treat TypeORM as authoritative for the current task (phase-2-plan §7.2, merged A2 migrations and `app/package.json`) and to stay ORM-agnostic. The repository still says Prisma 7 in `.agents/rules/libraries.md` and ADR-001. **OPEN:** Mohammed, Architecture lead, must reconcile those sources at the meeting. Do not edit ADR-001, the library rule or package manifests in AR3.
5. **Future table names/owners:** decide whether C4 creates `retry_jobs` or extends `RETRY_ATTEMPT`; confirm `processed_events` ownership is limited to C5 callbacks and define consumer-owned dedupe storage for D5a/D5b; decide in AR4 whether an outbox exists and confirm Payment Processing ownership if it does.
6. **Reporting and NFR-4 interpretation:** confirm owner-query needs for Reconciliation/support and whether catalog seed changes are compatible with NFR-4.

## 7. Related requirements

- [NFR-1 — correctness](../requirements.md#7-non-functional-requirements-measurable): no double charges or negative balances under duplicate and concurrency tests; assert ledger sum and balance.
- [NFR-4 — modifiability](../requirements.md#7-non-functional-requirements-measurable): adding a biller touches only Biller Integration and configuration.
- [AR3 traceability and proposed decisions Q25–Q28](../requirements.md#9-questions-and-ambiguities-with-decisions).
