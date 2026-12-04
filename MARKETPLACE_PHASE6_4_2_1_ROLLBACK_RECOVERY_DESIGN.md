# NaaviVerse Marketplace – Phase 6.4.2.1: Rollback & Recovery Design

**Date:** 2026-12-01  
**Mode:** Design Specification Only (zero production writes)

---

## 1. Snapshot + Ledger + Durable Event Replay (Replacing Blind `live - expected`)

Rollback does **not** rely solely on `live - expected` arithmetic. Instead, it reconstructs exact state from three durable sources:
1. **Pre-Migration Snapshot (`EJSON { relaxed: false }`):** Exact `originalCanonicalDoc` and `originalCandidateDocs`.
2. **Migration Ledger (`migration_ledger`):** Tracks `state` (`PENDING`, `IN_PROGRESS`, `COMPLETED`, `FAILED`, `ROLLBACK_REQUIRED`, `ROLLED_BACK`) and `refMigrationLog`.
3. **Durable Event Log (`marketplace_event_buffer`):** Every post-migration `APPLIED` event ordered by `sequenceNo` and deduplicated by `eventId`.

---

## 2. Field-Specific & Scenario Rollback Rules

- **Concurrent & Duplicate Events:** Only `status === "APPLIED"` events with unique `eventId` (`appliedAt >= migrationCompletedAt`) are replayed; `REJECTED_DUPLICATE` and `FAILED` events are excluded.
- **Signed Increments & Decrements:** Replaying `APPLIED` post-migration events applies each event's signed `value` (`Math.max(0, field + value)`), preserving both increments and legitimate decrements.
- **Ratings (`average_rating`, `rating_count`):** Start from `originalCanonicalDoc.average_rating` & `rating_count` and replay each `APPLIED` post-migration rating event sequentially using `trackMarketplaceEvent`'s exact weighted formula.
- **Derived Scores (`marketplace_score`, `naavi_score`, `*_score`, `score_breakdown`):** Recomputed via `recalculateAnalytics(canonicalItem, restoredDoc)`.
- **Reference Rollback:** Restore `payments.productId` and `platformsubscriptions.productId` from `refMigrationLog` (`from` values).
- **Partial Migration & Failed Replay Recovery:** Incomplete `IN_PROGRESS` ledger entries resume from their recorded `step`; failed buffer events (`FAILED`) are reclaimed via `claimEvent` and replayed without touching already-`APPLIED` events.
