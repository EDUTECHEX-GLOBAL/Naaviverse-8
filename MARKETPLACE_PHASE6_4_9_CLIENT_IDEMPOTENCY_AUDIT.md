# NaaviVerse Marketplace — Phase 6.4.9: Client Idempotency Audit

## 1. Unkeyed Request Behavior (`MarketPlaceController.updateMarketplaceAnalytics`)

- When a caller sends `POST /api/marketplace/analytics` **with** `idempotencyKey` (body) or `x-idempotency-key` (header):
  - `MarketplaceEventBufferService` uses that exact key as `eventId` in `event_buffer` and `applied_events`.
  - Retrying the same request returns `200` with `duplicate: true`, `code: "DUPLICATE_EVENT_ID"`, `retrySafe: true`, `idempotencyKeySource: "client_supplied"`.
  - Reusing the same key with a different payload returns `409 IDEMPOTENCY_CONFLICT` without mutating the original event.
- When an older/legacy caller sends `POST /api/marketplace/analytics` **without** an idempotency key:
  - The server generates a unique UUID (`crypto.randomUUID()`) so distinct legitimate views/clicks remain countable (never collapsed by `(serviceId, action)` alone).
  - The response explicitly reports `retrySafe: false`, `idempotencyKeySource: "server_generated"`, and `warning: "No client idempotencyKey provided; retries of this request are not deduplicated."`
  - **Old/unkeyed requests are NOT retry-safe** — retrying an unkeyed request creates a new `eventId` and increments counters again.

---

## 2. Frontend Caller Updates

- [marketplaceApi.js](file:///c:/Users/Dell/Naaviverse-8/naaviverse-frontend/src/services/marketplaceApi.js#L74-L98) (`submitFeedback`):
  - Generates `ui:<uuid>` **once** per logical call (unless `payload.idempotencyKey` is already provided).
  - Sends it in both `body.idempotencyKey` and `headers["x-idempotency-key"]`.
  - On transient network/`>=500` error, retries once reusing the **exact same** `idempotencyKey`.
- [UserMarketplace.jsx](file:///c:/Users/Dell/Naaviverse-8/naaviverse-frontend/src/pages/UserMarketplace.jsx#L1667-L1697) (`trackMarketplaceAnalytics`):
  - Generates `ui:<uuid>` **once** per logical action (or reuses `existingKey`).
  - Sends it in both `body.idempotencyKey` and `headers["x-idempotency-key"]`.
  - On transient network/`>=500` error, retries once reusing the **exact same** `idempotencyKey`.
- `navi-agent/frontend/src`: Verified via repository search that no components call `/api/marketplace/analytics` (it only calls `GET /api/marketplace/recommendations/...`).

---

## 3. Legacy Helper Audit (`trackMarketplaceEvent`)

- Repository-wide search across `careers-backend-node-v.1` (excluding `node_modules/` and `tests/`) confirmed **zero active callers** of `MarketplaceRankingService.trackMarketplaceEvent` and **zero direct writes** to `marketplace_analytics` outside `MarketplaceEventBufferService.js` (`withTransaction`) and `MarketplaceRankingService.js`.
- **Compatibility Decision:** Keep `trackMarketplaceEvent` exported in [MarketplaceRankingService.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceRankingService.js#L239-L245) marked `@deprecated` so external/unit test imports do not break, while all application paths exclusively use `MarketplaceEventBufferService`.
