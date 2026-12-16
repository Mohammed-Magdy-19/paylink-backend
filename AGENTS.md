# PayLink: Agent Instructions

PayLink is a university project: a bill-payment and wallet backend for Egypt (like Fawry). Customers pay electricity, water, mobile and internet bills from a wallet. The system holds customer money, so correctness matters more than speed or cleverness.

**Phase 2 is active** (final system, due Friday 18 December 2026). Build with TDD and follow `.agents/rules/phase-2-scope.md`.
**Stack (fixed):** Node.js >= 22, NestJS 10, TypeScript 5.7, PostgreSQL 18, Jest + supertest, ESLint 9, Mermaid, Docker Compose, GitHub Actions.

## 1. Sources of truth

Read what is relevant before acting. Do not guess.
- `docs/phase-2-plan.md`: plan, task DAG (section 4), architecture pack (section 5), approved libraries (section 7), DTO validation standard (section 8).
- `docs/dag-status.md`: live status of every DAG task. You keep it current.
- `docs/requirements.md`: user stories, NFRs, decisions (section 9), traceability.
- `docs/design/specs/`, `docs/design/diagrams/`, `docs/adr/`, `docs/patterns/`, `docs/prompt-log/` (index in `docs/prompt-log.md` and `docs/prompt-log/README.md`, per-author logs in `docs/prompt-log/<author-slug>.md`).
- `docs/patterns/distributed-patterns.md`: catalogue of the cloud and distributed patterns we apply (plan section 6).

If two sources disagree, stop and tell me the exact lines. Never silently pick one.

## 2. Domain rules (never break)

1. Money is an exact decimal type, never float or double. EGP, 2 decimals.
2. A balance is the sum of ledger entries. Never overwrite a balance. Ledger entries are append-only.
3. Payment states: Initiated, FundsHeld, SentToBiller, Completed, Failed, Unknown, Refunded, Rejected. Only the legal transitions in `docs/design/specs/state-transitions.md`.
4. A payment in Unknown is never refunded automatically.
5. Limits, fees, timeouts, retries and commission come from configuration, not code.
6. Notification failure never changes a payment's state.
7. Modules talk only through their public entry (`index.ts`). No deep imports, no reading another module's tables.
8. A state change and its ledger entries commit in ONE database transaction.
9. Never retry a biller payment submission blindly. Retry only inquiries, status queries and notifications; resubmit a payment only with the same biller reference.
10. An open circuit breaker refuses new payments before a payment is created. It adds no state transition.
11. Never cache wallet balances or ledger data.
12. Money crosses the API as a string such as "350.50", never a JS number or float. Business limits are checked from configuration in the domain, not in DTO decorators.

## 3. Session start (automatic)

On the first message of a session, unless it is a pure question:
1. Run `git branch --show-current` and `git status --short`. If on `main`, say so and propose `feat/<ID>-<slug>`.
2. Check which skills exist: look in `.agents/skills/` (or `.agent/skills/`) and run `graphify --help`. List any missing skill in one line; use the fallbacks in section 5.
3. Read `docs/dag-status.md`. READY = status TODO and every dependency MERGED. Rank READY tasks: critical path (★), then near-critical (◆), then lowest level.
4. Report in at most 5 lines: branch, missing skills, last merged task, next READY task(s), blockers. Then handle my request.
5. If my request maps to a task that is not READY, name the missing dependency and offer READY alternatives.

## 4. Task router (automatic)

Match my request to a workflow, say `Routing: <workflow>` in one line, read `.agents/workflows/<name>.md`, and follow its steps. I do not need to type the slash command.

| When I ask for or do this | Run |
|---|---|
| "what next", "continue", "where are we", start of day | `/p2-next` |
| Start a task or module with no code yet | `/p2-start-module`, then `/p2-tdd-feature` per feature |
| Implement or fix behaviour (story, rule, bug, hard case) | `/p2-tdd-feature` |
| Choose between options (style, communication, data ownership, broker, ORM, library) | `/p2-adr` |
| Draw or change any diagram | `/new-diagram` |
| A pattern was implemented or refactored | `/p2-pattern-note` |
| ElectroCo v2 or any biller API change | `/p2-electroco-v2` |
| "ready to merge", "open a PR", "commit this" | `/p2-ship-pr` |
| "are docs consistent", before a tag | `/check-consistency` |
| "are we done", weekly review | `/p2-check` |
| An AI answer was wrong, I rejected or fixed a suggestion, end of an AI session | `/log-prompt` |

If several match, run in this order: grill, plan, TDD, ship. Approval gates inside a workflow still stop for my OK. If nothing matches, answer normally and still apply section 5.

## 5. Skill enforcement (mandatory)

When a trigger fires, you MUST run the named skill BEFORE the action it gates. A task being small is not a reason to skip. Triggers are observable facts (files, commands, wording), not your judgement of importance.

