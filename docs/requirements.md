# PayLink: Requirements Pack (Phase 1)

| | |
|---|---|
| **Team** | Mohammed Magdy Mohammed (20240524), Adham Mohamed (20240072), Mohamed Motaz Maher (20240529), Mahmoud Khaled Anwar (20240550) |
| **Phase** | 1: Requirements, design, DevOps foundation |
| **Version / date** | v1.0 / 2026-11-26 |
| **Roles (Phase 1)** | Requirements & product lead: _name_ · Quality & DevOps lead: _name_ · Architecture lead: _name_ |

---

## 1. Problem summary (in our own words)

PayLink is an Egyptian bill-payment company. Customers pay electricity, water, mobile and internet bills from a digital wallet, either in the mobile app or through agents (small shops with a PayLink terminal). PayLink earns a service fee on every payment and pays a commission to agents.

The central difficulty is that PayLink **holds customers' money** while depending on **external billers that are slow, different from each other and sometimes silent**. A payment must therefore never be charged twice, never charged without the biller receiving it, and never push a wallet below zero. When the biller does not answer, the system must not guess: it keeps the money held until it is sure.

We are building a backend that:

- moves money correctly using a **ledger** (balances are always computed from entries, never overwritten);
- follows a strict **payment life cycle** (Initiated → FundsHeld → SentToBiller → Completed / Failed / Unknown → Refunded / Rejected);
- integrates billers with different protocols (ElectroCo REST/JSON, AquaCo SOAP-style XML, TopUpNet async REST with callback, NetCo daily CSV batch) behind one interface;
- applies fees, promotions, limits and fraud rules from **configuration**, not code;
- is easy to extend with a new biller and ready for the busiest day of the month.

**Out of scope:** real payment gateways, real SMS/push providers, real biller connections (all simulated), and a polished UI (a simple web page or CLI is enough).

---

## 2. Stakeholders

| Stakeholder | Role | What they care about |
|---|---|---|
| Customer | Pays bills from the wallet | Fast, correct, clear messages, no double charge |
| Agent | Pays on behalf of customers at a terminal | Reliable payments, commission credited |
| Biller (ElectroCo, AquaCo, TopUpNet, NetCo) | Issues bills, receives payments | Paid correctly, matching settlement files |
| Admin | Manages billers, fees, limits | Change rules without redeploying; audit trail |
| Support employee | Investigates problems | Search by reference, see full history, block accounts |
| PayLink management | Owns the business | Revenue (fees), trust, low losses, scalability |
| Regulator / auditor | Oversight of wallet money | Complete audit log, traceable money movements |
| Development team / TA / instructors | Build and grade | Clean design, tests, honest AI use |

---

## 3. Technology declaration

> Fixed after Phase 1. Fill in and keep consistent with `AI_CONTEXT.md`.

| Item | Decision |
|---|---|
| Language / framework | Node.js 22.19.0 + NestJS 10 (TypeScript 5.7) |
| Database | PostgreSQL 18 (relational, 20 tables in `er-diagram.mmd`) |
| Diagram tool | Mermaid (`.mmd`) |
| Test framework | Jest 29 (`supertest`) |
| CI/CD | GitHub Actions |
| Containers | Docker + docker compose |
| AI assistant(s) | Antigravity (Gemini, Claude Opus 4.6) |

---

## 4. Glossary

| Term | Meaning |
|---|---|
| Biller | Company that issues bills and receives payments |
| Bill inquiry | Asking the biller what a customer owes before paying |
| Wallet | Customer/agent account in EGP with available and held balance |
| Ledger | Append-only list of entries recording every money movement; balance = sum of entries |
| Hold | Money reserved for a payment not yet confirmed |
| Service fee | What PayLink charges the customer per payment |
| Commission | 40% of the service fee, paid to the agent's wallet when the payment completes |
| Idempotency key | Unique value sent with a request so that sending it twice has the effect of once |
| Settlement file | Biller's daily list of payments it received |
| Reconciliation | Comparing PayLink's payments with the settlement file and flagging differences |
| Refund | Returning held or charged money to the wallet after a failed or cancelled payment |

---

## 5. Business rules (configuration values)

All values below are **configuration, not code**. All money uses exact decimal types, never floating point.

| Rule | Value |
|---|---|
| Daily payment limit | 5,000 EGP (basic) / 30,000 EGP (verified) |
| Single payment min / max | 5 EGP / 10,000 EGP |
| Fee: electricity, water | Fixed 2.50 EGP |
| Fee: mobile top-up | 1.5% of amount, minimum 1 EGP |
| Fee: internet | 2 EGP up to 200 EGP; 4 EGP above 200 EGP |
| Promotion | Fee = 0 for one chosen biller between configurable start and end dates |
| Agent commission | 40% of the service fee, credited when the payment completes |
| Velocity rule | More than 5 payments in 60 s from one account → blocked for 10 min |
| Biller timeout | 10 s for live billers, then payment becomes Unknown |
| Unknown retries | Re-query 3 times (after 1, 5, 15 min), then wait for reconciliation |
| Notification retry | 3 retries, then marked undelivered |

### Payment life cycle (only these transitions are allowed)

| From | Event | To |
|---|---|---|
| Initiated | Fraud checks pass and funds sufficient | FundsHeld |
| Initiated | Fraud check fails or insufficient funds | Rejected |
| FundsHeld | Request sent to biller | SentToBiller |
| SentToBiller | Biller confirms | Completed |
| SentToBiller | Biller refuses | Failed |
| SentToBiller | No answer within timeout | Unknown |
| Unknown | Biller later confirms (callback, retry, settlement) | Completed |
| Unknown | Biller later refuses, or reconciliation finds no payment | Failed |
| Failed | Hold released to wallet | Refunded |

Completed, Rejected and Refunded are final. A payment in Unknown is **never** refunded automatically.

---

## 6. Functional requirements: user stories

Priority: **M** = Must, **S** = Should, **C** = Could. "FR" links to the numbered requirement in the brief.

### Accounts and Wallet

**US-01: Register as a customer** · M · FR-1
As a new customer, I want to register so that I get a wallet and can pay bills.
- **Given** a phone number and name not yet registered, **when** I register, **then** an account is created with level *basic* and a wallet with 0.00 EGP available and 0.00 EGP held.
- **Given** a phone number already registered, **when** I register again, **then** the request is rejected with a clear "already registered" error and no second account is created.

