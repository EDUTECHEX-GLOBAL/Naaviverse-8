# NaaviVerse Marketplace – Phase 6.4.3: Isolated MongoDB 8.0 Restore Rehearsal

**Date:** 2026-12-01  
**Backup Target:** `C:\Users\Dell\NaaviVerse_Backups\naavi-mock_2026-11-27T12-52-25-974Z` (`53` collections, `24,088` documents, `13` unique indexes)

---

## Environment Status & Blocker

- `docker.exe` is installed (`C:\Program Files\Docker\Docker\resources\bin\docker.exe`), **but the Docker Desktop Linux Engine daemon is not running** (`open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`), and `mongod` is not installed natively.
- **Verdict:** **BLOCKED / NOT EXECUTED.** Live isolated MongoDB 8.0 restore rehearsal could not run in this environment.

## What Is Verified vs. Remaining Unverified

- **Verified (Phase 6.3):** `100%` disk read-back, `SHA-256` checksums on all `106` files, and `0` BSON round-trip mismatches (`EJSON.parse` / `EJSON.stringify` `{ relaxed: false }`) across all `24,088` documents.
- **Unverified (Requires Running Docker Desktop / Local `mongod` 8.0):**
  - Live `createCollection` + `insertMany` + `createIndex` into `naavi_restore_test`.
  - Live `E11000` unique-index rejection test on `marketplace_analytics.service_id_1`.
  - Live post-restore query and checksum comparison against a running MongoDB 8.0 server.
