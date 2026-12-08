# Phase 2 Check

Read-only audit against the Phase 2 "done" list. Report, do not fix.

1. Modules: Accounts & Wallet, Biller Catalog, Payment Processing, Biller Integration, Fees & Commissions, Notifications exist with public entries and their own tests.
2. Database: at least 10 tables (we plan 20), migrations stored in the repo. Endpoints: at least 20, documented in OpenAPI.
3. Billers: ElectroCo, AquaCo, TopUpNet mocks run in compose and can fail on purpose.
4. Hard cases: one automated test for each of the 8, all passing.
5. TDD evidence: `git log` shows failing test → code → cleanup for at least 3 features, not squashed.
6. Coverage: domain logic at least 70% in the CI report.
7. Patterns: at least 5 notes with the five parts, plus the pattern-to-folder table.
8. Architecture: at least 3 ADRs with at least 2 options each; performance, availability and modifiability page; Notifications and Reconciliation run through a broker in compose. The catalogue `docs/patterns/distributed-patterns.md` has a folder, test and status for every Core pattern; the circuit breaker, bulkhead, idempotent consumer and anti-corruption layer tests are green.
9. Change request: ElectroCo v2 works; report lists changed files; other modules unchanged.
10. Pipeline: on every push build, lint, tests, coverage, images; on `main` local deploy, health check, documented rollback. Deployment comparison page exists.
11. Report (max 15 pages), README (two commands), 8-minute demo video script.
12. Prompt log: at least 5 new entries including 5 rejected or fixed suggestions; no `DRAFT` verdicts left; roles named in the report.
13. Output OK / MISSING per item and the top three gaps. Remind me that the `final` tag and PDF upload happen outside the repo.