**US-02: Upgrade to verified** · S · FR-2
As support/admin, I want to upgrade a customer to *verified* so that their limits increase.
- **Given** a basic customer, **when** the upgrade is approved, **then** the level becomes *verified* and the daily limit becomes 30,000 EGP.
- **Given** the upgrade, **when** it happens, **then** an audit record stores who, when and why.

**US-03: View balance and history** · M · FR-3
As a customer, I want to see my available and held balance and my transactions.
- **Given** a wallet with a hold of 352.50 EGP, **when** I open my wallet, **then** I see available and held balances separately.
- **Given** several transactions, **when** I request history, **then** entries are listed newest first with type, amount, date and payment reference.

**US-04: Top up the wallet** · M · FR-4
As a customer, I want to top up by simulated card or agent cash.
- **Given** a valid amount, **when** I top up 500.00 EGP, **then** a ledger credit of 500.00 is created and the available balance increases by 500.00.
- **Given** an invalid amount (zero, negative, or non-decimal), **when** I top up, **then** it is rejected and no ledger entry is created.

**US-05: Ledger-based balances** · M · FR-5
As the business, I want every balance change recorded as a ledger entry.
- **Given** any operation that changes money (top-up, hold, charge, fee, commission, release, refund), **when** it completes, **then** at least one ledger entry exists and the balance equals the sum of the entries.
- **Given** the code base, **when** reviewed, **then** no function overwrites a stored balance directly.

### Biller Catalog

**US-06: Manage billers and services** · M · FR-6
As an admin, I want to add, edit and disable billers and services.
- **Given** a new biller definition, **when** I add it, **then** it appears in the catalog with its fields and min/max amounts.
- **Given** an active biller, **when** I disable it, **then** new payments to it are refused with "biller unavailable" and existing payments continue normally.
- **Given** any admin change, **when** saved, **then** it is written to the audit log.

**US-07: See billers and required fields** · M · FR-7
As a customer, I want to see the billers and what I must enter.
- **Given** active billers, **when** I open the list, **then** I see each biller, its services and its required input fields (e.g. meter number, phone number).
- **Given** a disabled biller, **when** I open the list, **then** it is not offered.

### Payment Processing

**US-08: Bill inquiry with fee and total** · M · FR-8
As a customer, I want to see amount, fee and total before paying.
- **Given** a valid meter number, **when** I run an inquiry, **then** I see the bill amount (350.00), fee (2.50) and total (352.50).
- **Given** an unknown meter number, **when** I run an inquiry, **then** I get a clear "bill not found" message and no payment is created.
- **Given** a biller without live inquiry (NetCo), **when** I try an inquiry, **then** the system explains that no live inquiry exists.

**US-09: Pay a bill from the wallet** · M · FR-9
As a customer, I want to pay a bill from my wallet.
- **Given** an available balance of 1,000.00 and a 350.00 bill, **when** I pay, **then** 352.50 is held, the biller is called, and on confirmation the payment becomes Completed.
- **Given** a completed payment, **when** it finishes, **then** the fee income is credited to PayLink and a receipt is available.

**US-10: Idempotent payment requests** · M · FR-10
As a customer on a slow network, I want repeated requests not to charge me twice.
- **Given** a payment request with idempotency key K already processed, **when** the same request with K arrives again, **then** the original result is returned and no second payment or ledger entry is created.
- **Given** key K reused with a different amount or biller, **when** it arrives, **then** it is rejected as a conflict.

**US-11: Enforce the payment life cycle** · M · FR-11
As the business, I want only legal state transitions.
- **Given** a payment in Completed, **when** any event tries to change its state, **then** the transition is refused and logged.
- **Given** a payment in Unknown, **when** a refund is requested automatically, **then** it is refused.
- **Given** every transition in section 5, **when** its event occurs, **then** the new state is stored with a timestamp in the payment history.

**US-12: Hold, release and refund funds** · M · FR-12
As a customer, I want my money held before the biller is called and returned if the payment fails.
- **Given** a Failed payment, **when** the system releases the hold, **then** the state becomes Refunded and the available balance is restored by the held amount.
- **Given** a payment, **when** funds are held, **then** the hold exists *before* the first call to the biller.

**US-13: Handle biller timeout** · M · FR-13
As a customer, I want to be told when my payment is still being processed.
- **Given** ElectroCo answers after 12 seconds, **when** the 10-second timeout expires, **then** the payment becomes Unknown, the money stays held and I see "being processed".
- **Given** an Unknown payment, **when** 1, 5 and 15 minutes pass, **then** the biller is re-queried (3 attempts), and after that the payment waits for reconciliation.

**US-14: Receive asynchronous callbacks** · M · FR-14
As the system, I want to accept TopUpNet callbacks and ignore duplicates.
- **Given** an accepted TopUp payment, **when** a "success" callback arrives, **then** the payment completes once.
- **Given** the same "success" callback arrives a second time, **when** processed, **then** it is ignored and logged, with no second state change or ledger entry.

**US-15: Support multiple billers with different formats** · M · FR-15
As the business, I want ElectroCo, AquaCo and TopUpNet supported behind one interface.
- **Given** a payment to each of the three billers, **when** processed, **then** each is sent in its own protocol and mapped to the same internal result.
- **Given** ElectroCo is down, **when** a customer pays AquaCo, **then** the AquaCo payment is not affected.
- **Given** AquaCo refuses with an error code, **when** processed, **then** the payment becomes Failed, the hold is released and the customer receives an SMS with a clear reason.

### Fees and Commissions

**US-16: Calculate fees** · M · FR-16
As the business, I want fees calculated per the rules, including promotions.
- **Given** an electricity or water payment, **when** the fee is calculated, **then** it is 2.50 EGP.
- **Given** a 120.00 mobile top-up, **when** the fee is calculated, **then** it is 1.80 EGP; **given** a 40.00 top-up, **then** it is 1.00 EGP (minimum).
- **Given** an internet bill of 200.00 / 200.01, **when** the fee is calculated, **then** it is 2 EGP / 4 EGP.
- **Given** a promotion active for biller X today, **when** a payment to X is made, **then** the fee is 0.00; **given** the promotion ended, **then** the normal fee applies.

