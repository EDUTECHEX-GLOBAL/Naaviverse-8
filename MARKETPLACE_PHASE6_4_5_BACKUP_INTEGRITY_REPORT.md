# NaaviVerse Marketplace – Phase 6.4.5: Backup Integrity Report

**Date:** 2026-12-01  
**New Case-Safe Backup Directory:** `C:\Users\Dell\NaaviVerse_Backups\naavi-mock_p645_2026-12-01T06-57-00-177Z`  
**Original Phase 6.3 Backup:** `C:\Users\Dell\NaaviVerse_Backups\naavi-mock_2026-11-27T12-52-25-974Z` (untouched)

---

## Integrity Verification Summary

- **Collections Live vs. Backed Up:** `53` / `53`
- **Distinct Case-Insensitive Files:** `106` (`53` `.ejson` + `53` `.meta.json`, `0` collisions)
- **Documents Live vs. Verified on Read-Back:** `24,090` / `24,090` (`0` BSON `EJSON` round-trip mismatches)
- **Total EJSON Size:** `8,659,075` bytes
- **Unique Indexes Preserved:** `13` / `13`
  - `users`: `users__7dfb4cf67742.meta.json` (`indexCount: 2`, `uniqueIndexes: ["email_1"]`)
  - `Users`: `Users__6b0cc904d081.meta.json` (`indexCount: 1`, `uniqueIndexes: []`)
- **SHA-256 Checksum Failures on Restore Verification:** **`0`** (`106/106` files matched)
