# PayLink Pattern Catalogue

## 1. Document Purpose and Scope

This catalogue documents all **Core Design Patterns**, **Cloud and Distributed Patterns**, **Stretch Patterns**, **Considered (Unbuilt) Patterns**, and **Evidence / Implementation Gaps** across the entire PayLink Phase 2 backend (`Tracks A, B, C, D`, and `AR`). Every entry is grounded in verified workspace source files, test suites, ADRs, and architecture specs. It complements [distributed-patterns.md](distributed-patterns.md) without modifying it.

---

## 2. Project Architecture Overview

PayLink is a **Pragmatic Hybrid Modular Monolith** (`ADR-001` / `AR1`) built on Node.js 22+, NestJS 10, TypeScript 5.7, Prisma 7 + PostgreSQL 18, RabbitMQ (`amqplib`), and `cockatiel`:

- **Eight Domain Modules** under `app/src/modules/` communicating strictly through their public `index.ts` barrel (`@modules/<name>`, enforced by `app/.dependency-cruiser.cjs`): `accounts-wallet`, `biller-catalog`, `payment-processing`, `biller-integration`, `fees-commissions`, `fraud-checks`, `notifications`, and `reconciliation`.
- **Single-Database Ownership (`ADR-003` / `AR3`):** 20 PostgreSQL tables with one module owner per table, cross-module references by ID only, and an ORM-agnostic `TransactionContext` (`app/src/shared/db/transaction-context.ts`).
- **Hybrid Communication (`ADR-002` / `AR2`, `ADR-004` / `AR4`):** Synchronous orchestrated Saga on the money path (`Hold Tx` → external biller call outside DB tx → `Confirm`/`Compensate` Tx) paired with transactional outbox + RabbitMQ post-commit choreography for `notifications` and `reconciliation`.

---

## 3. Pattern Classification and Definitions

| Classification | Definition (per `docs/phase-2-plan.md` §6 and `docs/patterns/distributed-patterns.md`) |
|---|---|
| **Core** | Required by a hard case, NFR, or explicit project requirement, and actually implemented with supporting tests. |
| **Stretch** | Documented as optional (implemented only with slack) or implemented beyond minimum requirements. |
| **Considered** | Evaluated in `docs/phase-2-plan.md` §6.4 or ADRs (`001`–`004`), explicitly rejected or deferred, and not built. |
| **Missing** | Required by the plan or NFRs, but not implemented, implemented via a different pattern, or lacking runtime/failure-mode test evidence. |

---

## 4. Core Design Patterns

### 4.1 Strategy (Fee Calculation)

- **Category / Status:** Behavioral (GoF) · **Core** (Implemented) · **Task:** `B1` (Adham)
- **Problem & Fit:** Service fees vary by service type (fixed, percentage with minimum, tiered) and temporary biller promotions without a central `if/else` chain (`US-16`, `NFR-10`).
- **Implementation:** `FeeStrategy` interface and `FeeStrategyResolver` dispatch to `FixedFeeStrategy`, `PercentageFeeStrategy`, `TieredFeeStrategy`, and `PromotionFeeStrategy`; `FeeCalculatorService` orchestrates promotion override and `calculateAgentCommission` using `Money` (`decimal.js`, half-up rounding).
- **Files:** `app/src/modules/fees-commissions/domain/fee-strategy.ts`, `fixed-fee.strategy.ts`, `percentage-fee.strategy.ts`, `tiered-fee.strategy.ts`, `promotion-fee.strategy.ts`, `application/fee-strategy.resolver.ts`, `application/fee-calculator.service.ts`.
- **Tests:** `app/tests/modules/fees-commissions/domain/fee-strategies.spec.ts`, `application/fee-calculator.spec.ts`, `api/fees-commissions.module.spec.ts`.
- **Trade-offs:** Adding a new fee model requires adding a strategy class and registering it in `FEE_STRATEGIES`; strategy parameters are validated at runtime against `ConfigService`.

