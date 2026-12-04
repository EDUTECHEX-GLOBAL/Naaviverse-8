# NaaviVerse Marketplace – Phase 6.4.2.2: Offline Test Report

**Date:** 2026-12-01  
**Test Script:** `scratch/p6422_offline_tests.js`  
**Environment Note:** All `18` tests executed against **synthetic in-memory fixtures** (simulating MongoDB replica-set transaction abort/commit, `fencingToken` ownership, lease expiration, and `migration_ledger`); no local `mongod` was available for real MongoDB transaction execution.

---

## Test Results (`18 passed, 0 failed`)

1. **[Simulated Tx] Crash after analytics update before completion:** **PASS** — Aborted all writes (`analytics`, `appliedLedger`, `buffer.status = "FAILED"`).
2. **[Simulated Tx] Crash before analytics update:** **PASS** — Rolled back and recovered cleanly on retry (`views: 1`).
3. **[Simulated Tx] Crash after applied-event ledger insert:** **PASS** — Rolled back `appliedLedger` + `analytics` together.
4. **[Simulated] Concurrent duplicate event submissions:** **PASS** — Rejected duplicate (`DUPLICATE_EVENT_ID`).
5. **[Simulated] Same idempotency key with different payload:** **PASS** — Returned `409 IDEMPOTENCY_CONFLICT`.
6. **[Simulated] Two legitimate same-actor events with different keys:** **PASS** — Both applied (`views: 2`).
7. **[Simulated] Worker lease expiration:** **PASS** — Blocked reclaim before `leaseExpiresAt`, allowed reclaim after expiry with incremented `fencingToken`.
8. **[Simulated] Old worker attempting apply after lease reclamation:** **PASS** — Rejected with `STALE_WORKER_FENCING_REJECTED`.
9. **[Simulated] Worker restart and abandoned `PROCESSING` recovery:** **PASS** — Reclaimed after lease expiry and applied once (`views: 1`).
10. **[Simulated] Retry after maximum attempts:** **PASS** — Transitioned to `PERMANENTLY_FAILED` after `3` attempts.
11. **[Simulated Tx] Transaction failure and rollback:** **PASS** — Preserved original `views: 5` with zero partial state.
12. **[Simulated] Duplicate replay after successful application:** **PASS** — Ignored cleanly (`views: 1`).
13. **[Simulated] Migration of one non-colliding analytics reference:** **PASS** — Moved `cand13 -> can13` preserving `views: 19, purchase_count: 2`.
14. **[Simulated] Preservation of colliding analytics record:** **PASS** — Preserved `cand14` (`views: 50`) in `historical` without summing into `can14` (`views: 10`).
15. **[Simulated] Payment and subscription reference rollback:** **PASS** — Restored `payments.productId` and `subs.productId` to `cand15`.
16. **[Simulated] Partial reference migration recovery:** **PASS** — Resumed after fault on first ref and completed `subs.productId -> can16`.
17. **[Simulated] Historical analytics excluded from live ranking:** **PASS** — `liveViews: 7` excluded `999` uncertain historical views.
18. **[Simulated] No data loss when canonical analytics does not exist:** **PASS** — `liveAvgRating: 4.0`, `historicalExcludedFromRanking` preserved `views: 42`.
