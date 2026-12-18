# PayLink: Module Interfaces Specification

> One-line purpose: Error and reason codes, required fields per biller, biller field decisions, and full history definition.
> Part of the PayLink specs, companion to `requirements.md` v1.0.

> Where this file amends a story or NFR of `requirements.md`, this file applies.

| | |
|---|---|
| **Phase** | 1: Requirements, Design, DevOps Foundation |
| **Version / Date** | v1.3 / 2026-12-17 |

---

## Error and reason codes

Every code maps to existing stories in `requirements.md` section 6 and business rules in section 5 / section 9.

| Code | Used when | Customer message | Story |
|---|---|---|---|
| `ALREADY_REGISTERED` | Customer attempts to register with a phone number that already has an account | "This phone number is already registered." | US-01 |
| `INVALID_AMOUNT` | Wallet top-up amount is zero, negative, or not a valid 2-decimal EGP amount | "Please enter a valid amount greater than 0.00 EGP." | US-04 |
| `BILL_NOT_FOUND` | Live bill inquiry returns no matching bill for the supplied reference (e.g. meter number) | "Bill not found. Please check the reference and try again." | US-08 |
| `NO_LIVE_INQUIRY` | Customer requests a live bill inquiry for a biller that does not support it (e.g. NetCo, TopUpNet) | "Live bill inquiry is not available for this biller." | US-08 |
| `BILLER_UNAVAILABLE` | Biller is disabled by an admin, or the external biller service is unreachable/down | "This biller is currently unavailable. Please try again later." | US-06, US-15 |
| `ABOVE_MAX_SINGLE` | Bill amount exceeds the configured single payment maximum (`10,000.00 EGP`, Q1) | "Payment rejected: above maximum single payment of 10,000.00 EGP." | US-18 |
| `BELOW_MIN_SINGLE` | Bill amount is below the configured single payment minimum (`5.00 EGP`, Q1) | "Payment rejected: below minimum single payment of 5.00 EGP." | US-18 |
| `DAILY_LIMIT_EXCEEDED` | Bill amount causes the account's daily total (`FundsHeld`, `SentToBiller`, `Unknown`, `Completed` in `Africa/Cairo` day) to exceed `5,000.00 EGP` (basic) or `30,000.00 EGP` (verified) (Q2, Q3) | "Payment rejected: daily limit exceeded." | US-18 |
| `INSUFFICIENT_FUNDS` | Wallet available balance is less than the payment total (bill amount + service fee) | "Payment rejected: insufficient wallet balance." | US-09, US-30 |
| `VELOCITY_BLOCKED` | More than 5 payment attempts (the 6th attempt) occur within a sliding 60-second window (Q8), triggering a 10-minute account block | "Too many payment attempts. Your account is blocked for 10 minutes." | US-19 |
| `ACCOUNT_BLOCKED` | Payment attempted while the account is blocked by support/admin or within an active 10-minute velocity block | "Payment rejected: account blocked." | US-21, US-19 |
| `IDEMPOTENCY_CONFLICT` | Same idempotency key is reused by the same account within 24 hours with a different payload (amount or biller) (Q9) | "Request conflict: this idempotency key was already used for a different payment." | US-10 |
| `ILLEGAL_TRANSITION` | Event attempts a state transition not allowed by `requirements.md` section 5 (including altering a final state or automatically refunding `Unknown`) | "This payment cannot be updated in its current state." | US-11 |
| `BILLER_REFUSED` | Biller explicitly refuses the payment with an error code (`SentToBiller` / `Unknown` → `Failed` → `Refunded`) | "Payment failed: refused by the biller. Held funds have been refunded." | US-15 |
| `PAYMENT_PROCESSING` | Live biller does not respond within the 10-second timeout; payment moves to `Unknown` and funds stay held (Q10) | "Your payment is still being processed. Funds remain held while we confirm with the biller." | US-13 |

---

## Required fields per biller

