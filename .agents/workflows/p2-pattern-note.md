# Pattern Note

Create the five-part note for one design pattern in `docs/patterns/<pattern>.md`. Usage: `/p2-pattern-note <pattern>`.

Planned patterns: Adapter + Factory (Biller Integration), Strategy (Fees), State (Payment), Chain of Responsibility (Fraud), Observer (Notifications), Command (Unknown-payment retries). We need at least 5.

1. **Before:** commit the plain, working code (with tests) BEFORE asking for a refactor. Record the commit id.
2. **Prompt:** show the exact AI refactoring prompt (role, context, constraints, output format).
3. **Answer:** summarise the AI answer.
4. **Critique:** list what was wrong, unnecessary or risky. If nothing is wrong, look harder: over-abstraction, unneeded classes, leaked module boundaries, floats for money.
5. **After:** the final code (after our fixes) with the commit id.
6. Add or update the table in `docs/patterns/README.md`: pattern → problem → folders.
7. Draft a prompt-log entry (`DRAFT: verdict pending`). Caveman style must be OFF.