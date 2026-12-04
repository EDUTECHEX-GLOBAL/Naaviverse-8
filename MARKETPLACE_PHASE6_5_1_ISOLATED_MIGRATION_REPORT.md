# NaaviVerse Marketplace — Phase 6.5.1: Isolated Migration Rehearsal Report

## 1. Rehearsal Execution (MongoDB 8.0 `rs0` Transactions)

Executed all `167` operations inside `session.withTransaction(...)` backed by `p651_migration_ledger`:
- **49 Reference Migrations:**
  - `46` `marketplace_analytics.service_id` remapped to canonical `ObjectId`s (`0` unique-index `service_id_1` collisions).
  - `2` `payments.productId` remapped to canonical string IDs.
  - `1` `platformsubscriptions.productId` remapped to canonical string ID.
  - Original `_id`s and all unrelated fields preserved.
- **118 Historical Analytics Preservations:**
  - All `118` colliding records copied to `marketplace_analytics_history` preserving original `_id`, `service_id`, all counters, timestamps, and metadata, with `linkedCanonicalId`, `uncertaintyClass`, `originalAnalyticsId`, and `manualApprovalRequired` (`2` records).
  - Removed from live `marketplace_analytics` (`0` counters summed, merged, or discarded).
- **Excluded Collections:** `marketplace_items` remained **100% untouched** (`2,644` docs, `sha256: 0ec5398cf12409e847e191c50f009d2f6363ac72a236dea408633e446aa6a7b0` before and after).

---

## 2. Before / After Counts & Live Ranking Exclusion

| Collection | Pre-Migration | Post-Migration |
|---|---|---|
| `marketplace_analytics` | `495` | `377` (`495 - 118`) |
| `marketplace_analytics_history` | `0` | `118` |
| `payments` | `115` | `115` |
| `platformsubscriptions` | `33` | `33` |
| `marketplace_items` | `2,644` | `2,644` (unchanged) |

Verified via `MarketplaceRankingService.attachAnalyticsToItems` that preserved `marketplace_analytics_history` documents are never attached to live ranking results.
