# NaaviVerse Marketplace — Phase 6.4.8: Dead-Letter Inspection & Replay

## 1. Endpoints & Access Control

Both endpoints are mounted on `MarketplaceRouter.js` and protected by `verifyAdmin`:

- `GET /api/marketplace/admin/analytics/dead-letter` -> `MarketPlaceController.getDeadLetterAnalyticsEvents`
  - Lists `PERMANENTLY_FAILED` events from `event_buffer` (`limit`, `skip` pagination).
  - Exposes only safe operational metadata: `eventId`, `serviceId`, `action`, `value`, `attempts`, `lastError`, `tenantId`, `payloadHash`, `replayHistory`, `createdAt`, `updatedAt` (no secrets, payment credentials, or `actorId`/`partnerEmail` PII).
- `POST /api/marketplace/admin/analytics/dead-letter/:eventId/replay` -> `MarketPlaceController.replayDeadLetterAnalyticsEvent`
  - Requires non-empty `reason` in request body (`400` if missing).
  - Checks `applied_events` first: if `eventId` already exists in `applied_events`, returns `409` `{ status: false, alreadyApplied: true, code: "ALREADY_APPLIED" }` without modifying analytics.
  - Verifies the event exists (`404` if missing) and is in `PERMANENTLY_FAILED` (`409` otherwise).
  - Preserves original `eventId`, `payloadHash`, and payload fields untouched; resets `status: "PENDING"`, `attempts: 0`, `nextRetryAt: 0`, `leaseExpiresAt: 0`, `workerId: null`, and appends `{ replayedBy, replayedByEmail, replayedAt, reason }` to `replayHistory`.

---

## 2. Retention Policy

- No TTL index was added to `event_buffer` or `applied_events`, preserving full idempotency and audit retention.