### 4.2 State (Payment Lifecycle State Machine)

- **Category / Status:** Behavioral (GoF) · **Core** (Implemented) · **Task:** `B2` (Adham; note authored per plan)
- **Problem & Fit:** Enforces the 8 legal payment states (`Initiated`, `FundsHeld`, `SentToBiller`, `Completed`, `Failed`, `Unknown`, `Refunded`, `Rejected`), prevents illegal transitions (such as auto-refunding `Unknown` or mutating final states), and records append-only state history (`US-11`, `NFR-1`).
- **Implementation:** `PaymentStateMachine.assertTransition` validates `(from, to, event)` against `ALLOWED_TRANSITIONS`; `Payment` entity appends `PaymentStateHistoryEntry` records; `PaymentStateService` and `PayBillService` persist state + history atomically.
- **Files:** `app/src/modules/payment-processing/domain/payment-status.ts`, `payment-transition-event.ts`, `payment-state-machine.ts`, `payment-state.entity.ts`, `payment-state-history-entry.ts`, `application/payment-state.service.ts`.
- **Tests:** `app/tests/modules/payment-processing/domain/payment-state-machine.spec.ts`, `application/payment-state.service.spec.ts`, `domain/domain-purity.spec.ts`.
- **Trade-offs:** Pure TypeScript domain state machine stays framework-free, while persistence adapters (`PrismaPaymentProcessingRepository` / `InMemoryPaymentProcessingRepository`) must stay aligned with legal transitions.

### 4.3 Chain of Responsibility (Fraud Checks)

- **Category / Status:** Behavioral (GoF) · **Core** (Implemented) · **Task:** `B3`, `B4b` (Adham)
- **Problem & Fit:** Evaluates five ordered pre-hold business rules (`payment.single.min`, `payment.single.max`, daily limit in `Africa/Cairo`, 60 s velocity limit, blocked account) and short-circuits on the first violation (`US-18`, `US-19`, `US-21`).
- **Implementation:** `FraudCheckHandler` / `BaseFraudCheckHandler` linked by `FraudCheckChain` across `MinimumAmountHandler` → `MaximumAmountHandler` → `DailyLimitHandler` → `VelocityHandler` → `BlockedAccountHandler`, invoked by `FraudChecksService` inside Tx 1 after wallet row locking.
- **Files:** `app/src/modules/fraud-checks/domain/fraud-check.handler.ts`, `fraud-check-chain.ts`, `domain/handlers/*.ts`, `application/fraud-checks.service.ts`.
- **Tests:** `app/tests/modules/fraud-checks/domain/fraud-check-chain.spec.ts`, `application/fraud-checks.service.spec.ts`, `app/tests/modules/payment-processing/application/pay-bill-fraud.spec.ts`.
- **Trade-offs:** Order of handlers is explicit and extensible via `FRAUD_HANDLERS`, but `VelocityBlockStore` currently uses `InMemoryVelocityBlockStore` in `FraudChecksModule` (not yet persisted to PostgreSQL across restarts).

### 4.4 Adapter + Factory + Decorator (Biller Integration & Wallet Persistence)

