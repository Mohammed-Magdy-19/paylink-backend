# PayLink: Phase 2 Plan (Final System)

| | |
|---|---|
| **Deadline** | Friday 18 December 2026 (tag `final` + PDF report on the course page) |
| **Planned on** | Friday 27 November 2026 (3 weeks, 21 days) |
| **Midterm** | Saturday 12 December (no project work that day) |
| **Individual discussion** | In lab from Saturday 19 December (20 min live change + 10 min questions, alone) |
| **Stack (fixed)** | Node.js 22 + NestJS 10 + TypeScript 5.7, PostgreSQL 18, Jest + supertest, ESLint 9, Mermaid, Docker Compose, GitHub Actions |
| **Late penalty** | -10% of the phase's points per day. Plan to finish by Thursday 17 December night. |

---

## 1. Goal and points

Deliver a working PayLink backend that meets every minimum in section 3 of the brief, plus the architecture design pack (ADRs and diagrams), the cloud and distributed patterns applied where they fit (section 6), the ElectroCo v2 change request, a local CI/CD deployment and the final report.

| Criterion | Points | Main evidence |
|---|---|---|
| Working system, documented API, all 8 hard cases pass | 10 | Compose stack, OpenAPI, 8 tests |
| TDD evidence and coverage above 70% | 10 | Commit history (3+ features), CI coverage report |
| Design patterns: right pattern, critique of AI refactoring | 10 | `docs/patterns/` (5+ notes) + folder mapping |
| ADRs, quality analysis, event-driven evolution | 10 | `docs/adr/` (4 ADRs), architecture diagrams, analysis page, broker in compose, distributed pattern catalogue |
| ElectroCo v2 absorbed by changing only the integration | 5 | Changed-files report |
| Pipeline, local deployment with health check and rollback, deployment comparison | 10 | Workflow on `main`, rollback doc, comparison page |
| Final report, README, 8-minute demo | 5 | PDF (max 15 pages), two-command README, video |
| Individual discussion | 10 | Every member can explain and change the code |

---

## 2. Working principles

1. **Work the DAG (section 4).** A task starts only when all its dependencies are merged to `main`. Among ready tasks, start the one on or closest to the critical path.
2. **Architecture before module code.** The architecture style and data-ownership decisions (AR1, AR3) are merged before any module task starts. Decisions are written down, not assumed.
3. **Must before Should before Could.** The 8 hard cases and the 19 Must stories come first.
4. **Thin vertical slices.** Get "pay an electricity bill" working end to end as early as the DAG allows (task B4a), then widen.
5. **TDD on every domain feature.** Failing test, then code, then refactor, as separate commits. Merge with "Create a merge commit" or "Rebase and merge", never squash.
6. **Patterns only where something forces them.** A cloud or distributed pattern is Core only if a hard case, an NFR or a brief requirement needs that behaviour (section 6). Everything else is Stretch or Considered. Write the failure-mode test first (outage, timeout, duplicate, poison message, two instances).
7. **Short branches, small PRs.** One task ID per branch (`feat/B1-fee-strategy`, `docs/AR1-architecture-style`), reviewed by a teammate within 12 hours.
8. **Write docs as you build.** Pattern note when a pattern task merges, a row in the distributed pattern catalogue, ADR when a decision is made, diagram updates in the same PR as the change, prompt-log entry after every AI session.
9. **Freeze features at noon on Thursday 17 December.** After that, only fixes, docs, video and the tag.

---

## 3. Team, roles and tracks

### 3.1 Lead roles (coordination and accountability)

Roles must rotate from Phase 1. The proposal below is based on who did what in the Phase 1 prompt log (Adham: requirements, Mohammed: DevOps, Motaz: biller design). **Correct it if the Phase 1 report named different leads**, and write both sets of names in the report.

| Role (Phase 2) | Member | Owns | Checks every week |
|---|---|---|---|
| Requirements and product lead | Motaz Maher | Traceability table, final report, README, demo script, prompt-log completeness | Every Must story has a passing test; no `DRAFT` verdicts left |
| Quality and DevOps lead | Adham Mohamed | Review rules, TDD evidence, coverage gate, merge settings, `/p2-check` | `git log` shows red, green, refactor; coverage at least 70%; PRs reviewed and not squashed; every Core pattern has a failure-mode test |
| Architecture lead | Mohammed Magdy | The architecture design pack and the distributed pattern catalogue: reviews every ADR and architecture diagram, keeps the DAG current, module boundaries | Imports only through module entries; ADRs, diagrams and the catalogue match the code |
| Integration and release coordinator (team-defined, not a graded role) | Mahmoud Khaled | Task board (one issue per task ID), clean-clone test, `final` tag and upload checklist | DAG status, blocked tasks, stand-up notes |

A lead role is about checking and deciding. It does not replace implementing a track.

### 3.2 Tracks (implementation ownership)

Task IDs refer to the DAG in section 4. AR tasks are the architecture design pack (section 5).

| Track | Owner | Backup | Task IDs | Effort (person-days, estimate) |
|---|---|---|---|---|
| **A: Wallet and data** | Mahmoud | Adham | A1 to A7, AR3 (data ownership), AR7 (deployment comparison) | 11.0 |
| **B: Payment core** | Adham | Mahmoud | B0 to B5, AR2 (module communication), AR6 (quality analysis) | 11.0 |
| **C: Billers** | Motaz | Mohammed | C1 to C7, D7 (load test, uses the mock billers) | 11.25 |
| **D: Platform and delivery** | Mohammed | Motaz | D1 to D6, AR1 (architecture style), AR4 (broker), AR5 (deployment diagram) | 10.5 |
| **Shared** | Everyone | | X0 (decisions and setup), D8 (final assembly) | 1.0 + 2.0 |

### 3.3 Review pairing and pairing on critical tasks

- **Reviewers rotate across tracks:** A is reviewed by B, B by C, C by D, D by A. A reviewer must be able to explain the change.
- **Every ADR is discussed by all four members in a 20-minute meeting** before its status changes from Proposed to Accepted. The Architecture lead records the decision and the rejected options.
- **Pair on critical-path tasks** (the owner codes, the partner reviews live and adds edge-case tests): AR1 (Mohammed + Adham), AR2 (Adham + Mohammed), B4a (Adham + Mahmoud), C4 (Motaz + Adham), A7 (Mahmoud + Motaz), D5b (Mohammed + Mahmoud).
- **Pattern note authors** (the five to six graded design patterns, one per member, written when the task merges):

| Pattern | Task | Note author |
|---|---|---|
| Strategy | B1 | Adham |
| State | B2 | Mahmoud (pairs on B2, because transitions drive the ledger) |
| Chain of Responsibility | B3 | Adham |
| Adapter + Factory | C2a, C2b | Motaz |
| Command (retries) | C4 | Motaz |
| Observer | D3 | Mohammed |

Each member must be able to explain all six at the discussion. The cloud and distributed patterns (section 6) are separate: each task's PR adds its own row to the catalogue.

---

## 4. Implementation order: dependency graph (DAG)

### 4.1 Tasks, dependencies and levels

"Depends on" lists direct dependencies only (the graph is transitively reduced). **Level** is the longest chain of dependencies from the start, so tasks on the same level can run in parallel. Effort is a rough estimate in person-days. The **Patterns** column names the cloud and distributed patterns (section 6) that the task must apply or document; GoF patterns are in the pattern notes.

