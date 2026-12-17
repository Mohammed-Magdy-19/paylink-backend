# Distributed Pattern Catalogue

Cloud and distributed system patterns applied in PayLink (see `docs/phase-2-plan.md` section 6). Each task's PR adds or updates its rows. The Architecture lead checks this file weekly, and the table feeds the one-page pattern table in the final report.

**Classes:** Core = implemented with a failure-mode test. Stretch = only with slack. Considered = documented, not built (reason in the ADR or analysis).
**Status:** TODO, DOING, DONE. Planned folders are suggestions; correct them to the real layout when the code exists.

See the [AR7 deployment comparison](../deployment-comparison.md) for the local Compose, VM, managed-container, release-strategy, and cloud-pattern trade-offs.

## Core patterns

| Pattern | Task | Planned folder | Failure-mode test | Status |
|---|---|---|---|---|
| [Append-only audit trail](append-only.md) | A6 | `app/src/shared/db/`, `app/src/modules/accounts-wallet/application/` | `test_wallet_movement_audit_failure_rolls_back_ledger_entries`, `test_database_rejects_audit_record_updates_and_deletes` | DONE (one `LEDGER_*` audit row per ledger posting; account actions share the state transaction; Biller Catalog audit is OPEN for B0) |
| Retry | C2b, C4, D3 | `app/src/modules/biller-integration/resilience/`, `app/src/modules/notifications/` | `test_unknown_requeried_at_1_5_15_minutes`, `test_notification_retried_3_times_then_undelivered`, `test_payment_submit_not_retried_without_biller_reference` | DOING (D3 notification retries up to `notification.retries` = 3 then `UNDELIVERED` implemented & tested; C2b done: `test_retry_waits_between_attempts`, `test_retry_stops_when_the_circuit_opens` in `resilient-biller-adapter.spec.ts`; retry covers `inquiry` and `queryStatus` only, never `pay`. C4 pending) |
| Circuit Breaker | C2a, C2b | `app/src/modules/biller-integration/resilience/` | `test_circuit_opens_after_threshold_and_refuses_before_payment_created`, `test_half_open_probe_closes_circuit`, `test_biller_outage_does_not_stop_other_billers` | DONE (C2a froze `isAvailable` and the `UNAVAILABLE` outcome. C2b: `test_open_circuit_refuses_a_payment_before_anything_is_sent`, `test_circuit_half_opens_and_closes_when_the_probe_succeeds`, `test_circuit_stays_open_when_the_half_open_probe_fails`, `test_circuit_state_is_per_biller_one_open_circuit_does_not_affect_another`) |
| Bulkhead | C2b, D5a | `app/src/modules/biller-integration/resilience/`, `docker-compose.yml` (`notifications-worker`) | `test_slow_aquaco_does_not_starve_electroco` | DONE (C2b biller HTTP agent/semaphore bulkhead + D5a isolated `notifications-worker` container in `docker-compose.yml`) |
| Health Endpoint Monitoring | C1, D2, D6 | `app/src/health.controller.ts`, `app/src/mock-billers/health/`, `docker-compose.yml`, `scripts/deploy.cjs` | `test_mock_biller_health_returns_503_when_down`, `test_mock_biller_health_recovers_after_reset`, `test_mock_biller_health_is_never_delayed`, `test_health_returns_503_when_database_down`, `test_ready_fails_when_database_down`, `test_deploy_rolls_back_when_health_fails` | DONE | `test_mock_biller_health_recovers_after_reset`, `test_mock_biller_health_is_never_delayed`, `test_health_returns_503_when_database_down`, `test_ready_fails_when_database_down`, `test_deploy_rolls_back_when_health_fails` | DOING (C1 mock biller health and D2 `/health/ready` + Compose health checks done; D6 deploy health gate pending) |
| Queue-Based Load Leveling | D5a, D7 | `app/src/shared/events/`, `app/src/modules/notifications/` | `test_outbox_relay_publishes_pending_events_to_broker` (D5a), `test_payment_latency_unaffected_when_sms_provider_slow` (D7) | DOING (D5a outbox + `notifications.queue` implemented & tested; D7 load-test pending) |
| Quarantine | D5a, A7 | `app/src/shared/events/`, `app/src/modules/notifications/`, `app/src/modules/reconciliation/` | `test_poison_message_goes_to_dead_letter_after_3_attempts`, `test_malformed_settlement_line_listed_not_fatal` | DOING (D5a `paylink.dlx` / `paylink.dlq` + `DEAD_LETTERED` nack after 3 attempts implemented & tested; A7 pending) |
| Index Table | A2, AR3 — [ADR-003](../adr/003-data-ownership.md) | `app/src/migrations/` | `test_migration_creates_required_indexes` | TODO |
| Append-only ledger | A4 | `app/src/modules/accounts-wallet/` | `test_ledger_entries_per_transition`, `test_database_rejects_ledger_entry_updates_and_deletes` | DONE |
| Claim Check | D5b, A7 | `app/src/modules/reconciliation/` | `test_reconciliation_event_carries_file_reference_not_content` | TODO |
| Asynchronous Request-Reply | B4a, C4, C5 | `app/src/modules/payment-processing/`, `app/src/modules/biller-integration/topupnet/` | `test_pay_returns_202_with_status_url_when_unknown`, `test_topupnet_callback_correlated_by_reference` | TODO |
| Publisher-Subscriber | D3, D5a, D5b | `app/src/shared/events/`, `app/src/modules/notifications/` | `test_outbox_relay_publishes_pending_events_to_broker`, `test_completed_event_reaches_notifications_and_reconciliation` | DOING (D3 in-process listener + D5a `paylink.events` topic exchange & outbox relay done; D5b pending) |
| Competing Consumers | D5a | `docker-compose.yml` (`notifications-worker`), `app/src/worker.main.ts` | `test_two_workers_no_duplicate_notification` | DONE (`prefetch(1)` + `processed_events` deduplication; tested with 2 competing consumers & scalable in Compose) |
| Idempotent Consumer | C5, D5a, D5b | `app/src/modules/notifications/`, `processed_events` | `test_duplicate_callback_ignored`, `test_duplicate_message_processed_once` | DOING (D5a `processed_events` `eventId` + `version` deduplication implemented & tested; C5/D5b pending) |
| Pipes and Filters | A7 | `app/src/modules/reconciliation/` | `test_reconciliation_stages_parse_validate_match_classify_report` | TODO |
| Anti-Corruption Layer | C2a, C2b, C6, C7 | `app/src/modules/biller-integration/`, `app/src/mock-billers/` | `test_biller_dto_not_imported_outside_integration`, `test_electroco_v2_mapped_to_canonical_model`, `test_mock_biller_types_not_imported_outside_boundary`, `test_mock_billers_import_nothing_from_application_modules`, `test_other_modules_cannot_deep_import_biller_integration_internals`, `test_public_entry_exports_exactly_the_frozen_runtime_surface`, `test_contract_resubmitting_a_payment_reference_is_processed_once` | DOING (C1: mock biller boundary tests done. C2a: port, canonical model, error taxonomy, factory, fake adapter and the type-only-import boundary rule done and frozen in `module-interfaces.md`. C2b: real ElectroCo, AquaCo and TopUpNet adapters map to the canonical models and error codes, tested over real HTTP against the C1 mocks and with `nock`. Pending: `test_electroco_v2_mapped_to_canonical_model` in C7, C6) |
| Leader Election (advisory lock) | C4, A7 | `app/src/modules/biller-integration/`, `app/src/modules/reconciliation/` | `test_two_instances_retry_scheduler_runs_once` | TODO |
| Saga (orchestrated) | B4a, B4b, C3, AR2 | `app/src/modules/payment-processing/` | `test_hold_compensated_by_release_on_failure`, `test_unknown_never_compensated_automatically` | TODO |
| Choreography | D3, D5a, A7 | `app/src/modules/notifications/` (ADR-002, ADR-004) | `test_notification_failure_never_changes_payment_state` | DOING (D3 + D5a async broker notification worker isolated from payment state; A7 pending) |
| Scheduler Agent Supervisor | C4 | `app/src/modules/biller-integration/` | `test_supervisor_marks_awaiting_reconciliation_after_3_failures` | TODO |
| [Locking and Semaphores](locking-and-semaphores.md) | A5, B4b, C2b | `app/src/modules/accounts-wallet/`, `app/src/modules/biller-integration/resilience/` | `test_concurrent_payments_one_rejected`, `test_concurrent_payment_burst_keeps_wallet_balance_non_negative` (HC 4) | DOING (A5 wallet row lock done; B4b orchestration and C2b biller semaphore done: `test_semaphore_limits_concurrent_payments_to_the_configured_number`, bulkhead via cockatiel) |
| Gateway Offloading (in-app) | A3, D4 | `app/src/shared/auth/` (identity extraction, role decorator and guard); `app/src/shared/` (D4 interceptors) | `test_admin_endpoints_authorize_%s_with_expected_status`, `test_missing_gateway_identity_returns_401`, `test_client_supplied_role_header_is_not_a_gateway_identity` | DOING (A3 roles and validation complete; D4 correlation ID and request logging pending) |
| External Configuration Store | A1, D6, AR3 — [ADR-003](../adr/003-data-ownership.md) | `app/src/shared/config/` | `test_limit_change_without_restart`, `test_missing_config_key_fails_fast`, `test_config_set_rejects_out_of_range`, `test_config_min_not_above_max`, `test_config_set_rejects_unknown_key`, `test_config_getters_return_typed_values`, `test_postgres_config_store_reads_and_writes_config_entry` | DONE |
| Strangler Fig (light) | C7 | `app/src/modules/biller-integration/electroco/` | `test_electroco_version_switch_by_config` | TODO |
| Rolling deployment with health gate | D6 | `.github/workflows/ci.yml`, `docker-compose.yml`, `scripts/deploy.cjs`, `docs/deploy.md` | `test_deploy_rolls_back_when_health_fails` | DONE |

## Stretch patterns (only with slack)

| Pattern | Task | Trigger to do it | Status |
|---|---|---|---|
| Cache-Aside (config, catalog; never balances) | A1, B0 | Load test shows config or catalog reads are a bottleneck | NOT PLANNED |
| CQRS (light) | B5 | B5 planned and time remains | NOT PLANNED |
| Materialized View (balance snapshot, daily totals) | A4, D7 | Ledger `SUM` fails the p95 target | NOT PLANNED |
| API throttling | D4 | After the load test passes | NOT PLANNED |
| Blue-Green deployment | D6, AR7 | D6 done early and time remains | NOT PLANNED |

## Considered, not built

Sharding, Replication, Event Sourcing (full), Priority Queue, Sequential Convoy, Messaging Bridge, BFF, Gateway Routing and Aggregation, Sidecar and Ambassador, Static Content Hosting and Geode, Federated Identity and Valet Key, Gatekeeper, Deployment Stamps, Canary deployment. Reasons are in `docs/phase-2-plan.md` section 6.4 and in the "Patterns considered" table of each ADR.