- **Category / Status:** Structural + Creational (GoF) · **Core** (Implemented) · **Tasks:** `C2a`, `C2b`, `C6`, `C7`, `A4` (Motaz, Mahmoud)
- **Problem & Fit:** Unifies heterogeneous biller protocols (ElectroCo v1/v2 JSON, AquaCo SOAP/XML, TopUpNet async, TestBiller, Fake) behind `BillerAdapter` (`NFR-4`), and decouples `accounts-wallet` domain/application ports from Prisma 7 (`ADR-003`).
- **Implementation:** `BillerAdapter` port + `BillerAdapterFactory` (`RegistryBillerAdapterFactory`) + `createBillerAdapters` factory function wrapping `ElectroCoAdapter`, `ElectroCoV2Adapter`, `AquaCoAdapter`, `TopUpNetAdapter`, and `TestBillerAdapter` in `ResilientBillerAdapter` (Decorator). In `accounts-wallet`, `PrismaWalletRepository` and `PrismaAccountsRepository` adapt `WalletRepository` and `AccountsRepository`.
- **Files:** `app/src/modules/biller-integration/ports/biller-adapter.port.ts`, `biller-adapter-factory.port.ts`, `application/registry-biller-adapter-factory.ts`, `application/create-biller-adapters.ts`, `resilience/resilient-biller-adapter.ts`, `infrastructure/{electroco,aquaco,topupnet,testbiller,fake-biller-adapter.ts}`; `app/src/modules/accounts-wallet/infrastructure/prisma-wallet.repository.ts`.
- **Tests:** `app/tests/biller-integration/biller-adapter-factory.spec.ts`, `electroco-adapter.spec.ts`, `electroco-v2-adapter.spec.ts`, `aquaco-adapter.spec.ts`, `topupnet-adapter.spec.ts`, `test-biller-proof.spec.ts`, `fake-biller-adapter.spec.ts`.
- **Trade-offs:** Isolates wire DTOs (`*.dto.ts`) behind the ACL (verified by `acl-boundary.spec.ts`), at the cost of per-biller mapping classes.

### 4.5 Observer / Publish-Subscribe (Notifications & Post-Commit Events)

- **Category / Status:** Behavioral (GoF) · **Core** (Implemented) · **Tasks:** `D3`, `D5a`, `D5b` (Mohammed)
- **Problem & Fit:** Decouples SMS/Push notifications and reconciliation from payment transaction commits so notification failures never roll back or alter payment state (`US-22`, `US-23`, `AGENTS.md` rule 6).
- **Implementation:** In-process `@OnEvent('payment.completed' | 'payment.failed' | 'payment.refunded')` handlers in `NotificationEventListener` wrap `NotificationsService` in `try/catch` isolation; `D5a`/`D5b` extend this across processes via `OutboxRelayService` → RabbitMQ `paylink.events` topic exchange → `NotificationBrokerConsumer` and `ReconciliationBrokerConsumer`.
- **Files:** `app/src/modules/notifications/application/notification-event.listener.ts`, `notifications.service.ts`, `notification-broker.consumer.ts`; `app/src/modules/reconciliation/application/reconciliation-broker.consumer.ts`.
- **Tests:** `app/tests/modules/notifications/notifications.spec.ts`, `broker-notifications.spec.ts`, `app/tests/modules/reconciliation/broker-reconciliation.spec.ts`.
- **Trade-offs:** Eventual consistency for side effects; requires idempotent consumers (`processed_events`) when delivered over RabbitMQ.

### 4.6 Command (Retries — Planned vs. Actual Scheduler-Agent-Supervisor)

- **Category / Status:** Behavioral (GoF) · **Implemented as Scheduler-Agent-Supervisor (not explicit GoF `Command` interface)** · **Task:** `C4` (Motaz)
- **Observation:** `docs/design/specs/pattern-plan.md` lists `Command` for retries (`US-13`), but `RetrySchedulerService` (`app/src/modules/payment-processing/application/retry-scheduler.service.ts`) implements **Scheduler-Agent-Supervisor** directly using persisted `RetryAttemptRecord` rows (`retry_attempts` table) and `pg_try_advisory_xact_lock`, without a separate GoF `Command` / `Invoker` hierarchy.

---

## 5. Cloud and Distributed Patterns

