# Design Pattern Notes

| Pattern | Problem addressed | Folders |
|---|---|---|
| Adapter — Prisma wallet persistence | Keep wallet application ports and ledger behavior independent of the persistence implementation while moving from TypeORM to Prisma 7 | `app/src/modules/accounts-wallet/application/`, `app/src/modules/accounts-wallet/infrastructure/`, `app/src/shared/db/` |
| Strategy — fee calculation | Select exact, configurable fee calculations without a central conditional chain | `app/src/modules/fees-commissions/domain/`, `app/src/modules/fees-commissions/application/`, `app/src/modules/fees-commissions/infrastructure/` |