**US-17: Agent pays on behalf of a customer** · S · FR-17
As an agent, I want to pay for a customer and earn commission.
- **Given** a completed payment made via an agent with fee 2.50, **when** it completes, **then** 1.00 EGP (40%) is credited to the agent's wallet through a ledger entry.
- **Given** the payment fails, **when** the hold is released, **then** no commission is paid.

### Fraud Checks

**US-18: Enforce amount and daily limits** · M · FR-18
As the business, I want payments above limits rejected with a clear reason.
- **Given** a payment of 10,000.01 EGP, **when** submitted, **then** it is Rejected with reason "above maximum single payment".
- **Given** a basic customer who already paid 4,900 EGP today, **when** they pay 200 EGP, **then** it is Rejected with reason "daily limit exceeded".
- **Given** a rejected payment, **when** it ends, **then** no hold and no ledger entry for the payment amount exist.

**US-19: Velocity rule** · S · FR-19
As the business, I want rapid payments blocked.
- **Given** 5 payments in 60 seconds, **when** a 6th arrives, **then** it is Rejected and the account is blocked for 10 minutes.
- **Given** the 10 minutes have passed, **when** the customer pays again, **then** the account is allowed again.

### Support and Admin

**US-20: Search a payment by reference** · M · FR-20
As support, I want to find a payment and see its full history.
- **Given** a payment reference, **when** I search, **then** I see the payment, its state history with timestamps, ledger entries and notifications.
- **Given** an unknown reference, **when** I search, **then** I get "not found".

**US-21: Block and unblock an account** · S · FR-21
As support, I want to block and unblock accounts.
- **Given** an active account, **when** I block it with a reason, **then** new payments are Rejected with "account blocked" and the action is audited.
- **Given** a blocked account, **when** I unblock it, **then** payments are allowed again.

### Notifications

**US-22: Receive SMS and push on completion or failure** · M · FR-22
As a customer, I want to be notified of the result.
- **Given** a payment completes, **when** processing ends, **then** I receive an SMS and a push message from a template with amount and reference.
- **Given** a payment fails, **when** the hold is released, **then** I receive a message with the failure reason.
- **Given** the SMS provider is down, **when** a payment completes, **then** the payment still completes (notification failure never changes the payment state).

**US-23: Retry failed notifications** · S · FR-23
As the business, I want failed messages retried and then marked undelivered.
- **Given** an SMS fails, **when** retried, **then** up to 3 retries are made.
- **Given** all 3 retries fail, **when** the last one fails, **then** the notification is marked *undelivered* and visible to support.

### Configuration, Audit, Reconciliation, Reporting

**US-24: Change fees and limits without redeploying** · S · FR-24
As an admin, I want to edit fee and limit values at runtime.
- **Given** a new daily limit, **when** I save it, **then** the next payment uses the new value without restarting the system.
- **Given** an invalid value (negative, or min greater than max), **when** I save it, **then** it is refused.

**US-25: Audit log** · M · FR-25
As an auditor, I want every money movement and admin action logged.
- **Given** any ledger entry or admin action, **when** it happens, **then** an audit record with who, when, why and the related reference exists.
- **Given** the audit log, **when** a user tries to edit or delete a record, **then** it is not possible.

**US-26: Daily reconciliation report** · S · FR-26
As support, I want a nightly comparison with the biller's settlement file.
- **Given** a settlement file, **when** reconciliation runs, **then** a report lists matched payments and differences.
- **Given** the file lists a payment PayLink has as Failed, **when** the report is made, **then** it is flagged for support review (not changed automatically).
- **Given** an Unknown payment that the file does not contain, **when** reconciliation runs, **then** it moves to Failed and is then refunded.

**US-27: Refund a completed payment** · C · FR-27
As a customer, I want to request a refund of a completed payment, approved by support.
- **Given** a completed payment, **when** I request a refund, **then** a request is created in *pending* state.
- **Given** support approves, **when** processed, **then** the amount is returned by ledger entries and the action is audited.
- **Given** support rejects, **when** processed, **then** nothing moves and the customer is told why.

**US-28: Admin daily totals** · C · FR-28
As an admin, I want daily totals.
- **Given** a day of payments, **when** I open the report, **then** I see number and value of payments, fees earned, commissions paid, and failures per biller.

**US-29: Add a new biller without changing existing modules** · M · (hard case 8)
As the business, I want to add a biller by adding one integration and configuration only.
- **Given** a new biller adapter and its configuration, **when** the system starts, **then** the biller works end to end and no existing module file has changed.

**US-30: Concurrent payments never overdraw** · M · (hard case 4)
As the business, I want the balance never to go negative.
- **Given** a balance of 400 EGP and two simultaneous payments of 352.50 EGP, **when** both arrive at once, **then** exactly one succeeds and the other is Rejected, and the balance stays ≥ 0.

---

## 7. Non-functional requirements (measurable)

| ID | Quality | Requirement | How we measure it | Priority |
|---|---|---|---|---|
| NFR-1 | Correctness | Zero double charges and zero negative balances in duplicate and concurrency tests | Automated tests with 100 parallel and 100 repeated requests; assert ledger sum and balance | M |
| NFR-2 | Performance | 100 payments/second sustained for 60 seconds against the mock billers | Load test script; report throughput and p95 latency in CI/report | M |
| NFR-3 | Resilience | A biller outage does not stop payments to other billers | Test: ElectroCo down, 50 AquaCo payments still succeed; error rate for AquaCo = 0% | M |
| NFR-4 | Modifiability | Adding a biller touches only the Biller Integration module and configuration | Git diff of the "add biller" change lists no other module | M |
| NFR-5 | Auditability | 100% of money movements and admin actions have an audit record (who, when, why) | Test: count ledger entries vs audit records, must be equal | M |
| NFR-6 | Testability | At least 70% line coverage on domain logic | Coverage report produced by the CI pipeline | M |
| NFR-7 | Responsiveness | p95 of API responses (excluding the biller call) under 300 ms at normal load | Load test percentile report | S |
| NFR-8 | Security / privacy | No secrets or real personal data in the repository or in AI prompts; secrets come from environment variables | Repository scan in CI; `.env.example` only | M |
| NFR-9 | Portability | A teammate can start the system from a clean clone with `docker compose up` | Clean-clone check before each tag | M |
| NFR-10 | Configurability | Limits, fees, timeouts and retries are changed without code changes | Test with changed configuration values | S |

---

