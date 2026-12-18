# Change Request Report: ElectroCo API v2 (Task C7 / NFR-4)

- **Branch:** `feat/C7-electroco-v2` (from `pre-electroco-v2`)
- **Pattern:** Strangler Fig (light) + Anti-Corruption Layer (`NFR-4`)

## Summary of Change

ElectroCo v2 introduces renamed JSON fields (`meterAccount`, `invoiceId`, `amountPiasters`, `currencyCode`, `clientTxRef`, `requestId`, `providerTxId`, `txState`), integer piaster amounts (`100` piasters = `1.00 EGP`), and HMAC-SHA256 request signing (`X-ElectroCo-Timestamp` + `X-ElectroCo-Signature` via `node:crypto`).

- **v1 preserved alongside v2:** `ElectroCoAdapter` (`v1`) and `ElectroCoController` (`/v1/...`) remain intact.
- **Config switch (Strangler Fig):** `BILLER_ELECTROCO_API_VERSION` (`v1` | `v2`, default `v1` when omitted) selects the adapter in `createBillerAdapters`. `BILLER_ELECTROCO_SIGNING_KEY` is required when `v2` is selected and never logged.
- **Other modules unchanged:** Zero files outside `biller-integration`, `mock-billers/electroco`, `.env.example`, tests, and `docs/` were modified.

## Changed Files

### Implementation & Config
- `app/src/modules/biller-integration/infrastructure/electroco/electroco-signing.ts` (new)
- `app/src/modules/biller-integration/infrastructure/electroco/electroco-v2.dto.ts` (new)
- `app/src/modules/biller-integration/infrastructure/electroco/electroco-v2.adapter.ts` (new)
- `app/src/modules/biller-integration/application/biller-integration-config.ts`
- `app/src/modules/biller-integration/application/create-biller-adapters.ts`
- `app/src/mock-billers/electroco/electroco-v2.dto.ts` (new)
- `app/src/mock-billers/electroco/electroco-v2.controller.ts` (new)
- `app/src/mock-billers/electroco/electroco-mock.module.ts`
- `.env.example`

### Tests
- `app/tests/biller-integration/electroco-v2-adapter.spec.ts` (new)
- `app/tests/mock-billers/electroco-v2.spec.ts` (new)

### Documentation
- `docs/change-request-electroco-v2.md` (new)
- `docs/patterns/distributed-patterns.md`
- `docs/dag-status.md`
- `docs/prompt-log/mohamed-motaz-maher.md`