| Pattern | Classification | Task(s) | Implementation Summary & Primary Files |
|---|---|---|---|
| **Anti-Corruption Layer (ACL)** | **Core** | `C2a`, `C2b`, `C6`, `C7` | Canonical `BillerAdapter` models isolate raw JSON/XML/HMAC DTOs (`app/src/modules/biller-integration/`). |
| **Saga (Orchestrated)** | **Core** | `B4a`, `B4b`, `C3`, `AR2` | `PayBillService` coordinates Hold Tx → external `adapter.pay` → Confirm Tx or Release-Hold Compensation (`app/src/modules/payment-processing/application/pay-bill.service.ts`). |
| **Choreography & Publisher-Subscriber** | **Core** | `D3`, `D5a`, `D5b` | Post-commit `EventEmitter2` and RabbitMQ `paylink.events` topic exchange (`app/src/shared/events/`, `notifications/`, `reconciliation/`). |
| **Transactional Outbox** | **Core** | `D5a`, `D5b` | `OutboxRepositoryPort` (`PrismaOutboxRepository` / `InMemoryOutboxRepository`) + `OutboxRelayService` polling `outbox_events` (`app/src/shared/events/`). |
| **Idempotency (API & Consumer)** | **Core** | `B4a`, `C5`, `D5a`, `D5b` | `idempotency_records` unique `(account_id, idempotency_key)` + 24 h TTL + SHA-256 payload hash (`PayBillService`); `PaymentCallbackRepository` (`C5`); `ProcessedEventStorePort` (`D5a`/`D5b`). |
| **Circuit Breaker** | **Core** | `C2b` | Per-biller `cockatiel` `ConsecutiveBreaker` in `ResilientBillerAdapter` refusing `pay()` before calling inner adapter when open. |
| **Bulkhead & Semaphore** | **Core** | `C2b`, `D5a` | Per-biller `cockatiel` `bulkhead(maxConcurrent, queueSize)` + dedicated HTTP `Agent` (`maxSockets`); separate `notifications-worker` and `reconciliation-worker` containers in `docker-compose.yml`. |
| **Retry (Bounded, Non-Payment)** | **Core** | `C2b`, `C4`, `D3` | `ResilientBillerAdapter` retries `inquiry`/`queryStatus` only; `RetrySchedulerService` re-queries `Unknown` at 1, 5, 15 min; `NotificationsService` retries 3 times then `UNDELIVERED`. |
| **Timeout** | **Core** | `C2b`, `B4a`, `C4` | Per-biller HTTP `timeoutMs` via `createBillerHttp`; timeouts map to `UNKNOWN` (`202` + status URL), never auto-refunded. |
| **Queue-Based Load Leveling** | **Core** | `D5a`, `D7` | Outbox → RabbitMQ `notifications.queue` decouples payment latency from slow SMS delivery. |
| **Competing Consumers** | **Core** | `D5a` | `notifications-worker` (`app/src/worker.main.ts`) with `prefetch(1)` + `processed_events` deduplication. |
| **Quarantine (DLQ & Malformed Lines)** | **Core** | `D5a`, `A7`, `D5b` | `paylink.dlx` / `paylink.dlq` after 3 failed deliveries (`app/src/shared/events/rabbitmq-topology.ts`); `SettlementValidator` quarantines malformed CSV lines without failing the batch. |
| **Claim Check** | **Core** | `A7`, `D5b` | `FileSystemSettlementPayloadStore` stores CSV on shared `settlements` volume; `settlement.ready` carries `{ fileId, checksum, path }` only. |
| **Pipes and Filters** | **Core** | `A7` | `ReconciliationPipelineService` executes `SettlementParser` → `SettlementValidator` → `SettlementMatcher` → `SettlementClassifier` → `SettlementReporter`. |
| **Scheduler-Agent-Supervisor** | **Core** | `C4` | `RetrySchedulerService` tracks `retry_attempts` and transitions to `AWAITING_RECONCILIATION` after 3 failures. |
| **Leader Election (Advisory Lock)** | **Core** | `C4`, `A7`, `D5b` | PostgreSQL `pg_try_advisory_xact_lock` in `PrismaRetryAttemptRepository` and `PrismaReconciliationLockRepository`. |
| **Locking (Pessimistic Row Lock)** | **Core** | `A5`, `B4b` | `PrismaWalletRepository.lockWallet` executes `SELECT id FROM wallets WHERE id = ... FOR UPDATE` inside Tx 1. |
| **Append-Only Ledger & Audit** | **Core** | `A2`, `A4`, `A6`, `B2` | PostgreSQL triggers block `UPDATE`/`DELETE` on `ledger_entries`, `payment_state_history`, and `audit_records` (`app/prisma/migrations/0000000000000_init/migration.sql`). |
| **Index Table** | **Core** | `A2`, `AR3` | Unique and composite indexes on `payments`, `idempotency_records`, `ledger_entries`, `retry_attempts`, `audit_records`. |
| **External Configuration Store** | **Core** | `A1`, `D6` | `ConfigService` + `PostgresConfigStore` reading `config_entries` (`app/src/shared/config/`). |
| **Asynchronous Request-Reply** | **Core** | `B4a`, `C4`, `C5` | `POST /payments` returns `202` with `statusUrl` (`/payments/:reference`) for `SentToBiller` / `Unknown`. |
| **Gateway Offloading (In-App)** | **Core** | `A3`, `D4` | `GatewayIdentityMiddleware`, `RolesGuard`, `@Roles()`, `createValidationPipe`, `nestjs-pino` correlation IDs, `@nestjs/swagger` OpenAPI. |
| **Strangler Fig (Light)** | **Core** | `C7` | `ElectroCoAdapter` (v1) kept alongside `ElectroCoV2Adapter` (v2), switched via `BILLER_ELECTROCO_API_VERSION`. |
| **Health Endpoint Monitoring & Rolling Rollback** | **Core** | `C1`, `D2`, `D6` | `HealthController` (`GET /health`, `GET /health/ready`) + mock biller health + `scripts/deploy.cjs` rollback to `PREV_TAG` (`HEAD~1` in `.github/workflows/ci.yml`). |
| **Graceful Shutdown** | **Core** (Technique) | `A2`, `D5a` | `PrismaService.onModuleDestroy` closes Prisma + `pg` pool; `OutboxRelayService.onModuleDestroy` clears polling timer; `RabbitmqEventPublisher.onModuleDestroy` closes AMQP channel/connection. |

