# NaaviVerse Marketplace – Phase 6.4.2.2: Rollback & Recovery Design

**Date:** 2026-12-01  
**Mode:** Design Specification Only (zero production writes)

---

## 1. Reference Migration Rollback (`46` Non-Colliding + `2` Payments + `1` Subscription)

- Every migration batch records `{ batchId, collection, docId, field, beforeValue, afterValue }` in `migration_ledger`.
- Rollback replays `changes.reverse()` to restore exact original `productId` (`payments`, `platformsubscriptions`) and `service_id` (`46` non-colliding `marketplace_analytics`) values.
- **Partial Migration Recovery:** Incomplete `IN_PROGRESS` batches resume from un-migrated records using the ledger's recorded `changes` list.

## 2. Historical Analytics Preservation & Post-Migration Replay

- Because the `118` colliding analytics docs are **preserved untouched** with original `_id`, `service_id`, and metadata in `marketplace_analytics_history`, rolling back reference migration requires **zero counter-unmerging**.
- Any post-migration `APPLIED` events in `event_buffer` / `applied_events` are uniquely identified by `eventId` and remain safely preserved on the canonical record (or replayed deterministically from `EJSON` snapshot + `applied_events`).