| Biller | Service | Required input fields | Live inquiry? |
|---|---|---|---|
| `ElectroCo` | Electricity | `meter number` | Yes (live inquiry) |
| `AquaCo` | Water | `subscriber/account number` *(Assumption, to be confirmed with the instructor's biller contract)* | Yes *(Assumption, to be confirmed with the instructor's biller contract)* |
| `TopUpNet` | Mobile top-up | `phone number`, `amount` | No (no bill inquiry) |
| `NetCo` | Internet | `customer/account number` *(Assumption, to be confirmed with the instructor's biller contract)* | No (no live inquiry) |

---

## Amendments to existing acceptance criteria

| Item | Current text (short quote or summary) | Added or changed criterion |
|---|---|---|
| **US-20** | "I see the payment, its state history with timestamps, ledger entries and notifications." | `"Full history"` returned by reference search comprises: **payment fields**, **state transitions with timestamps**, **ledger entries**, **notifications**, and **callbacks/retries**. |

---

## Decisions

| # | Question / ambiguity | Source | Decision |
|---|---|---|---|
| **Q18** | What exact customer identifier field does AquaCo require? | `requirements.md` §1, US-07 | **Assumption:** `subscriber/account number`, to be confirmed with the instructor's biller contract. |
| **Q19** | What exact customer identifier field does NetCo require? | `requirements.md` §1, US-07, US-08 | **Assumption:** `customer/account number`, to be confirmed with the instructor's biller contract. |

---

## BillerAdapter port (frozen by C2a)

**Status: FROZEN on 2026-12-16 (task C2a, issue #23).** B4a, C2b, C3, C4 and C5 code against this section. Any change needs a PR that edits this section first and is approved by the Architecture lead. Decisions behind it: `requirements.md` section 9, Q33 to Q40.

### Where it lives

`app/src/modules/biller-integration/`, public entry `index.ts` (the only file other modules may import, ADR-001 section 5 rule 1).

| Folder | Holds |
|---|---|
| `domain/` | Canonical models (`biller.model.ts`), error taxonomy (`biller-error-code.ts`), `BillerError`. Plain TypeScript, no `@nestjs/*`. |
| `ports/` | `BillerAdapter` and `BillerAdapterFactory` interfaces, the `BILLER_ADAPTER_FACTORY` injection token (a `Symbol`). |
| `application/` | `RegistryBillerAdapterFactory`, `loadBillerIntegrationConfig`, `createBillerAdapters` (internal, not exported). |
| `infrastructure/` | `FakeBillerAdapter`; the real adapters `electroco/`, `aquaco/`, `topupnet/` (each with its own `*.dto.ts` wire types) and `http/` (one HTTP client and agent per biller). Only the fake is exported. |
| `resilience/` | `ResilientBillerAdapter`: per-biller circuit breaker, bulkhead and read retry (internal, not exported). |

### Port

```ts
interface BillerAdapter {
  readonly billerCode: BillerCode;
  inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult>;
  pay(request: BillerPayRequest): Promise<BillerPayOutcome>;
  queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult>;
  isAvailable(): Promise<boolean>;
}

interface BillerAdapterFactory {
  resolve(billerCode: BillerCode): BillerAdapter;
}
```

Exactly four methods. A fifth needs a change to this section.

| Method | Returns | Throws `BillerError` |
|---|---|---|
| `inquiry` | `BillerInquiryResult` | `BILL_NOT_FOUND`, `NO_LIVE_INQUIRY` (the biller has no inquiry), `BILLER_UNAVAILABLE` |
| `pay` | `BillerPayOutcome`, never throws for a biller result | nothing |
| `queryStatus` | `BillerStatusResult` | `BILLER_UNAVAILABLE` |
| `isAvailable` | `boolean`, `false` means unavailable | nothing |
| `factory.resolve` | `BillerAdapter` | `BILLER_UNAVAILABLE` with operation `resolve` for an unregistered code |

### Canonical models

Named `*.model.ts`, never `*.dto.ts`: a `*.dto.ts` file in this module cannot be imported outside it (lint rule `no-biller-dto-outside-biller-integration`). No biller DTO, raw biller status or raw biller code appears in these types.

| Type | Fields |
|---|---|
| `BillerCode` | `string`. Open, not a closed union (US-29). |
| `BillerFields` | `Readonly<Record<string, string>>`, customer input keyed by the catalog field key (for example `meterNumber`). |
| `BillerInquiryRequest` | `billerCode`, `fields` |
| `BillerInquiryResult` | `billerCode`, `billReference` (opaque), `customerName: string \| null`, `amountDue: Money` |
| `BillerPayRequest` | `billerCode`, `paymentReference`, `idempotencyKey`, `fields`, `amount: Money` |
| `BillerStatusRequest` | `billerCode`, `paymentReference` |
| `BillerStatusResult` | `CONFIRMED` (`billerTransactionId`), `REFUSED` (`reason`), `PENDING`, `NOT_FOUND` |

Money is the shared `Money` value object. It crosses no boundary as a number (`AGENTS.md` rule 1 and 12).

### Pay outcomes

`pay` returns one of five outcomes. The caller decides what each means for the payment state; the table is the intended mapping, and `state-transitions.md` stays the authority.

| Outcome | Meaning | Intended payment effect |
|---|---|---|
| `CONFIRMED` (`billerTransactionId`) | The biller completed the payment. | `SentToBiller` to `Completed` |
| `ACCEPTED` (`billerTransactionId`) | The biller accepted it and will confirm later (TopUpNet callback, US-14). | Stays `SentToBiller` until the callback or a status query |
| `REFUSED` (`reason`) | The biller refused it. | `Failed` then `Refunded` (US-15) |
| `UNAVAILABLE` | The biller **certainly did not accept** the submission: 503, connection refused, or an open circuit. | `Failed` then `Refunded`, no biller work was done |
| `UNKNOWN` | The submission **may have reached** the biller: timeout, connection reset, any other failure after sending. | `Unknown`, funds stay held, never refunded automatically (rule 4, US-13) |

An ambiguous failure is always `UNKNOWN`. Reporting it as `UNAVAILABLE` could refund a payment the biller completed.

### Error-code taxonomy

No new code was added to `ErrorCode` (it stays at the 15 codes above). The biller taxonomy is this subset, defined as `BILLER_ERROR_CODES`:

| Code | Raised by | Notes |
|---|---|---|
| `BILL_NOT_FOUND` | `inquiry` | |
| `NO_LIVE_INQUIRY` | `inquiry` | NetCo, TopUpNet |
| `BILLER_UNAVAILABLE` | `inquiry`, `queryStatus`, `factory.resolve` | `pay` reports it as the `UNAVAILABLE` outcome instead of throwing |
| `BILLER_REFUSED` | taxonomy member | `pay` reports it as the `REFUSED` outcome. Used by callers that turn an outcome into a customer-facing error. |
| `PAYMENT_PROCESSING` | taxonomy member | `pay` reports it as the `UNKNOWN` outcome. Used by callers, as above. |

`BillerError` carries `code`, `billerCode`, `operation` (`inquiry`, `pay`, `queryStatus` or `resolve`), the shared customer message, and an optional `cause` kept only for logging. It rejects a code outside the taxonomy with a `RangeError`.

A refusal also carries a canonical **reason**, `BILLER_REFUSAL_REASONS`: `INVALID_ACCOUNT`, `AMOUNT_MISMATCH`, `ALREADY_PAID`, `OTHER`. C3 builds the customer SMS from the reason (US-22). Each adapter maps its biller's raw code (`EL_*`, `AQ-*`, `TN_*`, `NC_*`) to one of these and to one code above; the raw code never leaves the adapter. C2b owns the per-biller mapping tables.

### Rules every adapter must keep

1. `pay` never throws for a biller result; it returns an outcome.
2. A payment is resubmitted only with the same `paymentReference` and `idempotencyKey` (`AGENTS.md` rule 9). The biller must process a repeated reference once.
3. Only `inquiry` and `queryStatus` may be retried inside an adapter. `pay` is never retried blindly.
4. `isAvailable` never throws and is cheap enough to call before a payment is created (rule 10).
5. A request addressed to another biller is a programming error: a plain `Error`, not a `BillerError`.
6. Biller DTOs, XML and CSV handling, piasters and signing stay inside `infrastructure/`.

### Factory and module

`BillerIntegrationModule.register(adapters)` builds the factory when the module is declared and exports only `BILLER_ADAPTER_FACTORY`. An empty or duplicate `billerCode` throws at that moment, so a misconfiguration stops the application before it starts. `resolve` is case-sensitive. The module is not imported by `AppModule` yet: B4a and C2b do that. `registerFromConfig(config)` and `registerFromEnv(env = process.env)` (C2b) build the adapters of the billers named in `BILLERS_ENABLED`, each wrapped in `ResilientBillerAdapter`, and call `register`; no configuration ever selects the fake. The export surface of `index.ts` is unchanged by C2b.

### Fake adapter

`FakeBillerAdapter(billerCode, { supportsInquiry? })` is exported from the public entry for tests of modules that use the port.

| Member | Effect |
|---|---|
| `addBill(fields, bill)` | Registers a bill for `inquiry`. Field key order does not matter. |
| `willPay(outcome)` | Queues the outcome of the next new payment. With none queued a payment is `CONFIRMED` with id `FAKE-TX-<n>`. |
| `setAvailable(boolean)` | `false` makes `isAvailable` false, `pay` return `UNAVAILABLE` without consuming a queued outcome, and `inquiry` and `queryStatus` throw `BILLER_UNAVAILABLE`. |
| `setStatus(reference, result)` | Overrides what `queryStatus` returns, for example to resolve an `UNKNOWN` payment later. |
| `payRequests` | Every `pay` request, including resubmissions, oldest first. |
| `processedCount(reference)` | 1 once the submission reached the biller (any outcome except `UNAVAILABLE`), never more. |

A resubmitted `paymentReference` replays the first outcome and is processed once. Without an override, `queryStatus` reports `CONFIRMED`, `REFUSED`, `PENDING` (for `ACCEPTED` and `UNKNOWN`: the fake never claims a failure it cannot know) or `NOT_FOUND` (never sent, or `UNAVAILABLE`).

### Contract suite

`app/tests/biller-integration/biller-adapter.contract.ts` exports `describeBillerAdapterContract(name, createHarness)`. Every adapter must pass it: the fake does today, and C2b runs it against each real adapter with its mock biller.

### Real adapters, resilience and configuration (C2b)

Decisions Q42 to Q48 in `requirements.md` section 9.

| Biller | Required `fields` keys | Notes |
|---|---|---|
| ELECTROCO (JSON) | `meterNumber`; `pay` also needs `billReference` | `Idempotency-Key` header on `POST /v1/payments`. |
| AQUACO (SOAP/XML) | `subscriberNo`; `pay` also needs `billReference` (sent as `InvoiceCode`) | Input is XML-escaped; a reply with a DOCTYPE or ENTITY is rejected. |
| TOPUPNET (async) | `phoneNumber` | `inquiry` throws `NO_LIVE_INQUIRY` and sends nothing; `pay` returns `ACCEPTED` and the result arrives later (callback is C5). |
| TESTBILLER (JSON, C6 proof) | `accountNumber`; `pay` also needs `billReference` | Proves US-29 / Hard Case 8: one adapter plus `BILLER_TESTBILLER_*` configuration, with no change outside Biller Integration. |

`billReference` is a reserved key: the C2a `BillerPayRequest` has no field for the bill reference, so the caller copies it from the inquiry result into `fields` (Q42).

Transport failures map to `pay` outcomes (Q43): connection refused, DNS failure and HTTP 503 mean the biller certainly did not accept the payment (`UNAVAILABLE`); a timeout, a reset or any other failure after the request may have been sent is `UNKNOWN` and is never compensated automatically.

`ResilientBillerAdapter(inner, config)` adds, per biller and in this order:

| Policy | Applies to | Behaviour |
|---|---|---|
| Circuit breaker | every call | Opens after `breakerFailureThreshold` consecutive failures (`BILLER_UNAVAILABLE`, `UNAVAILABLE` or `UNKNOWN` pay outcomes, failed probes; Q44). Refusals and not-found never count. Half-opens after `breakerHalfOpenAfterMs`. |
| Bulkhead (semaphore) | every call | `maxConcurrent` calls at once plus `queueSize` waiting. A full bulkhead is load, not a biller failure, so it does not open the circuit. |
| Retry | `inquiry` and `queryStatus` only | `retryAttempts` more tries, `retryBaseDelayMs` apart, only on `BILLER_UNAVAILABLE`. `pay` is never retried here. |

An open circuit or full bulkhead makes `pay` return `UNAVAILABLE` before anything is sent, and makes reads throw `BILLER_UNAVAILABLE` (Q45). `isAvailable` never throws.

Configuration (Q46) comes from the environment and has no defaults in code: `BILLERS_ENABLED` plus, for each enabled biller `<CODE>`, `BILLER_<CODE>_BASE_URL`, `_TIMEOUT_MS`, `_MAX_CONCURRENT`, `_QUEUE_SIZE`, `_BREAKER_FAILURE_THRESHOLD`, `_BREAKER_HALF_OPEN_AFTER_MS`, `_RETRY_ATTEMPTS`, `_RETRY_BASE_DELAY_MS`, and `BILLER_TOPUPNET_CALLBACK_URL`. A missing or invalid value stops the start-up and names the variable, never its value. Values are listed in `.env.example`.

### Not part of C2b

TopUpNet callback handling is C5, the retry scheduler C4, SMS text C3, and settlement files A7.

---

## Planned tests

| Story / NFR | Planned test name |
|---|---|
| US-01, US-04, US-06, US-08, US-09, US-10, US-11, US-13, US-15, US-18, US-19, US-21 | `test_error_codes_returned` |
| US-15 (C2a) | `test_three_billers_same_interface`, `test_one_biller_unavailable_does_not_affect_another_biller`, `test_biller_error_codes_are_the_five_specified_codes`, `test_contract_resubmitting_a_payment_reference_is_processed_once`, `test_biller_dto_not_imported_outside_integration` |
| US-15 (C2b) | `test_electroco_pay_%s_is_unavailable_because_nothing_was_accepted` and the matching AquaCo and TopUpNet adapter tests, `test_open_circuit_refuses_a_payment_before_anything_is_sent`, `test_semaphore_limits_concurrent_payments_to_the_configured_number`, `test_config_has_no_default_for_%s_and_names_it_when_missing`, `test_register_from_env_fails_at_declaration_when_a_setting_is_missing` |
| NFR-3 (C2b) | `test_electroco_down_50_aquaco_payments_still_succeed`, `test_circuit_state_is_per_biller_one_open_circuit_does_not_affect_another` |
| US-29 (C2a part) | `test_factory_resolves_the_adapter_registered_for_a_biller_code`, `test_factory_unknown_biller_code_is_biller_unavailable` |
| US-29 (C6, HC 8) | `test_new_biller_added_without_changing_modules`, `test_config_reads_a_new_biller_from_its_environment_only`, `test_create_adapters_builds_the_new_biller_from_configuration`, `test_test_biller_inquiry_returns_canonical_money`, `test_test_biller_pay_%s_is_unknown` |

---

## Phase 2 X0 Library Decisions

- **ORM & Migrations:** Prisma 7 with the `pg` adapter (`prisma`, `@prisma/client`, `@prisma/adapter-pg`) — one generated client; repositories are the only code that touches it; row locks use `$queryRaw` in repositories only.
- **Money Library:** `decimal.js@^10.4` + `dinero.js@^2.0.0` (wrapped in a `Money` value object in `app/src/shared/money`) — use `decimal.js` for exact percentage/commission calculations (`ROUND_HALF_UP`), and `dinero.js` for currency-safe storage, allocation, and display.
- **Resilience:** `cockatiel@^3.0.0` — used only inside Biller Integration (one policy set per biller).
- **Messaging Broker Candidate:** RabbitMQ (`@nestjs/microservices@^10`, `amqplib@^0.10`) — designated candidate for pub/sub and dead-letter exchanges; package installation deferred to `AR4`.

---

## Change history

| Version | Date | Author | Change |
|---|---|---|---|
| 1.0 | _2026-11-25_ | _Adham Mohamed_ | Split from the former specs.md (removed) |
| 1.1 | _2026-12-08_ | _Team (X0)_ | Recorded Phase 2 X0 decisions (TypeORM, `decimal.js`, RabbitMQ candidate) |
| 1.2 | _2026-12-16_ | _Team (C2a)_ | Froze the `BillerAdapter` port, canonical models, biller error-code taxonomy and factory and fake adapter contract |
| 1.3 | _2026-12-17_ | _Team (C2b)_ | Added the real adapters, the `billReference` reserved key, transport-failure mapping, per-biller resilience, and environment configuration. The public entry surface is unchanged |
| 1.4 | _2026-12-18_ | _Team (C6)_ | Added the TESTBILLER proof adapter and its configuration-driven wiring for US-29 / Hard Case 8. The public entry surface is unchanged |

Related files: [business-rules.md](business-rules.md) (limit and fee values), [state-transitions.md](state-transitions.md) (`Unknown` timeout and retry history), [hard-cases.md](hard-cases.md) (`IDEMPOTENCY_CONFLICT` / `US-10` and `INSUFFICIENT_FUNDS` / `US-30`).
