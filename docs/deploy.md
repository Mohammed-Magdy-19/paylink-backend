# PayLink Deployment & Rollback Runbook (D6)

For environment choices and deployment-strategy trade-offs beyond this D6 runbook, see the [AR7 deployment comparison](deployment-comparison.md), which records an open limitation in how CI currently tags the rollback image.

## How `deploy` Runs on `main`
On every push to `main`, after `lint`, `test`, `images`, and `diagrams` pass, the `deploy` job in [.github/workflows/ci.yml](../.github/workflows/ci.yml):
1. Builds `paylink-app:<commit-sha>` (and tags the previous working image as `rollback`).
2. Starts dependencies (`db`, `mock-electroco`, `mock-aquaco`, `mock-topupnet`) via `docker compose up -d --wait`.
3. Runs `scripts/deploy.sh` (`scripts/deploy.cjs`), which:
   - Recreates `app` with `APP_IMAGE_TAG=<new-tag>` (`docker compose up -d --no-deps app`).
   - Polls `http://localhost:3000/health` and `http://localhost:3000/health/ready` until both return `200` (default timeout: `30000 ms`).
   - If the health gate fails or times out, automatically rolls back `app` to `PREV_TAG`, verifies `/health` and `/health/ready` recover, and exits non-zero.

## Local Deploy & Manual Rollback
```bash
# 1. Tag current working image as rollback
docker tag paylink-app:latest paylink-app:rollback

# 2. Build and deploy new tag with health gate
docker build -t paylink-app:v2 ./app
NEW_TAG=v2 PREV_TAG=rollback bash scripts/deploy.sh

# 3. Manual rollback if needed
APP_IMAGE_TAG=rollback docker compose up -d --no-deps app
```

## Expand-and-Contract Migration Rule
To keep rolling back to `N-1` safe, database migrations must remain backward-compatible for at least one release (add nullable columns/tables first; never drop columns still read by `N-1` in the same deploy).
