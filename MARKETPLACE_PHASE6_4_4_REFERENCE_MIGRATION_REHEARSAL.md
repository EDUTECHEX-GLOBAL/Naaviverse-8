# NaaviVerse Marketplace – Phase 6.4.4: Reference Migration Rehearsal Report

**Date:** 2026-12-01  
**Target:** Restored `naavi_p644_restore` on isolated `mongo:8.0.38` (`naavi-p644-mongo-rs0`)

---

## Rehearsal Results (**PASS** on Restored Isolated Data)

1. **118 Colliding Analytics Preserved (`PASS` — Real MongoDB 8.0):** Copied all `118` colliding analytics docs into `marketplace_analytics_history` with `linkedCanonicalId` and `uncertaintyClass` (preserving original `_id` and `service_id`) and removed them from live `marketplace_analytics`.
2. **46 Non-Colliding Analytics Migrated (`PASS` — Real MongoDB 8.0):** All `46/46` direct `service_id -> canonicalId` updates succeeded with `0` `E11000` collisions (including the `24` shared canonicals while `118` siblings remained in `marketplace_analytics_history`).
3. **2 Payments + 1 Subscription Migrated (`PASS` — Real MongoDB 8.0):** Updated `2` `payments.productId` and `1` `platformsubscriptions.productId` to canonical IDs with `before`/`after` ledger tracking.
4. **Uncertain Historical Exclusion:** `118` records stayed isolated in `marketplace_analytics_history`, never summed into live metrics.
