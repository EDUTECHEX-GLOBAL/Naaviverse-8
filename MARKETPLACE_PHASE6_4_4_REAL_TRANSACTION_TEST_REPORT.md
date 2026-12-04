# NaaviVerse Marketplace – Phase 6.4.4: Real MongoDB Transaction Test Report

**Date:** 2026-12-01  
**Target:** Isolated `naavi_p644_tx_test` on `naavi-p644-mongo-rs0` (`mongo:8.0.38`, `rs0`, `PRIMARY`)  
**Script:** `scratch/p644_real_tx_tests.js` (Real `MongoClient.startSession()` + `session.withTransaction()`, `mongodb@5.9.2`)

---

## Results: **12 PASSED, 0 FAILED** (All Real MongoDB 8.0 Transactions)

| # | Scenario | Status | Real MongoDB? | Observed Result |
|---:|---|---|---|---|
| 1 | Successful transaction commit | **PASS** | **Real MongoDB 8.0** | Atomically committed `marketplace_analytics` (`views: 1`), `applied_events`, and `event_buffer` (`APPLIED`). |
| 2 | Transaction abort after each write | **PASS** | **Real MongoDB 8.0** | Aborting after `applied_events` insert, `analytics` update, and `event_buffer` update rolled back all 3 writes with `0` partial state. |
| 3 | Duplicate event (same key & payload) | **PASS** | **Real MongoDB 8.0** | `E11000` on `eventId_1` with matching `payloadHash` returned `200 DUPLICATE_EVENT_ID`. |
| 4 | Same key with different payload | **PASS** | **Real MongoDB 8.0** | Matching `eventId` with differing `payloadHash` returned `409 IDEMPOTENCY_CONFLICT`. |
| 5 | Two concurrent workers claiming same event | **PASS** | **Real MongoDB 8.0** | Atomic `findOneAndUpdate` granted claim to `1` worker; `views` incremented to `1`. |
| 6 | Worker lease expiration & fencing rejection | **PASS** | **Real MongoDB 8.0** | Expired lease reclaimed with `fencingToken + 1`; stale worker rejected inside real tx (`STALE_WORKER_FENCING_REJECTED`). |
| 7 | Process interruption before commit | **PASS** | **Real MongoDB 8.0** | Aborted before commit; `analytics` remained `null`. |
| 8 | Process interruption after commit before ack | **PASS** | **Real MongoDB 8.0** | Committed event could not be reclaimed (`retryClaim === null`); `views === 1`. |
| 9 | Recovery & replay without double-counting | **PASS** | **Real MongoDB 8.0** | Reclaimed after lease expiry and committed `value: 2` once. |
| 10 | Rollback using snapshots & ledger | **PASS** | **Real MongoDB 8.0** | Restored exact `beforeDoc` (`views: 10`) from `migration_ledger`. |
| 11 | Post-rollback unrelated live record check | **PASS** | **Real MongoDB 8.0** | Unrelated live record preserved (`views: 77`). |
| 12 | Unique-index collision (`E11000`) inside tx | **PASS** | **Real MongoDB 8.0** | `E11000` aborted tx and rolled back `applied_events` insert (`views` stayed `5`). |

*Note: Test DB `naavi_p644_tx_test` was dropped cleanly at script completion.*
