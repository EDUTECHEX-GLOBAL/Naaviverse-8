# NaaviVerse Marketplace – Phase 6.4.4: Restore Verification Report

**Date:** 2026-12-01  
**Backup Path:** `C:\Users\Dell\NaaviVerse_Backups\naavi-mock_2026-11-27T12-52-25-974Z` (unmodified)  
**Target:** Isolated `naavi_p644_restore` on `mongodb://127.0.0.1:27019/?directConnection=true` (`mongo:8.0.38`)

---

## Restore Verification Results

| Check | Status | Real MongoDB or Simulation? | Observed Result |
|---|---|---|---|
| Restore all `53` collections | **PASS** | Real MongoDB `8.0.38` | `restoredCollections: 53` |
| Restore all `24,088` documents | **PASS** | Real MongoDB `8.0.38` | `totalRestoredDocs: 24088`, `countMismatches: []` |
| BSON / EJSON type preservation | **PASS** | Real MongoDB `8.0.38` | `itemIsObjectId: true`, `analyticsServiceIdIsObjectId: true`, `analyticsLastUpdatedIsDate: true` |
| Intentional duplicate `service_id` (`E11000`) | **PASS** | Real MongoDB `8.0.38` | Rejected with `E11000 duplicate key error collection: naavi_p644_restore.marketplace_analytics index: service_id_1`; count remained `495` (`before: 495`, `after: 495`) |
| SHA-256 checksums (`106` files) | **FAIL (`1` mismatch)** | Disk SHA-256 vs Manifest | `checksumFailures: 1` — `META MISMATCH: users` |
| All `13` unique indexes restored | **FAIL (`12/13`)** | Real MongoDB `8.0.38` | `totalRestoredUniqueIndexes: 12` — `users.email_1` missing from `users.meta.json` |

### Root Cause of the `1` Checksum & `1` Unique Index Discrepancy
`naavi-mock` contains both `users` (lowercase, with `email_1` unique index) and `Users` (capital `U`, `0` docs, `_id_` only). On Windows case-insensitive NTFS, Phase 6.3's `collections/Users.meta.json` overwrote `collections/users.meta.json`, causing `META MISMATCH: users` and dropping `users.email_1` from the restore metadata. **Backup was not modified; future exports must use case-safe filenames (e.g., collection-name hash or hex suffix).**