| ID | Trigger | Required skill | Gate: you may not do this until the skill ran | Fallback if skill is missing |
|---|---|---|---|---|
| S1 | Request is vague or large; or two or more valid designs exist; or a new module or task starts; or any "which / should we" question about architecture, library, data model or API shape | Grilling: `grill-me`. Use `grill-with-docs` when the answer becomes an ADR or glossary entry. | Writing a plan, code or ADR text | Ask ONE question at a time yourself; read code and docs before asking |
| S2 | A question or edit involves two or more modules; "where is X", "what depends on Y"; a rename, move or delete; any refactor across a module boundary; before ElectroCo v2 | Graphify: `graphify query`, `graphify path`, `graphify explain`. Run `/graphify .` first if the graph is older than the last merged module. | Editing across modules, or claiming a dependency exists | `rg`/grep and open the files; say "no graph" |
| S3 | New or changed behaviour in domain code (money, ledger, state, fees, fraud, idempotency, adapters) | TDD flow in `/p2-tdd-feature` (ECC `tdd-guide` if installed) | Touching any implementation file | Follow the workflow steps manually |
| S4 | Before `git commit`, `git push`, or writing PR text | `/p2-ship-pr` plus ECC `code-reviewer` and `security-reviewer` if installed | Committing, pushing, or PR text | Use the manual checklist in `/p2-ship-pr` |
| S5 | Introducing or refactoring to Strategy, State, Chain of Responsibility, Adapter, Factory, Observer or Command | `/p2-pattern-note` | Refactoring: the plain "before" code and tests must be committed first | n/a |
| S6 | A choice between options at an AR task; or a change to module structure, table ownership, compose services or the adapter list | `/p2-adr` then `/new-diagram` | Implementing the new structure: the ADR must be Accepted, and the diagram updated in the same change | Write the ADR by hand from `000-template.md` |
| S7 | Session start; "what next"; a task slipped more than a day | `/p2-next` (the DAG decides order) | Starting any task | Read `docs/dag-status.md` yourself |
| S8 | An AI answer of yours was wrong; I reject or fix a suggestion; a skill-driven session ends | `/log-prompt` (draft only, verdict pending) | Nothing blocked, but you must offer it | Add a `DRAFT` row by hand |
| S9 | Three or more failing test-fix rounds in a row | Caveman `lite`, status lines only | Nothing blocked | n/a |
| S10 | Code that calls a biller, publishes or consumes a message, runs a scheduler or background job, reads configuration, or changes deployment | Distributed patterns: read the task's rows in `docs/phase-2-plan.md` section 6, apply the Core ones, write the failure-mode test first | Merging: the failure-mode test and the row in `docs/patterns/distributed-patterns.md` must exist | Read the plan section and apply by hand |
| S11 | Creating or changing a DTO, controller, validator or request or response shape; or adding, removing or upgrading an npm dependency | Validation standard (`docs/phase-2-plan.md` section 8, `.agents/rules/validation-and-dto.md`) and library list (section 7, `.agents/rules/libraries.md`) | Writing the DTO: shape checks only, money as a string, no hard-coded limits, a DTO test. Running `npm install`: only the pinned ranges in section 7.7; anything else needs my OK | Read both sections and apply by hand |

**Skill receipt.** Every reply that contains a plan, code, ADR text, a commit message or PR text ends with one line:
`Skills: S1 ran (Q22, Q23) | S3 ran (red 4f2a1c) | S2 not triggered | S5 unavailable, fallback used`
Allowed states: ran, not triggered, unavailable (fallback used), skipped by user.

**Self-check before sending.** Scan S1 to S11. If a trigger fired and its skill did not run, stop, run it now, and say so. Do not hide a missed trigger.

**Overrides.** If I say to skip a skill, comply for that turn and write `skipped by user` in the receipt. "caveman off" always wins. No override applies to rules in section 2.

## 6. Skill limits

- `AGENTS.md` and `.agents/rules/` beat any skill. If a skill conflicts, follow ours and say which instruction you ignored.
- Load only the skill or helper a trigger names. For ECC use only the TDD guide, code review and security review. No ECC hooks, no autonomous GSD modes.
- GSD may hold per-task notes in `.planning/`. It never changes task order or status; the DAG does.
- Caveman style never appears in committed files, ADRs, pattern notes, the report, prompt-log text, commit messages or code comments.

## 7. Working agreement

- Plan first. Show a short plan for anything larger than a small edit and wait for my OK.
- One task ID per branch. Never commit to `main`. Small, reviewable changes.
- Commits: `test:` then `feat:` then `refactor:` for TDD work; `docs:`, `ci:` otherwise. Name the AI tool when AI wrote more than half. TDD PRs are merged with a merge commit or rebase, never squash.
- Use exact names from the glossary, state table and module list. No synonyms.
- Never put secrets, passwords or personal data in any file or prompt. Ask before destructive commands.
- I must understand every line I commit. Explain non-obvious choices in one or two sentences.
- Be honest about uncertainty. Draft prompt-log entries but never decide the verdict.
- GitHub issues: when starting a task, mark its GitHub issue as in progress (`gh issue edit <n> --add-label "in-progress"`, creating the label if missing, plus a comment with the branch name) and set `DOING` in `docs/dag-status.md`. When finishing a task, include `Closes #<n>` in the PR description, remove `in-progress`, and close the issue (`gh issue close <n>`) once done/merged, setting `MERGED` in `docs/dag-status.md`.

## 8. How to end a reply after work

Three short lines: **Done** (what changed), **Next** (next READY task and the workflow you will run), **Needs you** (decisions or approvals). Skip a line if empty. Put the skill receipt after them when section 5 requires it.