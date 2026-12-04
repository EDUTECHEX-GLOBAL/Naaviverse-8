# NaaviVerse Marketplace – Phase 6.2: MongoDB Reference Migration Rehearsal Report

**Date:** 2026-11-27  
**Mode:** Strictly Read-Only / Dry-Run (zero MongoDB writes, updates, deletions, archival, or migrations; Phase 6.3 and Phase 7 not started)

---

## 1. Live Reference & Duplicate Revalidation Summary

| Category | Expected (Phase 6.0) | Verified Live (Phase 6.2) | Discrepancies |
|---|---:|---:|---|
| `marketplace_analytics::service_id` refs | 164 | **164** | `0` |
| `payments::productId` refs | 2 | **2** | `0` |
| `platformsubscriptions::productId` refs | 1 | **1** | `0` |
| **Total External References** | **167** | **167** | **`0`** |
| Safe Duplicate Groups / Candidates | 173 / 1,837 | **173 / 1,837** | `0` |
| Excluded Manual-Review / Legitimate / Insufficient | 4 / 27 / 11 | **4 / 27 / 11** | `0` |

Full dry-run & revalidation data:
- [MARKETPLACE_PHASE6_2_REFERENCE_MIGRATION_DRY_RUN.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_2_REFERENCE_MIGRATION_DRY_RUN.json)
- [MARKETPLACE_PHASE6_2_DUPLICATE_REVALIDATION.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_2_DUPLICATE_REVALIDATION.json)

---

## 2. Critical Schema & Collision Finding (`marketplace_analytics`)

Inspecting [MarketplaceAnalyticsModel.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/models/MarketplaceAnalyticsModel.js) and live collection indexes revealed a **`unique: true` index (`service_id_1`)** on `marketplace_analytics.service_id`.

Simulating all `167` reference updates (`164` candidate IDs -> `56` distinct active canonical IDs):
- **`49` operations (`VALID_DIRECT_UPDATE`):**
  - `46` `marketplace_analytics` rows whose canonical ID has no existing analytics row and no sibling collision.
  - `2` `payments` rows (`6ad9fcc86d38e85a31d8d28e` `INR 353` `paid`; `6ad9fd266d38e85a31d8d31a` `INR 0` `paid` for `saipavan1394@gmail.com`).
  - `1` `platformsubscriptions` row (`6ad9fce73de863c2a2e4dbb2` `micro` `active` for `saipavan1394@gmail.com`).
- **`118` operations (`UNIQUE_INDEX_COLLISION_REQUIRES_MERGE_OR_ARCHIVE`):**
  - `24` canonical IDs are targeted by `3` to `7` duplicate candidates each (or already have an existing `marketplace_analytics` document).
  - Blindly updating `service_id` on these `118` documents would fail with `E11000 duplicate key error` on `service_id_1`.
  - **Required Execution Pattern:** Merge additive metrics (`views`, `clicks`, `cart_additions`, `wishlist_count`, `purchase_count`, `completion_count`, `repeat_purchases`, `rating_count`, `helpful_feedback`, `not_relevant_feedback`, `comments`, `replacement_requests`, `refund_count`, `complaint_count`, `cancellation_count`) into the canonical analytics document, recompute `average_rating` weighted by `rating_count`, and archive/delete the redundant duplicate analytics document in a pre-backed-up batch.

---

## 3. Rollback & Idempotency Design (Not Executed)

1. **Pre-Migration Snapshot Backup:** Export full JSON/EJSON snapshots of `marketplace_items`, `marketplace_analytics`, `payments`, and `platformsubscriptions` with SHA-256 checksums before any write.
2. **Batch Identification:** Tag every migration run with a `migrationBatchId` (e.g., `p63_ref_mig_<timestamp>`) in an audit log recording `{ collection, docId, field, beforeValue, afterValue, mergedFromDocs }`.
3. **Partial Failure & Idempotency:** Process per canonical group; check `beforeValue` / `migrationBatchId` before mutating so re-running a failed batch skips already-migrated records cleanly without double-counting analytics metrics.
4. **Post-Migration Verification:** Assert `0` remaining references to any of the `164` candidate IDs across all `52` other collections, verify `payments` and `platformsubscriptions` counts match pre-migration totals, and verify `marketplace_analytics` metric sums are conserved.
5. **Rollback:** Restore exact original `service_id` / `productId` values and re-insert any archived `marketplace_analytics` rows from the pre-migration snapshot + batch audit log.
