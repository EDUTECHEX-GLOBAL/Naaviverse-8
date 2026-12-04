# NaaviVerse Marketplace — Phase 6.5.2: Production Migration Runbook

## 1. Exact Authorized Scope (`167` Operations Only)

- **49 Reference Migrations:** `46` `marketplace_analytics.service_id` + `2` `payments.productId` + `1` `platformsubscriptions.productId`.
- **118 Historical Analytics Preservations:** Move to `marketplace_analytics_history` with original `_id`, `service_id`, counters, timestamps, `linkedCanonicalId`, and `uncertaintyClass` (`2` marked `manualApprovalRequired: true`; zero counter merging).
- **Explicitly Excluded:** All `1,837` candidate and canonical `marketplace_items`, `11` insufficient-evidence groups, `27` legitimate separate-offering groups, S3, ranking, pricing.

---

## 2. Maintenance-Window & Pre-Execution Sequence (Not Executed in Phase 6.5.2)

1. Obtain separately approved maintenance window and operator sign-off.
2. Pause application writes affecting `marketplace_analytics`, `payments`, `platformsubscriptions`, and `marketplace_items`.
3. Ensure `NAAVI_EVENT_WORKER_ENABLED` is `false` / stop any standalone `eventBufferWorker` process cleanly (`SIGTERM`).
4. Confirm `event_buffer` has `0` unresolved `PENDING`/`PROCESSING`/`FAILED` events (read-only check; do not delete records).
5. Take a fresh case-safe EJSON backup of all production collections (including `event_buffer`, `applied_events`, `marketplace_analytics_history`).
6. Verify collection counts, indexes, EJSON round-trip integrity, and SHA-256 checksums (`integrityPassed: true`, `roundTripBsonMismatches: 0`).
7. Run `node careers-backend-node-v.1/migrations/p652_production_migration_runner.js` in default dry-run mode.
8. Execute with explicit flags only if all checks pass:
   `node careers-backend-node-v.1/migrations/p652_production_migration_runner.js --execute-production --confirm-db=naavi-mock --manifest-sha256=6bab64a718aa4f67f11375954acfe8ec5dbb543a9e01a9a5243be49b289aa95b --backup-manifest=<fresh_BACKUP_MANIFEST.json>`

---

## 3. Post-Migration Verification & Traffic Resumption

| Collection | Expected Before | Expected After |
|---|---:|---:|
| `marketplace_analytics` | `495` | `377` |
| `marketplace_analytics_history` | `0` | `118` |
| `payments` | `115` | `115` |
| `platformsubscriptions` | `33` | `33` |
| `marketplace_items` | `2,644` | `2,644` |

*(If live pre-execution counts differ, stop immediately and investigate.)*
Verify `marketplace_migration_ledger` has `167` `APPLIED` entries, `service_id_1` unique index is intact, historical records are excluded from ranking, `payments`/`platformsubscriptions` point to canonical `marketplace_items._id`, and `event_buffer` remains clean before resuming traffic.