| ID | Task | Stories / hard cases | Owner | Depends on | Effort | Level | Patterns (section 6) |
|---|---|---|---|---|---|---|---|
| X0 | Decisions (ORM, money library, broker candidate), install the pinned libraries (section 7.7), skills setup, one issue per task ID | | All | none | 1.0 | 0 | |
| A1 | Money type (exact decimal), shared errors, config loader backed by a config table (runtime-editable), validation kit (section 8.4: global pipe, error envelope, `MoneyString`, `Trim`, `IsEgyptianPhone`, DTO test helper) | FR-24, NFR-10 | Mahmoud | X0 | 1.5 | 1 | External Configuration Store |
| A2 | Migrations for the 20 tables from `er-diagram.mmd`, including the required indexes | FR-5 | Mahmoud | X0 | 1.5 | 1 | Index Table |
| C1 | Mock billers: ElectroCo, AquaCo, TopUpNet with failure switches (delay, error, duplicate callback) and a health endpoint | US-15 | Motaz | X0 | 2.0 | 1 | Health Endpoint Monitoring |
| D1 | CI: coverage report (70% gate), lint rule for module boundaries and biller DTO imports (`eslint-plugin-boundaries` or `dependency-cruiser`, check ESLint 9 support first), image builds, Mermaid render check | NFR-6 | Mohammed | X0 | 1.0 | 1 | ACL (lint rule) |
| **AR1** | **ADR-001 architecture style + component/layer diagram** | NFR-1, 4, 6 | Mohammed | X0 | 1.0 | 1 | Gateway Offloading (in-app), ACL boundary |
| **AR3** | **ADR-003 data ownership + table-to-module ownership map** | NFR-1, 4 | Mahmoud | X0 | 0.75 | 1 | Event Sourcing, CQRS, Replication, Sharding (considered) |
| A3 | Accounts: register, basic level, upgrade, block/unblock; roles (customer, agent, admin, support) with a role guard | US-01, 02, 21 | Mahmoud | A1, A2, AR1, AR3 | 1.0 | 2 | Gateway Offloading |
| A4 | Wallet and append-only ledger: top-up, hold, charge, release, refund, balances (TDD feature 1) | US-03, 04, 05, 12 | Mahmoud | A1, A2, AR1, AR3 | 2.0 | 2 | Append-only (Event Sourcing principle) |
| B0 | Biller Catalog: list, required fields, admin add/edit/disable; input fields validated at runtime against the catalog definition (section 8.5) | US-06, 07 | Adham | A1, A2, AR1, AR3 | 1.0 | 2 | (Stretch: Cache-Aside) |
| B1 | Fee Strategy: fixed, percentage with minimum, tiered, promotion; agent commission (TDD feature 2) | US-16, 17 | Adham | A1, AR1 | 1.5 | 2 | |
| B2 | Payment State machine: 8 states, legal transitions only, history (TDD feature 3) | US-11 | Adham | A1, AR1 | 1.5 | 2 | Append-only state history |
| C2a | `BillerAdapter` port: inquiry, pay, queryStatus, `isAvailable`, canonical models and error-code taxonomy; Factory skeleton + fake adapter; freeze in `module-interfaces.md` | US-15 | Motaz | A1, AR1 | 0.5 | 2 | Anti-Corruption Layer |
| D2 | Compose: app, db, mock billers; Dockerfile per runnable component; health checks on every service | NFR-9 | Mohammed | C1, A2 | 1.0 | 2 | Health Endpoint Monitoring |
| **AR2** | **ADR-002 module communication + communication diagram (saga steps and compensations)** | NFR-1, 3 | Adham | AR1 | 0.75 | 2 | Saga, Choreography |
| A5 | Concurrency: wallet row lock so two payments never overdraw | US-30 (HC 4) | Mahmoud | A4 | 1.0 | 3 | Locking and Semaphores |
| A6 | Audit log for every money movement and admin action | US-25, NFR-5 | Mahmoud | A4 | 1.0 | 3 | Append-only |
| B3 | Fraud Checks chain: min/max, daily limit, velocity (business rate limiting), blocked account | US-18, 19 | Adham | A3 | 1.5 | 3 | Rate Limiting (business rule) |
| B4a | Pay-bill orchestration and idempotency using the fake adapter; `POST /payments` returns 201 or 202 + status URL; `GET /payments/{reference}`; `PayBillDto` checks shape only, limits and idempotency conflicts are domain checks (section 8.1) | US-08, 09, 10 (HC 1) | Adham | A4, B0, B1, B2, C2a, AR2 | 2.0 | 3 | Saga (orchestrated), Asynchronous Request-Reply |
| C2b | Real adapters: ElectroCo (JSON), AquaCo (XML), TopUpNet (async); Factory from config; per-biller circuit breaker and bulkhead; retry for inquiry and status queries only | US-15, NFR-3 | Motaz | C2a, C1, B0 | 2.0 | 3 | Circuit Breaker, Bulkhead, Retry, ACL, Semaphore |
| D3 | Notifications: templates, Observer (in-process events), 3 retries then undelivered, never changes payment state | US-22, 23 (HC 5) | Mohammed | B2, AR2 | 1.5 | 3 | Pub/Sub, Retry, Choreography |
| D6 | Deploy on `main` (self-hosted runner or compose on a team laptop): recreate with health gate, rollback to previous image tag; `/health` and `/health/ready` | brief section 4 | Mohammed | D1, D2 | 1.5 | 3 | Health Endpoint Monitoring, Rolling deployment |
| **AR4** | **ADR-004 message broker + event-driven diagram** | NFR-2, 3 | Mohammed | AR2 | 0.75 | 3 | Queue Leveling, Competing Consumers, Idempotent Consumer, Quarantine, Claim Check, Sequential Convoy |
| B4b | Plug fraud chain and concurrency lock into the orchestration; velocity and daily-limit paths | US-13, 18, 19, 30 (HC 4) | Adham | B4a, B3, A5 | 1.0 | 4 | Saga, Locking |
| C3 | AquaCo refusal becomes Failed, hold released, Refunded, SMS with clear reason | HC 3 | Motaz | B4a, C2b, D3 | 0.5 | 4 | Saga (compensation) |
| C4 | Timeout becomes Unknown; retry Command at 1, 5, 15 minutes through a `retry_jobs` table; supervisor marks "awaiting reconciliation" after 3 failures; one scheduler via advisory lock | US-13 (HC 2) | Motaz | B4a, C2b | 1.75 | 4 | Retry, Scheduler Agent Supervisor, Leader Election, Async Request-Reply |
| C5 | TopUpNet callback endpoint; duplicates ignored and logged (`processed_events`) | US-14 (HC 6) | Motaz | B4a, C2b | 1.0 | 4 | Idempotent Consumer, Async Request-Reply |
| C6 | Proof that a new biller needs only adapter + config (add a test biller); test checks no other module changed | US-29 (HC 8) | Motaz | C2b | 0.5 | 4 | ACL |
| D5a | Broker: move Notifications onto the broker (worker container); dead-letter queue; idempotent consumer; worker can be scaled to 2 | ADR-004 | Mohammed | D3, D2, AR4 | 1.75 | 4 | Pub/Sub, Queue Leveling, Competing Consumers, Idempotent Consumer, Quarantine, Bulkhead |
| **AR7** | **Deployment comparison page: local vs VM vs managed container service (cost, scaling, risk), including Blue-Green, Canary, Rolling, Deployment Stamps, Geode, replication** | brief section 4 | Mahmoud | D6 | 0.75 | 4 | Blue-Green/Canary/Rolling, Stamps, Geode, Replication |
| A7 | Reconciliation as a pipeline: parse, validate, match, classify, report; nightly job on one instance; malformed lines listed, not fatal | US-26 (HC 7) | Mahmoud | C4 | 1.5 | 5 | Pipes and Filters, Quarantine, Leader Election, Claim Check |
| B5 | Support search by reference; refund request and approval (Could) | US-20, 27 | Adham | B4b, A6 | 1.0 | 5 | (Stretch: CQRS light) |
| C7 | ElectroCo v2: new fields, piasters, signing (HMAC with `node:crypto`); v1 kept beside v2, switched by config (changes only the integration) | NFR-4 | Motaz | C3, C4, C5, C6, B4b | 1.5 | 5 | ACL, Strangler Fig (light) |
| D4 | OpenAPI via `@nestjs/swagger` with the CLI plugin (schemas come from the DTO decorators); verify at least 20 endpoints; correlation id and request logging (`nestjs-pino`) | brief 3.4 | Mohammed | B4b | 0.5 | 5 | Gateway Offloading, (Stretch: API throttling) |
| D7 | Load test: 100 payments/s for 60 s, p95 latency; scenarios with slow SMS provider and slow AquaCo | NFR-2, NFR-7 | Motaz | B4b, D2, C2b | 1.5 | 5 | Measures Queue Leveling and Bulkhead |
| **AR5** | **Deployment diagram as built and architecture conformance check (Graphify + lint rule)** | NFR-4, 9 | Mohammed | D5a, D6 | 0.5 | 5 | |
| D5b | Broker: move Reconciliation onto the broker; settlement file passed by reference; update `arch-deployment.mmd` | ADR-004 | Mohammed | A7, D5a | 1.0 | 6 | Claim Check, Idempotent Consumer, Pub/Sub |
| **AR6** | **Quality analysis page: performance, availability, modifiability with real numbers and a resilience evidence table** | NFR-2, 3, 4 | Adham | D7, C7 | 0.75 | 6 | Evidence for Circuit Breaker, Bulkhead, Leveling |
| D8 | Final assembly: clean-clone test, report, README, demo video, `final` tag, pattern catalogue complete | brief section 4 | All (Motaz leads) | D4, D5b, AR5, AR6, AR7 | 2.0 | 7 | |

### 4.2 The graph

Colours: blue = A (wallet and data), green = B (payment core), yellow = C (billers), pink = D (platform), purple = architecture design pack (AR), grey = shared. The dashed arrow is optional (Could).

```mermaid
flowchart TD
  X0["X0 Decisions and setup"]

  A1["A1 Money, errors, config"]
  A2["A2 Migrations 20 tables"]
  C1["C1 Mock billers"]
  D1["D1 CI coverage and lint rule"]
  AR1["AR1 ADR-001 style and component diagram"]
  AR3["AR3 ADR-003 data ownership"]

  A3["A3 Accounts"]
  A4["A4 Wallet and ledger"]
  B0["B0 Biller Catalog"]
  B1["B1 Fee Strategy"]
  B2["B2 Payment State machine"]
  C2a["C2a Adapter interface and fake"]
  D2["D2 Compose stack"]
  AR2["AR2 ADR-002 module communication"]

  A5["A5 Concurrency lock"]
  A6["A6 Audit log"]
  B3["B3 Fraud chain"]
  B4a["B4a Pay bill and idempotency"]
  C2b["C2b Real adapters"]
  D3["D3 Notifications Observer"]
  D6["D6 Deploy on main and rollback"]
  AR4["AR4 ADR-004 broker and event diagram"]

  B4b["B4b Fraud and lock in payment"]
  C3["C3 AquaCo refusal and refund"]
  C4["C4 Timeout Unknown and retry"]
  C5["C5 TopUpNet callbacks"]
  C6["C6 New biller proof"]
  D5a["D5a Broker: Notifications"]
  AR7["AR7 Deployment comparison"]

  A7["A7 Reconciliation"]
  B5["B5 Support and refund request"]
  C7["C7 ElectroCo v2"]
  D4["D4 OpenAPI check"]
  D7["D7 Load test"]
  AR5["AR5 Deployment diagram as built"]

  D5b["D5b Broker: Reconciliation"]
  AR6["AR6 Quality analysis"]
  D8["D8 Final assembly"]
  SUB(["Tag final and upload"])

  X0 --> A1
  X0 --> A2
  X0 --> C1
  X0 --> D1
  X0 --> AR1
  X0 --> AR3

  AR1 --> AR2
  AR1 --> A3
  AR1 --> A4
  AR1 --> B0
  AR1 --> B1
  AR1 --> B2
  AR1 --> C2a
  AR3 --> A3
  AR3 --> A4
  AR3 --> B0
  A1 --> A3
  A2 --> A3
  A1 --> A4
  A2 --> A4
  A1 --> B0
  A2 --> B0
  A1 --> B1
  A1 --> B2
  A1 --> C2a
  C1 --> D2
  A2 --> D2

  A4 --> A5
  A4 --> A6
  A3 --> B3
  A4 --> B4a
  B0 --> B4a
  B1 --> B4a
  B2 --> B4a
  C2a --> B4a
  AR2 --> B4a
  C2a --> C2b
  C1 --> C2b
  B0 --> C2b
  B2 --> D3
  AR2 --> D3
  D1 --> D6
  D2 --> D6
  AR2 --> AR4

  B4a --> B4b
  B3 --> B4b
  A5 --> B4b
  B4a --> C3
  C2b --> C3
  D3 --> C3
  B4a --> C4
  C2b --> C4
  B4a --> C5
  C2b --> C5
  C2b --> C6
  D3 --> D5a
  D2 --> D5a
  AR4 --> D5a
  D6 --> AR7

  C4 --> A7
  B4b --> B5
  A6 --> B5
  C3 --> C7
  C4 --> C7
  C5 --> C7
  C6 --> C7
  B4b --> C7
  B4b --> D4
  B4b --> D7
  D2 --> D7
  C2b --> D7
  D5a --> AR5
  D6 --> AR5

  A7 --> D5b
  D5a --> D5b
  D7 --> AR6
  C7 --> AR6

  D4 --> D8
  D5b --> D8
  AR5 --> D8
  AR6 --> D8
  AR7 --> D8
  B5 -.-> D8
  D8 --> SUB

  classDef a fill:#dbeafe,stroke:#1d4ed8,color:#111;
  classDef b fill:#dcfce7,stroke:#15803d,color:#111;
  classDef c fill:#fef3c7,stroke:#b45309,color:#111;
  classDef d fill:#fce7f3,stroke:#be185d,color:#111;
  classDef ar fill:#ede9fe,stroke:#6d28d9,color:#111;
  classDef s fill:#e5e7eb,stroke:#374151,color:#111;
  class A1,A2,A3,A4,A5,A6,A7 a;
  class B0,B1,B2,B3,B4a,B4b,B5 b;
  class C1,C2a,C2b,C3,C4,C5,C6,C7 c;
  class D1,D2,D3,D4,D5a,D5b,D6,D7 d;
  class AR1,AR2,AR3,AR4,AR5,AR6,AR7 ar;
  class X0,D8,SUB s;
```

