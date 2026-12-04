# NaaviVerse Marketplace – Phase 6.3: Restore Rehearsal Report

**Date:** 2026-11-27  
**Backup Verified:** `C:\Users\Dell\NaaviVerse_Backups\naavi-mock_2026-11-27T12-52-25-974Z`

---

## 1. Isolated Restore Target Availability

- Checked local environment for `mongod` / `mongorestore` (`Get-Command mongodump,mongorestore,mongod` -> none installed) and tested `127.0.0.1:27017` (`Test-NetConnection` -> `TcpTestSucceeded: False`).
- **Verdict:** No separate local or isolated MongoDB instance is currently available to perform a live database restore rehearsal without touching the `cluster0.o9lpe.mongodb.net` cluster.

---

## 2. What Was Verified vs. Unresolved Limitation

### Verified in Phase 6.3
1. **Complete Disk Read-Back:** Every `.ejson` and `.meta.json` file across all `53` collections (`24,088` documents) was read back from disk and validated against SHA-256 checksums.
2. **Exact BSON Deserialization Round-Trip:** Every document was parsed with `EJSON.parse(line, { relaxed: false })` and re-serialized with `EJSON.stringify(parsed, { relaxed: false })` with **`0` mismatches**, confirming `ObjectId`, `Date`, `Int32`, `Null`, `Decimal128`, and `Binary` type fidelity.
3. **Schema, Options & Index Representation:** All `53` `.meta.json` files capture exact `options` (validators/capped settings) and `indexes` (including all `13` unique indexes).

### Unresolved Recovery-Validation Limitation
- **Full Live Restore Rehearsal Not Executed:** Because no isolated `mongod` target is available locally, end-to-end insertion into a separate MongoDB server, live `createIndexes` enforcement, and post-restore query equivalence against a running `mongod` instance remain **unverified**.
- **Recommendation:** Before executing Phase 6.4 production mutations, optionally spin up a local `mongod` (or Docker `mongo:8.0` container) and run a dry-run restore into an isolated test DB using [MARKETPLACE_PHASE6_3_BACKUP_RECOVERY_PROCEDURE.md](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_3_BACKUP_RECOVERY_PROCEDURE.md) if full server-level restore sign-off is required.
