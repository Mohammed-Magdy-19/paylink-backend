# Libraries Rules

The approved list, with versions checked on 29 November 2026, is in `docs/phase-2-plan.md` section 7. Follow it.

## Rules
1. Use only the libraries in plan sections 7.2 to 7.6. To add another, tell me why the existing ones are not enough, and wait for my OK.
2. Install only with the pinned ranges in plan section 7.7. Never run a bare `npm install <pkg>`: the registry's latest majors (NestJS 12) do not match our NestJS 10 / Prisma 7 stack.
3. Keep `package-lock.json` committed. Use `npm ci` in Dockerfiles and CI.
4. Do not upgrade a major version during the project.

## Do not install
`@nestjs/prisma` (does not exist), `bull` and `@nestjs/bull` (use BullMQ), `uuid` and `@types/uuid` (use `crypto.randomUUID()`), `prom-client` (deprecated), `cache-manager-ioredis` (stale), `supertest` 6 (use 7), `zod`, `svix`, `raw-body` (NestJS has `rawBody: true`), `envalid` (redundant).

## Decisions that pick one of two
- Money: `decimal.js` + `dinero.js` (combined). Use `decimal.js` for exact percentage/intermediate math with explicit rounding (`Decimal.ROUND_HALF_UP`), then pass the rounded minor-unit integer to `dinero({ amount, currency })` for currency-safe storage, allocation, and display.
- Broker: BullMQ or RabbitMQ (AR4). Install only one.
- ORM: Prisma 7 with the `pg` adapter (one generated client; repositories are the only code that touches it; row locks use `$queryRaw` in repositories only; convert Prisma `Decimal` to `Money` through strings in repository mappers).
- Resilience: `cockatiel ^3.0.0`, used only inside Biller Integration (one policy set per biller).

## Tests that need a real database
Use `testcontainers` with `@testcontainers/postgresql` for row locks, advisory locks, concurrency and migrations. `pg-mem` is for unit tests only.

## Signing
Use `node:crypto` (`createHmac`, `timingSafeEqual`) for ElectroCo v2 request signing and any callback verification.

## Audit
Run `npm audit --omit=dev` after installs and note new findings in the report's risk section. Do not run `npm audit fix --force`.