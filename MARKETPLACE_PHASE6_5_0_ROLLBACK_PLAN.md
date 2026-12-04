# NaaviVerse Marketplace — Phase 6.5.0: Rollback Plan

## 1. Transaction-Level & Post-Migration Rollback

Every operation in [MARKETPLACE_PHASE6_5_0_DRY_RUN_MANIFEST.json](file:///c:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_5_0_DRY_RUN_MANIFEST.json) includes an explicit `rollbackOperation`:

1. **`46` Non-Colliding `marketplace_analytics.service_id` Migrations:**
   - Reverse `updateOne({ _id: docId }, { $set: { service_id: originalCandidateId } })` inside a MongoDB `rs0` transaction.
2. **`2` `payments.productId` & `1` `platformsubscriptions.productId` Migrations:**
   - Reverse `updateOne({ _id: docId }, { $set: { productId: originalCandidateId } })`.
3. **`118` Historical Analytics Preservations (`marketplace_analytics` -> `marketplace_analytics_history`):**
   - Re-insert the preserved document into `marketplace_analytics` with its original `_id` and `service_id`, and delete the corresponding `marketplace_analytics_history` entry.
4. **`1,837` Confirmed Duplicate `marketplace_items` Archival (if executed in a later step):**
   - Archive to an isolated archive collection (`marketplace_items_archive`) with full original documents rather than hard-deleting, enabling instant 1:1 restoration.
5. **Full Database Fallback:**
   - Restore from the fresh pre-maintenance case-safe EJSON snapshot (or verified Phase 6.4.5 snapshot `naavi-mock_p645_2026-12-01T06-57-00-177Z`) using `p645_restore_and_revalidate.js`.
