# NaaviVerse Marketplace – Phase 6.4.1: Rollback & Concurrency Design

**Date:** 2026-11-27  
**Mode:** Design Only (zero production MongoDB writes)

---

## 1. Concurrent-Write Protection

1. **Maintenance-Window Pause / Buffering:** Before executing any analytics merge batch, pause/buffer `POST /api/marketplace/analytics` (`trackMarketplaceEvent`) writes (or enable a maintenance flag that queues `{ serviceId, action, value, rating, partnerEmail, ts }` to a durable buffer).
2. **Post-Migration Replay:** Once the batch reaches `COMPLETED`, remap any queued `candidateServiceId` events to `canonicalServiceId` and replay them via `trackMarketplaceEvent`, ensuring **zero lost events**.

---

## 2. Preventing Double-Counting, Skipped Retries, & Overwritten Events

- **Preventing Partial Group Double-Counting:** `expectedMergedValues` is computed **once** at `INIT` from immutable `originalCanonicalDoc` + `originalCandidateDocs` and stored in the ledger. On restart from `CANONICAL_SAVED`, the worker writes `expectedMergedValues` (idempotent set), never re-adding candidate counters.
- **Preventing Incorrectly Skipped Incomplete Groups:** Groups are skipped **only** when `ledger.state === "COMPLETED"`. Missing candidates without a `COMPLETED` ledger entry transition to `FAILED`.
- **Preventing Rollback from Overwriting Legitimate New Events:**
  - If rollback occurs **during** migration (`ROLLBACK_REQUIRED` / `FAILED` while write-lock is active), restore exact `originalCanonicalDoc` and `originalCandidateDocs` from `EJSON` (`beforeChecksum` verified).
  - If rollback occurs **after** a `COMPLETED` batch has already accepted live traffic, compute `postMigrationDelta = max(0, liveCanonical[field] - ledger.expectedMergedValues[field])` for each counter and add `postMigrationDelta` onto the restored `originalCanonicalDoc` so legitimate post-migration events are preserved.

---

## 3. Pre- and Post-Migration Counter Checks

- **Pre-Migration Sum:** Record `SUM(field)` across all `marketplace_analytics` docs for each of the `15` counters.
- **Post-Migration Sum:** Assert `SUM(field)` after migration equals `Pre-Migration Sum` (plus any replayed queued events) for every `SAFE_TO_SUM` group, and reconcile any `POSSIBLE_DUPLICATE_ACTIVITY` / `MANUAL_REVIEW_REQUIRED` adjustments explicitly in the audit log.
