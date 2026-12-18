# PayLink D7 Load Test Results (NFR-2, NFR-7)

- **Branch:** `feat/D7-load-test`
- **Timestamp (UTC):** `2026-12-18T11:24:19.785Z`
- **Script:** `scripts/load-test.cjs` (`autocannon --duration 60 --rate 100 --connections 25 --scenario-duration 10`)
- **Automated Spec:** `app/tests/modules/payment-processing/api/d7-load-test.spec.ts` (`2/2` passed)

## Environment Note

Measured in self-contained in-process mode on Windows (NestJS HTTP server, `InMemoryPaymentProcessingRepository` with global `txQueue` mutex, `ElectroCoMockModule`, `AquaCoMockModule`, and `autocannon` sharing one Node.js process).

## Recorded Numbers (for AR6)

| Scenario | Duration (s) | Requests (2xx / Total) | Errors / Non-2xx | Avg Throughput (req/s) | p50 (ms) | p90 (ms) | p95 / p97.5 (ms) | p99 (ms) | Max (ms) |
|---|---|---|---|---|---|---|---|---|---|
| `baseline_60s_100rps` | 60.76 | 4732 / 4732 | 0 / 0 | 81.59 | 152 | 338 | 450 | 507 | 607 |
| `slow_sms_2000ms` | 10.16 | 675 / 675 | 0 / 0 | 75.00 | 183 | 406 | 607 | 681 | 778 |
| `slow_aquaco_3000ms_electroco_isolated` | 10.96 | 725 / 725 | 0 / 0 | 72.50 | 184 | 374 | 505 | 585 | 653 |

## Observations for AR6

1. **Zero errors under sustained 60 s load:** `4,732` `2xx` responses with `0` errors, `0` timeouts, and `0` non-2xx responses.
2. **Queue-Based Load Leveling (`slow_sms_2000ms`):** Even with a `2,000 ms` simulated SMS provider delay, `POST /payments` completed in `p50 = 183 ms` (`p95 = 607 ms`), remaining decoupled from the SMS provider latency.
3. **Bulkhead isolation (`slow_aquaco_3000ms_electroco_isolated`):** Even with `3,000 ms` AquaCo delay, ElectroCo payments completed with `0` failures (`p50 = 184 ms`, `p95 = 505 ms`).
4. **In-process bottleneck:** Single-process `InMemoryPaymentProcessingRepository` (`txQueue` mutex) + shared event loop capped throughput at `81.59 req/s` (`p95 = 450 ms`) vs the `100 req/s` / `< 300 ms` target. Re-run `node scripts/load-test.cjs --target http://localhost:3000` against the full Docker Compose stack (`db` + `rabbitmq` + separate mock containers) for multi-process PostgreSQL numbers.