## 8. Priorities summary

| Priority | Requirements |
|---|---|
| **Must** | FR-1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 25 |
| **Should** | FR-2, 17, 19, 21, 23, 24, 26 |
| **Could** | FR-27, 28 |
| **Optional** | NetCo batch biller (not required by FR-15) |

---

## 9. Questions and ambiguities, with decisions

> Replace or extend with the questions the AI actually asked and what your team found. Each decision should be agreed by the team.

| # | Question / ambiguity | Source | Decision |
|---|---|---|---|
| Q1 | Do the min/max single-payment limits apply to the bill amount or to the total with fee? | §2.6 | Apply to the **bill amount**. The fee is added afterwards. |
| Q2 | Does the daily limit count the fee, and which payments count (held, completed, failed)? | §2.6 | Count the **bill amount** of payments in FundsHeld, SentToBiller, Unknown and Completed. Failed, Rejected and Refunded payments are not counted. |
| Q3 | What defines "a day" for the daily limit? | §2.1 | Calendar day in the **Africa/Cairo** time zone, stored in UTC. |
| Q4 | How is the percentage fee rounded? | §2.6 | Round **half up to 2 decimals** using decimal types, then apply the 1 EGP minimum. |
| Q5 | Is the 200 EGP tier boundary inclusive? | §2.6 | "Up to 200" means **≤ 200.00 → 2 EGP**; above 200.00 → 4 EGP. |
| Q6 | If the fee is 0 due to a promotion, what is the agent commission? | §2.6 | 40% of 0 = **0**. No commission entry is created. |
| Q7 | Can a customer pay less than the bill? AquaCo rejects more than the bill. | §2.4 | Payment amount must **equal the inquired bill amount**, except where a biller allows partial payment (not in v1). |
| Q8 | What does the velocity rule count: attempts or successful payments? | §2.6 | Count **all payment attempts** (including rejected ones) in a sliding 60-second window. |
| Q9 | What is the scope of an idempotency key and how long is it kept? | §2.7 | Key is unique **per account**, kept for **24 hours**; same key with a different payload → conflict. |
| Q10 | Which biller timeout applies to TopUpNet (async) and NetCo (batch)? | §2.6 | The 10 s timeout applies to the "accepted" reply only. After "accepted", the payment stays in SentToBiller until the callback or reconciliation. NetCo is out of scope for live timeouts. |
| Q11 | When Unknown payments exhaust 3 retries and reconciliation finds nothing, who decides? | §2.5 | Reconciliation moves it to Failed, then the hold is released (Refunded). Never earlier. |
| Q12 | Refund of a **completed** payment (FR-27): does the biller get the money back? | §3.2 | Out of Must scope. In the Could story the wallet refund is simulated; the biller side is a flagged manual step for support. |
| Q13 | What happens to the fee on a failed payment? | §2.2 | The fee is part of the hold and is **fully released**; no fee income is booked unless the payment completes. |
| Q14 | Who can top up with "agent cash"? | FR-4 | An agent credits a customer's wallet from the agent's own wallet; both sides recorded in the ledger. |
| Q15 | What happens to payments when a biller is disabled while some are in progress? | FR-6 | In-flight payments continue. Only new payments are refused. |
| Q16 | Is a notification failure allowed to change the payment state? | §2.7 | **No.** Notification is asynchronous and independent from the payment result. |
| Q20 | In `sequence-pay-bill.mmd`, `diagrams.md` lists `limits check → inquiry → fee → fraud checks`, but the bill amount is only known after inquiry. What is the exact order? | `diagrams.md`, `sequence-pay-bill.mmd` | Step 1 reads the customer's verification level and configured limits (plus checks biller availability); Step 4 runs the full `Fraud Checks` chain (including single min/max and daily limit against the inquired bill amount) after inquiry and fee calculation. |
| Q21 | Which wallet owns the system-level ledger accounts (`biller payable`, `PayLink fee income`, `commission expense`)? | `ledger-rules.md`, `class-domain.mmd`, `er-diagram.mmd` | `Wallet` includes `wallet_type` (`CUSTOMER`, `AGENT`, `SYSTEM`), nullable `account_id` FK (null for `SYSTEM` wallets), and nullable `biller_id` FK (set for `BILLER_PAYABLE` system wallets), so every `LEDGER_ENTRY.wallet_id` is NOT NULL. *(Note: Q17–Q19 are in `business-rules.md` and `module-interfaces.md`; Q20 is reserved for limits-check order.)* |
| Q22 | Should `Money.fromString()` trim surrounding whitespace, or reject it while `MoneyString()` trims at the API boundary? | A1 planning, 2026-12-14 | Reject surrounding whitespace in `Money.fromString()`; `MoneyString()` trims at the API boundary. |
| Q23 | How should fractional rates be returned by `ConfigService` without using JS numbers? | A1 planning, 2026-12-14 | Return validated decimal strings and pass them to `Money.multiplyByRate(rateString)`. |
| Q24 | Should A1 support promotion date keys even though no active promotion is seeded? | Phase 2 plan §6.2; A1 planning, 2026-12-14 | Include allow-listed promotion date keys and a typed date getter; do not seed an active promotion. |
| Q25 | Should AR3 assign each A2 table to one owner and prohibit cross-module table access? | Phase 2 plan §5.2; A2 migrations; `er-diagram.mmd` | **Accepted (2026-12-16):** one owner per each of the 20 tables; modules use the owner's public `index.ts` and pass IDs only. Application queries do not read another module's tables or use cross-module Prisma `include`. See accepted ADR-003 and `arch-data-ownership.mmd`. |
| Q26 | Should database foreign keys across module boundaries remain in the single-database design? | A2 migrations; Phase 2 plan §5.2 | **Accepted (2026-12-16):** retain the A2 foreign keys for database integrity; they do not authorize foreign-table reads, joins, or Prisma relation includes. Revisit only as a deliberate service-split migration. |
| Q27 | Which module owns the payment state + ledger transaction, and how does an owner join it? | `ledger-rules.md`; ADR-002 | **Accepted (2026-12-16):** Payment Processing owns the application transaction boundary. The shared `TransactionContext` is ORM-agnostic; `PrismaService.runInTransaction` wraps Prisma `$transaction`, and `withTransaction(existingTx, fn)` joins the supplied transaction or opens one when absent. Accounts and Wallet accepts that context; state and ledger writes share one transaction. |
| Q28 | Which ORM source is authoritative for Phase 2? | Phase 2 plan §7.2; A2 migrations; `.agents/rules/libraries.md`; ADR-001 | **Accepted (2026-12-16): Prisma 7** with `@prisma/adapter-pg`, one `PrismaService` in `app/src/shared/db/`, and ORM-agnostic `TransactionContext` across module ports. Repositories own generated-client access; module queries remain ID-only with no cross-module Prisma `include`. |
| Q29 | How should `startsAt <= at < endsAt` compare against `ConfigService.getPromotionDate()`, which returns UTC midnight calendar dates (`YYYY-MM-DDT00:00:00.000Z`)? | B1 planning, 2026-12-16 | Compare directly against the exact UTC midnight `Date` values returned by `ConfigService.getPromotionDate()` without adjusting dates (`startsAt <= at < endsAt`, start inclusive, end exclusive; e.g. `end_date = 2026-12-10` ends at `2026-12-10T00:00:00.000Z`). |
| Q30 | Does an active promotion apply to all services of the chosen biller, and where does the chosen biller code come from in `ConfigService`? | B1 planning, 2026-12-16 | Promotion applies to all services of the chosen biller and overrides the normal fee rule; added `'string'` config type and `promotion.biller_code` key to `app/src/shared/config/` in a separate flagged commit. |
| Q31 | Does the fees module enforce single-payment min/max or daily limits? | B1 planning, 2026-12-16 | **No.** Per Q20, fees are calculated before Fraud Checks; fees are still computed for amounts outside single-payment limits (e.g. `4.99` or `10000.01`), and only non-positive amounts (`<= 0.00`) are rejected. |
| Q32 | How should a missing fee rule vs. a missing promotion configuration behave? | B1 planning, 2026-12-16 | A missing fee rule for a service type (or an unknown strategy type) fails fast with a typed error; a missing promotion configuration means no promotion is active. |
| Q33 | Where do the `BillerAdapter` port and its injection token live? | ADR-001 §4.2 (ports in `domain/` or `application/`) versus `arch-component-layers.mmd` (a `ports/` folder); C2a planning, 2026-12-15 | **Proposed, pending review by the Architecture lead:** a `ports/` folder inside `biller-integration`, as the diagram shows. The token is a `Symbol`, so no framework import is needed. **OPEN for Mohammed:** align the ADR-001 §4.2 wording, or ask C2a to move the folder. |
| Q34 | Which error codes do adapters use, and may C2a add codes to `ErrorCode`? | `app/src/shared/errors/error-code.ts` and `errors.spec.ts` (exactly 15 codes, exhaustive message table); biller contracts section 3 | **Proposed:** no new `ErrorCode` member. The biller taxonomy is the subset `BILL_NOT_FOUND`, `NO_LIVE_INQUIRY`, `BILLER_UNAVAILABLE`, `BILLER_REFUSED`, `PAYMENT_PROCESSING`. A refusal also carries a canonical reason: `INVALID_ACCOUNT`, `AMOUNT_MISMATCH`, `ALREADY_PAID` or `OTHER`. Raw biller codes (`EL_*`, `AQ-*`, `TN_*`, `NC_*`) never leave the adapters. |
| Q35 | Which file suffix do the canonical models use? | D1 rule `no-biller-dto-outside-biller-integration`; ADR-001 section 5 | `*.model.ts`. A `*.dto.ts` file inside `biller-integration` may not be imported outside it, and the canonical models must be importable through the public entry. |
| Q36 | Does `pay` throw on a biller result or return it? | Plan section 6.1 rule 1; biller contracts section 3 | **Proposed:** `pay` returns an outcome (`CONFIRMED`, `ACCEPTED`, `REFUSED`, `UNAVAILABLE`, `UNKNOWN`) and never throws for a biller result. `inquiry` and `queryStatus` throw `BillerError`. The outcome is explicit, so a caller cannot catch an error and retry the submission. |
| Q37 | What separates `UNAVAILABLE` from `UNKNOWN`? | Biller contracts section 3 (503 or connection refused versus no answer in 10 s); US-13; `AGENTS.md` rule 4 | `UNAVAILABLE` only when the biller certainly did not accept the submission (503, connection refused, open circuit). Any failure after the request may have reached the biller (timeout, connection reset, other 5xx) is `UNKNOWN`. Treating an ambiguous failure as a definite one could refund a payment the biller completed. |
| Q38 | How is a resubmission identified? | Plan section 6.1 rule 1; biller contracts (`paymentReference`, `Idempotency-Key`) | A payment is resubmitted only with the same `paymentReference` and `idempotencyKey`. The fake adapter replays the first outcome for a repeated reference and never processes it twice. |
| Q39 | Is the biller code a closed list? | US-29; NFR-4 | No. It is an open string chosen by configuration (a new biller is an adapter plus configuration). The factory fails with `BILLER_UNAVAILABLE` for an unregistered code, and fails fast at construction on an empty or duplicate code. |
| Q40 | Is the fake adapter part of the public entry? | ADR-001 section 5 rule 1 (other modules import only `index.ts`); plan section 4.4 rule 3 | Yes. `FakeBillerAdapter` is exported from `index.ts` so B4a tests can use it. `BillerIntegrationModule.register(registrations)` takes adapters explicitly; C2b replaces them with configuration-driven real adapters. No configuration selects the fake. |
| Q41 | Which ledger account represents simulated card top-up funding when A2 has no external-funding account type? | A4 implementation; `ledger-rules.md`; A2 `ledger_entries` check constraint | **Ratified (Phase 2, 2026-12-16):** retain the provisional `CUSTOMER_AVAILABLE` debit on the global `SYSTEM` wallet contra-posting a `CUSTOMER_AVAILABLE` credit on the customer wallet. This is a documented simulated-card-funding limitation; do not add a migration or new ledger account for Phase 2. |
| Q42 | `BillerPayRequest` has no bill reference, but ElectroCo and AquaCo need one to pay. Where does it come from? | `electroco-v1.md` section 2.2 (`billReference`), `aquaco.md` section 2.2 (`InvoiceCode`); C2a model `BillerPayRequest` | **Proposed:** the caller passes the `billReference` from the inquiry result in `fields` under the reserved key `billReference`. No change to the frozen model. An adapter that needs it and does not get it throws a plain `Error` before sending anything (a programming error, like a wrong `billerCode`). TopUpNet does not use it. |
| Q43 | When is a failed HTTP call `UNAVAILABLE` and when is it `UNKNOWN`? | Q37 (was Q33 in C2a); biller contracts section 3 | `UNAVAILABLE` only when the request certainly was not accepted: connection refused, host not found, HTTP 503. Everything else after the request may have been sent is `UNKNOWN`: timeout, connection reset, HTTP 5xx other than 503, an unreadable reply. A 4xx business reply is `REFUSED`. For `inquiry` and `queryStatus` every transport failure is `BILLER_UNAVAILABLE`, because nothing is at risk. |
| Q44 | Which results count against a biller's circuit breaker? | Plan section 6.2 (Circuit Breaker); NFR-3 | Transport failures and timeouts count: `pay` outcomes `UNAVAILABLE` and `UNKNOWN`, and `BILLER_UNAVAILABLE` from `inquiry`, `queryStatus` and the health probe. A `REFUSED` outcome, `BILL_NOT_FOUND` and `NOT_FOUND` mean the biller answered, so they never open a circuit. One breaker per biller; the thresholds come from configuration. |
| Q45 | What happens to a payment submission when the circuit is open or the bulkhead is full? | `AGENTS.md` rules 9 and 10; plan section 6.1 rule 2 | `isAvailable()` returns `false` and `pay` returns `UNAVAILABLE` without sending any request. Both are safe because nothing reached the biller. The caller (B4a) checks `isAvailable()` before it creates the payment, so an open circuit adds no state transition. The bulkhead has a configurable queue; the default configuration uses no queue, so a slow biller is refused at once instead of holding callers. |
| Q46 | How is the real adapter chosen, and where do the numbers live? | Plan sections 6.2 (External Configuration Store, Strangler Fig) and 7.1; `AGENTS.md` rule 5 | `BILLERS_ENABLED` lists the biller codes to build. Each enabled biller has `BILLER_<CODE>_*` settings (base URL, timeout, concurrency limit, queue size, breaker threshold and half-open delay, retry attempts and delay). The loader has no defaults and throws on a missing or invalid value; `.env.example` holds the values. Editing them at runtime through the config table is not part of C2b. The biller catalog (B0) decides which billers customers can see; this setting only decides which adapters exist. |
| Q47 | Which AquaCo faults are refusals? | `aquaco.md` section 3; C1 assumption (HTTP 500 for business faults, 400 for malformed requests) | `AQ-OVERPAY` is `AMOUNT_MISMATCH`, `AQ-INVALID-SUB` is `INVALID_ACCOUNT`, `AQ-ALREADY-PAID` is `ALREADY_PAID`, any other `AQ-*` fault with a readable body is `OTHER`. HTTP 500 with no readable fault is `UNKNOWN`. Still an assumption until the instructor confirms the contract (Q18). |
| Q48 | What does the TopUpNet adapter do with the asynchronous result? | `topupnet.md` sections 2 and 3; plan section 6.2 (Asynchronous Request-Reply) | `pay` returns `ACCEPTED` on `202` and the payment stays `SentToBiller`. `queryStatus` maps `accepted` to `PENDING`, `success` to `CONFIRMED` and `failed` to `REFUSED`. The callback endpoint and its deduplication belong to C5, not to this adapter; the adapter only sends the configured `callbackUrl`. |

