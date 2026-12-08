# TDD Feature (red, green, refactor)

Build one feature with commit history that proves TDD. Usage: `/p2-tdd-feature <feature>`.

1. Confirm the branch is a feature branch, not `main`.
2. **Red.** Write the failing test(s) from the user story and its Given/When/Then. Run `npm test`. Show the failing output. Commit: `test: <feature> (failing)`.
   - If the feature touches a biller call, queue, scheduler, config store or deployment, check plan section 6 and write the failure-mode test first (outage, timeout, duplicate, poison message, or two instances).
3. **Green.** Write the smallest code that passes. Run `npm test`. Commit: `feat: <feature>`.
4. **Refactor.** Clean up with tests green. Run `npm run lint` and `npm test`. Commit: `refactor: <feature>`.
5. Run coverage and report the domain-logic percentage (target at least 70%).
6. Update the traceability table (FR → module → test name). If the feature applies a Core pattern from plan section 6, also add or update its row in `docs/patterns/distributed-patterns.md`.
7. Tell me to merge with "Create a merge commit" or "Rebase and merge", not squash.
8. Explain any non-obvious line so I can defend it at the discussion. Draft a prompt-log entry (`DRAFT: verdict pending`).

Never skip step 2. Never write the code before the failing test is committed.