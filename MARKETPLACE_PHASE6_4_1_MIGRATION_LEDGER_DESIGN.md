# NaaviVerse Marketplace – Phase 6.4.1: Durable Migration Ledger Design

**Date:** 2026-11-27  
**Mode:** Design Only (zero production MongoDB writes)

---

## 1. Ledger Record Schema (`migration_ledger`)

Every canonical group in a migration batch is tracked by a durable ledger entry keyed by `(migrationBatchId, canonicalServiceId)`:

- `migrationBatchId`: Unique batch identifier (e.g. `p65_analytics_merge_<ISO_timestamp>`).
- `canonicalServiceId`: Target canonical `marketplace_items._id`.
- `candidateServiceIds`: Array of duplicate candidate `marketplace_items._id` values.
- `originalDocIds`: Exact `_id` list of canonical analytics doc (if present) and all candidate analytics docs.
- `originalCanonicalDoc` / `originalCandidateDocs`: Full lossless `EJSON` (`{ relaxed: false }`) snapshots.
- `expectedMergedValues`: Deterministically computed target counters, weighted `average_rating`, `last_updated`, and partner metadata.
- `beforeChecksum` / `afterChecksum`: `SHA-256` hashes of pre-migration and post-verification documents.
- `state`: `PENDING` | `IN_PROGRESS` | `COMPLETED` | `FAILED` | `ROLLBACK_REQUIRED` | `ROLLED_BACK`.
- `step`: `INIT` | `CANDIDATES_ARCHIVED` | `CANONICAL_SAVED` | `REFS_MIGRATED`.
- `verificationResult`: `null` | `VERIFIED_EXACT` | `MISMATCH_ON_<field>`.
- `startedAt`, `updatedAt`, `completedAt`, `rolledBackAt`.

---

## 2. Idempotency & Crash-Recovery Rules

**Core Rule:** A group is **never** marked `COMPLETED` merely because candidate documents are absent. If candidates are missing and no `COMPLETED` ledger entry exists, the group transitions to `FAILED`.

| Crash / Stop Point | Recovery Behavior on Restart |
|---|---|
| **Before merging (`PENDING` / `INIT`)** | Starts cleanly using live docs, records `beforeChecksum` and `expectedMergedValues`, transitions to `IN_PROGRESS`. |
| **After candidate archival (`CANDIDATES_ARCHIVED`)** | Skips re-archiving already-archived `_id`s; proceeds to remove live candidates and save `expectedMergedValues` onto canonical. |
| **After saving canonical (`CANONICAL_SAVED`)** | Does **not** re-add `expectedMergedValues` onto live canonical (prevents double-counting); skips directly to reference migration & verification. |
| **After migrating references (`REFS_MIGRATED`)** | Runs counter/checksum verification against `expectedMergedValues` and marks `COMPLETED`. |
| **During a multi-group batch** | Groups already `COMPLETED` are skipped (`SKIPPED_ALREADY_COMPLETED`); `IN_PROGRESS` / `FAILED` groups resume from their recorded ledger state. |
