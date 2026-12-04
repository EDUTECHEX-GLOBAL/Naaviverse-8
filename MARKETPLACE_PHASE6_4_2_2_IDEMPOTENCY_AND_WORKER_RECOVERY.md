# NaaviVerse Marketplace – Phase 6.4.2.2: Idempotency & Worker Recovery

**Date:** 2026-12-01  
**Mode:** Design Specification Only (zero production code or DB changes)

---

## 1. Stable Idempotency Rules

- **Retryable Operations (`POST /api/marketplace/analytics`, `PaymentRouter`, `MarketplaceTransactionService`):** Require caller-supplied `idempotencyKey` (unique index on `event_buffer.eventId`).
- **Non-Retryable Fire-and-Forget Operations:** Generate server-side `crypto.randomUUID()` per request so two legitimate events from the same actor in the same millisecond remain distinct.
- **Payload Conflict Detection:** Store `payloadHash = sha256(serviceId + action + value)`. Re-submitting the same `idempotencyKey` with a different `payloadHash` returns **`409 IDEMPOTENCY_CONFLICT`**; identical `payloadHash` returns **`200 DUPLICATE_EVENT_ID`**.
- **Scope & Retention:** Keyed globally by `eventId` in `event_buffer` and `applied_events` (TTL/archival retention e.g. 90 days after `APPLIED`).

---

## 2. Worker Lease, Fencing & Recovery

1. **Atomic Claim:** `findOneAndUpdate` transitions `PENDING` (or expired `PROCESSING` / backoff-ready `FAILED` with `attempts < maxAttempts`) -> `PROCESSING`, setting `workerId`, `leaseExpiresAt = now + leaseMs`, and incrementing `fencingToken` and `attempts`.
2. **Fencing Ownership Check:** Inside the Approach A transaction, verify `liveEv.status === "PROCESSING" && liveEv.workerId === claimed.workerId && liveEv.fencingToken === claimed.fencingToken && now <= liveEv.leaseExpiresAt`. An expired/stale worker attempting to apply after another worker reclaimed the lease fails with `STALE_WORKER_FENCING_REJECTED` and aborts cleanly.
3. **Retry Limits & Permanent Failure:** `maxAttempts = 3` (or `5`) with exponential backoff (`nextRetryAt = now + base * 2^attempts`); once exhausted, transition to `PERMANENTLY_FAILED` for manual review.
