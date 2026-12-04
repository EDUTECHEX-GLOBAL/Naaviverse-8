# NaaviVerse Marketplace – Phase 6.4.6: Integration Test Results

**Date:** 2026-12-01  
**Command:** `docker run -d --name naavi-p646-mongo-rs0 -p 127.0.0.1:27019:27017 mongo:8.0 --replSet rs0 ...; $env:P646_TEST_MONGO_URI="mongodb://127.0.0.1:27019/naavi_p646_int?directConnection=true"; node tests/p646EventBufferAndHistory.test.js`  
**Environment:** Real Isolated Docker MongoDB `8.0` Replica Set (`rs0`) — production Atlas never touched; container removed cleanly after completion.

---

## Results: **8 passed, 0 failed** (Real MongoDB 8.0)

1. **Existing analytics writer/reader backward compatibility (no `idempotencyKey`):** **PASS** (Real MongoDB `8.0`) — `views: 1`.
2. **Buffered analytics write with `idempotencyKey` & duplicate rejection:** **PASS** (Real MongoDB `8.0`) — `APPLIED`, second identical call returned `200 duplicate: true` (`DUPLICATE_EVENT_ID`), `clicks === 1`.
3. **Same `idempotencyKey` with different payload:** **PASS** (Real MongoDB `8.0`) — Returned HTTP `409 IDEMPOTENCY_CONFLICT`.
4. **Concurrent workers claiming same buffered event:** **PASS** (Real MongoDB `8.0`) — `Promise.all` granted claim to `1` worker; `views === 2`.
5. **Worker lease expiry & stale-worker fencing rejection:** **PASS** (Real MongoDB `8.0`) — Reclaimed with `fencingToken + 1`, stale worker rejected with `STALE_WORKER_FENCING_REJECTED`, `views === 3`.
6. **Transaction abort after analytics mutation & recovery:** **PASS** (Real MongoDB `8.0`) — Aborted at `AFTER_ANALYTICS_MUTATION`, rolled back (`views` stayed `3`, `applied_events` empty), recovered on retry (`views === 8`).
7. **Historical uncertain records excluded from live ranking & admin-only endpoint:** **PASS** (Real MongoDB `8.0`) — Live ranking `purchase_count === 0` (`88` historical excluded), `/admin/analytics/historical` enforced `401`/`403`/`200`.
8. **Partner performance & payment/subscription compatibility:** **PASS** (Real MongoDB `8.0`) — `partnerPerf.summary.enrollments === 0`, `recommendationImpressions === 8`.
