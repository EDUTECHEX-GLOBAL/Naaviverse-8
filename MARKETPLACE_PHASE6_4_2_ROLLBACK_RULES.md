# NaaviVerse Marketplace – Phase 6.4.2: Field-Specific Rollback Rules

**Date:** 2026-11-27  
**Mode:** Design Only (zero production writes)

---

## Why `max(0, live - expected)` Is Unsafe

If a refund, cancellation, or corrective decrement occurs **after** migration (`live = 4`, `expected = 5`, signed delta = `-1`), `max(0, live - expected)` evaluates to `0` and **loses the decrement** on rollback!

## Field-Specific Rollback Rules

| Field Group | Rollback Rule | Rationale |
|---|---|---|
| **Additive Counters (`views`, `clicks`, `wishlist_count`, etc.)** | **Signed Delta:** `max(0, original + (live - expected))` (only when `ledger.state === "COMPLETED"`) | Preserves legitimate post-migration increments AND decrements without restoring duplicated values. |
| **Refunds, Cancellations & `purchase_count`** | **Signed Delta:** `max(0, original + (live - expected))` | Correctly propagates post-migration `purchase_count` decrements and `refund_count`/`cancellation_count` increments. |
| **`complaint_count`** | **Signed Delta** (or replay from `marketplace_event_buffer` since `completedAt`) | Preserves post-migration complaints while reversing any pre-migration merge. |
| **`average_rating` & `rating_count`** | **Recompute from `originalCanonicalDoc` + post-migration `APPLIED` rating events in `marketplace_event_buffer`** | Weighted average cannot be rolled back by simple subtraction. |
| **Derived Scores (`marketplace_score`, `naavi_score`, `*_score`, `score_breakdown`)** | **Recompute** via `recalculateAnalytics(canonicalItem, restoredDoc)` | Deterministic function of restored item + counters. |
| **Partner Metadata (`partner_id`, `partner_email`)** | **Restore `originalCanonicalDoc` values** | Metadata is not delta-based. |
| **Reference Migration Rollback (`payments`, `platformsubscriptions`)** | **Restore `productId` from `refMigrationLog` (`from` value)** | Preserves analytics history untouched (`0` analytics data loss). |
