# PayLink

Bill-payment and wallet backend (Phase 1: requirements, design, and DevOps foundation).

## Run locally

1. Clone the repository and enter the project directory:
   ```bash
   git clone <repo-url>
   cd paylink
   ```
2. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
3. Start the application and PostgreSQL 18 database:
   ```bash
   docker compose up --build
   ```
4. Verify the health endpoint returns `{"status":"ok"}`:
   ```bash
   curl http://localhost:3000/health
   ```

## Mock billers (ElectroCo, AquaCo, TopUpNet)

`docker compose up --build` also starts three mock billers from the same image
(see `docs/adr/005-mock-biller-runtime.md`). Each one has `GET /health` and a
control endpoint to switch failures on and off while it runs.

| Biller | Port | Business routes |
|---|---|---|
| ElectroCo (JSON) | 4001 | `GET /v1/bills/{meter}`, `POST /v1/payments`, `GET /v1/payments/{ref}` |
| AquaCo (SOAP XML) | 4002 | `POST /soap/water` |
| TopUpNet (async, callback) | 4003 | `POST /v1/topups`, `GET /v1/topups/{ref}` |

Check a mock is up (503 means it is switched to `DOWN`):

```bash
curl -i http://localhost:4001/health
```

Failure switches (`GET`, `PUT`, `DELETE /_control/switches`; `DELETE` resets):

```bash
# Slow AquaCo: every business response waits 3 seconds
curl -X PUT -H 'content-type: application/json' -d '{"delayMs":3000}' http://localhost:4002/_control/switches

# Outage: business routes and /health answer 503
curl -X PUT -H 'content-type: application/json' -d '{"mode":"DOWN"}' http://localhost:4001/_control/switches

# Refusal: payments are refused (optionally with your own code)
curl -X PUT -H 'content-type: application/json' -d '{"mode":"ERROR","errorCode":"EL_AMOUNT_MISMATCH"}' http://localhost:4001/_control/switches

# TopUpNet sends every callback twice with the same callbackId
curl -X PUT -H 'content-type: application/json' -d '{"duplicateCallback":true}' http://localhost:4003/_control/switches

# Back to normal
curl -X DELETE http://localhost:4001/_control/switches
```

TopUpNet can also replay a callback on demand with `POST /_control/callbacks`.
The same switches can be set at start-up with the `MOCK_*` variables in `.env.example`.
These endpoints are unauthenticated test controls for the compose network only.
