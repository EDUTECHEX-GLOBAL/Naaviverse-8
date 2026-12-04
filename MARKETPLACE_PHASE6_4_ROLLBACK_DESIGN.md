# NaaviVerse Marketplace – Phase 6.4: Rollback & Execution Safety Design

**Date:** 2026-11-27  
**Mode:** Design Only (not executed against production)

---

## 1. Pre-Migration Snapshot & Batch Tracking

1. **Snapshot:** Capture full `EJSON` (`{ relaxed: false }`) snapshot of `marketplace_analytics`, `marketplace_items`, `payments`, and `platformsubscriptions` with `SHA-256` checksums before execution.
2. **Batch Identification:** Assign a unique `migrationBatchId` (e.g. `p65_analytics_merge_<timestamp>`) and write an append-only local audit log entry per canonical group containing:
   - `canonicalServiceId`, `candidateServiceIds`
   - Exact `beforeDocs` (full `EJSON` of canonical + removed candidate analytics docs)
   - Exact `afterDoc` (merged `EJSON`)

## 2. Idempotency & Partial Failure Handling

- **Canonical-Group Atomic Unit:** Process one canonical `service_id` group at a time.
- **Idempotency Guard:** Before merging a group, query `marketplace_analytics` for `candidateServiceIds`. If `0` candidate analytics docs remain (already merged in an earlier run), skip the group cleanly — preventing double-counting on retries.
- **Unique Index Collision Prevention:** Delete/archive the `candidateAnalyticsDocIds` **before** inserting/updating the merged canonical doc if the canonical doc did not previously exist, or update the existing canonical doc in place after deleting the candidate docs.
- **Post-Migration Verification:** Assert `0` `marketplace_analytics` docs reference any of the `164` candidate IDs, assert total `views` / `purchase_count` / `rating_count` across the collection equals pre-migration sums, and run `recalculateAnalytics()`.

## 3. Rollback Procedure

1. Using the `migrationBatchId` audit log (`beforeDocs`), delete any newly created/updated canonical analytics documents for the affected groups.
2. Re-insert exact original `EJSON.parse(doc, { relaxed: false })` documents (preserving original `_id`, `service_id`, counters, timestamps, and scores).
3. Verify document count (`437`) and `SHA-256` / counter sum parity against the pre-migration snapshot.
