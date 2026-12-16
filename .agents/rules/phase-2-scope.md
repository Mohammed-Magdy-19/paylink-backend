# Phase 2 Scope: Build the System

Phase 2 is active. This replaces `phase-1-scope.md`. Final tag: `final`, due Friday 18 December.

## Stack (fixed)
Node.js >= 22, NestJS 10, TypeScript 5.7, PostgreSQL 18, Prisma 7 (`pg` adapter), `decimal.js` + `dinero.js`, `cockatiel` 3, Jest 29 + supertest, ESLint 9, Mermaid, Docker + docker compose, GitHub Actions.

## Build order
1. Shared: money type (exact decimal, never `number`), errors, config loader.
2. Migrations from `er-diagram.mmd` (20 tables), stored in the repo.
3. Accounts & Wallet + append-only double-entry ledger.
4. Fees & Commissions (Strategy).
5. Biller Catalog.
6. Fraud Checks (Chain of Responsibility).
7. Payment Processing (State pattern, idempotency, orchestration).
8. Biller Integration (Adapter + Factory, retries as Command) and mock billers: ElectroCo, AquaCo, TopUpNet.
9. Notifications (Observer, 3 retries then undelivered).
10. Reconciliation.
11. Event-driven evolution of Notifications and Reconciliation (broker in compose).
12. ElectroCo v2 change request.
13. Pipeline: coverage, images, deploy on `main`, health check, rollback.
14. Load test (NFR-2), docs, report, demo.

## Architecture rules
- One folder per module under `app/src/modules/<module>/` with a single public entry (`index.ts`). Other modules import only that entry, never deep paths. Enforce with `dependency-cruiser` (or an ESLint restricted-imports rule). This supports NFR-4 and hard case 8.
- Each module owns its tables. No module reads another module's tables directly (see the data-ownership ADR).
- Every state transition and its ledger entries commit in ONE database transaction. Lock the wallet row (`SELECT ... FOR UPDATE`) so concurrent payments cannot overdraw (hard case 4).
- Limits, fees, timeouts, retries, commission and promotion dates come from configuration, editable without restart (FR-24, NFR-10).
- A new biller = new adapter + configuration only. Protocol details, units (piasters) and signing never leave Biller Integration.
- OpenAPI via `@nestjs/swagger`: at least 20 endpoints documented.

## TDD (graded: evidence for 3+ features)
- Order of commits per feature: `test:` (failing) → `feat:` (passing) → `refactor:`.
- Recommended TDD features: fee Strategy, payment State machine, idempotent pay/hold + ledger.
- Merge those PRs with "Create a merge commit" or "Rebase and merge", NOT "Squash", or the history disappears.
- Coverage of domain logic at least 70%, reported by CI.
- One automated test per hard case, named as in the traceability table: `test_duplicate_request_one_charge`, `test_timeout_becomes_unknown_money_held`, `test_failed_payment_releases_hold`, `test_concurrent_payments_one_rejected`, `test_sms_down_retried_then_undelivered`, `test_duplicate_callback_ignored`, `test_settlement_difference_flagged`, `test_new_biller_added_without_changing_modules`.

## Docs required in the repo
- `docs/adr/`: at least 3 ADRs (architecture style, how modules communicate, who owns which data), each comparing at least 2 options. Add one for the broker choice.
- `docs/patterns/`: one note per pattern (5 minimum) with: problem, code before, AI refactoring prompt and answer, our critique, final code. Plus a table mapping pattern to folders.
- One-page analysis of performance, availability and modifiability; one-page deployment comparison (local vs 2 cloud options).
- ElectroCo v2 report: exact list of changed files.

## Docker and pipeline
- A Dockerfile per runnable component. One compose file starts app, database, mock billers and the broker/worker.
- On every push: build, lint, all tests, coverage, images. On `main`: deploy the stack locally, run a health check, document a rollback step.
- README lets a stranger run the system with two commands.

## Libraries and DTOs (plan sections 7 and 8)
- Use only the libraries in plan section 7, installed with the pinned ranges in 7.7. See `.agents/rules/libraries.md`.
- DTOs follow plan section 8 and `.agents/rules/validation-and-dto.md`: two layers of validation, money as a string, the shared validation kit in `app/src/shared/validation/`.

## Distributed patterns (plan section 6)
- Apply a cloud or distributed pattern only if it is Core in `docs/phase-2-plan.md` section 6. Stretch only with slack; Considered patterns are not built.
- Write the failure-mode test first (outage, timeout, duplicate, poison message, two instances). Add the pattern's row to `docs/patterns/distributed-patterns.md` in the same PR.
- Money-safety overrides any pattern: no blind retry of a payment submission; an open circuit refuses before a payment is created and adds no state transition; no cached balances; Unknown is never compensated automatically; notification or queue failure never changes payment state.
- Add a resilience or queue library only after the C2b or D5a decision. Verify its current version and pin it.

## Still forbidden
Real secrets or personal data in the repo or prompts, force-push, and direct commits to `main`.