Keep this diagram as `docs/design/diagrams/implementation-dag.mmd` and update it in a pull request whenever you discover a new dependency. The pattern additions in section 6 changed effort, not dependencies, so the graph is unchanged.

### 4.3 Critical path and slack

- **Critical path (longest chain by effort):** X0 → A2 → A4 → B4a → C4 → A7 → D5b → D8 → submit, about 12.75 person-days of strictly sequential work. C4 is on it, so the scheduler, supervisor and advisory-lock work must stay inside its 1.75 days. A1 now takes 1.5 days (validation kit) and ties with A2 on level 1, so both are critical.
- **Architecture is on the critical path too.** X0 → AR1 → AR2 → B4a has the same number of levels as the A4 route. If AR1 or AR2 slips, B4a slips. This is why AR1 and AR3 are in the first milestone and AR2 in the second, and why they are time-boxed (section 5.1).
- **B4a is the hub.** Payments, billers, notifications, reconciliation and the load test all wait for it. C2a (port and fake adapter) comes first so B4a can be built and tested without the real adapters.
- **High slack (can move later or fill gaps):** D1, D4, D6, A6, AR5, AR7, B5. D6 (deploy and rollback) only needs D1 and D2, so do it in the light week.
- **Rule:** if two tasks are ready, start the one on the critical path first. Use idle time for high-slack tasks.

### 4.4 Rules for using the DAG

1. Create one GitHub issue per task ID, labelled with its track and level, and list its dependencies in the description.
2. A task is **ready** only when every dependency is merged to `main`, not just finished on a branch.
3. Code against frozen interfaces: C2a freezes `BillerAdapter`; B4a uses the fake adapter and switches to the real ones after C2b merges.
4. If a task slips by more than one day, recompute the critical path at the next stand-up and decide: pair up, re-order, or use the cut line (section 13).
5. Each task keeps its own tests, so a dependency never ships untested.

### 4.5 Capacity check (rough, assumption-based)

Estimated work is about 47 person-days (all tasks above, including the architecture pack and the pattern work) plus about 2 for the graded pattern notes. Assuming each member has about 0.6 person-day per normal day, 0.35 during the light week (5 to 11 December) and 0.8 in the final push (13 to 17 December), the team has roughly 45 person-days.

The cloud and distributed patterns added about 1.0 person-day (C2b +0.5 for circuit breaker and bulkhead, C4 +0.25 for scheduler and advisory lock, D5a +0.25 for dead-letter queue and idempotent consumer). The validation kit (A1, section 8.4) added another 0.5. **The plan is now about 3.5 person-days over capacity, or about 2.5 if B5 (1.0, Could) is treated as not planned.** Handle it by leaving B5 unplanned, doing Stretch patterns only if the critical path is safe, time-boxing every ADR and diagram, and using the cut line. Adjust the assumptions to your real availability and re-check after the first milestone (M1).

---

## 5. Architecture design pack (ADRs and diagrams)

The Phase 1 pack has the seven design diagrams (use case, class, two sequences, state, ER, and `component-modules.mmd`), but no architecture decisions. If `component-modules.mmd` is only a rough draft, upgrade it into the AR1 diagram instead of keeping two component diagrams. The brief asks for a layered or hexagonal modular monolith, at least 3 ADRs that each compare at least 2 options, a one-page analysis, and an event-driven evolution of Notifications and Reconciliation. In your final report, say plainly that the architecture design was completed at the start of Phase 2.

### 5.1 How to make each decision

1. Run `/p2-adr <topic>`. The Grilling step asks one question at a time until the options and criteria are clear.
2. Compare at least 2 real options, with pros, cons and the NFR each one affects (NFR-1 correctness, NFR-2 performance, NFR-3 resilience, NFR-4 modifiability, NFR-6 testability). Add delivery risk (4 people, 3 weeks) and operational weight (everything must run in Docker Compose).
3. Add a **Patterns considered** table from section 6 (Core, Stretch, Considered, with the reason).
4. Time-box the work to the effort in the DAG. A spike (an hour of trying a broker) is allowed; endless research is not.
5. Hold the 20-minute team meeting, then mark the ADR **Accepted** in the PR that merges it.
6. Draw the matching diagram in the same PR. Verify that it renders (`npx @mermaid-js/mermaid-cli -i file.mmd -o file.svg`, or the CI render check from D1). Your Phase 1 report notes that rendering was never verified, so close that gap here.

### 5.2 The four ADRs

Files live in `docs/adr/` and follow `000-template.md` (context, options, patterns considered, decision, consequences, status). The "proposal" column is a starting point to challenge in the meeting, not a decision.

| ADR | Question | Options to compare | Criteria | Proposal to challenge |
|---|---|---|---|---|
| **001 Architecture style** (AR1) | How do we structure the backend so domain logic is testable and a new biller touches only Biller Integration? | (A) Layered modular monolith (controller, service, repository per module); (B) Hexagonal modular monolith (domain core, ports, adapters); (C) Microservices per module from the start | NFR-4 and hard case 8; NFR-1 (one database transaction for state change and ledger); NFR-6; delivery risk; Docker Compose complexity | Modular monolith with ports and adapters at the external boundaries (billers, notifications, clock, broker). Biller Integration is an Anti-Corruption Layer. Cross-cutting concerns (role check, validation, correlation id, logging) are NestJS global guards and interceptors (an in-app Gateway Offloading); no BFF, gateway or sidecar. Microservices rejected for now: distributed transactions with money are risky for a 3-week project. In NestJS terms: module = Nest module, port = interface with an injection token, adapter = provider. |
| **002 Module communication** (AR2) | How do modules talk to each other? | (A) Direct synchronous calls through each module's public interface; (B) In-process domain events; (C) Message broker for everything; (D) Reading another module's tables directly | Transaction safety on the money path; coupling; failure isolation (NFR-3); path to the broker; testability | Hybrid. The pay-bill flow is an **orchestrated saga** inside Payment Processing: hold funds (local transaction; compensation: release hold), call the biller (no compensation possible: an Unknown result is resolved by status query, never auto-compensated), confirm (ledger, fee, commission in one transaction). Synchronous calls inside the transaction, including the audit write (NFR-5). Side effects (notifications, reconciliation triggers) use **choreography** with events. Option D rejected. |
| **003 Data ownership** (AR3) | Who owns which data? | (A) One shared schema, any module reads any table; (B) One PostgreSQL database, each table owned by exactly one module, others use the owner's public interface; (C) A database per module or service | NFR-1 (single ACID transaction for hold + state change); NFR-4; migration simplicity; reporting needs (Reconciliation and support search read many tables); readiness for a service split | Option B: one database, one owner per table, cross-module references by ID only, no cross-module joins in code. Only Accounts and Wallet writes the ledger. Apply the append-only principle (ledger, payment state history, audit log) but reject full Event Sourcing (rebuild and schema-evolution cost). Read queries go through query interfaces (light CQRS, Stretch). Replication and sharding by `account_id` are documented as scaling options, not built. Config lives in a database table (External Configuration Store). |
| **004 Message broker** (AR4) | How do Notifications and Reconciliation become event-driven in Docker Compose? | (A) No broker: transactional outbox table plus a polling worker; (B) RabbitMQ (`@nestjs/microservices` + `amqplib`); (C) Redis Streams; (D) NATS; (E) Kafka; (F) BullMQ (Redis-backed job queue, `@nestjs/bullmq` + `bullmq`) | Runs as one compose service; NestJS support; retries, dead-letter handling and idempotent consumers (notification retries, duplicate callbacks); operational weight; learning time | Shortlist B (RabbitMQ) vs F (BullMQ), the two with packages in the library list (section 7.3), after a short spike. RabbitMQ has routing and dead-letter exchanges; BullMQ is simpler and has retries, delays and a failed-jobs set, but it is a job queue with weaker publish-subscribe, so it fits Notifications and Reconciliation better than general events. Publish through a transactional outbox so a payment commit and its event can never diverge. Consumers are idempotent (dedupe by event id) and tolerate stale events (events carry a version, which replaces Sequential Convoy). Failed messages go to a dead-letter queue after 3 attempts (Quarantine). Workers can scale as Competing Consumers. Settlement files are passed by reference (Claim Check). The notification queue levels bursts (Queue-Based Load Leveling). Kafka is probably too heavy for the time available. If time runs out, the fallback is an equivalent service split. |

