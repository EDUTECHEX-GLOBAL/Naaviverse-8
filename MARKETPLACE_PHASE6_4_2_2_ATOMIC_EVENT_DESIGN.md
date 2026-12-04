# NaaviVerse Marketplace – Phase 6.4.2.2: Atomic Event Application Design

**Date:** 2026-12-01  
**Target Deployment:** `cluster0.o9lpe.mongodb.net` (`atlas-11sclk-shard-0`, 3-member replica set, MongoDB `8.0.39-patch-a3d00565977`, `supportsMultiDocTransactions: true`)  
**Mode:** Design Specification Only (zero production code or DB changes)

---

## 1. Option Evaluation

| Approach | Atomicity | Atlas M0 Compatibility | Selected? |
|---|---|---|---|
| **A. Short-Lived MongoDB Replica-Set Transaction** (analytics mutation + `applied_events` insert + `event_buffer.status = "APPLIED"`) | **True multi-document ACID atomicity** — all 3 writes commit or abort together | Supported on `atlas-11sclk-shard-0` (single-event tx takes `<50ms`, well within M0 60s / 16 MB limits) | **Selected (Primary)** |
| **B. Single Atomic `findOneAndUpdate` on `marketplace_analytics`** (`appliedEventIds: { $ne: eventId }`, `$inc`, `$push` bounded) | Atomic within 1 document | Unbounded array growth if not pruned/archived | Fallback only if tx disabled |
| **C. Separate `applied_events.insert` + `analytics.updateOne` (no tx)** | **NOT ATOMIC** — crash between insert and update loses event or double-applies | Unsafe | **Rejected** |

---

## 2. Crash Points & Recovery Under Approach A

1. **Crash before transaction starts:** `event_buffer` remains `PROCESSING`; after `leaseExpiresAt`, another worker reclaims and executes cleanly.
2. **Crash after `applied_events.insert` inside tx:** Transaction aborts automatically; `applied_events` has no row, `analytics` unchanged.
3. **Crash after `analytics.update` inside tx before `event_buffer` update:** Transaction aborts automatically; zero partial state.
4. **Crash after tx commit:** `applied_events`, `analytics`, and `event_buffer.status = "APPLIED"` are all committed; any duplicate claim is rejected.
