# Start a Module

Prepare one module before any code. Usage: `/p2-start-module <module name>`.

1. Read `AGENTS.md`, the module's user stories in `docs/requirements.md`, `docs/design/specs/` (business rules, ledger rules, state transitions, module interfaces), the biller contracts if relevant, and the diagrams.
2. If `graphify-out/` exists, run `graphify query` for this module's neighbours and dependencies. If not, tell me to run `/graphify .` once.
3. Run the grilling interview on this module (grill-me). One question at a time; read the code or docs instead of asking when they can answer. Record decisions in requirements section 9 (Q22+).
4. Produce a short plan: public interface, files, tables owned, events, configuration keys, the cloud and distributed patterns that apply from plan section 6 (Core first, Stretch only with slack), and the test list mapped to US and hard-case ids.
5. Stop. Wait for my approval.
6. After approval, run `/p2-tdd-feature` for each feature in the plan.
7. Draft a prompt-log entry (`DRAFT: verdict pending`).