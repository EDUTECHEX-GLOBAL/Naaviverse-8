# NaaviVerse Marketplace — Phase 6.4.10: Isolated MongoDB 8.0 Test Report

## Environment

- **Database:** Disposable Docker container `naavi-p6410-mongo-rs0` (`mongo:8.0`, single-node replica set `rs0` on `127.0.0.1:27019`, `rs.status().myState === 1`), removed via `docker rm -f naavi-p6410-mongo-rs0` after testing.

## Results (All 4 Suites Executed Against Real Isolated MongoDB 8.0 `rs0`)

| Suite | Result | Scope |
|---|---|---|
| `p646EventBufferAndHistory.test.js` | **8 passed, 0 failed** | Buffer idempotency, conflict `409`, concurrent claim race, lease expiry + fencing, rollback recovery, historical exclusion |
| `p648DurableIntegration.test.js` | **8 passed, 0 failed** (19 scenarios) | Writer integration, worker lifecycle, dead-letter inspect/replay, buffer-only `202` with worker disabled |
| `p649RetryAndCrashRecovery.test.js` | **11 passed, 0 failed** (14 scenarios) | Unkeyed `retrySafe: false`, keyed retries, real `process.exit(1)` crash recovery for Payment & Feedback, idempotent reconciliation |
| `p6410Closure.test.js` | **5 passed, 0 failed** | Worker auto-reconcile on start & periodic timer without overlap, restart recovery, multi-item verify <-> webhook in both orders, invalid signature / `payment.failed` |
