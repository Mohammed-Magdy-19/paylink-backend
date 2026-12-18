# DAG Status

Live status of every task in `docs/phase-2-plan.md` section 4. The agent keeps this file current.

**Statuses:** TODO, DOING, REVIEW, MERGED, CUT.
**READY** = status TODO and every dependency MERGED.
**Flags:** ★ critical path, ◆ near-critical (architecture tasks that gate B4a).

**Update rules:** set DOING when a branch starts (write the branch name), REVIEW when the PR opens, MERGED once it is merged to `main`. Update this file in the same PR as the task, and verify against `git log` at the start of each session.

| ID | Flag | Task | Owner | Depends on | Effort (pd) | Level | Status | Branch / PR |
|---|---|---|---|---|---|---|---|---|
| X0 |  | Decisions and setup (install pinned libraries) | All | - | 1.0 | 0 | MERGED | feat/X0-decisions-and-setup |
| A1 |  | Money type, errors, config loader, validation kit | Mahmoud | X0 | 1.5 | 1 | MERGED | feat/A1-shared-kernel (PR #56) |
| A2 | ★ | Migrations (20 tables) + indexes | Mahmoud | X0 | 1.5 | 1 | MERGED | ci/A2-Data-Base (PR #51) |
| C1 |  | Mock billers + health endpoints | Motaz | X0 | 2.0 | 1 | MERGED | feat/C1-mock-billers (PR #54) |
| D1 |  | CI coverage, lint rule, Mermaid render check | Mohammed | X0 | 1.0 | 1 | MERGED | ci/D1-quality-gates |
| AR1 | ◆ | ADR-001 style + component diagram | Mohammed | X0 | 1.0 | 1 | MERGED | docs/AR1-architecture-style (PR #52) |
| AR3 |  | ADR-003 data ownership | Mahmoud | X0 | 0.75 | 1 | MERGED | docs/AR3-data-ownership (PR #57) |
| A3 |  | Accounts | Mahmoud | A1, A2, AR1, AR3 | 1.0 | 2 | MERGED | feat/A3-accounts (PR #67) |
| A4 | ★ | Wallet and ledger (TDD 1) | Mahmoud | A1, A2, AR1, AR3 | 2.0 | 2 | MERGED (PR #62) | feat/A4-wallet-ledger |
| B0 |  | Biller Catalog | Adham | A1, A2, AR1, AR3 | 1.0 | 2 | MERGED | ci/B0-Biller-Catalog (PR #64) |
| B1 |  | Fee Strategy (TDD 2) | Adham | A1, AR1 | 1.5 | 2 | REVIEW | feat/B1-fee-strategy |
| B2 |  | Payment State machine (TDD 3) | Adham | A1, AR1 | 1.5 | 2 | MERGED | ci/B2-State-Machine (PR #60) |
| C2a |  | BillerAdapter port + fake adapter (ACL) | Motaz | A1, AR1 | 0.5 | 2 | MERGED | feat/C2a-biller-adapter (PR #58) |
| D2 |  | Compose stack + health checks | Mohammed | C1, A2 | 1.0 | 2 | MERGED | feat/D2-compose-health-checks |
| AR2 | ◆ | ADR-002 module communication | Adham | AR1 | 0.75 | 2 | MERGED | ci/AR2-Saga-Choreography (PR #63) |
| A5 |  | Concurrency lock | Mahmoud | A4 | 1.0 | 3 | MERGED | feat/A5-concurrency-lock (PR #69) |
| A6 |  | Audit log | Mahmoud | A4 | 1.0 | 3 | MERGED | feat/A6-audit-log (PR #70) |
| B3 |  | Fraud chain | Adham | A3 | 1.5 | 3 | TODO | |
| B4a | ★ | Pay bill + idempotency (fake adapter) | Adham | A4, B0, B1, B2, C2a, AR2 | 2.0 | 3 | MERGED | ci/B4a-pay-Bill-Orchestration (PR #77) |
| C2b |  | Real adapters + circuit breaker, bulkhead, retry | Motaz | C2a, C1, B0 | 2.0 | 3 | MERGED | feat/C2b-real-adapters (PR #74) |
| D3 |  | Notifications (Observer) | Mohammed | B2, AR2 | 1.5 | 3 | MERGED | feat/D3-notifications (PR #75) |
| D6 |  | Deploy on main + health gate + rollback | Mohammed | D1, D2 | 1.5 | 3 | MERGED | feat/D6-deploy-rollback (PR #76), fix/D6-rollback-tag (PR #82) |
| AR4 |  | ADR-004 broker + event diagram | Mohammed | AR2 | 0.75 | 3 | MERGED | docs/AR4-message-broker (PR #78) |
| B4b |  | Fraud + lock in payment | Adham | B4a, B3, A5 | 1.0 | 4 | MERGED | ci/B4b-plug-fraud-chain (PR #79) |
| C3 |  | AquaCo refusal + refund | Motaz | B4a, C2b, D3 | 0.5 | 4 | MERGED | feat/C3-aquaco-refusal (PR #84) |
| C4 | ★ | Timeout Unknown + retry jobs, supervisor, advisory lock | Motaz | B4a, C2b | 1.75 | 4 | MERGED | feat/C4-timeout-retry (PR #87) |
| C5 |  | TopUpNet callbacks (idempotent consumer) | Motaz | B4a, C2b | 1.0 | 4 | MERGED | feat/C5-topupnet-callback (PR #85) |
| C6 |  | New biller proof (HC 8) | Motaz | C2b | 0.5 | 4 | MERGED | feat/C6-new-biller-proof (PR #86) |
| D5a |  | Broker: Notifications (DLQ, idempotent consumer) | Mohammed | D3, D2, AR4 | 1.75 | 4 | MERGED | feat/D5a-broker-notifications (PR #81) |
| AR7 |  | Deployment comparison | Mahmoud | D6 | 0.75 | 4 | MERGED | docs/AR7-deployment-comparison (PR #80) |
| A7 | ★ | Reconciliation pipeline (pipes and filters) | Mahmoud | C4 | 1.5 | 5 | MERGED | feat/A7-reconciliation-pipeline (PR #97) |
| B5 |  | Support search + refund request (Could) | Adham | B4b, A6 | 1.0 | 5 | TODO | |
| C7 |  | ElectroCo v2 (v1 kept, config switch) | Motaz | C3, C4, C5, C6, B4b | 1.5 | 5 | MERGED | feat/C7-electroco-v2 (PR #88) |
| D4 |  | OpenAPI check (swagger plugin) | Mohammed | B4b | 0.5 | 5 | MERGED | feat/D4-openapi-logging (PR #93) |
| D7 |  | Load test | Motaz | B4b, D2, C2b | 1.5 | 5 | MERGED | feat/D7-load-test (PR #90); CI follow-up `fix/d7-load-test-ci-jitter` (PR #96) |
| AR5 |  | Deployment diagram as built | Mohammed | D5a, D6 | 0.5 | 5 | MERGED | docs/AR5-deployment-conformance (PR #94) |
| D5b | ★ | Broker: Reconciliation (claim check) | Mohammed | A7, D5a | 1.0 | 6 | REVIEW | feat/D5b-broker-reconciliation (PR #99) |
| AR6 |  | Quality analysis + resilience evidence | Adham | D7, C7 | 0.75 | 6 | MERGED | AR6-Task-Quality-Analysis (PR #95) |
| D8 | ★ | Final assembly | All (Motaz leads) | D4, D5b, AR5, AR6, AR7 | 2.0 | 7 | TODO | |

Total tasks: 39. Total estimated effort: 46.75 person-days (about 3.5 over team capacity; see plan section 4.5).

For Mahmoud, A3 (PR #67), A4 (PR #62), A5 (PR #69), A6 (PR #70), A7 (PR #97), and AR7 (PR #80) are merged. B4a (PR #77), AR4 (PR #78), B4b (PR #79), D5a (PR #81), D6 rollback-tag fix (PR #82), B5 (PR #83), C3 (PR #84), C5 (PR #85), C6 (PR #86), C4 (PR #87), C7 (PR #88), runtime wiring (PR #89), D7 (PR #90), C4 lock-test fix (PR #92), D4 (PR #93), AR5 (PR #94), AR6 (PR #95), D7 CI follow-up (PR #96), and A7 (PR #97) are merged.
