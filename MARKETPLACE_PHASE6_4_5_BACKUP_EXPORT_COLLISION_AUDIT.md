# NaaviVerse Marketplace – Phase 6.4.5: Backup Export Collision Audit

**Date:** 2026-12-01  
**Audited Script:** `scratch/p63_backup_and_verify.js`  
**Original Phase 6.3 Backup:** `C:\Users\Dell\NaaviVerse_Backups\naavi-mock_2026-11-27T12-52-25-974Z` (preserved untouched)

---

## 1. Root Cause Analysis

- Phase 6.3 generated filenames directly from collection names (`collections/${colName}.ejson` and `collections/${colName}.meta.json`).
- Across all `53` collections in `naavi-mock`, case-insensitive grouping found **one** collision pair: **`["users", "Users"]`**.
- On Windows case-insensitive NTFS, sorting `colInfos` alphabetically wrote `Users.meta.json` (`1` index: `_id_`) **after** `users.meta.json` (`2` indexes: `_id_`, `email_1`), silently overwriting `users.meta.json` and causing `META MISMATCH: users` and `12/13` unique indexes during Phase 6.4.4 restore.
