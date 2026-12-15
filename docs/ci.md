# PayLink CI & Local Quality Checks

## Node.js Version
- **Required version:** Node.js **26** (pinned in [.nvmrc](../.nvmrc) and `engines.node` in [app/package.json](../app/package.json)).
- **Where it is set:**
  - Local developers: `.nvmrc` (`26`)
  - GitHub Actions: `actions/setup-node@v4` with `node-version-file: .nvmrc`
  - Docker: `node:26-alpine` in [app/Dockerfile](../app/Dockerfile)

---

## CI Jobs & Required Checks

Workflow: [.github/workflows/ci.yml](../.github/workflows/ci.yml) (runs on every `push` and `pull_request` with `permissions: contents: read` and no path filters).

| Job / Required Check Name | Purpose |
|---|---|
| `lint` | Runs `npm run lint` (ESLint 9), `npm run lint:boundaries` (`dependency-cruiser` module-boundary & biller-DTO rules), conditional `npx prisma generate`, and non-gating `npm audit --omit=dev` summary. |
| `test` | Runs `npm run build` and `npm test -- --coverage` (70% domain line coverage gate), uploads `test-and-coverage-results` artifact, and writes summary. |
| `images` | Validates `docker compose config -q` and builds every Dockerfile (`app/Dockerfile`) with Docker Buildx + GHA cache (`push: false`). |
| `diagrams` | Renders every `docs/design/diagrams/*.mmd` with `@mermaid-js/mermaid-cli` (`mmdc`) using `.puppeteer.json` (`--no-sandbox`) and runner `google-chrome`. |

**Branch protection required status checks:** `lint`, `test`, `images`, `diagrams`.

---

## Coverage Gate Definition

Defined in [app/package.json](../app/package.json):
- **Included:** `src/**/domain/**/*.ts` and `src/shared/money/**/*.ts`
- **Excluded:** `*.module.ts`, `*.dto.ts`, `*.repository.ts`, `main.ts`, `index.ts`, `**/generated/**`
- **Threshold:** `70%` lines (`coverageThreshold.global.lines = 70`). Passes when no domain files exist yet; fails once domain code exists with `< 70%` line coverage.

---

## Run Every Check Locally

```bash
# 1. Install dependencies (from app/)
cd app
npm ci

# 2. ESLint + boundary rules
npm run lint
npm run lint:boundaries

# 3. Build + Jest with 70% domain coverage gate
npm run build
npm test -- --coverage

# 4. Dependency audit (informational)
npm audit --omit=dev

# 5. Docker Compose & image build (from repo root)
cd ..
docker compose config -q
docker build -t paylink-app:local ./app

# 6. Render Mermaid diagrams (from repo root)
./app/node_modules/.bin/mmdc -i docs/design/diagrams/state-payment.mmd -o /tmp/state-payment.svg -p .puppeteer.json
```
