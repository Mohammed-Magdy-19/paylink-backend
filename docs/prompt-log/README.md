# PayLink: Prompt Log Index

> Honest log of AI prompts used in PayLink, organized by author.

## Logs by Author

| Author | Entries | File |
|---|---|---|
| Adham Mohamed | 7 (P-01, P-02, P-03, P-04, P-05, P-06, P-07) | [adham-mohamed.md](adham-mohamed.md) |
| Mohamed Motaz Maher | 7 (P-15, P-15a, P-17, P-49, P-50, P-51, P-52) | [mohamed-motaz-maher.md](mohamed-motaz-maher.md) |
| Mohammed Magdy Mohammed | 16 (P-08, P-09, P-10, P-11, P-12, P-13, P-14, P-16, P-17, P-18, P-31, P-44, P-45, P-46, P-47, P-51, P-52, P-53) | [mohammed-magdy-mohammed.md](mohammed-magdy-mohammed.md) |
| Mahmoud Khaled Anwar | 26 (P-19, P-20, P-21, P-22, P-23, P-24, P-25, P-26, P-27, P-28, P-29, P-30, P-32, P-33, P-34, P-35, P-36, P-37, P-38, P-39, P-40, P-41, P-42, P-43, P-48, P-54) | [mahmoud-khaled-anwar.md](mahmoud-khaled-anwar.md) |

---

## Prompt evolution

| From | To | What changed in the prompt | Why |
|---|---|---|---|
| P-01 | P-02 | Narrowed from asking what specs can be added to asking how to make `requirements.md` more specific without adding new things. | Keep existing scope without adding new features. |
| P-02 | P-03 | Moved from an open question to a structured prompt applying six specificity changes to `requirements.md`. | Turn the suggestions into concrete updates to `requirements.md`. *(P-03 text not provided; based on P-02 and P-03 title.)* |
| P-03 | P-04 | Moved the six specificity changes from `requirements.md` into a new, separate `specs.md` file. | Avoid editing `requirements.md` or adding new features/stories while keeping specifications separate. |
| P-04 | P-05 | Split the single `specs.md` file into six smaller files under `docs/design/specs/`. | Organize Phase 1 documentation into topic-specific files. *(P-05 text not provided; based on P-04 and P-05 title.)* |
| P-05 | P-06 | After the split, `specs.md` is deleted (with a coverage check and no-link check). | Avoid duplicate content across `specs.md` and the six split files. |
| P-07 | P-08 | From creating the prompt log to creating the first design diagram (payment state machine). | Begin Phase 1 design deliverables using the established specs as the source of truth. |
| P-08 | P-09 | From payment state diagram (`state-payment.mmd`) to the domain model class diagram (`class-domain.mmd`). | Capture all domain entities, derived Wallet balances, and module boundaries consistently with `state-payment.mmd` and specs. |
| P-09 | P-10 | From domain class diagram (`class-domain.mmd`) to relational ER diagram (`er-diagram.mmd`). | Map all 20 domain classes 1-to-1 to `UPPER_SNAKE` tables, add PK/FK/UK and cardinalities, and align system wallet ownership as Q21. |
| P-10 | P-11 | From ER diagram (`er-diagram.mmd`) to system use-case diagram (`use-case.mmd`). | Cover all 30 user stories (`US-01`–`US-28` as actor use cases, `US-05`/`10`/`11`/`29`/`30` as system-rule legend entries) with exact priorities. |
| P-11 | P-12 | From use-case diagram (`use-case.mmd`) to pay-bill sequence diagram (`sequence-pay-bill.mmd`). | Trace the end-to-end bill payment flow with exact worked amounts (`350.00 + 2.50 = 352.50 EGP`), atomic ledger transactions, timeout/refusal branches, and Q20. |
| P-12 | P-13 | From pay-bill sequence (`sequence-pay-bill.mmd`) to failed-payment refund sequence (`sequence-refund-failed.mmd`). | Detail `Failed -> Refunded` hold release (`352.50 EGP`), `Unknown` no-auto-refund guards (`ILLEGAL_TRANSITION`), and hard case 7 reconciliation flagging. |
| P-13 | P-14 | From behavioral sequence diagrams to structural modular-monolith architecture (`component-modules.mmd`). | Show public-interface boundaries, `BillerAdapter` extensibility (`NFR-4`, `US-29`), shared services, and async event flow. |
| P-16 | P-17 | From the Phase 1 DevOps skeleton to the first Phase 2 implementation task (C1), driven by an issue with an explicit TDD, ADR and docs definition of done. | Build the mock billers on a fixed branch with local-only commits. |
| P-19 | P-20 | Moved from a read-only consistency audit to applying the five targeted diagram, spec-link, and prompt-log fixes on `docs/fix-diagram-consistency`. | Resolve the identified diagram/spec mismatches, consolidate duplicate prompt logs, and verify Mermaid rendering. |
| P-30 | P-32 | Moved from AR3's ownership proposal to A4's wallet and ledger implementation with explicitly preserved transaction, append-only, and TDD evidence. | Deliver the next READY critical-path task while recording the remaining schema, API ownership, and Node-version OPEN items. |
| P-38 | P-39 | Moved from an A4 DAG-status correction to replacing TypeORM with Prisma 7, migrating A4/shared persistence, and reconciling accepted architecture decisions and docs. | Close the ORM and Q27 decisions while preserving A2 PostgreSQL DDL, with local commits and no push. |

