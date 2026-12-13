# ADR-005: Mock biller runtime layout

| | |
|---|---|
| **Status** | Proposed (becomes Accepted when the task author confirms and the team reviews it in the C1 pull request) |
| **Date** | 2026-12-13 |
| **Task** | C1 (Mock billers and health endpoints) |
| **Related NFRs and stories** | NFR-2 (performance), NFR-3 (availability), NFR-4 (modifiability), US-15 |
| **Related files** | `docs/phase-2-plan.md` sections 5.3, 6.2 and 6.4, `docs/design/billers/`, `docker-compose.yml` |

## Context

C1 adds three mock billers (ElectroCo, AquaCo, TopUpNet) that the Biller Integration adapters (C2b), the load test (D7) and the Compose stack (D2) will call. The plan requires a Dockerfile per runnable component and one compose file that starts the app, the database and the mock billers (`.agents/rules/phase-2-scope.md`, "Docker and pipeline"). `docs/phase-2-plan.md` section 5.3 lists three mock biller services in the deployment diagram. No source says where the mock code lives or how many images it needs, and adding compose services is a structural change that requires an ADR (`AGENTS.md`, rule S6).

Requirements that shape the choice:

- NFR-3 and US-15: a test must be able to take ElectroCo down while AquaCo and TopUpNet keep answering.
- The circuit breaker (C2b) probes a biller's health endpoint in the half-open state, so each biller needs its own `/health`.
- No new libraries without approval (`.agents/rules/libraries.md`); the stack already contains `fast-xml-parser` for AquaCo XML.
- CI (`.github/workflows/ci.yml`) installs, lints, builds and tests only the `app/` package.

## Options

| | A: same package, one image, three services | B: separate top-level package | C: one service hosting all three billers |
|---|---|---|---|
| Layout | Code in `app/src/mock-billers/` with its own entry point; one image; three compose services started from it, each with its own port and an environment variable that selects the biller | New `mock-billers/` folder with its own `package.json`, lockfile and Dockerfile | One mock service on one port with a path prefix per biller |
| Pros | No new dependency and one lockfile. CI lint, build and tests cover it without a workflow change. Stopping one container removes exactly one biller. Each service has its own `/health` | The production image does not contain mock code. Isolation is enforced by the package boundary | One container to run |
| Cons | Mock code ships inside the application image. Isolation relies on a folder rule and an import check, not on a package boundary | A second lockfile and a second install of the pinned ranges. CI and compose need extra jobs (the CI workflow belongs to task D1). More files to keep in sync | Taking one biller down needs a switch, not a stopped container, so it models an outage less faithfully. The health endpoint of one biller cannot be separated from the others. Does not match the three services in plan section 5.3 |
| Delivery risk (4 people, 3 weeks) | Low | Medium | Low |

## Decision

Option A.

- Mock billers live in `app/src/mock-billers/` and are built into the existing application image. A second entry point starts one mock biller, chosen by an environment variable.
- `docker-compose.yml` gets three services, `mock-electroco`, `mock-aquaco` and `mock-topupnet`, each with a health check on its own `GET /health`.
- Each mock exposes `GET /health`. It returns 200 when the biller is in normal mode and 503 when the biller is switched to `DOWN`, so a half-open probe fails during an outage. The health endpoint is never delayed.
- Failure switches (delay, error, duplicate callback) are per-process runtime state, changed through a control endpoint under `/_control`. They are not business configuration and never touch the database.
- The mock billers are an external system from the point of view of the application. Nothing under `app/src/modules/` or `app/src/shared/` imports a type from `app/src/mock-billers/`, and the mock code imports nothing from the modules. Biller Integration reaches the mocks only over HTTP. The D1 lint rule will enforce this; until it exists, a test in C1 scans the imports.
- Host ports are an assumption: 4001 (ElectroCo), 4002 (AquaCo) and 4003 (TopUpNet), set through `.env` values so they can be changed.

## Consequences

- C1 needs no new package and no CI workflow change.
- The application image contains mock code. This is acceptable for the course project. A production deployment would exclude it (assumption, to be noted in AR7).
- The coverage figure reported by CI includes the mock code. C1 tests keep it above the 70% target, and the report says which part is domain logic.
- A new mock biller is a new folder entry plus a compose service. It does not touch any module, which supports NFR-4.
- The control endpoint is reachable by anything that can reach the container port. This is acceptable inside the compose network. Ports published to the host are for local testing only.

## Patterns considered (plan section 6)

| Pattern | Class | Relation to this decision |
|---|---|---|
| Health Endpoint Monitoring | Core | Applied. Every mock has `/health`, used by compose health checks and by the circuit breaker's half-open probe |
| Circuit Breaker | Core (C2b) | Consumer of the mock health endpoint. The mock supports the failure-mode tests but does not implement the breaker |
| Bulkhead | Core (C2b) | Separate services let the "slow AquaCo does not starve ElectroCo" test use a real slow service |
| Anti-Corruption Layer | Core (C2a, C2b) | The mocks stay outside the layer: no shared types, HTTP only |
| Idempotent Consumer | Core (C5) | TopUpNet's duplicate-callback switch produces the input that the consumer must ignore |
| Sidecar and Ambassador | Considered | Not built. The failure switches already inject faults, so no fault-injection proxy is needed (plan section 6.4) |

## Assumptions

- The port numbers above are a guess and can change without a new ADR.
- Default response delays come from each biller contract (`docs/design/billers/`) unless a later decision overrides them.
