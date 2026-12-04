# NaaviVerse Marketplace – Phase 6.4.2.1: Durable Event Processing Design

**Date:** 2026-12-01  
**Mode:** Design Specification Only (zero production collections or code changes)

---

## 1. Unique Event Identity (No Time-Bucket Fallback)

- Every event MUST have a unique `eventId`: caller-supplied `idempotencyKey` (for retries) OR server-generated `crypto.randomUUID()` (UUIDv4).
- **Removed:** Any time-bucket hash fallback, which would wrongly collapse two legitimate same-actor events occurring in the same second/minute.

---

## 2. Durable Persistence & Concurrent Worker Claiming

1. **Persist Before Ack:** Insert `{ eventId, sequenceNo, serviceId, action, value, rating, status: "PENDING", workerId: null, attempts: 0 }` into `marketplace_event_buffer` (with `unique: true` on `eventId`) before acknowledging acceptance. Duplicate `eventId` inserts fail with `E11000` (`DUPLICATE_EVENT_ID`).
2. **Atomic Worker Claim:** Workers claim an event atomically via:
   `findOneAndUpdate({ eventId, status: { $in: ["PENDING", "FAILED"] } }, { $set: { status: "PROCESSING", workerId, claimedAt: now }, $inc: { attempts: 1 } })`
   Only one worker can win the claim.

---

## 3. Atomic / Idempotent Mutation + Status Transition

- **With Replica-Set Transaction (MongoDB 8.0 `atlas-11sclk-shard-0`):** Wrap analytics counter update + `eventBuffer.status = "APPLIED"` in a short-lived single-event transaction.
- **Without Transaction (or Fallback):** Store `appliedEventIds` in a durable idempotency ledger (`marketplace_applied_events` with unique `eventId`) checked before mutating `marketplace_analytics`. If a worker crashes **after** mutating analytics but **before** marking the buffer `APPLIED`, retry sees `eventId` in `appliedEventIds`, skips re-mutating counters, and transitions status to `APPLIED`.
