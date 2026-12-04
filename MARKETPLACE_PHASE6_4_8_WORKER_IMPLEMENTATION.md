# NaaviVerse Marketplace — Phase 6.4.8: Background Worker Implementation

## 1. Architecture & Components

- **Worker Service:** [MarketplaceEventWorker.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceEventWorker.js)
- **Standalone Process Entrypoint:** [eventBufferWorker.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/workers/eventBufferWorker.js)
- **API Process Integration:** [app.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/app.js)

---

## 2. Lifecycle, Concurrency & Recovery Guarantees

1. **Explicit Opt-In Startup:** `app.js` starts `marketplaceEventWorker.start()` after MongoDB connects **only** when `process.env.NAAVI_EVENT_WORKER_ENABLED === "true"`. By default (`unset` / `"false"`), no background worker starts in API processes. Operators can also run `node workers/eventBufferWorker.js` as an isolated process.
2. **Polling & Atomic Claiming:** `runOnce()` claims up to `concurrency - inFlight.size` eligible events using `MarketplaceEventBufferService.claimEvent`:
   - `PENDING` events
   - `FAILED` events with `attempts < maxAttempts` and `nextRetryAt <= nowMs`
   - Expired `PROCESSING` leases (`leaseExpiresAt < nowMs` and `attempts < maxAttempts`)
3. **Multi-Instance Coordination:** Multiple worker instances (or processes) coordinate safely via MongoDB's atomic `findOneAndUpdate` claim + monotonic `fencingToken` + `workerId` + `leaseExpiresAt` check inside `session.withTransaction(...)`, plus unique `eventId` enforcement in `applied_events`.
4. **Bounded Graceful Shutdown:**
   - `stop()` sets `stopping = true`, stops scheduling new polls, and awaits all in-flight promises in `this._inFlight` bounded by `NAAVI_EVENT_WORKER_SHUTDOWN_TIMEOUT_MS` (default `10000` ms).
   - Both `app.js` `gracefulShutdown` and `workers/eventBufferWorker.js` await `worker.stop()` **before** calling `mongoose.connection.close(false)`.
5. **Restart Safety:** Any events left `PENDING` or whose lease expires during a crash are automatically claimed and applied on worker restart without double-counting (`applied_events` unique index + transaction).