---

## 6. Pattern-to-Module Mapping

| Module / Shared (`app/src/`) | Implemented Patterns |
|---|---|
| `shared/auth`, `shared/validation`, `shared/logging`, `shared/openapi` | Gateway Offloading (In-App), Layer-1 DTO Validation |
| `shared/config` | External Configuration Store |
| `shared/db` | Append-Only Audit Trail, Unit-of-Work `TransactionContext`, Graceful Shutdown |
| `shared/events` | Transactional Outbox, Publisher-Subscriber, Quarantine (`paylink.dlx`/`paylink.dlq`), Idempotent Consumer (`processed_events`) |
| `modules/accounts-wallet` | Append-Only Ledger, Pessimistic Locking (`SELECT ... FOR UPDATE`), Adapter (`PrismaWalletRepository`, `PrismaAccountsRepository`) |
| `modules/biller-catalog` | Dynamic Catalog Validation (`CatalogFieldValidator`) |
| `modules/fees-commissions` | Strategy (`FeeStrategy` + `FeeStrategyResolver`) |
| `modules/fraud-checks` | Chain of Responsibility (`FraudCheckChain`) |
| `modules/payment-processing` | State (`PaymentStateMachine`), Saga (Orchestrated), Idempotency (`idempotency_records`), Asynchronous Request-Reply, Scheduler-Agent-Supervisor + Leader Election (`C4`), Idempotent Callback Consumer (`C5`) |
| `modules/biller-integration` | Adapter, Factory, Decorator (`ResilientBillerAdapter`), Circuit Breaker, Bulkhead, Retry (reads only), Timeout, ACL, Strangler Fig (`C7`) |
| `modules/notifications` | Observer (`NotificationEventListener`), Choreography, Competing Consumers, Idempotent Consumer, Retry, Quarantine |
| `modules/reconciliation` | Pipes and Filters, Claim Check, Quarantine, Leader Election, Choreography |

