# Pattern Note: Chain of Responsibility (Fraud Checks)

| Field | Value |
|---|---|
| **Pattern** | Chain of Responsibility (GoF) |
| **Task** | B3 — Fraud Checks |
| **Author** | Adham Mohamed *(to be confirmed)* |
| **Module folder** | `app/src/modules/fraud-checks/domain/` |
| **Related stories & NFRs** | US-18, US-19, US-21 (FR-18, FR-19, FR-21), NFR-6, NFR-10, Q1, Q2, Q3, Q8, Q20 |

---

## 1. Problem

Before holding wallet funds (`Initiated → FundsHeld`), PayLink must evaluate multiple independent fraud and limit rules against a payment request:
1. Single payment minimum (`payment.single.min`)
2. Single payment maximum (`payment.single.max`)
3. Daily payment limit in `Africa/Cairo` (`payment.daily.basic` / `payment.daily.verified`)
4. Velocity rate limit (`velocity.max_attempts` in `velocity.window` seconds, blocking for `velocity.block` seconds)
5. Blocked account status (`status === 'BLOCKED'` or active velocity block)

Violations must return a clear domain rejection (`ErrorCode` + customer message) so Payment Processing (`B4b`) can mark the payment `Rejected` (US-18) rather than throwing a DTO `422` validation error.

---

## 2. Why Chain of Responsibility

- **Single Responsibility:** Each rule is isolated in its own small handler class (`MinimumAmountHandler`, `MaximumAmountHandler`, `DailyLimitHandler`, `VelocityHandler`, `BlockedAccountHandler`) that can be unit-tested independently.
- **Short-Circuit Execution:** The first failing handler stops the chain and returns the exact `ErrorCode` and `reason` without running subsequent checks.
- **Open for Extension:** New fraud rules can be appended or reordered via the `FRAUD_HANDLERS` multi-provider array in `FraudChecksModule` without modifying existing handlers or `FraudChecksService`.
- **Why not a simple `if/else` chain:** A monolithic `if/else` function couples all limit, velocity, and account checks together, forces edits to the central evaluator whenever a rule is added, and makes independent rule testing harder.

---

## 3. Handler Interface and Execution

- **Interface (`domain/fraud-check.handler.ts`):**
  - `FraudCheckHandler`: `readonly rule: FraudRuleName`, `setNext(handler)`, `handle(context): FraudCheckDecision`.
  - `BaseFraudCheckHandler`: stores `nextHandler`, calls `evaluate(context)`, short-circuits on `{ passed: false }`, otherwise delegates to `nextHandler.handle(context)` or returns `{ passed: true }`.
- **Chain (`domain/fraud-check-chain.ts`):** `FraudCheckChain` links the ordered `FraudCheckHandler[]` array and runs `head.handle(context)`.

---

## 4. Mapping to Source Files

| Component | File |
|---|---|
| Handler interface & base class | `app/src/modules/fraud-checks/domain/fraud-check.handler.ts` |
| Chain runner | `app/src/modules/fraud-checks/domain/fraud-check-chain.ts` |
| Context & decision types | `app/src/modules/fraud-checks/domain/fraud-check.types.ts` |
| Minimum amount handler | `app/src/modules/fraud-checks/domain/handlers/minimum-amount.handler.ts` |
| Maximum amount handler | `app/src/modules/fraud-checks/domain/handlers/maximum-amount.handler.ts` |
| Daily limit handler | `app/src/modules/fraud-checks/domain/handlers/daily-limit.handler.ts` |
| Velocity handler | `app/src/modules/fraud-checks/domain/handlers/velocity.handler.ts` |
| Blocked account handler | `app/src/modules/fraud-checks/domain/handlers/blocked-account.handler.ts` |
| Application service & Cairo day helper | `app/src/modules/fraud-checks/application/fraud-checks.service.ts`, `cairo-day.ts` |
| Ports & adapters | `app/src/modules/fraud-checks/application/ports/fraud-checks.ports.ts`, `app/src/modules/fraud-checks/infrastructure/` |
| NestJS module & public entry | `app/src/modules/fraud-checks/api/fraud-checks.module.ts`, `app/src/modules/fraud-checks/index.ts` |
