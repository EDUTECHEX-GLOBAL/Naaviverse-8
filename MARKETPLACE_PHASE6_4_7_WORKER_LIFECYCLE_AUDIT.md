# NaaviVerse Marketplace — Phase 6.4.7: Worker Execution Lifecycle Audit

## 1. Executive Summary

`MarketplaceEventBufferService.js` implements the complete **atomic claim, fencing, transaction, and retry state machine** (`enqueueAnalyticsEvent`, `claimEvent`, `processClaimedEvent`). However, **no background worker runner or scheduler exists** in `careers-backend-node-v.1` to poll and drain `PENDING`, `FAILED`, or lease-expired `PROCESSING` events from `event_buffer`.

---

## 2. Inspection Findings

### 2.1 Implemented Worker Primitives (`services/MarketplaceEventBufferService.js`)
- **Claiming (`claimEvent`, L88–121):**
  - Atomically claims 1 eligible event via `MarketplaceEventBuffer.findOneAndUpdate(..., { sort: { createdAt: 1 } })`:
    - `status: "PENDING"`
    - `status: "FAILED"` with `attempts < maxAttempts` (default `3`) and `nextRetryAt <= nowMs`
    - `status: "PROCESSING"` with `leaseExpiresAt < nowMs` and `attempts < maxAttempts`
  - Sets `status: "PROCESSING"`, `workerId`, `leaseExpiresAt: nowMs + leaseMs` (default `5000` ms), and increments `fencingToken` and `attempts`.
  - If `eventId` is passed and no eligible document matches while `attempts >= maxAttempts`, transitions the record to `status: "PERMANENTLY_FAILED"` (L113–119).
- **Fencing & Transaction (`processClaimedEvent`, L123–226):**
  - Opens a Mongoose session (`mongoose.startSession()`) and runs `session.withTransaction(...)`.
  - Re-checks `liveEv.status === "PROCESSING"`, `liveEv.workerId === claimed.workerId`, `liveEv.fencingToken === claimed.fencingToken`, and `nowMs <= liveEv.leaseExpiresAt` inside the transaction; throws `STALE_WORKER_FENCING_REJECTED` if violated (L133–144).
  - Inserts into `applied_events` (`MarketplaceAppliedEvent.create(..., { session })`), mutates `marketplace_analytics` (`analytics.save({ session })`), and updates `event_buffer` to `status: "APPLIED"` with `appliedAt`.
  - On non-fencing errors, updates `event_buffer` outside the aborted transaction with `status: attempts >= maxAttempts ? "PERMANENTLY_FAILED" : "FAILED"`, `lastError`, and linear backoff `nextRetryAt: nowMs + 100 * claimed.attempts` (L209–221).

### 2.2 Missing Background Worker Runner / Scheduler
- Repository-wide search in `careers-backend-node-v.1` (excluding `node_modules/` and `tests/`) for `setInterval`, `node-cron`, `cron`, and `MarketplaceEventBufferService` confirmed:
  - The only `setInterval` in production code is in `middlewares/rateLimiter.js` (L9) for in-memory rate-limiter bucket cleanup.
  - `MarketplaceEventBufferService` is only required in `controllers/MarketPlaceController.js` (L625), where `updateMarketplaceAnalytics` processes events **inline** (`claimEvent` + `processClaimedEvent` on the HTTP request thread) unless `asyncBuffer === true` is sent.
  - **Consequences:**
    1. Any request sent with `asyncBuffer: true` (HTTP `202`) remains `PENDING` in `event_buffer` indefinitely until an external caller/worker invokes `claimEvent` + `processClaimedEvent`.
    2. Any inline request whose transaction fails (`FAILED`) or whose Node process crashes mid-flight (`PROCESSING` with expired `leaseExpiresAt`) is **never automatically retried or recovered** because no background poller calls `claimEvent()` without an `eventId`.
    3. `app.js` `gracefulShutdown` (L278–293) closes HTTP server, Redis (`sharedCacheService.disconnect()`), and MongoDB (`mongoose.connection.close(false)`), but has no worker loop handle to stop/drain before closing MongoDB.

---

## 3. Lifecycle Readiness Matrix

| Capability | Status | Evidence |
|---|---|---|
| Atomic `findOneAndUpdate` claim | Implemented & Verified | `MarketplaceEventBufferService.js` L104–111; `p646EventBufferAndHistory.test.js` #4 |
| Lease expiry & `fencingToken` rejection | Implemented & Verified | `MarketplaceEventBufferService.js` L99, L134–144; `p646EventBufferAndHistory.test.js` #5 |
| Transactional retry & `PERMANENTLY_FAILED` | Implemented & Verified | `MarketplaceEventBufferService.js` L113–119, L209–221; `p646EventBufferAndHistory.test.js` #6 |
| Background polling loop / scheduler | **Missing** | No worker loop in `app.js` or `services/` |
| Dead-letter (`PERMANENTLY_FAILED`) inspection/replay | **Missing** | No admin endpoint or CLI script for `PERMANENTLY_FAILED` events |
| Worker graceful shutdown hook | **Missing** | `app.js` L278–293 has no worker drain hook |
