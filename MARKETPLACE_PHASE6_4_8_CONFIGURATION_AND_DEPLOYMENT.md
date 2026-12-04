# NaaviVerse Marketplace — Phase 6.4.8: Configuration & Deployment Guide

## 1. CORS Configuration (`careers-backend-node-v.1/app.js`)

- Updated `corsOptions.allowedHeaders` (L120) to:
  `["Content-Type", "Authorization", "x-idempotency-key"]`
- Preserves all existing origins, credentials, methods, and headers.

---

## 2. Environment Variables & Staging Example

Documented in [careers-backend-node-v.1/.env.staging.example](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/.env.staging.example) (production `.env` untouched):

- `NAAVI_EVENT_BUFFER_MODE=true`
- `NAAVI_EVENT_WORKER_ENABLED=true` (set `false` if running `node workers/eventBufferWorker.js` separately)
- `NAAVI_EVENT_WORKER_POLL_MS=1000`
- `NAAVI_EVENT_WORKER_CONCURRENCY=4`
- `NAAVI_EVENT_WORKER_LEASE_MS=5000`
- `NAAVI_EVENT_WORKER_MAX_ATTEMPTS=3`
- `NAAVI_EVENT_WORKER_SHUTDOWN_TIMEOUT_MS=10000`

---

## 3. Runtime Mode Matrix

| `NAAVI_EVENT_BUFFER_MODE` | `NAAVI_EVENT_WORKER_ENABLED` | Behavior |
|---|---|---|
| `false` / unset | `false` / unset | Every writer still routes through `MarketplaceEventBufferService` (`event_buffer` + `applied_events` + `withTransaction`) and processes inline on the request path (no direct `trackMarketplaceEvent` bypass). |
| `true` | `false` / unset | **Buffer-only mode:** API returns `202` (`PENDING`) and **never** falls back to direct writes or inline processing. Events wait in `event_buffer` until a worker (e.g., `node workers/eventBufferWorker.js`) drains them. |
| `true` | `true` | API returns `202` (`PENDING`) and the background `MarketplaceEventWorker` polls, claims, processes, and retries events asynchronously. |
| `false` / unset | `true` | Writers enqueue `PENDING` and the background worker drains them asynchronously. |
