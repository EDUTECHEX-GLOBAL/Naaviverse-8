# NaaviVerse Marketplace – Phase 6.4.3: Idempotency & Retention Review

**Date:** 2026-12-01  
**Mode:** Design Review Only (zero production code or index changes)

---

## 1. Corrected Payload Hash

Previous design hashed only `{ serviceId, action, value }`. The corrected `payloadHash` includes **every field affecting event meaning**:

```js
payloadHash = sha256(canonicalJson({
  serviceId: String(serviceId).trim(),
  action: normalizeAction(action),
  value: Number(value ?? 1),
  rating: rating === null || rating === undefined ? null : Math.min(5, Math.max(1, Number(rating))),
  partnerEmail: String(partnerEmail || "").trim().toLowerCase(),
  actorId: String(actorId || "").trim().toLowerCase(),
  tenantId: String(tenantId || "naavi-mock").trim().toLowerCase(),
}))
```

- **Normalization:** Trim strings, lowercase `partnerEmail`/`actorId`/`tenantId`, normalize `action` via `normalizeAction()`, coerce `value` to number, and clamp/normalize `rating`.
- **Actor / Tenant Scope:** Include `actorId` and `tenantId` in both `payloadHash` and idempotency-key scope (`${tenantId}:${actorId}:${idempotencyKey}` for user-scoped calls, or `${tenantId}:payment:${idempotencyKey}` for webhook/payment calls).
- **Same Key / Same Payload:** Return `200 DUPLICATE_EVENT_ID` without re-applying.
- **Same Key / Different Payload:** Return `409 IDEMPOTENCY_CONFLICT` without mutating analytics.
- **Two Legitimate Same-Actor Events:** Must supply distinct `idempotencyKey`s (or receive distinct server UUIDv4s for non-retryable calls).

---

## 2. Retention & TTL Policy

- **No Automatic 90-Day TTL:** Do **not** configure a 90-day MongoDB TTL index on `event_buffer` or `applied_events`.
- **Lifecycle-Based Recommendation:** Payment disputes, Razorpay webhook retries, delayed settlements, and refund audits can span beyond 90 days (e.g., 180–365 days). Leave TTL **unconfigured** until production payment/refund retention requirements are formally approved.
