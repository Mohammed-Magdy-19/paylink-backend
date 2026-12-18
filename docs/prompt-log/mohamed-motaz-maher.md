# PayLink: Prompt Log — Mohamed Motaz Maher

> Prompts authored by **Mohamed Motaz Maher** (split from [`docs/prompt-log.md`](../prompt-log.md)).

## Summary table

| ID | Date | Author | Stage | Tool and model | Prompt | Summary of answer | Verdict and why |
|---|---|---|---|---|---|---|---|
| P-15 | `2026-11-25` | Mohamed Motaz Maher | Design (biller contracts) | Antigravity (Gemini) | [Create Phase 1 biller contract specs](#p-15-create-phase-1-biller-contract-specs) | Generated `electroco-v1.md`, `aquaco.md`, `topupnet.md`, and `netco.md` under `docs/design/billers/` aligned with `requirements.md` and `docs/design/specs/`. | Accepted: all four biller contracts follow Phase 1 scope, exact decimal EGP strings, and mock assumption rules (`Q18`/`Q19`). |
| P-15a | `2026-11-25` | Mohamed Motaz Maher | Documentation / reporting | Antigravity (Gemini) | [Create Phase 1 submission report source](#p-15a-create-phase-1-submission-report-source) | Generated `docs/reports/phase-1/phase-1-report.md` compiling requirements, specs, billers, prompt log, and explicit `[TO BE FILLED]` placeholders for missing artifacts. | DRAFT: verdict pending (verify `[TO BE FILLED]` team/stack/diagram/CI sections before PDF export). |
| P-17 | `2026-12-14` | Mohamed Motaz Maher | Implementation (C1) | Claude Code / Claude Sonnet 5.5 | [Implement C1: mock billers and health endpoints](#p-17-implement-c1-mock-billers-and-health-endpoints) | Added ADR-005 and `app/src/mock-billers/`: ElectroCo (JSON), AquaCo (SOAP XML) and TopUpNet (async callback) mocks with runtime failure switches (delay, error, down, duplicate callback), `/health` and `/_control/*`, three compose services, import-boundary tests (171 tests in total, 96% statement coverage), and the traceability, pattern, DAG and README updates. Pushing was not possible from the session, so all commits are local. | pending |
| P-49 | `2026-12-18` | Mohamed Motaz Maher | Implementation (C5) | OpenCode / DeepSeek V4.1 Flash | [Implement C5: TopUpNet callback idempotency](#p-49-implement-c5-topupnet-callback-idempotency) | Added `POST /callbacks/billers/topupnet` with `TopUpNetCallbackDto`, `TopUpNetCallbackService`, `PaymentCallbackRepository` (Prisma and in-memory), `processed_events` claim in `topupnet-callbacks` consumer group inside the payment transaction, `biller_callbacks` logging, support history callbacks, and FR-14 / pattern / DAG updates. | DRAFT: verdict pending |
| P-50 | `2026-12-18` | Mohamed Motaz Maher | Implementation (C6) | OpenCode / DeepSeek V4.1 Flash | [Implement C6: new-biller proof](#p-50-implement-c6-new-biller-proof-us-29-hard-case-8) | Added the `TESTBILLER` proof adapter, `BILLER_TESTBILLER_*` configuration, and `test_new_biller_added_without_changing_modules`; the full non-container suite passed 64 suites / 815 tests (95.53% global line coverage). | DRAFT: verdict pending |

---

## Full prompts

### P-15: Create Phase 1 biller contract specs

```text
ROLE
You are a senior backend architect and technical writer working on Phase 1
of PayLink, an Egyptian bill-payment and digital wallet backend.

CONTEXT
We are in Phase 1 (documentation and DevOps skeleton only; no application or
mock server code). The sources of truth are docs/requirements.md (v1.0) and
docs/design/specs/ (business-rules.md, ledger-rules.md, module-interfaces.md,
state-transactions.md, hard-cases.md). All money is exact 2-decimal EGP
(never floats), and payment states are strictly: Initiated, FundsHeld,
SentToBiller, Completed, Failed, Unknown, Refunded, Rejected.

TASK
Create the docs/design/billers/ folder containing concise (~1 page each)
biller contract specifications:
1. electroco-v1.md — Electricity (REST/JSON, synchronous < 1 s, live inquiry
   by meterNumber, immediate confirmation, status re-query, Phase 2 v2 note).
2. aquaco.md — Water (SOAP-style XML over HTTP, 2-4 s latency, SubscriberNo
   per Q18, rejects overpayment above bill due, status re-query).
3. topupnet.md — Mobile top-up (REST/JSON async, phoneNumber + amount,
   NO_LIVE_INQUIRY, 202 "accepted" within 10 s per Q10, duplicate-safe
   "success"/"failed" callbacks per US-14 / Hard Case 6, status re-query).
4. netco.md — Internet, marked optional per FR-15 (daily batch CSV,
   customerAccountNumber per Q19, NO_LIVE_INQUIRY, out of scope for live
   10 s timeouts per Q10, next-morning result/settlement CSV).

Each file must include: overview & configuration, request/response schemas,
error & state mapping using module-interfaces.md codes, worked numeric
examples from business-rules.md, nightly settlement CSV schema, and mock
failure hooks for Hard Cases 2, 3, 6, 7 and NFR-3.

CONSTRAINTS
- Do not write any application, adapter, or mock server code.
- Represent all JSON/XML/CSV money amounts as 2-decimal EGP strings.
- Label unconfirmed mock field names, endpoints, and error codes as Phase 1
  mock assumptions (referencing Q18/Q19).
- Plan first and confirm ambiguities (such as netco.md) before writing.

OUTPUT FORMAT
Four Markdown files under docs/design/billers/ matching the header, table,
and cross-link style of docs/design/specs/.
```

Answer summary: Generated `electroco-v1.md`, `aquaco.md`, `topupnet.md`, and `netco.md` under `docs/design/billers/` aligned with `requirements.md` and `docs/design/specs/`.
Verdict: Accepted: all four biller contracts follow Phase 1 scope, exact decimal EGP strings, and mock assumption rules (`Q18`/`Q19`).

### P-15a: Create Phase 1 submission report source

```text
ROLE
You are a technical writer and software architect preparing the Phase 1
submission report source for PayLink, an Egyptian bill-payment and digital
wallet backend.

CONTEXT
Phase 1 deliverables (Student Brief pp. 11-12) require a PDF report covering
Requirements, Design, DevOps Foundation, and Prompt Log. The repository
already contains docs/requirements.md (v1.0), docs/design/specs/*.md,
docs/design/billers/*.md, and docs/design/specs/prompt-log.md (P-01 to
P-08), while team/stack metadata, diagrams (docs/design/diagrams/), and
DevOps skeleton files (app/, Dockerfile, docker-compose.yml, ci.yml) are
not yet present on this branch.

TASK
Create docs/reports/phase-1/phase-1-report.md as the Markdown source for
the Phase 1 PDF deliverable, covering:
1. Cover header with project metadata, Phase 1 rotating roles, and declared
   stack.
2. Requirements pack summary: problem summary, stakeholders, glossary,
   business rules and worked fee/commission examples, US-01 to US-30
   priority breakdown, NFR-1 to NFR-10 metrics, and Q1-Q19 decisions.
3. Design pack summary: 6+2 modules and 6 design patterns, 8-state payment
   life cycle, double-entry ledger and audit rules, 4 biller contracts, 8
   hard cases, plus explicit diagram/API/DB placeholders.
4. DevOps foundation governance rules and verification checklist.
5. Prompt log summary (P-01 to P-08) and open consistency items before the
   phase-1 tag.

CONSTRAINTS
- Follow AGENTS.md: plan first and confirm defaults before writing.
- Never invent team names, stack choices, CI results, or diagram evidence;
  mark missing items explicitly as [TO BE FILLED].
- Use exact decimal EGP figures and exact PayLink state names from the
  sources of truth.

OUTPUT FORMAT
One Markdown file at docs/reports/phase-1/phase-1-report.md ready to
export to PDF.
```

Answer summary: Generated `docs/reports/phase-1/phase-1-report.md` compiling requirements, specs, billers, prompt log, and explicit `[TO BE FILLED]` placeholders for missing artifacts.
Verdict: DRAFT: verdict pending (verify `[TO BE FILLED]` team/stack/diagram/CI sections before PDF export).

### P-17: Implement C1 mock billers and health endpoints

```text
Issue #14 "C1: Mock billers + health endpoints". Implement task C1 ("Mock billers:
ElectroCo, AquaCo, TopUpNet with failure switches (delay, error, duplicate callback)
and a health endpoint") for the PayLink Phase 2 backend.

Before writing any code or tests: read the project rules, skills/agent rules,
phase-2-plan (sections 2, 3.2, 3.3, 4.1, 4.4, 5.4, 6.1, 6.2, 7, 8, 10, 11),
docs/requirements.md and the architecture docs and Compose file.

Work on the dedicated branch feat/C1-mock-billers with small TDD commits (failing test,
implementation, refactor). Do not squash.

Requirements: three mock billers that run in Docker Compose; runtime-configurable
failure switches (delay, error, duplicate callback); a health endpoint for health
checks and circuit-breaker half-open probes; biller DTOs stay inside the mock-billers
boundary; only approved libraries; section 8 validation rules.

Definition of done: tests for all three billers, each switch and health; lint green and
coverage above 70%; US-15 traceability in docs/requirements.md; a row in
docs/patterns/distributed-patterns.md; diagram updated if Compose changed; a prompt-log
entry with the suggestions that were rejected or corrected.
```

Follow-up prompts in the same session (shortened):

- "okay retry and don't create new branch the branch already exists work on it and I give you the permission to push" (after the user declined the first read-only attach request).
- "the first okay write it short ADR first no need to install the github app try commiting it locally" (layout: one image, three compose services).
- "okay the element list is fine and the ADR is good I want you to add these changes and then I will push it the repo myself" (ADR accepted; diagram element list approved; the user pushes).

Answer summary: ADR-005 (accepted by the task author on 2026-12-13); mock billers under `app/src/mock-billers/`; one image started three times with `MOCK_BILLER`; switches kept in memory per process and changed through `/_control/switches`; `GET /health` answers 503 only in `DOWN` mode and is never delayed; `docker-compose.yml`, `.env.example`, `deployment-compose.mmd`, README, requirements, pattern catalogue and DAG status updated; 22 commits on `feat/C1-mock-billers` (red, green and refactor per cycle), all local.

What the AI got wrong or the team should check (honest notes):

1. **Shared switch state bug (corrected).** The first version of `MockCoreModule.forBiller` created the switch state with `useValue`, so every app created in one process shared one state. 14 ElectroCo tests got 503 on fresh apps. The AI found it from the failing tests and fixed it with `useFactory`.
2. **AquaCo default delay (needs a decision).** The AquaCo contract (section 6) says 2 to 4 seconds, but the plan wants instant mock billers for the load test (D7). The AI chose delay 0 by default and "slow AquaCo" through `PUT {"delayMs":3000}` or `MOCK_AQUACO_DELAY_MS`. The team must confirm this.
3. **AquaCo fault status codes (assumption).** The contract does not give them. The AI used HTTP 500 for business faults (SOAP Fault) and 400 for malformed requests. Not confirmed by the contract.
4. **Ports 4001, 4002 and 4003 are an assumption** (ADR-005).
5. **Local copy of the validation kit.** The shared validation kit belongs to task A1 and did not exist, so the mocks carry a small local copy of the section 8.4 pipe. It must be replaced or reconciled when A1 merges.
6. **Stale or wrong repo docs, corrected.** The pattern catalogue planned `app/src/health/` but the real file is `app/src/health.controller.ts`; `dag-status.md` still showed X0 as REVIEW although it was merged (PR #50). `AGENTS.md` mentions `state-transitions.md` but the file is `state-transactions.md` (not changed, to be fixed by the team).
7. **Not verified.** The Docker daemon was missing in the session, so `docker compose up` was never run. `docker compose config` is valid, and the compiled mocks passed the compose health check command when started with production dependencies only.
8. **No push.** Pushes were refused (403, GitHub App not installed). The user pushes from their own machine.

Verdict: DRAFT: verdict pending

### P-49: Implement C5 TopUpNet callback idempotency

```text
Implement Task C5 (US-14, Hard Case 6) on branch feat/C5-topupnet-callback.
TopUpNet callbacks arrive asynchronously at POST /callbacks/billers/topupnet.
Duplicate callbacks must be ignored and logged with no second state change or
ledger entry, and callbacks must be correlated by payment reference. Follow
TDD with the failure-mode duplicate callback test first, DTO shape rules from
section 8, the processed_events table for deduplication, and update the
traceability, pattern catalogue, DAG status and prompt log.
```

Follow-up prompts in the same session (shortened):

- "nothing changed on github or on my local machine" (start branch/issue/DAG work locally).
- "can you stop for a second" (paused while the background payment-processing test run finished).

Answer summary: Branch `feat/C5-topupnet-callback`; red tests committed first (`bfeec4c`) for the duplicate callback, correlation by reference, failed callback compensation, Unknown success, concurrent duplicates, unknown reference and `TopUpNetCallbackDto`; implementation adds the callback controller/DTO/service, Prisma and in-memory callback repositories, `processed_events` claim in consumer group `topupnet-callbacks` inside the same payment transaction as state and ledger writes, and `biller_callbacks` logging surfaced through support history. Updated FR-14 traceability, the Asynchronous Request-Reply and Idempotent Consumer pattern rows, and DAG status.

What the AI got wrong or the team should check (honest notes):

1. **Red test helper and ledger assertions corrected.** The first failing-test commit typed the supertest helper as `async` and asserted `BILLER_PAYABLE` rows from the support view, which only returns the customer wallet history; both were fixed in follow-up test commits before green.
2. **Pre-existing `main` breakage repaired on the branch.** `notifications.service.ts` returned `void` while `NotificationBrokerConsumer` expected `{ undeliveredCount }`; the C3 AquaCo spec passed `accountsRepo` into the fraud-check constructor slot; and `pay-bill.service.ts` had an unused variable failing lint. These were blocking the C5 tests/build and are flagged for review.
3. **Callback ownership differs from proposed ADR-003 line 109.** The callback handler lives in Payment Processing because it owns the payment state/ledger transaction; `processed_events` is used per `consumer_group` (`topupnet-callbacks`) alongside Notifications' D5a consumer group. ADR-003 still lists this as OPEN and should be reviewed by the architecture lead.
4. **Success notification phone added.** `payment.completed` emitted by the callback service includes `recipientPhone` (looked up after commit, isolated from payment state) so the existing completed notification listener can send the SMS; `PayBillService`'s completed event still omits it.
5. **Not verified.** The Docker-backed `pay-bill.concurrency.spec.ts` testcontainer could not start in this environment (no working container runtime); all other local suites, lint, build and dependency-boundary checks passed.
6. **No push.** Commits are local on `feat/C5-topupnet-callback`; no PR opened yet.


### P-50: Implement C6 new-biller proof (US-29, Hard Case 8)

```text
Implement Task C6 (US-29, Hard Case 8) on branch feat/C6-new-biller-proof.
Add a test biller through an adapter and configuration only. Follow TDD:
write test_new_biller_added_without_changing_modules first so it proves that
no source outside Biller Integration references the new biller, then add the
adapter and BILLER_TESTBILLER_* configuration, keep the public entry frozen,
and update the Anti-Corruption Layer pattern row, traceability, DAG status
and prompt log.
```

Answer summary: Branch `feat/C6-new-biller-proof`; red commit `9426cbf` adds `test-biller-proof.spec.ts` (config loading, config-driven adapter creation, end-to-end inquiry/pay/queryStatus through the global factory, and the zero-references-outside-Biller-Integration check) and `test-biller-adapter.spec.ts` (wire mapping, canonical money, refusals, transport failures, timeout/500/unreadable `UNKNOWN`, query status and health). Green commit `236541a` adds `TestBillerAdapter` and its private DTO under `infrastructure/testbiller/`, `TESTBILLER` to the Biller Integration code list and adapter switch, and `BILLER_TESTBILLER_*` settings in `.env.example`; refactor commit `5506471` shares the confirmed-payment mapping between `pay` and `queryStatus`. The public entry `index.ts` is unchanged. Full non-container suite: 64 suites / 815 tests passed; global line coverage 95.53%; lint, build and dependency boundaries passed.

What the AI got wrong or the team should check (honest notes):

1. **Pre-existing `main` breakage repaired on the branch.** `notifications.service.ts` returned `void` for failed notifications while the broker consumer expected `{ undeliveredCount }`, and the C3 AquaCo refusal spec passed a repository into the fraud-check constructor slot. Commits `939ada6` and `d9d2d0e` repair these same failures as the C5 branch; the two branches may conflict or duplicate them on merge and should be reconciled once.
2. **Adding TESTBILLER still edits two existing files inside Biller Integration.** `KNOWN_BILLER_CODES` and the `realAdapterFor` switch each gained a case, because C2b's existing configuration test requires unknown codes to be rejected and Q46 keeps environment configuration explicit. NFR-4 allows changes inside Biller Integration plus configuration, but a fully plugin-style registration with zero edits inside module code was not introduced; the team should decide whether that is wanted before C7.
3. **The proof scans source references, not a Git diff.** `test_new_biller_added_without_changing_modules` reads every `.ts` file under `app/src` outside `modules/biller-integration` and fails on `TESTBILLER`, `TestBiller` or `test-biller`; this is deterministic in CI but would not catch an unrelated file change that never mentions the biller. The task-level proof is the branch diff.
4. **Prompt-log numbering and branch conflicts.** P-50 is used here because the local C5 branch already reserves P-49; the index gap closes when C5 merges. Both branches update the shared prompt-log index, README change history and DAG rows, so the second merge will need conflict resolution.
5. **Not verified.** The seven PostgreSQL/Testcontainers specs (`postgres-config-store`, `audit-log.integration`, `migrations`, `wallet.integration`, `wallet.concurrency`, `accounts.integration`, `pay-bill.concurrency`) could not run because there is no working container runtime in this environment.
6. **No push.** Commits are local on `feat/C6-new-biller-proof`; no PR opened yet.


Verdict: DRAFT: verdict pending


### P-51: Implement C7 ElectroCo v2 (NFR-4, Strangler Fig + ACL)

```text
Implement Task C7 (NFR-4) on feat/C7-electroco-v2 (deps C3,C4,C5,C6,B4b):
ElectroCo v2 (new fields, piasters, HMAC via node:crypto), keep v1 alongside
switched by config (Strangler Fig), output changed-files report, tests,
docs/prompt-log.
```

Answer summary: Branch `feat/C7-electroco-v2` (tagged `pre-electroco-v2`); red tests committed first (`ca0f973`), then added `ElectroCoV2Adapter`, `electroco-v2.dto.ts` (exact piaster/Money conversion with no floats), `electroco-signing.ts` (HMAC-SHA256 via `node:crypto`), `BILLER_ELECTROCO_API_VERSION` + `BILLER_ELECTROCO_SIGNING_KEY` config switch in `biller-integration-config.ts` and `create-biller-adapters.ts`, and `ElectroCoV2Controller` alongside v1 in `mock-billers/electroco/`. Added `docs/change-request-electroco-v2.md` and updated `distributed-patterns.md` and `dag-status.md`.

Verdict: DRAFT: verdict pending

### P-52: Implement D7 load test (NFR-2, NFR-7)

```text
implement Task D7 (NFR-2, NFR-7) on feat/D7-load-test (deps B4b,D2,C2b):
autocannon 100 payments/s for 60s, p95 latency, slow SMS & slow AquaCo
scenarios, record numbers for AR6, docs/prompt-log.
```

Answer summary: Branch `feat/D7-load-test`; added `scripts/load-test.cjs` (self-contained or `--target` autocannon runner for 60s baseline + slow SMS 2,000ms + slow AquaCo 3,000ms), `app/tests/modules/payment-processing/api/d7-load-test.spec.ts` (`test_payment_latency_unaffected_when_sms_provider_slow` and `test_slow_aquaco_does_not_degrade_electroco_under_load`), and recorded exact measured numbers in `docs/load-test-results.md` for AR6. Updated `distributed-patterns.md` and `dag-status.md`.

Verdict: DRAFT: verdict pending
