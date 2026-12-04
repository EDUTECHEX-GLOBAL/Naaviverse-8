# NaaviVerse Marketplace – Phase 6.4.6: Event-Buffer Design & Verification Report

**Date:** 2026-12-01  
**Implementation:** [MarketplaceEventBufferService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceEventBufferService.js)

---

## Key Safeguards Implemented & Verified

1. **Idempotency & Payload Hash (`computeEventPayloadHash`):**
   - Covers `serviceId`, normalized `action` (`normalizeAction`), `value`, clamped `rating`, normalized `partnerEmail`, `actorId`, and `tenantId`.
   - Same `eventId` + same `payloadHash` -> `200 DUPLICATE_EVENT_ID` (no double-apply).
   - Same `eventId` + different `payloadHash` -> `409 IDEMPOTENCY_CONFLICT`.
   - No 90-day TTL configured.
2. **Atomic Claim & Worker Fencing (`claimEvent`):**
   - Atomic `findOneAndUpdate` claims `PENDING`, backoff-ready `FAILED` (`attempts < 3`), or expired `PROCESSING` (`leaseExpiresAt < nowMs`), incrementing `fencingToken` and `attempts`.
3. **Transactional Application (`processClaimedEvent`):**
   - Uses `mongoose.startSession()` + `session.withTransaction()`:
     1. Re-verifies `status === "PROCESSING"`, `workerId`, `fencingToken`, and `nowMs <= leaseExpiresAt` (throws `STALE_WORKER_FENCING_REJECTED` if expired/reclaimed).
     2. Inserts into `applied_events`.
     3. Updates `marketplace_analytics` and recalculates `marketplace_score` / `naavi_score`.
     4. Transitions `event_buffer.status = "APPLIED"`.
   - Transaction aborts leave zero partial state; failures update `FAILED` / `PERMANENTLY_FAILED` with retry backoff outside the aborted transaction.
