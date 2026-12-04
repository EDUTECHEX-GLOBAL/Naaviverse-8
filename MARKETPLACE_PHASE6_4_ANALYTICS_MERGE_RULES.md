# NaaviVerse Marketplace – Phase 6.4: Analytics Merge Rules

**Date:** 2026-11-27  
**Collision Scope:** `118` collision operations in [MARKETPLACE_PHASE6_4_118_COLLISION_ANALYSIS.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_4_118_COLLISION_ANALYSIS.json) (`10` where canonical analytics already exists; `108` sibling collisions; `118/118` have non-zero counters; `0` differing partner metadata; `1` overlapping timestamp within 60s).

---

## Per-Field Merge Specification

| Field Group | Merge Rule | Reason (Service Evidence) | Reversible? | Preserve Original? | Manual Review? |
|---|---|---|---|---|---|
| **Additive Counters (15)** | **SUM** (`max(0, val)`) | `trackMarketplaceEvent` increments counters per `service_id`; `0` identical-counter collisions observed. | Yes (via snapshot) | Yes (in pre-migration snapshot) | Only the `1` overlapping-timestamp pair if double-count suspected |
| **`average_rating`** | **Weighted Average by `rating_count`** | `trackMarketplaceEvent` lines 253–255 compute `((avg * count) + r) / (count + 1)`. | Yes | Yes | No |
| **`partner_response_time_hours`, `partner_success_rate`, `partner_rating`** | **Preserve canonical** (fallback to first non-zero) | Snapshot partner SLAs, not additive counts. | Yes | Yes | If conflicting non-zero values exist |
| **Derived Scores (`marketplace_score`, `naavi_score`, `*_score`, `score_breakdown`)** | **Recompute** via `recalculateAnalytics(canonicalItem, merged)` | Derived deterministically from item + merged counters (`MarketplaceRankingService.js` lines 217–236). Never sum scores. | Yes (recomputable) | Yes | No |
| **`last_updated`** | **Maximum (latest)** timestamp | Represents most recent event time across merged records. | Yes | Yes | No |
| **`service_id`** | **Set to `canonicalId`** | Enforces `service_id_1` unique constraint on canonical item. | Yes | Yes | No |
| **`partner_id`, `partner_email`** | **Preserve canonical** (backfill if empty) | `0` differing partner metadata cases across all `118` collisions. | Yes | Yes | No |
| **`createdAt` / `updatedAt` / `__v`** | **Preserve canonical `createdAt`** (or `min` for new doc); Mongoose sets `updatedAt` | System-managed timestamps. | Yes | Yes | No |