---

## 10. Traceability table (requirement/task → module → planned test)

| FR / NFR / Task | Story / measure | Module | Planned test (name) |
|---|---|---|---|
| FR-1 | US-01 | Accounts & Wallet | `test_register_creates_basic_account_and_wallet`, `test_register_customer_accepts_valid_input_and_returns_basic_account`, `test_registration_rolls_back_account_when_wallet_provisioning_fails` |
| FR-2 | US-02 | Accounts & Wallet | `test_upgrade_transitions_basic_account_to_verified`, `test_upgrade_updates_level_and_appends_actor_reason_audit_atomically`, `test_upgrade_endpoint_authorizes_%s` |
| FR-3 | US-03 | Accounts & Wallet | `test_wallet_shows_available_and_held`, `test_wallet_balance_returns_money_as_strings`, `US-03 test_wallet_history_is_newest_first` |
| FR-4 | US-04 | Accounts & Wallet | `US-04 test_topup_creates_ledger_credit_and_balance_reads_back`, `US-04 test_invalid_topup_amount_creates_no_ledger_entry`, `test_topup_dto_rejects_%s_with_422_envelope`, `test_topup_dto_accepts_a_valid_money_string_and_method`, `test_agent_cash_topup_debits_agent_and_credits_customer`, `test_agent_cash_topup_rejects_insufficient_agent_funds` |
| FR-5 | US-05 | Accounts & Wallet | `test_balance_equals_sum_of_ledger`, `test_ledger_entries_per_transition`, `NFR-1 test_database_rejects_ledger_entry_updates_and_deletes`, `test_a2_schema_keeps_ledger_account_and_seeds_global_system_wallet`, `test_prisma_migrate_deploy_is_idempotent` |
| FR-6 | US-06 | Biller Catalog | `test_disabled_biller_refuses_new_payments` |
| FR-7 | US-07 | Biller Catalog | `test_list_shows_required_fields` |
| FR-8 | US-08 | Payment Processing | `test_inquiry_returns_amount_fee_total` |
| FR-9 | US-09 | Payment Processing / Accounts & Wallet | `test_pay_bill_happy_path_completes`, `test_ledger_entries_per_transition`, `test_pay_bill_dto_rejects_money_as_number`, `test_pay_bill_dto_rejects_extra_field`, `test_validation_error_envelope_has_nested_paths`, `serves the 422 envelope through the validation pipe factory` |
| FR-10 | US-10 | Payment Processing | `test_duplicate_request_one_charge` (hard case 1) |
| FR-11 | US-11 | Payment Processing | `test_illegal_transitions_refused` |
| FR-12 | US-12 | Accounts & Wallet / Payment | `test_failed_payment_releases_hold_without_fee_or_commission`, `Q27 test_wallet_operation_joins_caller_transaction_and_rolls_back` (hard case 3) |
| FR-13 | US-13 | Payment Processing / Biller Integration | `test_timeout_becomes_unknown_money_held`, `test_pay_returns_202_with_status_url_when_unknown`, `test_retry_schedule_1_5_15`, `test_unknown_requeried_at_1_5_15_minutes`, `test_unknown_never_compensated_automatically`, `test_supervisor_marks_awaiting_reconciliation_after_3_failures`, `test_two_instances_retry_scheduler_runs_once` (hard case 2) |
| FR-14 | US-14 | Payment Processing / Biller Integration | `test_duplicate_callback_ignored` (hard case 6); `test_topupnet_callback_correlated_by_reference`; C5 callback suite: duplicate `callbackId` and final-state callbacks ignored and logged with no ledger entry, concurrent duplicates processed once, failed callback moves `SentToBiller`/`Unknown` to `Failed` then `Refunded` and releases the hold, `Unknown` success completes, DTO validation; C1 mock support: `test_mock_topupnet_duplicate_callback_switch_sends_the_same_callback_twice` |
| FR-15 | US-15 | Biller Integration | `test_three_billers_same_interface` (C2a, done); C2a port: `test_one_biller_unavailable_does_not_affect_another_biller`, `test_contract_pay_returns_the_REFUSED_outcome_and_never_throws`, `test_contract_resubmitting_a_payment_reference_is_processed_once`, `test_biller_error_codes_are_the_five_specified_codes`, `test_biller_dto_not_imported_outside_integration`; C1 mock billers: `test_mock_electroco_error_switch_refuses_with_the_default_code`, `test_mock_aquaco_error_switch_refuses_with_the_default_code`, `test_mock_topupnet_error_switch_refuses_synchronously_with_…`, `test_mock_electroco_down_switch_answers_503_everywhere`, `test_mock_aquaco_delay_switch_slows_the_payment_but_still_settles`; C2b real adapters: `test_electroco_pay_%s_is_unavailable_because_nothing_was_accepted`, `test_aquaco_request_escapes_xml_special_characters_in_customer_input`, `test_aquaco_overpayment_is_refused_with_amount_mismatch`, `test_open_circuit_refuses_a_payment_before_anything_is_sent`, `test_circuit_state_is_per_biller_one_open_circuit_does_not_affect_another`, `test_register_from_env_reads_the_environment_it_is_given`; C3 AquaCo refusal (hard case 3; real AquaCo adapter against the C1 mock): `test_hold_compensated_by_release_on_failure`, `test_aquaco_refusal_%s_tells_the_customer_why`, `test_refusal_reason_%s_reads_as_plain_words`, `test_unrecognised_reason_falls_back_to_a_generic_refusal_never_the_raw_code`, `C3: test_one_failure_sms_when_failed_and_refunded_events_both_arrive` |
| FR-16 | US-16 | Fees & Commissions | `test_fee_rules_and_promotion`, `test_fee_and_commission_examples`, `test_fixed_fee_electricity_and_water`, `test_percentage_fee_rounds_half_up`, `test_percentage_fee_applies_minimum_fee`, `test_internet_tier_boundary_200_00_and_200_01`, `test_total_is_bill_amount_plus_fee`, `test_promotion_gives_zero_fee_for_chosen_biller_only`, `test_promotion_not_active_before_start_or_at_end`, `test_missing_promotion_config_means_no_promotion`, `test_fee_calculation_never_uses_floats`, `test_fees_are_calculated_even_outside_single_payment_limits`, `test_non_positive_amount_is_rejected`, `test_missing_fee_rule_fails_fast_with_clear_error`, `test_new_strategy_can_be_added_without_changing_calculator`, `test_fee_quote_response_uses_money_strings`, `test_fee_calculator_resolves_through_nest_di`, `test_fees_domain_layer_has_no_framework_imports` |
| FR-17 | US-17 | Fees & Commissions / Accounts & Wallet | `test_agent_commission_40_percent`, `test_commission_zero_when_fee_zero`, `test_commission_rounds_half_up`, `test_fee_and_commission_examples`, `test_agent_commission_postings` |
| FR-18 | US-18 | Fraud Checks | `test_limits_reject_with_reason` |
| FR-19 | US-19 | Fraud Checks | `test_velocity_blocks_for_10_minutes` |
| FR-20 | US-20 | Payment Processing | `test_support_search_by_reference` |
| FR-21 | US-21 | Accounts & Wallet | `test_block_and_unblock_follow_active_blocked_transitions`, `test_block_and_unblock_update_status_and_append_audit_records`, `test_blocked_account_cannot_pay`, `test_account_transition_rolls_back_when_audit_append_fails` |
| A3 / Gateway Offloading | US-01, US-02, US-21 | Shared Auth / Accounts & Wallet / Biller Catalog | `test_admin_endpoints_authorize_%s_with_expected_status`, `test_role_%s_is_checked_against_%s`, `test_missing_gateway_identity_returns_401`, `test_client_supplied_role_header_is_not_a_gateway_identity` |
| FR-22 | US-22 | Notifications | `test_sms_and_push_on_completion` |
| FR-23 | US-23 | Notifications | `test_sms_down_retried_then_undelivered` (hard case 5) |
| FR-24 | US-24 | Shared Configuration (`app/src/shared/config/`) | `test_limit_change_without_restart`, `test_missing_config_key_fails_fast`, `test_config_set_rejects_out_of_range`, `test_config_min_not_above_max`, `test_config_set_rejects_unknown_key`, `test_config_getters_return_typed_values`, `test_postgres_config_store_reads_and_writes_config_entries` |
| FR-25 | US-25 | Audit (shared) | `test_every_wallet_ledger_posting_has_an_audit_record`, `test_wallet_movement_audit_failure_rolls_back_ledger_entries`, `test_account_admin_actions_store_actor_and_state_details_atomically`, `test_database_rejects_audit_record_updates_and_deletes`, `returns read-only audit history for a related reference` |
| FR-26 | US-26 | Reconciliation | `test_settlement_difference_flagged` (hard case 7); A7 implemented (`app/src/modules/reconciliation/`, `PaymentReconciliationService`, `GET /support/reconciliation/:settlementFileId`, nightly `02:00 UTC` with advisory lock `(167, 1)` and Claim Check port `SETTLEMENT_PAYLOAD_STORE`); D5b broker handoff (`app/src/reconciliation-worker.main.ts`, `reconciliation.queue`, outbox `settlement.ready` carrying only `{ fileId, checksum, path }`, `processed_events` dedupe) tested by `test_reconciliation_event_carries_file_reference_not_content`, `test_completed_event_reaches_notifications_and_reconciliation`, `test_duplicate_message_processed_once` |
| FR-27 | US-27 | Payment Processing | `test_refund_request_approval_flow` |
| FR-28 | US-28 | Reporting | `test_daily_totals_report` |
| NFR-5 | Auditability: 100% of money movements and admin actions have an audit record | Shared Audit / Accounts & Wallet | `test_every_wallet_ledger_posting_has_an_audit_record` (ledger count equals `LEDGER_*` audit count), `test_account_admin_actions_store_actor_and_state_details_atomically`, `test_wallet_movement_audit_failure_rolls_back_ledger_entries`, `test_database_rejects_audit_record_updates_and_deletes` |
| NFR-6 | Testability: at least 70% line coverage on domain logic | Accounts & Wallet / Shared Validation | `test_ledger_entries_per_transition`, `test_balance_equals_sum_of_ledger`, `test_update_biller_dto_allows_partial`, `rejects a missing nested object when it is required`, `rejects an invalid Date after explicit transformation`, `validates money input %p`, `trims surrounding whitespace and preserves non-string input`, `validates Egyptian phone input %s`, `does not implicitly convert the string "false" to a boolean` |
| (HC 4) | US-30 | Accounts & Wallet | `test_concurrent_payments_one_rejected`, `test_concurrent_payment_burst_keeps_wallet_balance_non_negative` (100 parallel requests; ledger-derived balances match the wallet service) |
| NFR-1 | Correctness: zero double charges and zero negative balances in duplicate/concurrency tests | Accounts and Wallet / Payment Processing | `test_duplicate_request_one_charge`, `test_concurrent_payments_one_rejected`, `test_concurrent_payment_burst_keeps_wallet_balance_non_negative`, `test_wallet_operation_joins_caller_transaction_and_rolls_back` |
| NFR-3 | Resilience: a biller outage does not stop payments to other billers | Biller Integration | `test_electroco_down_50_aquaco_payments_still_succeed` (C2b; ElectroCo refused, 50 of 50 AquaCo payments confirmed), `test_circuit_state_is_per_biller_one_open_circuit_does_not_affect_another`, `test_a_down_biller_opens_only_its_own_breaker`, `test_a_full_bulkhead_is_load_not_a_biller_failure_so_it_does_not_open_the_circuit` |
| NFR-4 | Modifiability: adding a biller touches only Biller Integration and configuration | Biller Integration / Shared Configuration | `test_new_biller_added_without_changing_modules`; C6 test biller: `test_config_reads_a_new_biller_from_its_environment_only`, `test_create_adapters_builds_the_new_biller_from_configuration`, `test_test_biller_inquiry_returns_canonical_money`, `test_test_biller_pay_%s_is_unknown` |
| NFR-10 | Configurability: limits, fees, timeouts and retries are changed without code changes | Fees & Commissions / Shared Configuration | `test_fee_values_come_from_configuration` |
| AR3 | Accepted ownership: all 20 A2 tables assigned exactly once; see Q25–Q28 | All eight modules / Shared Kernel | Manual migration-to-ER-to-ownership-map review; `test_migration_creates_20_tables`; `test_a2_schema_keeps_ledger_account_and_seeds_global_system_wallet` |
| (HC 8) | US-29 | Biller Integration | `test_new_biller_added_without_changing_modules` (C6: TESTBILLER runs inquiry, pay and queryStatus through the public factory from environment configuration; no source outside Biller Integration references it) |

