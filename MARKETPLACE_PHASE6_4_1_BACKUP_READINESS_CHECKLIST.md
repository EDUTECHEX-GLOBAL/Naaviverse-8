# NaaviVerse Marketplace – Phase 6.4.1: Backup Readiness Checklist

**Date:** 2026-11-27  
**Existing Phase 6.3 Backup:** `C:\Users\Dell\NaaviVerse_Backups\naavi-mock_2026-11-27T12-52-25-974Z` (unmodified)

---

## Completed Checks (Phase 6.3)

- [x] Exported all `53` collections (`24,088` documents, `8,658,608` EJSON bytes) outside the tracked Git repository.
- [x] Preserved all `13` unique indexes (`service_id_1`, etc.), collection options, and validators in `.meta.json`.
- [x] Verified `100%` disk read-back count parity, `0` BSON round-trip mismatches (`EJSON { relaxed: false }`), and `SHA-256` checksums for all `106` files in [MARKETPLACE_PHASE6_3_BACKUP_MANIFEST.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_3_BACKUP_MANIFEST.json).

---

## Proposed Future Checks (Required Before Production Mutation)

- [ ] **1. Verify Windows Directory ACLs (Host PowerShell):**
  ```powershell
  icacls "C:\Users\Dell\NaaviVerse_Backups" /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" /T
  icacls "C:\Users\Dell\NaaviVerse_Backups"
  ```
- [ ] **2. Confirm Application Writes Paused:** Put `careers-backend-node-v.1` and `navi-agent` into maintenance mode and verify zero active writes on `marketplace_analytics`, `payments`, `platformsubscriptions`, and `marketplace_items`.
- [ ] **3. Take Quiescent Pre-Migration Snapshot:** Re-run `p63_backup_and_verify.js` during the maintenance window to guarantee cross-collection point-in-time consistency.
- [ ] **4. Isolated Restore Rehearsal (MongoDB 8.0):**
  - Start isolated `mongod` on port `27018` (never `cluster0.o9lpe.mongodb.net` or `naavi-mock`).
  - Restore into `naavi_restore_test` via `EJSON.parse(..., { relaxed: false })` + `createIndex`.
- [ ] **5. Verify Restored Counts & Indexes:** Confirm `53` collections, `24,088` documents, and `13` unique indexes.
- [ ] **6. Verify `service_id_1` Unique Index Enforcement:** Attempt duplicate `service_id` insert in `naavi_restore_test.marketplace_analytics` and confirm `E11000` error.
- [ ] **7. Compare Representative BSON Types & Checksums:** Verify `ObjectId`, `Date`, `Int32`, `Null`, and document checksums match the quiescent snapshot.
