# ElectroCo API v2 Change Request

Absorb the v2 change (new field names, amounts in piasters, signed requests) by changing only the ElectroCo integration.

1. Before touching code: run `/graphify .`, then `git tag pre-electroco-v2`.
2. Run the grilling interview on the change: signing method, key from environment, version switch in configuration, behaviour on bad signature.
3. Write failing tests first (`/p2-tdd-feature`): adapter maps v2 fields, converts piasters to exact EGP decimals, signs requests, and the rest of the system still passes unchanged.
4. Allowed changes: `app/src/modules/biller-integration/electroco/`, configuration files, `mock-billers/electroco/` (add v2), and docs. Nothing else.
   - Keep the v1 adapter and add v2 beside it. The Factory chooses the version from configuration (`electroco.apiVersion`), so cut-over and rollback are a config change (Strangler Fig, light). Piaster conversion and signing stay inside the adapter (Anti-Corruption Layer).
5. Run `git diff --name-only pre-electroco-v2`. Every changed file must be in the allowed list. If a file outside the list changed, stop and tell me why.
6. Run the full test suite and the 8 hard-case tests.
7. Produce `docs/change-request-electroco-v2.md`: exact changed files, a statement that other modules did not change, and test results. Optionally add a `graphify path` check showing no new dependencies from other modules.
8. Draft a prompt-log entry (`DRAFT: verdict pending`).