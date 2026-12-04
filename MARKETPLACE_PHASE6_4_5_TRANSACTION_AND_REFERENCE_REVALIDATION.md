# NaaviVerse Marketplace – Phase 6.4.5: Transaction & Reference Revalidation

**Date:** 2026-12-01  
**Environment:** Real Isolated MongoDB `8.0.38` Replica Set (`rs0`, `naavi-p645-mongo-rs0`)

---

## 1. Real MongoDB Transaction Tests (`12 passed, 0 failed`)

All `12` real `session.withTransaction()` scenarios in `scratch/p644_real_tx_tests.js` **PASSED**:
1. Successful commit (`analytics` + `applied_events` + `event_buffer`): **PASS**
2. Abort after each individual write (`applied_events`, `analytics`, `event_buffer`): **PASS**
3. Duplicate event (same `idempotencyKey` & `payloadHash`): **PASS**
4. Same `idempotencyKey` with different `payloadHash` (`409 IDEMPOTENCY_CONFLICT`): **PASS**
5. Concurrent worker claims (`Promise.all` `findOneAndUpdate`): **PASS**
6. Worker lease expiration & stale-worker `fencingToken` rejection: **PASS**
7. Process interruption before commit: **PASS**
8. Process interruption after commit before ack: **PASS**
9. Recovery & replay without double-counting: **PASS**
10. Rollback using snapshots & `migration_ledger`: **PASS**
11. Post-rollback unrelated live record preservation: **PASS**
12. `E11000` unique-index collision inside transaction: **PASS**

## 2. Reference Migration & Rollback Rehearsal (`naavi_p645_restore`)

- **118 Colliding Analytics Preserved:** **PASS** (`preserved118: 118` in `marketplace_analytics_history`)
- **46 Non-Colliding Analytics Migrated:** **PASS** (`migrated46: 46`, `0` `E11000` collisions)
- **2 Payments & 1 Subscription Migrated:** **PASS** (`migratedPayments: 2`, `migratedSubs: 1`)
- **Full Rollback Verified:** **PASS** (`analyticsPostRollback: 495` matching `analyticsBefore: 495`)