For ADR-003, assign each of the 20 tables in `er-diagram.mmd` to exactly one module. A table with two owners is a design bug.

### 5.3 The architecture diagrams

All are Mermaid source files in `docs/design/diagrams/`. Use `flowchart` with subgraphs for structure (it renders reliably), `sequenceDiagram` for the communication flow, and keep `er-diagram.mmd` unchanged.

| File | Task | Must show | Consistency checks |
|---|---|---|---|
| `arch-component-layers.mmd` | AR1 | The 8 modules; inside each, API, application service, domain, ports, adapters; the shared kernel (Money, errors, config); allowed dependency arrows between module public interfaces only; the Anti-Corruption Layer boundary around Biller Integration; external systems (PostgreSQL, mock billers, simulated SMS/push, broker) | Module names match the brief and `module-interfaces.md`; `BillerAdapter` appears as a port; replaces or upgrades `component-modules.mmd` |
| `arch-module-communication.mmd` | AR2 | The pay-bill flow as a sequence with the transaction boundary and the saga steps with their compensations; which calls are synchronous inside the database transaction, which events are emitted after commit; the timeout-to-Unknown branch | Does not contradict `sequence-pay-bill.mmd` and `state-payment.mmd` |
| `arch-data-ownership.mmd` | AR3 | A subgraph per module listing the tables it owns; dashed arrows for ID-only references; no cross-module joins | All 20 table names match `er-diagram.mmd`, each in exactly one module |
| `arch-event-driven.mmd` | AR4 | Payment Processing writes to the outbox; the broker; Notifications and Reconciliation workers as consumers; retry and dead-letter paths; idempotent consumers; competing consumer replicas; settlement file passed by reference; what stays synchronous | Matches ADR-002 and ADR-004; notification failure never changes payment state |
| `arch-deployment.mmd` | AR5 | Compose services (app, db, three mock billers, broker, notification and reconciliation workers), ports, volumes, health checks, the self-hosted runner or laptop, rollback by re-deploying the previous image tag | Matches `docker-compose.yml` exactly; updated again in D5b |

Add these names to the optional list in `.agents/rules/diagrams.md` so the agent checks them.

### 5.4 Keeping diagrams, ADRs and code consistent

- A PR that changes module structure, data ownership or compose services must update the matching diagram and ADR, and the PR template gets a checkbox for it.
- The ESLint boundary rule (D1) enforces the dependency arrows in `arch-component-layers.mmd`, including that no biller DTO type is imported outside Biller Integration. AR5 runs a final check with Graphify (`graphify path`, `graphify query`) and reports any import that bypasses a module's public entry.
- The one-page quality analysis (AR6) must use real numbers: p95 and throughput from D7, the outage test for NFR-3, the changed-files list from C7 for NFR-4, plus the resilience evidence table (section 6).
- The deployment comparison (AR7) compares the local Compose deployment (D6) with a virtual machine and a managed container service on cost, scaling and risk, and covers Blue-Green, Canary and Rolling deployments.

---

## 6. Cloud and distributed system patterns

Source: the catalogue file `cloud-distributed-system-patterns.md`. It lists about 40 patterns across resilience, data, communication, coordination, edge and deployment. Most of them solve problems PayLink does not have in a 3-week, single-database project, so each is classified instead of applied everywhere.

### 6.1 How to apply them

- **Core:** a hard case, an NFR or a brief requirement forces this behaviour. Implement it inside the task's effort, with a failure-mode test written first and a row in `docs/patterns/distributed-patterns.md`.
- **Stretch:** useful, but only if the critical path is safe and the load test (D7) or a review shows the need. Not in the effort estimates.
- **Considered:** not built. Mentioned in the ADR's "Patterns considered" table, the quality analysis, or the deployment comparison, with the reason.
- **The graded design patterns are different.** The five to six pattern notes (Strategy, State, Chain of Responsibility, Adapter + Factory, Command, Observer) remain as in section 3.3. The distributed patterns are architecture-level evidence for the ADRs, the quality analysis and the report.
- **Libraries:** the approved, version-checked list is in section 7 (`cockatiel` for retry, circuit breaker, bulkhead and timeout; `@nestjs/terminus` for health; `@nestjs/schedule` for scheduling; RabbitMQ or BullMQ decided in AR4; `@nestjs/throttler` is Stretch). Hand-rolling a small version is acceptable if the ADR explains why.

**Money-safety rules that override any pattern**
1. Never retry a biller payment submission blindly. Retry only inquiries, status queries and notifications. A payment is resubmitted only with the same biller reference.
2. An open circuit breaker refuses new payments **before a payment is created** (the same way a disabled biller does). It adds no state transition, because the brief allows only the transitions in section 2.5.
3. Never cache wallet balances or ledger data.
4. A payment in Unknown is never compensated automatically.
5. A notification or queue failure never changes a payment's state.

### 6.2 Core patterns

| Pattern | Task(s) | How it applies in PayLink | Failure-mode test (evidence) |
|---|---|---|---|
| Retry | C2b, C4, D3 | Inquiry and status queries retry with backoff; Unknown payments are re-queried at 1, 5 and 15 minutes; notifications retry 3 times | `test_unknown_requeried_at_1_5_15_minutes`, `test_notification_retried_3_times_then_undelivered`, `test_payment_submit_not_retried_without_biller_reference` |
| Circuit Breaker | C2a, C2b | One breaker per biller. After a configurable number of failures or timeouts it opens; new payments to that biller are refused before creation; a half-open probe uses the biller health endpoint | `test_circuit_opens_after_threshold_and_refuses_before_payment_created`, `test_half_open_probe_closes_circuit`, `test_biller_outage_does_not_stop_other_billers` (NFR-3) |
| Bulkhead | C2b, D5a | A concurrency limit (semaphore and separate HTTP agent) per biller so slow AquaCo (2 to 4 s) cannot starve ElectroCo; the notification worker runs in its own container so slow SMS cannot slow payments | `test_slow_aquaco_does_not_starve_electroco`; load-test scenario in D7 |
| Health Endpoint Monitoring | C1, D2, D6 | `/health` (liveness) and `/health/ready` (database, broker); compose healthchecks on every service; the mock billers expose health for breaker probes; the deploy is gated on health | `test_ready_fails_when_database_down`, `test_deploy_rolls_back_when_health_fails` |
| Queue-Based Load Leveling | D5a, D7 | The notification queue absorbs bursts so 100 payments/s with a slow SMS provider does not slow payments | `test_payment_latency_unaffected_when_sms_provider_slow` (D7 scenario) |
| Quarantine | D5a, A7 | Poison messages go to a dead-letter queue after 3 attempts (matches the "undelivered" rule); malformed settlement lines are listed in the report instead of crashing the run | `test_poison_message_goes_to_dead_letter_after_3_attempts`, `test_malformed_settlement_line_listed_not_fatal` |
| Index Table | A2 | Indexes: unique payment reference; unique (account, idempotency key); (account, created_at) for velocity and daily limit; ledger (wallet, created_at) | `test_migration_creates_required_indexes` |
| Claim Check | D5b, A7 | The settlement file is stored on a volume; the message carries only a file id and checksum | `test_reconciliation_event_carries_file_reference_not_content` |
| Asynchronous Request-Reply | B4a, C4, C5 | `POST /payments` returns 201 with the final result, or 202 with a status URL when the payment is SentToBiller or Unknown ("being processed"); TopUpNet callbacks are correlated by payment reference | `test_pay_returns_202_with_status_url_when_unknown` (HC 2), `test_topupnet_callback_correlated_by_reference` |
| Publisher-Subscriber | D3, D5a, D5b | Payment Processing publishes PaymentCompleted, PaymentFailed, PaymentRefunded; Notifications and Reconciliation subscribe. In-process Observer first, then the broker | `test_completed_event_reaches_notifications_and_reconciliation` |
| Competing Consumers | D5a | The notification worker can run 2 replicas (`docker compose up --scale`); no duplicate SMS because consumers are idempotent | `test_two_workers_no_duplicate_notification` |
| Idempotent Consumer | C5, D5a, D5b | Callbacks and broker messages are deduplicated by event id in `processed_events`. The API idempotency key (HC 1) is the same idea at the API edge | `test_duplicate_callback_ignored` (HC 6), `test_duplicate_message_processed_once` |
| Pipes and Filters | A7 | Reconciliation is a pipeline of small stages: parse (per biller format), validate, match, classify, report | `test_reconciliation_stages_parse_validate_match_classify_report` |
| Anti-Corruption Layer | C2a, C2b, C6, C7 | Adapters translate each biller's model (JSON, XML, async callback, piasters, signing) into one canonical model and error-code taxonomy. No biller DTO is imported outside Biller Integration (lint rule). ElectroCo v2 is absorbed here | `test_biller_dto_not_imported_outside_integration`, `test_electroco_v2_mapped_to_canonical_model` |
| Leader Election | C4, A7 | Only one instance runs the retry scheduler and the nightly reconciliation job, using a PostgreSQL advisory lock | `test_two_instances_retry_scheduler_runs_once` |
| Saga | B4a, B4b, C3, AR2 | Pay-bill is an orchestrated saga: hold (compensation: release hold), call biller (no automatic compensation; Unknown is resolved by status query), confirm. The steps and compensations table goes into ADR-002 | `test_hold_compensated_by_release_on_failure` (HC 3), `test_unknown_never_compensated_automatically` |
| Choreography | D3, D5a, A7 | Side effects react to events independently; the money path stays orchestrated | Covered by the Publisher-Subscriber test |
| Scheduler Agent Supervisor | C4 | A scheduler picks due rows from `retry_jobs`; an agent runs the status query through the adapter; a supervisor marks "awaiting reconciliation" after 3 failures and lists stuck payments for support | `test_supervisor_marks_awaiting_reconciliation_after_3_failures` |
| Locking and Semaphores | A5, B4b, C2b | Pessimistic row lock (`SELECT ... FOR UPDATE`) on the wallet; a semaphore per biller inside the bulkhead | `test_concurrent_payments_one_rejected` (HC 4) |
| Gateway Offloading (in-app) | A3, D4 | Role guard, validation, correlation id and request logging as NestJS global guards and interceptors, not a separate gateway | `test_role_guard_blocks_customer_from_admin_endpoints`, `test_correlation_id_on_every_request` |
| External Configuration Store | A1, D6 | Limits, fees, timeouts, retries and promotion dates live in a database config table edited through admin endpoints; secrets come only from environment variables | `test_limit_change_without_restart` (US-24) |
| Strangler Fig (light) | C7 | ElectroCo v1 stays beside v2; the Factory picks the version by config (`electroco.apiVersion`), so cut-over and rollback are a config change | `test_electroco_version_switch_by_config` |
| Rolling deployment with health gate | D6 | Recreate the app container with the new image, wait for `/health/ready`, otherwise roll back to the previous image tag. Migrations stay backward-compatible for one version (expand, then contract) so a rollback is safe | `test_deploy_rolls_back_when_health_fails` |

