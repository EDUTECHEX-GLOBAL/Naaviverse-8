# NaaviVerse Marketplace – Phase 6.4.2: Durable Event Buffer Design

**Date:** 2026-11-27  
**Mode:** Design Only (no new production collections or code changes)

---

## 1. Buffer Schema (`marketplace_event_buffer`)

- `eventId`: Deterministic SHA-256 or UUID (`idempotencyKey` if supplied, else `sha256(serviceId + action + actor + timeBucket)`), unique index on `eventId`.
- `sequenceNo`: Monotonic sequence number preserving strict arrival order (`createdAt`).
- `serviceId`: Original `service_id` submitted by caller (resolved through `aliasMap` -> `canonicalId` during replay).
- `action`: `views` | `clicks` | `purchase_count` | `refund_reversal` | `cancellation_correction` | `rating` | etc.
- `delta`: Signed integer (`+1` for additive events; `-1` / reversal for refunds/cancellations).
- `rating`: Optional bounded `1..5` rating value.
- `status`: `PENDING` | `PROCESSING` | `APPLIED` | `REJECTED_DUPLICATE` | `FAILED`.
- `attempts`: Retry counter with bounded exponential backoff.
- `createdAt`, `appliedAt`.

---

## 2. Replay, Duplicate Rejection & Non-Additive Corrections

- **Duplicate-Event Rejection:** Unique `eventId` rejects duplicate submissions (`REJECTED_DUPLICATE`) before mutating counters.
- **Ordered Partial Replay Recovery:** Replay worker queries `{ status: { $in: ["PENDING", "FAILED"] } }` sorted by `sequenceNo ASC`. Already-`APPLIED` events are never re-applied on restart.
- **Non-Additive Corrections:** `refund_reversal` decrements `purchase_count` (`max(0, purchase_count - abs(delta))`) and increments `refund_count`; `cancellation_correction` decrements `purchase_count` and increments `cancellation_count`.
