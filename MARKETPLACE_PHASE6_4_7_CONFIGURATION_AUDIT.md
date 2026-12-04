# NaaviVerse Marketplace — Phase 6.4.7: Configuration & Deployment Audit

## 1. Environment Variables (`careers-backend-node-v.1/.env`)

Audited key names present in `careers-backend-node-v.1/.env` (values not logged):
- Present: `PORT`, `DATABASE_URI`, `DATABASE_NAME`, `JWT_SECRET_KEY`, `JWT_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_SECRET_KEY`, `RAZORPAY_CANCEL_URL`, `AWS_REGION`, `AGENT_API_URL`, `PERPLEXITY_API_KEY`, `EMAIL_SERVICE_USER`, `EMAIL_SERVICE_PASS`, `REACT_APP_GOOGLE_CLIENT_ID`.
- **Absent / Unconfigured:**
  - `NAAVI_EVENT_BUFFER_MODE`: Not set. Defaults `MarketPlaceController.updateMarketplaceAnalytics` to direct `trackMarketplaceEvent` when clients omit `idempotencyKey`.
  - `REDIS_URL`: Not set. `app.js` `/health` (`L221–236`) reports `single_instance_memory_fallback` (`multiInstanceReady: false`).
  - `INTERNAL_SERVICE_SECRET`: Not set in `.env`.

---

## 2. Deployment & Runtime Configuration Findings

| Area | Current State | Assessment & Risk |
|---|---|---|
| **MongoDB Transactions** | `MarketplaceEventBufferService.processClaimedEvent` uses `mongoose.startSession()` + `session.withTransaction(...)` | **Supported on Atlas replica set & isolated `rs0`**, verified in `p646` (8/8) and `p647` (9/9). Fails on standalone `mongod` without `--replSet`. |
| **CORS Allowed Headers** | `app.js` L120: `allowedHeaders: ["Content-Type", "Authorization"]` | **Gap**: `x-idempotency-key` is missing from `allowedHeaders`, which will fail browser CORS preflight if a frontend sends `x-idempotency-key` cross-origin. |
| **Mongoose Index Creation** | Schemas define `unique: true` / `index: true` (`eventId` on `event_buffer` and `applied_events`; `service_id`, `linkedCanonicalId` on `marketplace_analytics_history`); `app.js` uses default `autoIndex` | **Deployment Check Needed**: On large production collections, ensure indexes are pre-created in a controlled maintenance step rather than relying solely on startup `autoIndex`, and verify zero production collections/indexes were created prematurely (none created in this phase). |
| **Worker Configuration** | No worker process, poll interval, lease duration env var, or concurrency setting exists | **Gap**: `DEFAULT_LEASE_MS = 5000` and `DEFAULT_MAX_ATTEMPTS = 3` are hardcoded constants in `MarketplaceEventBufferService.js` (L9–10); no background runner exists. |
| **JWT & Admin Auth** | `verifyAdmin` uses `process.env.JWT_SECRET` + `AdminUser.findById(decoded.id)`; `GET /api/marketplace/admin/analytics/historical` is protected by `verifyAdmin` | **Verified**: `401` missing/invalid token, `403` non-admin role, `200` verified admin. |
| **Multi-Instance Behavior** | Rate limiter uses `SharedCacheService` (falls back to in-memory without `REDIS_URL`); `event_buffer` uses atomic MongoDB `findOneAndUpdate` + `fencingToken` | `event_buffer` claiming is multi-instance safe via MongoDB atomic updates + fencing tokens, **once** a background worker loop is added. |
| **Graceful Failure & Shutdown** | `app.js` L278–293 closes HTTP server, Redis, and MongoDB on `SIGTERM`/`SIGINT`; `processClaimedEvent` marks failed events `FAILED`/`PERMANENTLY_FAILED` | HTTP/Mongo/Redis shutdown is clean; worker drain hook must be added alongside the future background worker. |