### 6.3 Stretch patterns (only with slack)

| Pattern | Task | Idea | Trigger to do it |
|---|---|---|---|
| Cache-Aside | A1, B0 | In-memory TTL cache for configuration and the biller catalog, invalidated on admin edit. Never for balances or ledger | The load test shows config or catalog reads are a bottleneck |
| CQRS (light) | B5 | Separate read queries for support search and reports, same database | B5 is planned and time remains |
| Materialized View | A4, D7 | A derived balance snapshot updated in the same transaction and checked against the ledger sum; a daily totals view for US-28 | `SUM` over the ledger fails the p95 target in D7 |
| API throttling | D4 | `@nestjs/throttler` with limits high enough not to break the 100 payments/s test | After the load test passes |
| Blue-Green deployment | D6, AR7 | A second compose project switched by a proxy, with a short demo | D6 is done early and time remains |

### 6.4 Considered, not built

| Pattern | Reason |
|---|---|
| Sharding | One PostgreSQL node should handle the 100 payments/s target. Shard by `account_id` if it ever saturates (ADR-003, AR6). |
| Replication | A read replica for reporting and a managed multi-zone database are cloud options (AR6, AR7), not in compose. |
| Event Sourcing (full) | The append-only ledger, state history and audit log give the audit benefit. Rebuilding state and schema evolution cost too much for 3 weeks (ADR-003). |
| Priority Queue | All payments have equal priority. |
| Sequential Convoy | Ordering is needed only per payment. Event version numbers and idempotent consumers handle it without single-consumer queues (ADR-004). |
| Messaging Bridge | One broker only. |
| BFF, Gateway Routing and Aggregation | One deployable and one client type (a simple page or CLI). Routing is NestJS controllers. |
| Sidecar and Ambassador | The adapters with breaker and retry act as an in-process ambassador. The mock billers already have failure switches, so no proxy is needed for fault injection. |
| Static Content Hosting and Geode | No static assets and a single region. Relevant only to the cloud comparison (AR7). |
| Federated Identity and Valet Key | Authentication is simulated by a role guard (A3). A real deployment would use an identity provider. |
| Gatekeeper | The role guard lives inside the app. A hardened gateway host belongs to cloud deployment (AR7). |
| Deployment Stamps | A per-region or per-tenant scale-out option for the cloud comparison (AR7). |
| Canary deployment | Needs traffic splitting. Compared in AR7, not built. |

### 6.5 Evidence and file

- `docs/patterns/distributed-patterns.md` is the catalogue. Every Core row has a planned code folder, a test name and a status. A task's PR adds or updates its rows, and the Architecture lead checks them weekly.
- The resilience evidence table in AR6 pulls the breaker, bulkhead, queue-leveling and rollback results from CI and D7.
- The final report includes a one-page table: pattern, where applied, test.

---

## 7. Libraries and dependencies

Source: the `libraries` list you supplied. I checked every package and range against the npm registry on 29 November 2026, then installed the corrected set (core, dev, both money libraries and both broker options) together in a clean folder with Node 22 and npm 10.9. It resolves with no peer-dependency conflicts. Items marked **Fix** differ from your list.

### 7.1 Rules

1. Use only the libraries in sections 7.2 to 7.6. Anything else needs a note in the PR saying why the existing libraries are not enough, and an ADR if it is architectural.
2. **Install only with the pinned ranges in section 7.7.** A bare `npm install @nestjs/swagger` installs the registry's latest major. Today that is NestJS 12.x, `@nestjs/typeorm` 12.x and TypeORM 1.x, which do not match the NestJS 10 and TypeORM 0.3 stack you declared. The install commands in your list have no ranges, so they would pull the wrong majors.
3. Commit `package-lock.json`. Use `npm ci` in the Dockerfile and in CI.
4. NestJS 10 stays (the Phase 1 declaration). `npm audit --omit=dev` on the pinned set reports 23 advisories (10 high, 12 moderate, 1 low, 0 critical). The high ones come from transitive dependencies (body-parser, multer, lodash, js-yaml) reached through the NestJS 10 packages, and npm's suggested fix is the NestJS 12 major. Do not upgrade majors during the project. Keep `helmet`, do not expose the stack to the internet, run `npm audit` in CI as a report (not a gate), and record the finding in the report's risk section.

### 7.2 Core runtime

| Purpose | Packages and range | Resolves to | Tasks | Status and notes |
|---|---|---|---|---|
| Framework | `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express` `^10.0.0` | 10.4.22 | all | OK |
| Decorators and driver | `reflect-metadata ^0.2.0`, `rxjs ^7.8.0`, `pg ^8.12.0` | 0.2.2, 7.8.2, 8.23.1 | all | **Fix:** your core install command left out `reflect-metadata` and `rxjs` |
| ORM and migrations | `@nestjs/typeorm ^10.0.0`, `typeorm ^0.3.0` | 10.0.2, 0.3.31 | A2, A4, A5 | **Recommended.** TypeORM has native `pessimistic_write` row locks for the wallet (A5) and built-in migrations. Prisma needs raw SQL for `SELECT ... FOR UPDATE` and advisory locks. **Fix:** `@nestjs/prisma` does not exist on npm (404). If you pick Prisma, use `prisma ^5.0.0` (5.22.0) with `@prisma/client` and your own `PrismaService`. |
| Money | `decimal.js ^10.4.0` or `dinero.js ^2.0.0` | 10.6.0 or 2.0.2 | A1 | Choose ONE in X0. Both are exact. See 7.8. |
| Validation | `class-validator ^0.14.0`, `class-transformer ^0.5.0` | 0.14.4, 0.5.1 | A1, every DTO | OK. Stay on 0.14 (0.15.1 is the latest). See section 8. |
| Configuration | `@nestjs/config ^3.0.0` | 3.3.0 | A1 | OK for environment variables. **Fix:** it is not "runtime-editable". The editable config store is the database config table (A1). `envalid ^8.0.0` (8.2.0) is optional and redundant if you validate environment variables with class-validator. |
| Resilience | `cockatiel ^3.0.0` (alternative `opossum ^8.0.0`) | 3.2.1 (8.5.0) | C2b | OK. The latest cockatiel is 4.0.0; stay on 3 unless you have a reason. |
| Health | `@nestjs/terminus ^10.0.0` | 10.3.0 | D2, D6 | OK. Its HTTP indicator uses `@nestjs/axios`, which is in the list. |
| Scheduling | `@nestjs/schedule ^4.0.0` | 4.1.2 | C4, A7 | OK |
| In-process events | `@nestjs/event-emitter ^2.0.0` | 2.1.1 | D3 | OK |
| HTTP client | `@nestjs/axios ^3.0.0`, `axios ^1.6.0` | 3.1.3, 1.21.1 | C2b | OK |
| OpenAPI | `@nestjs/swagger ^7.0.0` | 7.4.2 | D4, every DTO | OK. Use its mapped types and CLI plugin (section 8). |
| Logging | `nestjs-pino ^3.0.0`, `pino ^8.0.0`, `pino-http ^8.0.0` | 3.5.0, 8.21.0, 8.6.1 | D4 | **Fix:** `pino-http` is a required peer dependency of `nestjs-pino` and is not in your list. |
| Security headers | `helmet ^7.1.0` | 7.2.0 | D4, A3 | OK. Helmet sets security headers; it does not provide CSRF protection. |
| Dates | `dayjs ^1.11.0` | 1.11.23 | B1, B3 | OK |
| IDs | `uuid ^9.0.0`, `@types/uuid ^9.0.0` | 9.0.1, 9.0.8 | B4a | **Fix:** `uuid` 9 is deprecated. Use `crypto.randomUUID()` (built into Node 22; I checked that it passes `@IsUUID('4')`) and drop both packages. |
| Biller formats | `fast-xml-parser ^4.3.0`, `fast-csv ^5.0.0` | 4.5.7, 5.0.8 | C1, C2b, A7 | OK. `fast-xml-parser` can also build the XML for AquaCo. |

### 7.3 Messaging broker (decide in AR4)

| Option | Packages and range | Resolves to | Notes |
|---|---|---|---|
| BullMQ (Redis) | `@nestjs/bullmq ^10.0.0`, `bullmq ^5.0.0` | 10.2.3, 5.81.6 | **Fix:** your "BullMQ" option lists `@nestjs/bull` and `bull`, which are the older Bull library. Use the BullMQ packages; `ioredis` is already a dependency of BullMQ. A job queue with retries, delays and a failed-jobs set, but weaker publish-subscribe. |
| RabbitMQ | `@nestjs/microservices ^10.0.0`, `amqplib ^0.10.0` | 10.4.22, 0.10.9 | Routing and dead-letter exchanges. The latest amqplib is 2.4.2; stay on 0.10 with NestJS 10 unless you test the newer one. |