---

## 7. Pattern-to-Task Mapping

| Track | Task(s) | Patterns Covered |
|---|---|---|
| **A (Wallet & Data)** | `A1`–`A7` | External Config Store (`A1`), Index Table + Append-Only DB Guards (`A2`), Gateway Offloading (`A3`), Append-Only Ledger (`A4`), Locking (`A5`), Append-Only Audit (`A6`), Pipes & Filters + Claim Check + Quarantine + Leader Election (`A7`) |
| **B (Payment Core)** | `B0`–`B5` | Dynamic Catalog Validation (`B0`), Strategy (`B1`), State (`B2`), Chain of Responsibility (`B3`), Saga + Idempotency + Async Request-Reply (`B4a`/`B4b`), Refund Compensation & Support Search (`B5`) |
| **C (Billers)** | `C1`–`C7` | Mock Health (`C1`), Adapter + Factory + ACL (`C2a`), Circuit Breaker + Bulkhead + Retry + Timeout (`C2b`), Saga Compensation (`C3`), Scheduler-Agent-Supervisor + Advisory Lock (`C4`), Idempotent Consumer (`C5`), ACL Proof (`C6`), Strangler Fig (`C7`) |
| **D (Platform)** | `D1`–`D7` | Boundary Lint & Coverage Gate (`D1`), Health Checks (`D2`), Observer + Choreography (`D3`), OpenAPI + Correlation ID (`D4`), Outbox + Pub/Sub + Competing Consumers + DLQ (`D5a`), Claim Check (`D5b`), Rolling Deploy + Rollback (`D6`), Load Leveling & Bulkhead Load Evidence (`D7`) |

---

## 8. Test and Failure-Mode Evidence

