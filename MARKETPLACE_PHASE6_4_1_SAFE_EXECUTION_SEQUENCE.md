# NaaviVerse Marketplace – Phase 6.4.1: Safe Execution Sequence

**Date:** 2026-11-27  
**Target Deployment:** `cluster0.o9lpe.mongodb.net` (`atlas-11sclk-shard-0`, 3-member replica set, MongoDB `8.0.39-patch-a3d00565977`, `maxWireVersion: 25`, `logicalSessionTimeoutMinutes: 30`)

---

## 1. Deployment Transaction Analysis

- `admin.command({ hello: 1 })` confirms `supportsMultiDocTransactions: true` (`atlas-11sclk-shard-0` replica set).
- **Atlas M0 Limitations:** Multi-document transactions on Atlas M0 are subject to a 60-second transaction lifetime limit, 16 MB oplog entry limit, and lock-wait timeouts. Therefore, the execution sequence **does not rely solely on a single multi-group transaction**; each canonical group uses **Archive-First + Verify-Before-Delete** backed by the durable Migration Ledger (optionally wrapping per-group writes in a short-lived session transaction).

---

## 2. Comparison of Approaches

| Approach | Pros | Cons / Risks on M0 | Verdict |
|---|---|---|---|
| **Single Batch Transaction** | All-or-nothing across 118 groups | Exceeds 60s lifetime / 16 MB oplog limit on M0 | **Reject** |
| **Staged Canonical Update Only** | Simple | Fails with `E11000` on `service_id_1` if canonical didn't exist and candidates remain | **Reject** |
| **Ledger + Archive-First + Verify-Before-Delete (per-group)** | Zero `E11000`, crash-recoverable per group, reversible from archive & ledger | Requires maintenance-window write pause | **Selected** |

---

## 3. Exact Safe Per-Group Write Sequence

1. **Freeze / Buffer Writes:** Enable maintenance write lock for `marketplace_analytics` updates.
2. **Initialize Ledger:** Persist `IN_PROGRESS` ledger entry with full `EJSON` `beforeDocs`, `beforeChecksum`, and `expectedMergedValues`.
3. **Archive-First:** Copy all candidate analytics documents to `marketplace_analytics_archive` (or local `EJSON` archive) with `archivedBatchId`; verify archive checksum.
4. **Clear Colliding `service_id`s & Persist Canonical:** Delete archived candidate analytics docs (releasing `service_id_1` unique keys), upsert merged canonical analytics doc (`expectedMergedValues`), and update ledger `step = CANONICAL_SAVED`.
5. **Migrate References:** Update remaining `payments.productId` and `platformsubscriptions.productId` references to `canonicalServiceId`, then update `step = REFS_MIGRATED`.
6. **Verify-Before-Complete:** Read back live canonical analytics doc, verify all `15` counters equal `expectedMergedValues`, compute `afterChecksum`, and mark ledger `COMPLETED` (only then allowing `marketplace_items` candidate archival).