---

## 11. Assumptions and risks

| # | Assumption / risk | Mitigation |
|---|---|---|
| A1 | Billers are mock servers that follow the instructors' contract | Mock servers can be told to fail on purpose |
| A2 | One currency (EGP) with two decimal places | Decimal type everywhere; no floats |
| R1 | AI-generated money logic may contain rounding or double-entry mistakes | Worked examples in specs; tests first; peer review of every PR |
| R2 | Concurrency bugs under load | Database transactions and locking; concurrency test in CI |
| R3 | Time lost around the 12 December midterm | Plan Phase 2 milestones backwards from 18 December |

### A4 implementation OPEN items

- **A6 audit:** Wallet ledger postings and account upgrade/block/unblock actions append audit records in the same transaction. Each ledger posting has one `LEDGER_*` record; Biller Catalog mutation auditing remains OPEN for B0 because its current repository is in-memory and has no shared transaction boundary.
- **Card top-up accounting (Q41, Ratified Phase 2):** the six A2 ledger account types have no external card-clearing account; simulated card funding uses the documented global SYSTEM-wallet contra posting without a schema change.
- **History reference:** A4 returns `paymentId`, not the Payment Processing-owned payment reference. Resolve it through that module's public interface when available; do not read `payments` directly.
- **Node support:** Phase 2 supports Node.js `>=22` per `AGENTS.md:6`, `.agents/rules/phase-2-scope.md:6`, and `app/package.json:7`. Docker and `.nvmrc` currently select Node 26, which is within that range; CI follows `.nvmrc`. Local verification used Node `v26.13.1`; Node 22 was not installed, so a Node 22 runtime test remains OPEN.
- **Validation duplication:** `app/src/mock-billers/validation/{validation.config.ts,money-string.decorator.ts,flatten-errors.ts}` duplicates parts of `app/src/shared/validation/`. It remains unchanged to preserve the mock-biller boundary.

---

## 12. Change history

| Version | Date | Author | Change |
|---|---|---|---|
| 1.0 | _YYYY-MM-DD_ | _name_ | First version |
| 1.1 | _2026-12-15_ | _Mahmoud Khaled Anwar_ | Added A1c validation test traceability to FR-9 and NFR-6 |
| 1.2 | _2026-12-16_ | _Adham Mohamed_ | Added B1 fee strategy and commission traceability (FR-16, FR-17, NFR-10) and decisions Q29–Q32 |
| 1.3 | _2026-12-16_ | _Mahmoud Khaled Anwar_ | Accepted Q25–Q28 for Prisma 7 and Q41 card-top-up accounting; aligned A4 test traceability and OPEN items |
| 1.4 | _2026-12-16_ | _Mahmoud Khaled Anwar_ | Added A3 account lifecycle, Gateway Offloading and blocked-account traceability; clarified verified-ingress authorization |