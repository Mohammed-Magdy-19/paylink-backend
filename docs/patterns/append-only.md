# Append-only audit trail

## Problem

Every wallet ledger posting and account admin transition needs attributable evidence that cannot later be edited or deleted. Audit writes must not become a second transaction that could commit independently of the money or account change.

## Before

A4 appended ledger postings transactionally but did not append audit records. The A6 RED commit (`f49941c`) demonstrated the gap: 15 ledger entries had zero `LEDGER_*` audit rows, and an injected audit-write failure did not roll back a top-up.

## Prompt

A6 was a feature implementation, not a refactoring exercise. The full implementation prompt and scope clarification are recorded in [P-43](../prompt-log/mahmoud-khaled-anwar.md#p-43-implement-phase-2-a6-audit-log). Its core constraint was to append a structured audit record inside the active `TransactionContext` for every ledger posting and account admin transition, while retaining the PostgreSQL append-only trigger.

## Answer

The shared `AuditService` delegates append and reference-query operations to an `AuditRepository`; the Prisma adapter creates audit rows through the supplied `TransactionContext`. A6 extends the existing table with actor role, entity type/id, and correlation ID metadata. `WalletService` appends one `LEDGER_*` audit record for each ledger posting, and `AccountsService` appends upgrade/block/unblock records before its transaction completes.

The A2 PostgreSQL `BEFORE UPDATE OR DELETE` trigger remains the final enforcement layer. Audit inserts and their corresponding ledger/account writes share the same transaction, so an audit insertion error or caller rollback removes both changes.

## Critique

- One record per ledger posting makes the NFR-5 count check precise even when one business movement creates multiple balanced postings.
- Database fields for actor and entity metadata were necessary because A2's original text columns did not represent those fields independently.
- The Biller Catalog currently uses an in-memory repository with no shared transaction boundary. Its create/update/disable audit is deliberately OPEN for B0 rather than claiming false database atomicity.
- The A2 trigger is preserved unchanged; application-level append-only interfaces expose no update or delete operation.

## After

Implementation: [AuditService](../../app/src/shared/db/audit.service.ts), [PrismaAuditRepository](../../app/src/shared/db/audit-repository.ts), [WalletService](../../app/src/modules/accounts-wallet/application/wallet.service.ts), and [AccountsService](../../app/src/modules/accounts-wallet/application/accounts.service.ts).

Evidence: `test_every_wallet_ledger_posting_has_an_audit_record`, `test_wallet_movement_audit_failure_rolls_back_ledger_entries`, `test_account_admin_actions_store_actor_and_state_details_atomically`, and `test_database_rejects_audit_record_updates_and_deletes`.

The A6 implementation commit is `587f193`; the typed-action refactor is `8c36529`.
