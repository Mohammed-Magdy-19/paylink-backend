# Pattern Note: Strategy (Fee Calculation)

| Field | Value |
|---|---|
| **Pattern** | Strategy (GoF) |
| **Task** | B1 — Fee Strategy (TDD 2) |
| **Author** | Adham Mohamed *(to be confirmed)* |
| **Module folder** | `app/src/modules/fees-commissions/domain/` |
| **Related stories & NFRs** | US-16, US-17 (FR-16, FR-17), NFR-6, NFR-10, Q4, Q5, Q6, Q17, Q20, Q29–Q32 |

---

## 1. Problem

PayLink calculates service fees using different rules depending on the service type (fixed fee for electricity and water, percentage with half-up rounding and a minimum fee for mobile top-up, and tiered fee for internet) plus a time-bounded zero-fee promotion for one chosen biller. All fee and commission values must come from runtime configuration (`ConfigService`), use exact decimal arithmetic (`Money`), and allow adding new fee rules without modifying the fee calculator or existing rules.

---

## 2. Code before (naive conditional calculator)

```typescript
// Naive before-picture: branching + hard-coded literals inside one function.
export function calculateFeeNaive(
  serviceType: string,
  billerCode: string,
  billAmount: Money,
  promoBillerCode: string | null,
): Money {
  if (promoBillerCode && billerCode === promoBillerCode) {
    return Money.zero();
  }
  if (serviceType === 'ELECTRICITY' || serviceType === 'WATER') {
    return Money.fromString('2.50');
  }
  if (serviceType === 'MOBILE_TOPUP') {
    const pct = billAmount.multiplyByRate('0.015');
    const min = Money.fromString('1.00');
    return pct.lessThan(min) ? min : pct;
  }
  if (serviceType === 'INTERNET') {
    return billAmount.lessThanOrEqual(Money.fromString('200.00'))
      ? Money.fromString('2.00')
      : Money.fromString('4.00');
  }
  throw new Error(`Unsupported service: ${serviceType}`);
}
```

Why this fails PayLink's requirements:
- Hard-codes business-rule numbers (`2.50`, `0.015`, `1.00`, `200.00`, `2.00`, `4.00`) instead of reading configuration (violates NFR-10).
- Violates the Open/Closed Principle: adding a new fee rule requires editing the central `if`/`else` chain.

---

## 3. AI refactoring prompt and answer summary

- **Prompt used:** B1 Fee Strategy (TDD 2) structured prompt (implement `app/src/modules/fees-commissions/` with pure `domain/` strategies `Fixed`, `Percentage`, `Tiered`, `Promotion`, a `FeeStrategyResolver` registry keyed by strategy type, `FeeConfigProvider` port in `application/`, `ConfigFeeConfigProvider` adapter in `infrastructure/`, and `FeesCommissionsModule` / `FeeQuoteMapper` in `api/`, written test-first).
- **AI answer summary:** Implemented the four `FeeStrategy` classes, `FeeQuote`, `calculateAgentCommission`, `FeeStrategyResolver`, `FeeCalculatorService`, `ConfigFeeConfigProvider`, `FeesCommissionsModule`, and 28 unit/module tests across 5 suites (preceded by a separate cross-module commit adding `'string'` config support and `promotion.biller_code` to `app/src/shared/config/`).

---

## 4. Critique

**TO BE WRITTEN BY THE AUTHOR**

*Candidate review points from the agent's self-review (wrong, unnecessary, or risky things noticed):*
1. **Service-type mapping in `ConfigFeeConfigProvider`:** `ConfigFeeConfigProvider.getFeeRule()` maps the four known service types (`ELECTRICITY`, `WATER`, `MOBILE_TOPUP`, `INTERNET`) via a `switch` statement on `ConfigService` keys. Adding a 5th service type with an existing strategy still requires updating this adapter until `B0`/`FEE_RULE` table integration replaces it.
2. **Default `CONFIG_STORE` binding in `FeesCommissionsModule`:** `FeesCommissionsModule` binds `CONFIG_STORE` to `new InMemoryConfigStore()` so the module compiles and resolves standalone in DI tests; when wired into `AppModule`, `AppModule` must provide/override `CONFIG_STORE` with `PostgresConfigStore`.
3. **Untested invalid-config branches:** `InvalidFeeConfigError` guards inside `FixedFeeStrategy`, `PercentageFeeStrategy`, and `TieredFeeStrategy` (missing parameter keys) are not covered by unit tests yet (`domain/` line coverage is 87.30%).
4. **Cross-module prerequisite:** `A1` defined `promotion.start_date` and `promotion.end_date` without a key for the promoted biller, requiring a separate cross-module commit (`8df15f3`) in `app/src/shared/config/`.

---

## 5. Final code and folder mapping

| Pattern | Module folder | Key files |
|---|---|---|
| Strategy | `app/src/modules/fees-commissions/domain/` | `fee-strategy.ts`, `fixed-fee.strategy.ts`, `percentage-fee.strategy.ts`, `tiered-fee.strategy.ts`, `promotion-fee.strategy.ts` |

- **Domain (`app/src/modules/fees-commissions/domain/`):**
  - `fee-strategy.ts`: `FeeStrategy` interface (`type: string`, `calculate(context): Money`) and `FeeStrategyContext`.
  - `fixed-fee.strategy.ts`, `percentage-fee.strategy.ts`, `tiered-fee.strategy.ts`, `promotion-fee.strategy.ts`: pure strategy implementations with zero business-number literals and zero framework imports.
  - `fee-quote.ts`, `agent-commission.ts`, `fee-errors.ts`: `FeeQuote` value object (`total = billAmount + fee`), pure `calculateAgentCommission` (half-up rounding via `Money.multiplyByRate`), and typed domain errors.
- **Application (`app/src/modules/fees-commissions/application/`):**
  - `ports/fee-config.port.ts`: `FeeConfigProvider` port and `FEE_CONFIG_PROVIDER` token.
  - `fee-strategy.resolver.ts`: `FeeStrategyResolver` registry lookup using multi-provider `FEE_STRATEGIES`.
  - `fee-calculator.service.ts`: `FeeCalculatorService` (`quoteFee`, `calculateAgentCommission`), evaluating active promotions (`startsAt <= at < endsAt`) before service fee rules.
- **Infrastructure (`app/src/modules/fees-commissions/infrastructure/`):**
  - `config-fee-config.provider.ts`: `ConfigFeeConfigProvider` backed by `ConfigService`.
- **API (`app/src/modules/fees-commissions/api/` & `index.ts`):**
  - `fees-commissions.module.ts`, `fee-quote.response.dto.ts`, `fee-quote.mapper.ts`, `index.ts` (public entry).
