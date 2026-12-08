# Ship a Pull Request

Check a branch before commit or PR. Usage: `/p2-ship-pr` (the agent routes here automatically before any commit or PR).

1. Branch is not `main`, covers ONE task ID, and the diff is small enough to review.
2. Run `npm run lint` and `npm test`. Report coverage of domain logic (target at least 70%).
3. TDD evidence (for A4, B1, B2 and any domain feature): `git log` shows `test:` (failing), then `feat:`, then `refactor:`.
4. Domain checks: no float for money, no balance overwrite, state changes only through the state machine, state change and ledger entries in one transaction, config not hardcoded, no blind retry of a payment submission, an open circuit refuses before a payment is created, no cached balances. If the diff touches a biller call, queue, scheduler, config store or deployment, the plan section 6 pattern is applied, its failure-mode test exists, and its row in `docs/patterns/distributed-patterns.md` is added.
5. Module boundaries: imports only through public entries. Run a Graphify check if `graphify-out/` exists.
6. Docs in sync: if module structure, table ownership, compose services or adapters changed, the matching diagram and ADR are updated in this PR. The traceability table and `docs/dag-status.md` are updated.
7. Secrets: scan the staged diff for keys, passwords, tokens; confirm `.env` is not staged. For `package.json` changes: only libraries from plan section 7, pinned ranges, `package-lock.json` committed. DTOs follow `.agents/rules/validation-and-dto.md`.
8. Optional reviewers, only if installed: ECC code-reviewer, security-reviewer, tdd-guide. Summarise findings. Do not apply them automatically. If not installed, say so and skip.
9. Commit messages: conventional prefix, AI tool named when AI wrote more than half.
10. Set the task to REVIEW in `docs/dag-status.md`. Draft the prompt-log row (`DRAFT: verdict pending`).
11. Output a PR description: task ID, summary, tests added, risks, checklist, and the merge method (merge commit or rebase, never squash for TDD work).
12. After the PR is merged: set MERGED and name the next READY task.