# NaaviVerse Marketplace – Phase 6.4.2.2: Separated Reference Migration Plan

**Date:** 2026-12-01  
**Mode:** Read-Only Verification & Plan (zero production MongoDB writes)

---

## Exact 4-Bucket Separation Plan (`167` References Across `164` Candidates)

| Bucket | Count | Live Verification (`p6422_verify_46_non_colliding.js`) | Action Plan |
|---|---:|---|---|
| **1. Non-Colliding `marketplace_analytics.service_id`** | **46** | `46/46` have `samePartner`, `0` `differingPartner`, `0` `canonicalAlreadyHasAnalytics`, `46` non-zero counters (`allSafeWithoutSemanticChange: true`) | **Direct `service_id` update** (`candidateId -> canonicalId`). Preserves exact historical analytics meaning without merging. |
| **2. Colliding `marketplace_analytics.service_id`** | **118** | `60` `POSSIBLE_DUPLICATE_ACTIVITY`, `2` `MANUAL_REVIEW_REQUIRED`, `56` `INSUFFICIENT_EVIDENCE`, `0` `SAFE_TO_SUM` | **Preserve untouched** in `marketplace_analytics_history` with original `_id`, original `service_id`, `linkedCanonicalId`, and `uncertaintyClass`. **Zero counter summing.** |
| **3. `payments.productId`** | **2** | `6ad9fcc86d38e85a31d8d28e` (`INR 353`, `paid`) -> `6a685ff1639385f167af4dd5`; `6ad9fd266d38e85a31d8d31a` (`INR 0`, `paid`) -> `6a685ff1639385f167af4de7` | **Direct `productId` update** with `before`/`after` ledger logging (`saipavan1394@gmail.com`). |
| **4. `platformsubscriptions.productId`** | **1** | `6ad9fce73de863c2a2e4dbb2` (`micro`, `active`) -> `6a685ff1639385f167af4dd5` | **Direct `productId` update** with `before`/`after` ledger logging. |
