# NaaviVerse Marketplace – Phase 6.1: S3 Backup Verification & Rollback Procedure

**Date:** 2026-11-27  
**S3 Source:** `s3://navvi-edutechex/US_Class9_12_College_Prep_Institutions_1000_v2.xlsx` (`ap-south-1`)

---

## 1. Pre-Change Backup Verification

Because `US_Class9_12_College_Prep_Institutions_1000_v2.xlsx` contains no `Layer` column and all layer classification is centralized in `classifyS3Layer()` inside [S3MarketplaceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/S3MarketplaceService.js), the raw S3 Excel object was preserved untouched and a full byte-for-byte backup was captured and verified prior to any code edit:

| Verification Field | Observed Value |
|---|---|
| S3 Bucket / Key | `navvi-edutechex` / `US_Class9_12_College_Prep_Institutions_1000_v2.xlsx` |
| S3 Region | `ap-south-1` |
| S3 `ETag` | `"697a4f2dbbeb22dcc1041056ef797d4b"` |
| S3 `ContentLength` | `115,026` bytes |
| S3 `LastModified` | `2026-11-25T05:27:25.000Z` |
| Local Backup Path | [US_Class9_12_College_Prep_Institutions_1000_v2.pre_p61_backup.xlsx](file:///C:/Users/Dell/Naaviverse-8/backups/US_Class9_12_College_Prep_Institutions_1000_v2.pre_p61_backup.xlsx) |
| Backup `MD5` | `697a4f2dbbeb22dcc1041056ef797d4b` (matches S3 `ETag`) |
| Backup `SHA-256` | `ab4de6a7f3215c3d7309a5aff71d10588f768dba62b9ab43fca09acc10726d35` |
| Read-Back `SHA-256` Match | `true` |
| Parsed Sheets | `Executive Summary`, `US Prep Directory (1000)` (`1,001` rows, `1,000` valid records) |

---

## 2. Rollback Procedure

1. **Classification Logic Rollback (Instant):**
   - Revert `classifyS3Layer()` in [S3MarketplaceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/S3MarketplaceService.js) (and Test 15 in [p2UnifiedBridge.test.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p2UnifiedBridge.test.js)) via `git checkout` or restoring the previous `hasExplicitOneOnOne` and `isStructuredProgramOrInstitution` expressions.
   - Restart or call `POST /api/marketplace/s3/refresh` (admin-authenticated) to clear the 15-minute in-memory S3 dataset cache.
2. **S3 Source Object Rollback (If ever needed):**
   - Upload [US_Class9_12_College_Prep_Institutions_1000_v2.pre_p61_backup.xlsx](file:///C:/Users/Dell/Naaviverse-8/backups/US_Class9_12_College_Prep_Institutions_1000_v2.pre_p61_backup.xlsx) back to `s3://navvi-edutechex/US_Class9_12_College_Prep_Institutions_1000_v2.xlsx` and verify `ETag === "697a4f2dbbeb22dcc1041056ef797d4b"`.