Both options add one compose service (Redis or RabbitMQ).

### 7.4 Optional and Stretch

| Package and range | Resolves to | Use | Notes |
|---|---|---|---|
| `nestjs-cls ^4.0.0` | 4.5.0 | Correlation id in logs (D4) | Optional. Can replace a hand-written interceptor. |
| `@nestjs/throttler ^5.0.0` | 5.2.0 | API throttling | Stretch (section 6.3) |
| `@nestjs/cache-manager ^2.2.0`, `cache-manager ^5.4.0` | 2.3.0, 5.7.6 | Cache-Aside for config and catalog | Stretch. Never for balances. `@nestjs/cache-manager` needs `cache-manager <=5`. **Fix:** `cache-manager-ioredis ^2.1.0` is stale (last published June 2022, depends on ioredis ^4 while your list uses ^5). Use a maintained store or the in-memory store. |
| `ts-pattern ^5.0.0` | 5.9.2 | Pattern matching | Optional. Not needed for the State pattern. |
| `compression ^1.7.4`, `@types/compression ^1.7.0` | 1.8.2, 1.8.1 | Response compression | Optional |
| `prom-client ^15.1.0` | 15.1.3 | Metrics | **Fix:** deprecated on npm ("replaced by @prometheus-io/client"). Skip it; metrics are not required, and autocannon in D7 measures throughput and latency. |

### 7.5 Development and testing

