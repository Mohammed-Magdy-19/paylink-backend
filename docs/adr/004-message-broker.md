# ADR-004: Message Broker and Event-Driven Evolution

| Field | Value |
|---|---|
| **Status** | Proposed (requires team review before `Accepted`) |
| **Date** | 2026-12-17 |
| **Task** | AR4 |
| **Owner** | Mohammed |
| **Related NFRs & Stories** | NFR-2, NFR-3, US-22, US-23, US-26, Q16, Hard Case 5, Hard Case 7 |
| **Related Diagram** | [arch-event-driven.mmd](../design/diagrams/arch-event-driven.mmd) |
| **Scope Boundary** | Architecture style is in [ADR-001](001-architecture-style.md) (`AR1`); sync saga vs post-commit events in [ADR-002](002-module-communication.md) (`AR2`); table ownership in [ADR-003](003-data-ownership.md) (`AR3`). |

---

## 1. Context

`ADR-002` established a hybrid communication model: `Payment Processing` orchestrates the critical money path synchronously in short-lived PostgreSQL transactions, while side effects (`Notifications`, `Reconciliation`) react asynchronously to post-commit domain events (`PaymentCompleted`, `PaymentFailed`, `PaymentRefunded`). In `D3`, `Notifications` uses in-process `EventEmitter2` listeners.

Moving `Notifications` (`D5a`) and `Reconciliation` (`D5b`) onto a message broker must satisfy:
1. **NFR-2 (Performance: 100 payments/s):** Slow SMS/push providers must not slow down `POST /payments`; notification workers must scale horizontally.
2. **NFR-3 & Q16 (Resilience):** Broker or SMS outages must never block, roll back, or alter payment state.
3. **Reliability (`US-23`, `HC 5`):** Failed notification deliveries retry up to 3 times, then route to a dead-letter queue and mark `UNDELIVERED`.
4. **Docker Compose simplicity:** Must run cleanly as one additional Compose service with NestJS 10 support and minimal operational overhead.

---

## 2. Options Considered (`docs/phase-2-plan.md` §5.2)

1. **Option A — No broker (Transactional Outbox + polling worker):**
   - *Pros:* Zero extra Compose containers; simple SQL polling.
   - *Cons:* Polling adds latency/DB load at 100 payments/s (`NFR-2`); no native dead-letter exchange or pub/sub routing.
2. **Option B — RabbitMQ (`@nestjs/microservices@^10` + `amqplib@^0.10`) *(Proposed)*:**
   - *Pros:* Native topic exchanges for pub/sub (`PaymentCompleted` → both `Notifications` and `Reconciliation`), native Dead-Letter Exchanges (DLX) for 3-retry Quarantine, Competing Consumers out of the box, one lightweight Compose container (`rabbitmq:3-management-alpine`), first-class NestJS microservice transport.
   - *Cons:* Requires configuring exchanges/queues/DLX and `processed_events` deduplication.
3. **Option C — Redis Streams:**
   - *Pros:* Fast, lightweight container.
   - *Cons:* Manual consumer-group ACK/pending-claim boilerplate in Node/NestJS; no native DLX.
4. **Option D — NATS:**
   - *Pros:* Very fast and small footprint.
   - *Cons:* JetStream persistence/DLQ setup is less familiar to the team and less standard with NestJS 10.
5. **Option E — Apache Kafka:**
   - *Pros:* High throughput and replayable log.
   - *Cons:* Heavy memory/CPU footprint in Docker Compose and excessive operational complexity for a 3-week university project.
6. **Option F — BullMQ (Redis job queue: `@nestjs/bullmq` + `bullmq`):**
   - *Pros:* Simple delayed retries and failed-job sets.
   - *Cons:* Primarily a job queue rather than a general pub/sub broker; weaker fan-out semantics when multiple independent consumers (`Notifications`, `Reconciliation`) subscribe to the same domain event.

### Qualitative Comparison