---

## Honesty checklist (for the team)

- [True] Every verdict is written by a team member, with a reason.
- [True] At least 5 entries exist.
- [True] At least 2 entries where the first AI answer was wrong and the prompt was improved are marked as such.
- [True] No password, secret or real personal data appears in any prompt.
- [True] The AI tool and model are named for every entry.

---

## Change history

| Version | Date | Author | Change |
|---|---|---|---|
| 1.0 | _2026-11-25_ | _Adham Mohamed_ | First prompt log |
| 1.1 | _2026-11-25_ | _Mohamed Motaz Maher_ | Added P-15 (formerly P-08, Phase 1 biller contract specs) |
| 1.2 | _2026-11-25_ | _Mahmoud Khaled Anwar_ | Added P-09 to P-14 (Phase 1 diagrams) |
| 1.3 | _2026-11-26_ | _Mohammed Magdy Mohammed_ | Added P-16 (Phase 1 DevOps foundation) |
| 1.4 | _2026-12-13_ | _Mohammed Magdy Mohammed_ | Added P-17 (Phase 2 Task D1: ci/D1-quality-gates) |
| 1.4 | _2026-12-14_ | _Mohamed Motaz Maher_ | Added P-17 (Phase 2 task C1, mock billers) |
| 1.5 | _2026-12-13_ | _Mohammed_ | Added P-18 (Phase 2 AR1: ADR-001 and arch-component-layers.mmd) |
| 1.6 | _2026-12-14_ | _Mahmoud Khaled Anwar_ | Added P-19 (Design consistency audit) and P-20 (Diagram & spec consistency fixes) |
| 1.7 | _2026-12-14_ | _Mahmoud Khaled Anwar_ | Added P-21 (A1a implementation, verdict pending) |
| 1.8 | _2026-12-15_ | _Mahmoud Khaled Anwar_ | Added P-22 and P-23 (A1a entries, verdicts pending) |
| 1.9 | _2026-12-15_ | _Mahmoud Khaled Anwar_ | Added P-24 and P-25 (A1b entries, verdicts pending) |
| 2.0 | _2026-12-15_ | _Mahmoud Khaled Anwar_ | Added P-26 and P-27 (A1b entries, verdicts pending) |
| 2.1 | _2026-12-15_ | _Mahmoud Khaled Anwar_ | Added P-28 and P-29 (A1c entries, verdicts pending) |
| 2.2 | _2026-12-15_ | _Mahmoud Khaled Anwar_ | Recorded team verdicts for A1 entries P-21 through P-29 |
| 2.3 | _2026-12-16_ | _Mohammed Magdy Mohammed_ | Added P-31 (C2a BillerAdapter port, fake adapter and factory, verdict pending) |
| 2.4 | _2026-12-16_ | _Mahmoud Khaled Anwar_ | Added P-32 through P-38 (A4 wallet and ledger, verdicts pending) |
| 2.5 | _2026-12-16_ | _Mahmoud Khaled Anwar_ | Added P-39 (Prisma 7 migration, persistence Adapter note, health failure-mode evidence and documentation reconciliation, verdict pending) |
| 2.6 | _2026-12-17_ | _Mahmoud Khaled Anwar_ | Added P-42 (A5 pessimistic wallet row lock, HC 4 concurrency tests and final verification, verdict pending) |
| 2.7 | _2026-12-18_ | _Mohamed Motaz Maher_ | Added P-49 (C5 TopUpNet callback idempotency, verdict pending) |
| 2.8 | _2026-12-18_ | _Mohamed Motaz Maher_ | Added P-50 (C6 new-biller proof, verdict pending) |
| 2.9 | _2026-12-18_ | _Mahmoud Khaled Anwar_ | Added P-54 (A7 reconciliation pipeline, renumbered from P-53 after PR #96 claimed P-53; verdict pending) and synced Motaz P-51/P-52 index entries |

---