| Purpose | Packages and range | Resolves to | Status and notes |
|---|---|---|---|
| Nest testing | `@nestjs/testing ^10.0.0` | 10.4.22 | OK |
| Jest | `jest ^29.0.0`, `@types/jest ^29.0.0`, add `ts-jest ^29.0.0` | 29.7.0, 29.5.14, 29.4.15 | **Fix:** `ts-jest` is missing from your list |
| HTTP tests | `supertest ^7.0.0`, `@types/supertest ^7.0.0` | 7.3.2, 7.2.1 | **Fix:** `supertest` 6 is deprecated on npm; use 7 |
| Test data | `@faker-js/faker ^8.4.0` | 8.4.1 | OK |
| Real PostgreSQL | `testcontainers ^10.7.0`, add `@testcontainers/postgresql ^10.7.0` | 10.28.0, 10.28.0 | **Fix:** the PostgreSQL module is a separate package. Use it for the tests that need a real database: the wallet row lock (A5, HC 4), B4b, the advisory locks (C4, A7) and the migrations (A2). Needs Docker running in CI. |
| HTTP mocking | `nock ^13.5.0` | 13.5.6 | OK for axios-based adapter tests |
| Load test | `autocannon ^7.15.0` | 7.15.0 | D7 |
| In-memory DB | `pg-mem ^2.8.0` | 2.9.1 | Unit tests only. It emulates PostgreSQL in JavaScript, so do not use it to prove row locks, advisory locks or concurrent transactions; prove those on the real database. (I did not test pg-mem's limits myself.) |
| Architecture checks | `graphlib ^2.1.8`, `@types/graphlib ^2.1.8`, `@mermaid-js/mermaid-cli ^10.6.0` | 2.1.8, 2.1.12, 10.9.1 | OK. `mermaid-cli` needs headless Chromium (Puppeteer); I installed it without the Chromium download. If CI is too slow, render diagrams locally before each PR. |
| Module-boundary lint (add, for D1) | `eslint-plugin-boundaries ^4.0.0` or `dependency-cruiser ^16.0.0` | 4.2.2 or 16.10.4 | **Fix:** your list has no tool for the boundary rule that D1 needs. Newer majors exist (7.4.5 and 18.9.0). I have not checked ESLint 9 flat-config support, so check before choosing. |

### 7.6 Rejected

- `svix`: your reason holds. Use HMAC with `node:crypto` (`createHmac`, `timingSafeEqual`) for ElectroCo v2 request signing (C7) and, optionally, for verifying TopUpNet callbacks (C5).
- `raw-body`: NestJS 10 has `rawBody: true` built in.
- `zod`: class-validator integrates with `@nestjs/swagger` and the global pipe. See section 8.
- Added by this review: `@nestjs/prisma` (does not exist), `bull` and `@nestjs/bull` (use BullMQ), `uuid` and `@types/uuid` (deprecated; use `crypto.randomUUID()`), `prom-client` (deprecated), `cache-manager-ioredis` (stale), `supertest` 6 (deprecated), `envalid` (redundant, optional).

### 7.7 Install commands (pinned ranges)

```bash
# core
npm install @nestjs/common@^10 @nestjs/core@^10 @nestjs/platform-express@^10 \
  reflect-metadata@^0.2 rxjs@^7.8 pg@^8.12 \
  @nestjs/typeorm@^10 typeorm@^0.3 \
  class-validator@^0.14 class-transformer@^0.5 @nestjs/config@^3 \
  cockatiel@^3 @nestjs/terminus@^10 @nestjs/schedule@^4 @nestjs/event-emitter@^2 \
  @nestjs/axios@^3 axios@^1.6 @nestjs/swagger@^7 \
  nestjs-pino@^3 pino@^8 pino-http@^8 helmet@^7 dayjs@^1.11 \
  fast-xml-parser@^4.3 fast-csv@^5

# money: install ONE (decided in X0)
npm install decimal.js@^10.4
npm install dinero.js@^2

# development and testing
npm install --save-dev @nestjs/testing@^10 jest@^29 ts-jest@^29 @types/jest@^29 \
  supertest@^7 @types/supertest@^7 @faker-js/faker@^8.4 \
  testcontainers@^10 @testcontainers/postgresql@^10 nock@^13.5 autocannon@^7.15 pg-mem@^2.8 \
  graphlib@^2.1 @types/graphlib@^2.1 @mermaid-js/mermaid-cli@^10.6

# broker: install ONE (decided in AR4)
npm install @nestjs/bullmq@^10 bullmq@^5
npm install @nestjs/microservices@^10 amqplib@^0.10

# optional and Stretch: only when the task starts
npm install nestjs-cls@^4 @nestjs/throttler@^5 @nestjs/cache-manager@^2 cache-manager@^5
```

I tested the core, money, development and broker lines together (no peer conflicts). I did not install the optional line. Left out on purpose: `envalid`, `uuid`, `@types/uuid`, `prom-client`, `cache-manager-ioredis`, `ts-pattern`, `compression`.

### 7.8 Money library: what I found

- Both options are exact. `decimal.js` gives `0.1 + 0.2 = 0.3`, while JavaScript floats give `0.30000000000000004`.
- **decimal.js** parses decimal strings exactly and has explicit rounding modes. 1.5% of 120.00 is 1.80, and 1.5% of 33.33 is 0.4995, which rounds half-up to 0.50 (then the 1.00 minimum fee applies).
- **Dinero.js 2.0.2** is a stable release. It stores integer minor units, which matches the piasters in ElectroCo v2. The API is functional: `dinero({ amount: 35000, currency: EGP })`, with `EGP` imported from `dinero.js/currencies`. Adding 350.00 and 2.50 gives 352.50. A percentage uses `multiply` with a scale and then needs a rescale and rounding step (1.5% of 120.00 came out as `1.80000` before rescaling). A string currency such as `'EGP'` is rejected, so the `Dinero({ ... })` call in the validation guide is the old v1 API. `@dinero.js/currencies` only has alpha builds on npm; you do not need it.
- My lean is `decimal.js` wrapped in a small `Money` class (EGP, two decimals), because the fee rules need explicit rounding and the API sends strings. Dinero is a fine alternative if you prefer integer minor units. Decide in X0 and record it in `module-interfaces.md`.

---

## 8. Validation and DTO standard (class-validator + class-transformer at Zod level)

Source: the guide you supplied. I tested its techniques in a clean NestJS 10 project (class-validator 0.14.4, class-transformer 0.5.1, `@nestjs/swagger` 7.4.2). Most of them work. Several are wrong or do not fit PayLink, and section 8.3 lists the corrections.

### 8.1 Two layers of validation

| Layer | Where | Checks | Result |
|---|---|---|---|
| 1. Edge | DTOs and the global pipe | Shape, type, format, length, unknown fields | 422 before any payment exists |
| 2. Domain | Services, driven by configuration | Min and max amount, daily limit, velocity, blocked account, biller-specific input fields, idempotency conflict | A domain outcome: a payment becomes Rejected with a clear reason (US-18), or 409 for an idempotency conflict |

The reason: US-18 says a payment over a limit is **Rejected** with a reason (a payment state), and business rule 5 says limits come from configuration. A decorator such as `@IsAmountInRange({ min: 5, max: 10000 })` hard-codes the limits and returns 422 without creating a Rejected payment. DTO decorators never contain a business limit.

### 8.2 Zod feature to PayLink technique

| Zod feature | Technique | PayLink use |
|---|---|---|
| Schema is the type | The DTO class is the type. No `InferDto` helper is needed. Type and rules can drift, so every DTO gets a test (8.6). | every DTO |
| `.strict()` | `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })`. Tested: an extra field gives 422 `property extra should not exist`. | every endpoint |
| `.pick` `.omit` `.partial` `.extend` | `PickType`, `OmitType`, `PartialType`, `IntersectionType` from `@nestjs/swagger` (they keep the validators and the OpenAPI metadata), or class inheritance | `UpdateBillerDto`, `AgentPaymentDto` |
| Nested objects | `@IsDefined() @ValidateNested() @Type(() => X)`; for arrays add `{ each: true }` | callback and field DTOs |
| `.refine()` | Custom decorators (`registerDecorator`, `applyDecorators`) for format rules only | `IsEgyptianPhone`, `MoneyString` |
| `.transform()` and `.trim()` | `@Transform` with a `typeof` guard; `@Type` only where a conversion is explicit | `Trim`, `MoneyString` |
| Discriminated union | `@Type` with `discriminator` for tagged payloads. For biller-specific input fields, validate against the catalog definition at runtime (8.5). | B0, B4a |
| Error messages and shape | `message` option on decorators; a recursive `flattenErrors`; status 422 | global pipe |
| OpenAPI from the schema | The `@nestjs/swagger` CLI plugin reads the DTO decorators (verify the `classValidatorShim` option in the 7.4.2 docs) | D4 |

### 8.3 Corrections to the guide (each one tested)

| The guide says | What I found | Do this instead |
|---|---|---|
| Compose with `Object.assign(Dto.prototype, Other.prototype)` | The validators are not copied. A valid email still fails with "an unknown value was passed to the validate function", and with `forbidUnknownValues: false` an invalid email passes. | `PartialType`, `PickType`, `OmitType`, `IntersectionType` from `@nestjs/swagger`, or class inheritance. `PartialType({})` gave 0 errors and `{ name: 5 }` gave 1, so the rules are kept. |
| Global `enableImplicitConversion: true` | The string `"false"` becomes `true` and passes `@IsBoolean`. A money string becomes a JavaScript number. | Keep implicit conversion off. Use explicit `@Type` and `@Transform`. |
| `amount` as `@IsInt` or `number`, `parseFloat(value) * 100`, `Dinero({ ... })` | Floats break rule 1, integers reject 350.50, and `Dinero({ ... })` is the v1 API (7.8). | Money is a **string** such as `"350.50"`, validated by `MoneyString()` and converted to `Money` in the application layer by string parsing. |
| `@IsAmountInRange({ min: 5, max: 10000 })` | Hard-codes business limits and returns 422 instead of a Rejected payment. | Remove it. Check the limits from configuration in the fraud chain (B3). |
| `exceptionFactory` built with `reduce` | Nested errors come out empty (`{"inner":[]}`). | A recursive `flattenErrors` (`{"inner.s":["s must be a string"]}`). |
| `@ValidateNested()` alone | A missing nested object passes silently. | Add `@IsDefined()`. |
| `@Type(() => Date)` alone | `"garbage"` becomes an Invalid Date with no error. | Add `@IsDate()` or `@IsISO8601()`. |
| Validation groups as a "discriminated union" | Groups switch rules per endpoint; they are not unions. | `PartialType(CreateDto)` for updates; `@Type` with `discriminator`, or runtime catalog validation, for varying payloads. |
| `@Expose()` on every input property | Only needed for `excludeExtraneousValues` and response serialization. `whitelist: true` already strips unknown fields. | Skip `@Expose()` on input DTOs. Use it on response DTOs with `ClassSerializerInterceptor`. |
| Email and password examples | PayLink has no login (a role guard is simulated, A3). | Not used. |

### 8.4 The validation kit (part of A1, +0.5 day)

Files under `app/src/shared/validation/`:
- `validation.config.ts`: the global pipe options.
- `flatten-errors.ts`: the error formatter and the error envelope `{ statusCode: 422, message: "Validation failed", errors: { "field.path": ["message"] } }`.
- Decorators: `MoneyString()`, `Trim()`, `IsEgyptianPhone()` (`^01[0-9]{9}$`).
- `dto-test.helper.ts`: `expectValid(Dto, plain)` and `expectInvalid(Dto, plain, "field")`, both running through the same pipe.
- The `@nestjs/swagger` CLI plugin enabled in `nest-cli.json`, so OpenAPI is generated from the DTOs (D4).

These are the snippets I ran (they behaved as described in 8.3):

```ts
// flatten-errors.ts
import { ValidationError } from '@nestjs/common';

export function flattenErrors(errors: ValidationError[], parent = ''): Record<string, string[]> {
  return errors.reduce<Record<string, string[]>>((acc, e) => {
    const path = parent ? `${parent}.${e.property}` : e.property;
    if (e.constraints) acc[path] = Object.values(e.constraints);
    if (e.children?.length) Object.assign(acc, flattenErrors(e.children, path));
    return acc;
  }, {});
}

// validation.config.ts
export const validationPipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,            // implicit conversion stays OFF on purpose
  errorHttpStatusCode: 422,
  exceptionFactory: (errors) =>
    new UnprocessableEntityException({
      statusCode: 422,
      message: 'Validation failed',
      errors: flattenErrors(errors),
    }),
});

// money.decorator.ts
export function MoneyString() {
  return applyDecorators(
    IsString({ message: 'amount must be a string like "350.50"' }),
    Matches(/^\d{1,10}(\.\d{1,2})?$/, { message: 'amount must be a positive decimal with at most 2 decimals' }),
    Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)),
  );
}

// composition and nesting
export class UpdateBillerDto extends PartialType(CreateBillerDto) {}
export class AgentPaymentDto extends PayBillDto {
  @IsUUID() agentId!: string;
  @IsUUID() customerId!: string;
}
// nested object: @IsDefined() @ValidateNested() @Type(() => Inner) inner!: Inner;
```

`MoneyString` accepted `"350.50"`, `"350"` and `" 12.5 "` (trimmed), and rejected `"350.555"`, `"-5"`, `"1e3"`, `""` and the number `350.5`. It accepts `"0.00"`, because the minimum amount is a domain check (B3).

### 8.5 DTOs and where the domain checks live

| DTO | Shape rules (layer 1) | Domain checks (layer 2) | Task |
|---|---|---|---|
| `RegisterCustomerDto` | name, Egyptian phone | duplicate phone (US-01) | A3 |
| `TopUpDto` | `MoneyString` amount, method (`card` or `agent_cash`) | amount above zero; agent has the funds | A4 |
| `InquiryDto` | biller id (UUID), `fields` object | `fields` checked against the catalog definition | B0, B4a |
| `PayBillDto` | idempotency key (UUID v4), wallet id, biller id, `fields`, `MoneyString` amount | min and max from configuration, daily limit, velocity, blocked account, idempotency conflict (409) | B4a, B3 |
| `AgentPaymentDto` (extends `PayBillDto`) | agent id, customer id | agent role, commission | A3, B1 |
| `CreateBillerDto`, `UpdateBillerDto` | name, service, field definitions; update is `PartialType` | admin role; unique code | B0 |
| `UpdateConfigDto` | key from an allow-list, value | value ranges (non-negative, minimum not above maximum) | A1 |
| `TopUpNetCallbackDto` | reference, status (`success` or `failed`), optional error code | unknown reference; duplicate callback ignored (`processed_events`) | C5 |
| `SettlementUploadDto` | biller, date, file id | file format per biller | A7 |
| `BlockAccountDto` | reason | support role | A3 |

**Catalog-driven fields (FR-7).** Each service defines its input fields (for example meter number, phone number) as data: `{ key, label, pattern, minLength, maxLength, required }`. A `CatalogFieldValidator` in Biller Catalog validates the `fields` object at runtime: it rejects unknown keys, missing required fields and pattern mismatches. This replaces a static discriminated union, because the fields change when an admin edits a biller.

### 8.6 Tests and review checks

- Every DTO has a table-driven test: valid cases, one invalid case per rule, an extra field rejected, whitespace trimmed, and for money: `"350.50"` accepted, `"350.555"`, `"-5"`, `"1e3"` and a number rejected.
- Named tests: `test_pay_bill_dto_rejects_money_as_number`, `test_pay_bill_dto_rejects_extra_field`, `test_validation_error_envelope_has_nested_paths`, `test_update_biller_dto_allows_partial`, `test_catalog_fields_reject_unknown_and_missing_keys`.
- Review checklist for every DTO PR: no business limit in a decorator, no `number` for money, no `Object.assign` composition, `@IsDefined()` next to `@ValidateNested()`, `@IsDate()` next to `@Type(() => Date)`, no implicit conversion.

---

## 9. Calendar and milestones

| Window | Milestone | Tasks (DAG) | Exit criteria |
|---|---|---|---|
| **Fri 27 Nov - Sun 29 Nov** | **M0: Foundation and architecture baseline** | X0, A1, A2, D1, AR1, AR3 | Rules and skills installed; ORM, money library and broker candidate decided; libraries installed with the pinned ranges from section 7.7; validation kit (section 8.4) in place; ADR-001 and ADR-003 accepted, with `arch-component-layers.mmd` and `arch-data-ownership.mmd`; migrations for 20 tables with the required indexes run in compose; `Money` type and config table; CI reports coverage and enforces the module-boundary and biller-DTO lint rules; issues created per task ID; catalogue file created |
| **Mon 30 Nov - Fri 4 Dec** | **M1: Money core** | C1, A3, A4, B0, B1, B2, C2a, D2, AR2, then start B4a | ADR-002 accepted with the communication diagram and saga table; ledger, hold, refund, wallet (TDD 1); fee Strategy (TDD 2); State machine (TDD 3); Catalog CRUD; role guard; mock billers in compose with failure switches and health endpoints; `BillerAdapter` port frozen; compose health checks; at least 10 endpoints |
| **Sat 5 Dec - Fri 11 Dec** (light week) | **M2: First end-to-end** | B4a, B4b, B3, A5, A6, C2b, D3, D6, C3, AR4, AR7 | "Pay electricity bill" works through compose; 201 and 202 responses; idempotency (HC 1); concurrency (HC 4); AquaCo refusal refunded (HC 3); notification retry (HC 5); fraud chain; circuit breaker and bulkhead tests green (NFR-3); deploy on `main` with health gate and rollback working; ADR-004 accepted with the event-driven diagram; deployment comparison written |
| **Sat 12 Dec** | Midterm | | No project work |
| **Sun 13 Dec - Tue 15 Dec** | **M3: Resilience and events** | C4, C5, C6, A7, D5a, D5b, D4, D7 (first run), AR5, start C7 | Timeout to Unknown with scheduler, supervisor and single-instance lock (HC 2); duplicate callbacks (HC 6); reconciliation pipeline flags differences (HC 7); new-biller proof (HC 8); at least 20 endpoints in OpenAPI; Notifications and Reconciliation run through the broker with dead-letter queue and idempotent consumers; deployment diagram matches compose; first load-test numbers including the slow-SMS scenario. B5 only if the critical path is safe. |
| **Wed 16 Dec** | **M4: Change and verify** | C7, D7 (final run), AR6, D6 re-check | ElectroCo v2 done with v1 still switchable by config and a changed-files report; load-test numbers recorded; quality analysis page written with those numbers and the resilience evidence table; deploy re-verified with the full stack |
| **Thu 17 Dec** | **M5: Freeze and package** | D8 | Feature freeze at noon. Report (max 15 pages) with the pattern table, README with two commands, demo video, catalogue complete, prompt-log verdicts complete |
| **Fri 18 Dec** | **Submit** | D8 | Morning: clean-clone test, `/p2-check`, tag `final`, upload PDF. No new work. |
| **Sat 19 Dec onward** | Discussion | | Each member practises a live change (section 14) |

Endpoint target (at least 20): accounts and wallet 6 (register, get account, upgrade, balance, history, top-up); billers 5 (list, required fields, admin create, edit, disable); payments 6 (inquiry, pay, get payment, support search, refund request, approve); callbacks and admin 4 (TopUpNet callback, get and update config, block/unblock); reports 3 (reconciliation, daily totals, health).

---

## 10. Documents and evidence checklist

| Item | Owner | Due |
|---|---|---|
| ADR-001 architecture style + `arch-component-layers.mmd` | Mohammed (AR1) | 29 Nov |
| ADR-003 data ownership + `arch-data-ownership.mmd` | Mahmoud (AR3) | 29 Nov |
| ADR-002 module communication + `arch-module-communication.mmd` | Adham (AR2) | 2 Dec |
| ADR-004 message broker + `arch-event-driven.mmd` | Mohammed (AR4) | 9 Dec |
| `arch-deployment.mmd` as built | Mohammed (AR5) | 15 Dec |
| One-page quality analysis: performance, availability, modifiability, with numbers and the resilience evidence table | Adham (AR6) | 16 Dec |
| One-page deployment comparison (local vs VM vs managed container service: cost, scaling, risk; Blue-Green, Canary, Rolling) | Mahmoud (AR7) | 9 Dec |
| Distributed pattern catalogue `docs/patterns/distributed-patterns.md` (every Core row has folder, test, status) | Mohammed; each task PR adds its rows | 16 Dec |
| 5+ pattern notes (problem, code before, AI prompt and answer, critique, final code) + pattern-to-folder table | Authors in section 3.3 | When the task merges |
| ElectroCo v2 changed-files report | Motaz | 16 Dec |
| Prompt log: 5+ new entries including 5 rejected or fixed AI suggestions, no `DRAFT` left | Everyone; Product lead checks | 17 Dec |
| Final report (max 15 pages): architecture, pattern catalogue, distributed pattern table, test and coverage results, pipeline, AI lessons with numbers; names who led what | Product lead (Motaz) | 17 Dec |
| README: a stranger runs the system with two commands | Quality and DevOps lead (Adham) | 17 Dec |
| Demo video (8 min): pay a bill through a mock biller, failed payment refunded, pipeline deploying | Mohammed + all | 17 Dec |
| `implementation-dag.mmd` kept up to date | Architecture lead | Ongoing |
| Library list installed with pinned ranges; `package.json` and `package-lock.json` committed; `npm audit` finding noted in the report | Mohammed (D1) with everyone (X0) | 29 Nov |
| Validation kit and DTO tests (section 8) | Mahmoud (A1) | 2 Dec |

---

## 11. Definition of done

**A code task is done when**
- Failing test, code and refactor commits exist (for the 3+ TDD features: A4, B1, B2).
- Tests and lint pass in CI and domain coverage has not dropped below 70%.
- Any Core pattern the task applies has its failure-mode test and its row in `docs/patterns/distributed-patterns.md`.
- DTOs follow the validation standard (section 8): shape checks in the DTO, business limits from configuration in the domain, money as a string, and a DTO test.
- A teammate from the next track reviewed it, and it was merged by merge commit or rebase, not squash.
- The traceability table in `docs/requirements.md` is updated, and any affected diagram or ADR is updated in the same PR.
- A prompt-log entry exists and the author can explain every line.

**An architecture task (AR) is done when**
- The ADR compares at least 2 real options with trade-offs tied to NFR ids, includes the Patterns considered table, states the decision and consequences, and was discussed in the team meeting.
- The diagram renders, uses the exact module and table names, and is consistent with the Phase 1 diagrams and specs.
- It is linked from `README.md` or the report outline, and the AI prompt used is logged.

**A milestone is done when** its exit criteria in section 9 are true and `/p2-check` shows no new gaps.

**Weekly rhythm:** 10-minute daily stand-up (done, next, blocked, any new dependency); `/graphify .` after each merged module; `/p2-check` every Monday and Thursday.

---

## 12. Risks and mitigations

| Risk | Likelihood | Mitigation |
|---|---|---|
| B4a becomes a bottleneck (everything waits for it) | High | C2a first so B4a uses the fake adapter; pair on B4a; start it as soon as A4, B0, B1, B2, C2a and AR2 merge |
| Capacity: about 49 person-days of work against about 45 available | High | Critical-first rule; B5 treated as not planned; Stretch patterns only with slack; time-boxed ADRs; the cut line; re-check capacity after M1 |
| Pattern overload: over-engineering delays the money path | Medium | Core only if forced by a hard case, NFR or brief requirement; Stretch and Considered are not built; a library is added only after the C2b or D5a decision |
| An unpinned `npm install` pulls NestJS 12 or TypeORM 1.x and breaks the stack | Medium | Install only with the pinned ranges (section 7.7); commit `package-lock.json`; `npm ci` in CI and Docker |
| DTO validation hides business rules, or money becomes a float | Medium | Two-layer validation (section 8.1); money is a string at the API; DTO tests and the review checklist in section 8.6 |
| A retry causes a double payment | Medium | Money-safety rule 1 (section 6.1); a test that a payment submit is never retried without the same biller reference |
| The circuit breaker adds an illegal state transition | Medium | Money-safety rule 2: refuse before creating the payment; state-machine tests stay unchanged |
| Architecture decisions made late or written after the code | Medium | AR1 and AR3 in M0, AR2 in M1, all before the module tasks that depend on them; the DAG makes them prerequisites |
| ADRs become long research instead of decisions | Medium | Time-box to the DAG effort; a one-hour spike for the broker; decide in the 20-minute meeting |
| Diagrams or the pattern catalogue drift from code | Medium | Update in the same PR; PR template checkbox; AR5 conformance check with Graphify and the lint rule |
| Mermaid syntax errors discovered at the end | Medium | Render check in CI or before every PR (D1) |
| Midterm week slows work | High | Put critical-path tasks in M1; use the light week for B4a, B4b, C2b, ADR-004 and high-slack tasks (D6, A6, AR7) |
| Concurrency bugs (negative balance, double charge) | Medium | Row locks and transactions in A4/A5; concurrency tests in CI from the start |
| Broker evolution takes longer than planned | Medium | Simplest broker chosen in AR4; D5a first, D5b after A7; fallback is an equivalent service split |
| Load target of 100 payments/s not met | Medium | First run in M3 (not at the end); instant mock billers; index and connection-pool tuning; Materialized View only if the ledger sum is the bottleneck |
| Squash merge erases TDD evidence | Medium | Repository merge settings and PR template checkbox; Quality lead checks `git log` weekly |
| AI-written code or ADRs nobody understands | Medium | Cross-track review, team meeting for every ADR, "explain this line" habit, discussion drills |
| A dependency was missed in the DAG | Medium | Anyone may add an edge by pull request; recompute levels at stand-up |
| Unconfirmed assumptions (Q18 AquaCo, Q19 NetCo contracts) | Low | Ask the instructor in the next lab; adapters isolate the change |
| Late submission (-10% per day) | Low | Freeze 17 Dec noon; submit 18 Dec morning |

---

## 13. Cut line (if behind, drop in this order)

1. NetCo batch biller (optional by the brief; C6 proves extensibility with a test biller).
2. All Stretch patterns (section 6.3): Cache-Aside, CQRS light, Materialized View, API throttling, Blue-Green.
3. B5: refund of a completed payment (US-27) and daily totals (US-28), both Could.
4. Fold two architecture diagrams into the ADRs as text tables (`arch-module-communication.mmd`, `arch-data-ownership.mmd`). Keep the component, event-driven and deployment diagrams.
5. Core patterns that are only documentation or light: Scheduler Agent Supervisor's supervisor step (keep the retry jobs), Pipes and Filters (a single function with clear stages is acceptable), Strangler Fig switch (keep v1 and v2 in the integration folder).
6. Extra diagrams and optional docs.
7. Optional skill tooling (ECC, Caveman, GSD) if it costs more time than it saves. Optional libraries (section 7.4) are installed only when their task starts.
8. Should stories (US-02, 17, 19, 21, 23, 24, 26) only after all Must stories and the 8 hard cases pass.

Never cut: the four ADRs (each with at least 2 options), the 8 hard-case tests (B4a, B4b, C3, C4, C5, A7, C6, D3), the 70% coverage gate, C7 (ElectroCo v2), D5a and D5b (broker evolution), D6 (deploy on `main` with health gate and rollback), AR6 (quality analysis), AR7 (deployment comparison), the Circuit Breaker, Bulkhead, Idempotent Consumer and Anti-Corruption Layer work, and the prompt log.

---

## 14. Preparing for the individual discussion (from 19 December)

Each member practises these 20-minute drills alone on the team's code, with a test:
- Add a new biller (adapter + configuration only).
- Add a new fee rule (a new Strategy).
- Add a new notification channel (a new Observer).
- Explain: why the ledger is double-entry, why Unknown is never auto-refunded, how idempotency works, what each of the four ADRs decided and which options were rejected and why, how the diagrams map to the folders, why the tasks were ordered as in the DAG, and which distributed patterns are in the code (circuit breaker, bulkhead, saga, idempotent consumer, dead-letter queue) and which were considered and rejected; why money is a string at the API and why limits are not validated in DTOs.

Review your own commits (`git log --author`) and be ready to say why each change exists and what the AI contributed.