| Criterion | A (Outbox Poll) | B (RabbitMQ) | C (Redis Streams) | D (NATS) | E (Kafka) | F (BullMQ) |
|---|---|---|---|---|---|---|
| **Pub/Sub fan-out (`NFR-2`)** | Low | **High** | Medium | High | High | Medium |
| **Retries & DLQ (`US-23`, `HC 5`)** | Medium | **High** (DLX) | Medium | Medium | Low | **High** |
| **NestJS 10 integration** | High | **High** | Low | Medium | Medium | **High** |
| **Docker Compose weight** | **High** (0 extra) | **High** (1 container) | **High** | **High** | **Low** (heavy) | **High** |

---

## 3. Patterns Considered (`docs/phase-2-plan.md` §6)

| Pattern | Classification | Role in AR4 / D5a / D5b |
|---|---|---|
| **Publisher-Subscriber** | **Core** | `Payment Processing` publishes `PaymentCompleted`, `PaymentFailed`, and `PaymentRefunded` via topic exchange `paylink.events` to `notifications.queue` and `reconciliation.queue`. |
| **Queue-Based Load Leveling** | **Core** | `notifications.queue` buffers bursts so 100 payments/s (`NFR-2`) with a slow SMS provider does not slow `POST /payments`. |
| **Competing Consumers** | **Core** | Multiple `notifications-worker` replicas (`docker compose up --scale`) consume from `notifications.queue` concurrently. |
| **Idempotent Consumer** | **Core** | Consumers deduplicate by `eventId` in `processed_events` and ignore stale out-of-order events using a monotonic `version` field. |
| **Quarantine (DLQ)** | **Core** | Poison/failing messages go to `paylink.dlq` after 3 failed attempts and mark the notification `UNDELIVERED` (`US-23`, `HC 5`). |
| **Claim Check** | **Core** | Settlement CSV files are stored on a shared Docker volume; reconciliation messages carry only `{ fileId, checksum, path }`, never raw CSV payloads (`D5b`). |
| **Transactional Outbox** | **Core** | Outbox rows are written in the same PostgreSQL transaction as the payment state/ledger commit, guaranteeing zero lost events. |
| **Sequential Convoy** | **Considered** | Rejected: strict per-key ordering blocks Competing Consumers; replaced by `version` checks + Idempotent Consumer. |

---

## 4. Decision (Proposed)

We propose **Option B: RabbitMQ** (`@nestjs/microservices@^10` + `amqplib@^0.10`) for `D5a` (`Notifications`) and `D5b` (`Reconciliation`):
1. **Transactional Outbox → RabbitMQ:** `Payment Processing` writes `outbox_events` inside the same PostgreSQL transaction as payment state + ledger entries (`ADR-002`, `ADR-003`). An outbox relay publishes to RabbitMQ topic exchange `paylink.events`.
2. **Synchronous Money Path Unchanged:** Inquiry, Fraud Checks, Hold Tx, Biller Call, and Confirm/Refund Tx remain synchronous (`ADR-002`).
3. **3-Retry DLQ (Quarantine):** `notifications.queue` retries delivery up to **3** times (`notification.retries`), then dead-letters to `paylink.dlq` and marks the notification `UNDELIVERED` (`Q16`: never changes payment state).
4. **Idempotent Consumers:** Both `Notifications` and `Reconciliation` workers record `eventId` in `processed_events` and check `version` before processing so duplicate or stale deliveries are safely ignored.
5. **Claim Check (`D5b`):** Settlement files stay on a shared Compose volume; broker messages carry only `{ fileId, checksum, path }`.

---

## 5. Consequences

### Positive
- Decouples `POST /payments` latency from SMS/push and reconciliation bursts (`NFR-2`, `NFR-3`).
- Native DLX and topic routing cleanly support `D5a` and `D5b` with one lightweight Compose service.

### Negative / Risks
- Adds `rabbitmq` to `docker-compose.yml` (with healthcheck) and requires `outbox_events` + `processed_events` tables (added via Prisma migration in `D5a`).
- **Fallback:** If RabbitMQ setup slips past the schedule, the in-process `EventEmitter2` listener (`D3`) and a polling worker over `outbox_events` preserve correctness.

---

## 6. Open Questions for the Team Meeting
1. Confirm **Option B (RabbitMQ)** and mark ADR-004 `Accepted`.
2. Confirm whether `outbox_events` and `processed_events` are added in one `D5a` Prisma migration (`expand-and-contract` rule).
