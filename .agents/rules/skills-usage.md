# Skills Usage Rules (Graphify, GSD, ECC, Caveman, Grilling)

## Precedence
`AGENTS.md` and the rules in `.agents/rules/` win over any skill. If a skill's instruction conflicts (commit format, autonomy, verbosity, branch handling), follow our rules and say which skill instruction you ignored.

## Activation
- Always-on: `AGENTS.md`, core rules, Graphify's own rule file.
- Load a skill only when a trigger in `AGENTS.md` section 5 fires, I invoke it, or a workflow says so. When a trigger fires, the skill is mandatory and must run before the action it gates.

## Grilling (grill-me / grill-with-docs)
- Use before starting a module, before each ADR, and for open decisions.
- One question at a time. If the codebase or docs can answer it, read them instead of asking.
- Record every decision in `docs/requirements.md` section 9 (next ids: Q22, Q23, ...) or in an ADR.
- Never answer your own questions silently. Mark unresolved items as OPEN.

## Graphify
- Build or refresh with `/graphify .` after a module is merged and before any cross-module refactor. Query before reading many raw files: `graphify query "<question>"`, `graphify path "<A>" "<B>"`, `graphify explain "<concept>"`.
- Use it to check that modules import each other only through public entries, and for ElectroCo v2 impact analysis.
- Treat the graph as a map, not as proof. Open the code for anything you will change or explain.
- Do not commit `graphify-out/`. Copy `GRAPH_REPORT.md` into reports when needed.

## GSD
- Planning and state only. Keep its files in `.planning/` (or the folder it creates). Do not duplicate `docs/`.
- Work on a feature branch. Never let it commit to `main`.
- Its per-task commits must follow our format (`test:`, `feat:`, `refactor:`, `docs:`, `ci:`) and name the AI tool when AI wrote more than half.
- No autonomous or "super" mode. I approve every plan before execution and review every diff.

## Everything Claude Code
- Use only named helpers I ask for: TDD guide, code review, security review, TypeScript/Postgres conventions.
- Do not install or run global hooks. Do not let ECC rewrite `AGENTS.md`, rules or CI.
- If an ECC convention conflicts with `.agents/rules/`, ours wins.

## Caveman
- Allowed for routine replies, test-fix loops and tool chatter only, in `lite` or `full`.
- OFF for: ADRs, pattern notes, the report, explanations of ledger, money, state or concurrency code, prompt-log text, commit messages, code comments and every committed file.
- Never shorten code, commands or error messages. I can say "caveman off" at any time.

## Logging (graded)
- After a session that used a skill, draft a prompt-log entry (stage, tool + skill, prompt summary, answer summary) marked `DRAFT: verdict pending`. I decide the verdict.
- Phase 2 needs at least 5 new entries, including 5 AI suggestions we rejected or fixed with the reason. Point out your own mistakes so we can log them.