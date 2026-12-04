# NaaviVerse Marketplace — Phase 6.5.2.1: Backup Validation Guard Report

## Guard Implemented (`validateBackupManifest(...)`)

[p652_production_migration_runner.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/migrations/p652_production_migration_runner.js) validates the full backup manifest and on-disk files:
1. Parses JSON safely and requires `summary` + `collections` array.
2. Enforces `bm.databaseName === "naavi-mock"`.
3. Enforces `bm.summary.integrityPassed === true` and `bm.summary.roundTripBsonMismatches === 0`.
4. Enforces valid `bm.generatedAt` within `maxAgeHours` (default `24`h) and optional `--maintenance-window-id` match.
5. Enforces exact presence of all `REQUIRED_COLLECTIONS` (`marketplace_items`, `marketplace_analytics`, `payments`, `platformsubscriptions`, `event_buffer`, `applied_events`, `marketplace_analytics_history`, `users`, `Users`) with zero duplicates.
6. Verifies per-collection `liveDocumentCount === verifiedBackupDocumentCount`, `indexCount >= 1`, and recomputes on-disk `ejsonSha256` & `metaSha256` checksums.
