# NaaviVerse Marketplace – Phase 6.3: MongoDB Backup Integrity Report

**Date:** 2026-11-27  
**Mode:** Read-Only Export & Verification (zero production MongoDB writes, updates, deletions, or schema changes)

---

## 1. Backup Metadata & Method

| Property | Observed Value |
|---|---|
| Database Name | `naavi-mock` |
| Backup Method | `mongodb-driver-ejson-relaxed-false` (`EJSON.stringify` / `EJSON.parse` with `{ relaxed: false }`) |
| Driver Versions | `mongoose: 7.8.11`, `mongodb: 5.9.2` |
| Backup Timestamp | `2026-11-27T12:52:25.974Z` (`generatedAt: 2026-11-27T12:52:31.782Z`) |
| Backup Directory (Outside Tracked Repo) | `C:\Users\Dell\NaaviVerse_Backups\naavi-mock_2026-11-27T12-52-25-974Z` |
| Manifest File (Metadata Only, Zero PII) | [MARKETPLACE_PHASE6_3_BACKUP_MANIFEST.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_3_BACKUP_MANIFEST.json) |

`mongodump` / `mongorestore` were not installed in the environment, so a lossless logical backup using the `mongodb` / `bson` driver's Extended JSON (`{ relaxed: false }`) was executed, preserving `ObjectId`, `Date`, `Decimal128`, `Binary`, `Int32`, `Null`, missing-field distinctions, collection options/validators, and all index definitions.

---

## 2. Integrity Verification Results

- **Collections Live vs. Backed Up:** `53` / `53` (`100%`)
- **Documents Live vs. Verified on Read-Back:** `24,088` / `24,088` (`100%`)
- **Total EJSON Data Size:** `8,658,608` bytes (`~8.26 MB`) across `53` `.ejson` files + `53` `.meta.json` files
- **Unique Indexes Preserved:** `13` unique indexes across collections (including `marketplace_analytics.service_id_1`, `admins.email_1`, `adminusers.email_1`, etc.)
- **BSON Round-Trip Parity (`EJSON.parse` -> `EJSON.stringify`):** `0` mismatches across all `24,088` documents (`roundTripBsonMismatches: 0`)
- **SHA-256 Checksums:** Computed and recorded for all `106` backup files (`53` `.ejson` + `53` `.meta.json`) in [MARKETPLACE_PHASE6_3_BACKUP_MANIFEST.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_3_BACKUP_MANIFEST.json).

---

## 3. Backup Safety & Isolation

- **Outside Git Repository:** Stored under `C:\Users\Dell\NaaviVerse_Backups\naavi-mock_2026-11-27T12-52-25-974Z` (`outsideTrackedRepo: true`); never committed to Git.
- **No Existing Backups Overwritten:** Timestamped folder preserves all prior backups (e.g., S3 backup in `backups/`).
- **Credentials & PII Protection:** No connection strings, passwords, or personal/payment document contents appear in logs or deliverables.
- **ACL Note:** `icacls` modification from the sandbox returned `Access is denied` because `C:\Users\Dell\NaaviVerse_Backups` resides outside the workspace under the user profile directory (`C:\Users\Dell`), which already inherits owner-scoped Windows user-profile ACLs.