| Pattern | Failure Mode / Scenario | Test File & Exact Test Name(s) | Status / Notes |
|---|---|---|---|
| **Circuit Breaker** | Open circuit & biller isolation | `app/tests/biller-integration/resilient-biller-adapter.spec.ts` (`test_circuit_opens_after_the_configured_consecutive_failures`, `test_open_circuit_refuses_a_payment_before_anything_is_sent`, `test_circuit_half_opens_and_closes_when_the_probe_succeeds`); `biller-outage-isolation.spec.ts` (`test_electroco_down_50_aquaco_payments_still_succeed`) | **Verified** (in-memory & real HTTP mock billers) |
| **Bulkhead** | Slow biller isolation | `app/tests/biller-integration/resilient-biller-adapter.spec.ts` (`test_semaphore_limits_concurrent_payments_to_the_configured_number`, `test_a_slow_biller_does_not_starve_another_biller`, `test_a_full_bulkhead_is_load_not_a_biller_failure_so_it_does_not_open_the_circuit`); `d7-load-test.spec.ts` (`test_slow_aquaco_does_not_degrade_electroco_under_load`) | **Verified** |
| **Timeout / Unknown** | Biller timeout, no auto-refund | `app/tests/modules/payment-processing/application/retry-scheduler.spec.ts` (`test_timeout_becomes_unknown_money_held`, `test_unknown_never_compensated_automatically`); `pay-bill.service.spec.ts` | **Verified** |
| **Retry & Supervisor** | 1/5/15 min re-query, 3-failure stop | `app/tests/modules/payment-processing/application/retry-scheduler.spec.ts` (`test_retry_schedule_1_5_15`, `test_unknown_requeried_at_1_5_15_minutes`, `test_supervisor_marks_awaiting_reconciliation_after_3_failures`); `notifications.spec.ts` (`test_sms_down_retried_then_undelivered`) | **Verified** |
| **Leader Election** | Multiple scheduler instances | `app/tests/modules/payment-processing/infrastructure/retry-advisory-lock.integration.spec.ts`; `app/tests/modules/reconciliation/infrastructure/reconciliation-advisory-lock.integration.spec.ts` | **Requires Docker** (Testcontainers PostgreSQL; run in CI) |
| **Pessimistic Locking** | Concurrent payments (HC 4) | `app/tests/modules/accounts-wallet/wallet.concurrency.spec.ts` (`test_concurrent_payments_one_rejected`, `test_concurrent_payment_burst_keeps_wallet_balance_non_negative`); `app/tests/modules/payment-processing/api/pay-bill.concurrency.spec.ts` (`test_concurrent_payments_one_rejected`) | **Requires Docker** (Testcontainers PostgreSQL; run in CI) |
| **Idempotency & Callback** | Duplicate requests / callbacks | `app/tests/modules/payment-processing/application/pay-bill.service.spec.ts` (replay, 409 conflict, 24 h expiry, concurrent key); `topupnet-callback.controller.spec.ts` (`test_duplicate_callback_ignored`) | **Verified** (unit/API) |
| **Outbox, Competing Consumers & DLQ** | Broker down, duplicate msg, poison msg | `app/tests/modules/notifications/broker-notifications.spec.ts` (`test_duplicate_message_processed_once`, `test_two_workers_no_duplicate_notification`, `test_poison_message_goes_to_dead_letter_after_3_attempts`, `test_outbox_relay_publishes_pending_events_to_broker`); `broker-reconciliation.spec.ts` (`test_outbox_event_stays_pending_and_retried_when_broker_publish_fails`) | **Verified** |
| **Claim Check & Quarantine** | Malformed CSV, raw payload rejected | `app/tests/modules/reconciliation/application/reconciliation-pipeline.spec.ts` (`test_claim_check_persists_raw_payload_and_returns_only_a_file_reference`, `test_pipeline_does_not_mutate_failed_payments_or_quarantined_lines`); `broker-reconciliation.spec.ts` (`dead-letters settlement events that carry raw content or an altered claim`) | **Verified** |
| **Append-Only & Index Table** | DB rejects UPDATE/DELETE; 20 tables | `app/tests/database/migrations.spec.ts` (`test_migration_creates_required_indexes`, `test_append_only_tables_reject_update_and_delete`); `app/tests/shared/audit/audit-log.integration.spec.ts` | **Requires Docker** (Testcontainers PostgreSQL; run in CI) |
| **Health & Rollback** | DB down, failed deploy gate | `app/tests/health.spec.ts` (`test_health_returns_503_when_database_down`, `test_ready_fails_when_database_down`); `app/tests/deploy/deploy-rollback.spec.ts` (`test_deploy_rolls_back_when_health_fails`) | **Verified** |
| **Velocity Block Persistence** | Fraud velocity across restarts | `app/tests/modules/fraud-checks/application/fraud-checks.service.spec.ts` (in-memory `InMemoryVelocityBlockStore`) | `Missing failure-mode test` for PostgreSQL persistence across restarts |
| **Graceful Shutdown** | In-flight HTTP drain on SIGTERM | `app/src/shared/db/prisma.service.ts` (`onModuleDestroy`); `app/src/shared/events/outbox-relay.service.ts` (`onModuleDestroy`) | `Missing failure-mode test` (no `SIGTERM` HTTP drain test) |

---

## 9. Considered but Not Implemented Patterns

Per `docs/phase-2-plan.md` §6.4, `docs/adr/001-architecture-style.md`–`004-message-broker.md`, and `docs/deployment-comparison.md`:

- **Considered / Deferred (Not Built):** Sharding by `account_id`, Database Replication, Full Event Sourcing, Distributed 2PC/XA, Priority Queue, Sequential Convoy, Messaging Bridge, Backend for Frontend (BFF), Gateway Routing & Aggregation, Sidecar / Ambassador, Static Content Hosting, Geode, Federated Identity / Valet Key, Gatekeeper, Deployment Stamps, and Canary Deployment.
- **Stretch Patterns Not Implemented (marked `NOT PLANNED` in `docs/patterns/distributed-patterns.md`):** Cache-Aside (config/catalog), Materialized View (daily totals), API Throttling (`@nestjs/throttler`), and Blue-Green Deployment. *(Note: `B5` implemented `SupportPaymentsService` without a separate CQRS read store.)*

---

## 10. Missing Requirements and Gaps

1. **GoF Command vs. Scheduler-Agent-Supervisor (`C4`):** `C4` uses `RetrySchedulerService` + `retry_attempts` rather than an explicit GoF `Command` class hierarchy.
2. **In-Memory Gaps in `B0` and `B3`:** `BillerCatalogModule` uses `InMemoryBillerCatalogRepository` and `FraudChecksModule` uses `InMemoryVelocityBlockStore` (no PostgreSQL persistence for velocity blocks).
3. **D7 Multi-Process Runtime Evidence:** `docs/load-test-results.md` records `81.59 req/s` (`p95 = 450 ms`) in single-process in-memory mode rather than `100 req/s` / `< 300 ms` against the full Docker Compose PostgreSQL + RabbitMQ stack.
4. **Missing Failure-Mode Tests:** No automated test for `SIGTERM` HTTP graceful shutdown or velocity-block persistence across process restarts; Docker-backed Testcontainers tests (`*.concurrency.spec.ts`, `*.integration.spec.ts`, `migrations.spec.ts`, `postgres-config-store.spec.ts`) require a Docker daemon (CI `ubuntu-24.04`).

---

## 11. Overall Pattern Coverage Summary

- **Total Patterns Catalogued:** **36** distinct pattern entries (**6** GoF/design patterns, **25** cloud/distributed patterns & reliability mechanisms, **5** Stretch/Considered groups).
- **By Classification:**
  - **Core:** **30** implemented patterns (5 GoF design patterns + 25 cloud/distributed patterns).
  - **Stretch:** **1** (`CQRS light` — `B5` implemented basic support search without a separate read model; 4 other Stretch patterns remain `NOT PLANNED`).
  - **Considered:** **16** documented/unbuilt patterns evaluated in ADRs and `phase-2-plan.md` §6.4.
  - **Missing / Partial:** **1** planned GoF pattern not implemented as GoF `Command` (`C4` uses Scheduler-Agent-Supervisor instead), plus **2** missing failure-mode tests (`SIGTERM` drain, velocity-block persistence) and **1** missing multi-process Compose D7 run.

---

## 12. References to Source Files, Tests, ADRs, and Diagrams

- **Plan & Specs:** `docs/phase-2-plan.md`, `docs/requirements.md`, `docs/dag-status.md`, `docs/design/specs/pattern-plan.md`, `docs/design/specs/module-interfaces.md`, `docs/quality-analysis.md`, `docs/load-test-results.md`, `docs/change-request-electroco-v2.md`, `docs/deployment-comparison.md`.
- **ADRs & Diagrams:** `docs/adr/001-architecture-style.md` through `005-mock-biller-runtime.md`; `docs/design/diagrams/arch-component-layers.mmd`, `arch-module-communication.mmd`, `arch-data-ownership.mmd`, `arch-event-driven.mmd`, `deployment-compose.mmd`, `er-diagram.mmd`, `state-payment.mmd`.
- **Pattern Notes:** `docs/patterns/distributed-patterns.md`, `append-only.md`, `locking-and-semaphores.md`, `strategy-fee-calculation.md`, `chain-of-responsibility-fraud-checks.md`, `adapter-prisma-wallet.md`, `gateway-offloading.md`.
- **Boundary Enforcement:** `app/.dependency-cruiser.cjs`, `.github/workflows/ci.yml`.
