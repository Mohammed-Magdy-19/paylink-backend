# Design Pattern Notes

| Pattern | Problem addressed | Folders |
|---|---|---|
| [Append-only audit trail](append-only.md) | Preserve immutable, attributable evidence for every wallet ledger posting and account admin transition in the same database transaction | `app/src/shared/db/`, `app/src/modules/accounts-wallet/application/`, `app/prisma/migrations/` |
| Adapter — Prisma wallet persistence | Keep wallet application ports and ledger behavior independent of the persistence implementation while moving from TypeORM to Prisma 7 | `app/src/modules/accounts-wallet/application/`, `app/src/modules/accounts-wallet/infrastructure/`, `app/src/shared/db/` |
| [Locking and Semaphores — wallet row lock](locking-and-semaphores.md) | Serialize balance checks and ledger debits so concurrent payment holds cannot overdraw a wallet (HC 4) | `app/src/modules/accounts-wallet/application/`, `app/src/modules/accounts-wallet/infrastructure/` |
| Strategy — fee calculation | Select exact, configurable fee calculations without a central conditional chain | `app/src/modules/fees-commissions/domain/`, `app/src/modules/fees-commissions/application/`, `app/src/modules/fees-commissions/infrastructure/` |
| Gateway Offloading — in-app identity and role checks | Reuse gateway-verified identity extraction and role authorization without trusting client-controlled identity headers | `app/src/shared/auth/`, `app/src/modules/accounts-wallet/api/`, `app/src/modules/biller-catalog/api/` |
