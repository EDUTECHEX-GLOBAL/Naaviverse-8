# NaaviVerse Marketplace — Phase 6.5.2: Production Rollback & Stop-Condition Runbook

## 1. Mandatory Stop Conditions

Stop execution immediately (and require Engineering Lead + DB Owner review before resuming) if:
- Any of the `167` mappings differs from `MARKETPLACE_PHASE6_5_0_DRY_RUN_MANIFEST.json` (`6bab64a7...`).
- Any candidate, canonical, or external reference is missing or changed (`STOP_CONDITION`).
- New references or analytics events invalidate preflight.
- Fresh maintenance backup is incomplete or fails checksum/BSON verification.
- Replica-set transaction fails or `service_id_1` unique-index collision occurs.
- `event_buffer` has unresolved `PENDING`/`PROCESSING`/`FAILED` events.
- `marketplace_migration_ledger` reports an unexpected state or post-migration counts mismatch.

---

## 2. Rollback Procedure

1. Keep application writes paused.
2. Run the production runner in guarded rollback mode:
   `node careers-backend-node-v.1/migrations/p652_production_migration_runner.js --execute-production --rollback --confirm-db=naavi-mock --manifest-sha256=6bab64a718aa4f67f11375954acfe8ec5dbb543a9e01a9a5243be49b289aa95b --backup-manifest=<fresh_BACKUP_MANIFEST.json>`
3. Verify `marketplace_analytics` (`495`), `marketplace_analytics_history` (`0`), `payments` (`115`), `platformsubscriptions` (`33`), and `marketplace_items` (`2,644`) match pre-migration counts and `service_id_1` unique index is intact.
4. If transaction-level rollback cannot resolve an issue, restore from the fresh maintenance-window EJSON backup.
