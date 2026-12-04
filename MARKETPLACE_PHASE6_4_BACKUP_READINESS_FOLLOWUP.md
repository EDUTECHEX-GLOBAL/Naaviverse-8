# NaaviVerse Marketplace – Phase 6.4: Backup Readiness Follow-Up

**Date:** 2026-11-27  
**Reference:** Phase 6.3 Backup (`C:\Users\Dell\NaaviVerse_Backups\naavi-mock_2026-11-27T12-52-25-974Z`)

---

## 1. Snapshot Consistency During Phase 6.3 Export

- **Active Application Writes:** The Phase 6.3 EJSON export ran collection-by-collection without a cluster-wide `mongodump --oplog` point-in-time lock (Atlas M0 does not expose oplog tailing/Cloud Backups).
- **Consistency Guarantee:** Per-collection `find({}).toArray()` matched `countDocuments()` (`24,088` / `24,088` across `53` collections, `0` BSON round-trip mismatches), but **cross-collection point-in-time consistency cannot be strictly guaranteed if concurrent writes occurred between collections during the ~6-second export window**.
- **Mitigation before Phase 6.5:** Pause write traffic (maintenance window) immediately before taking the final pre-mutation snapshot so the snapshot is quiescent and consistent.

## 2. Verifying Windows Backup Directory Permissions

Because the agent sandbox blocked `icacls` outside the workspace (`Access is denied`), run the following in an elevated or standard user PowerShell terminal before Phase 6.5:

```powershell
icacls "C:\Users\Dell\NaaviVerse_Backups"
icacls "C:\Users\Dell\NaaviVerse_Backups" /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" /T
```

Confirm that only `$env:USERNAME` (and `SYSTEM` / `Administrators` if required by Windows policy) has access, and no `Users` / `Everyone` read permissions remain.

## 3. Performing an Isolated Restore Rehearsal

1. Start an isolated local MongoDB 8.0 instance (e.g., `docker run -d --name naavi-restore-test -p 27018:27017 mongo:8.0` or local `mongod --port 27018`).
2. Replay `BACKUP_MANIFEST.json` into a separate test database (e.g., `naavi_restore_test` on `127.0.0.1:27018` — **never** `cluster0.o9lpe.mongodb.net` or `naavi-mock`) using the EJSON + index replay procedure in [MARKETPLACE_PHASE6_3_BACKUP_RECOVERY_PROCEDURE.md](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_3_BACKUP_RECOVERY_PROCEDURE.md).
3. Verify `53` collections, `24,088` documents, `13` unique indexes (`service_id_1` E11000 enforcement), and sample BSON type equivalence.

## 4. Readiness Verdict

- **Blocker Status:** Until a quiescent pre-mutation snapshot is taken during a maintenance window and (if required by sign-off policy) an isolated restore rehearsal is executed on a local `mongod`, **production MongoDB mutations remain blocked pending approval**.
