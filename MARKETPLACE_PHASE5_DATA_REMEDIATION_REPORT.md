# NaaviVerse Marketplace – Phase 5: Safe Dataset Remediation & S3 Layer Classification Report

**Date:** 2026-11-27  
**Scope:** Service-delivery-based S3 layer classification fix (`S3MarketplaceService.js`), read-only MongoDB Atlas storage investigation, read-only duplicate dry-run cleanup manifest, and full regression verification.  
**Status:** Phase 5 Complete — Cleanup Manifest & Storage Recommendations Ready for Approval (No Production Data Deleted or Imported; Phase 6 not started).

---

## 1. S3 Mapping Audit

Inspected [S3MarketplaceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/S3MarketplaceService.js) and the 12 actual columns of `US_Class9_12_College_Prep_Institutions_1000_v2.xlsx`:
`ID`, `Organization Name`, `Category`, `Grade Focus`, `Services Offered`, `Headquarters (City, State)`, `US Region`, `Website`, `Target US Universities`, `Est. Annual Program Fee (USD)`, `Top-Choice Placement Rate`, `Notes & Description`.

- **Root Cause:** The Excel dataset has **no `Layer` column**, so `row["Layer"] ?? "macro"` previously defaulted all 1,000 paid records (`$4,200–$65,000`) to `layer: "macro"`. Consequently, `matchesViewTier` rejected them from `macro` (because they are paid) and `RagMarketplaceService._passesMetadataFilters` rejected them from `micro`/`nano` (`meta.layer !== stepCtx.layer`).

---

## 2. Old vs. New Layer Classification

Added `classifyS3Layer(...)` in [S3MarketplaceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/S3MarketplaceService.js):
- **Explicit `Layer`:** Respected if present in `VALID_LAYERS`.
- **Missing/Invalid Fee:** Marked `"unclassified"` (excluded from recommendations rather than guessing).
- **Free (`fee === 0`):** `"macro"`.
- **Paid (`fee > 0`):**
  - **`"nano"`:** Only when explicit 1:1 / individualized mentoring, advising, or coaching evidence is present (`1-on-1`, `private advisory`, `individualized`, `personalized`, `former deans`, `former admissions officers`, `mentorship`, `coaching`, `counseling`) paired with `mentor`/advisory/coaching role.
  - **`"micro"`:** Structured programs, test-prep platforms, boarding/prep schools (`Institution`), or educational agencies (`Distributor`), regardless of high annual tuition.
  - **Otherwise:** `"unclassified"`.

---

## 3. Classification Counts (1,000 Live S3 Records)

| Layer | Before Phase 5 | After Phase 5 |
|---|---:|---:|
| **`macro`** | 1,000 | **0** (no free S3 records) |
| **`micro`** | 0 | **748** |
| **`nano`** | 0 | **248** |
| **`unclassified`** | 0 | **4** |

---

## 4. Representative S3 Record Verification (`p5_verify_s3_layers.js` & Live E2E)

- `PrepScholar` (`vendor`, fee `$6,895`): `layer: "micro"`, `access: "Paid"`, `sourceType: "s3_excel"`
- `Phillips Exeter Academy` (`institution`, tuition `$64,000`): `layer: "micro"` *(not misclassified as Nano solely due to high tuition)*
- `Shorelight Education` (`distributor`, fee `$4,500`): `layer: "micro"`
- `Deans of Admissions` (`mentor`, fee `$25,000`): `layer: "nano"`
- `Prepory` (`mentor`, fee `$8,500`): `layer: "nano"`
- `InGenius Prep` (`mentor`, fee `$12,000`): `layer: "nano"`
- **Live Python → Node E2E (`p21_e2e.py` CASE 05, `Digital SAT Math and Reading Prep`, `micro`):** Now surfaces live S3 records `OmniPrep Ann Arbor SAT/ACT Academy` (`src=dataset:s3`, `url=True`) and `Ascend SAT/ACT Academy (Ann Arbor)` (`src=dataset:s3`, `url=True`).

---

## 5. MongoDB Storage Investigation (Read-Only)

Inspected `naavi-mock` database via `db.stats()` and `collStats`:
- **`naavi-mock` Total Usage:** `53` collections, `24,088` objects, `dataSize: 6.05 MB`, `storageSize: 5.20 MB`, `indexSize: 3.66 MB` (**`8.85 MB` total**).
- **`marketplace_items` Collection:** `2,644` documents, `avgObjSize: 512 bytes`, `dataSize: 1.292 MB`, `storageSize: 0.355 MB`, `indexSize: 0.066 MB` (`1` index: `_id_` only — no unnecessary indexes).
- **Root Cause of `516 MB / 512 MB` Atlas M0 Quota Error:** `naavi-mock` uses only `8.85 MB`; the shared Atlas M0 cluster hosts other database(s) consuming the remaining ~507 MB. Deduplicating `marketplace_items` improves recommendation quality and saves ~1 MB uncompressed (~0.27 MB on disk), but **cannot by itself resolve the 516 MB / 512 MB cluster-wide quota**. Cluster-level cleanup of large collections in other DBs or upgrading from M0 is required before bulk writes.

---

## 6. Duplicate Analysis & Cleanup Manifest Location

- **Manifest File:** [MARKETPLACE_PHASE5_DUPLICATE_CLEANUP_MANIFEST.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_DUPLICATE_CLEANUP_MANIFEST.json) (read-only dry run; zero records modified/deleted).
- **Breakdown (`2,644` MongoDB docs):**
  1. **Confirmed Exact Duplicates:** `176` groups, **`2,007` candidate duplicate records** (identical normalized `name`, `category`, `layer`, `role`, `price`, `currency`, `goal`, `features`).
  2. **Likely Duplicates Requiring Review:** `1` group, `1` candidate record (minor formatting differences).
  3. **Legitimate Separate Offerings:** `30` groups (e.g., `Edutechex` distinct tiers/programs like SAT vs AP vs Tutoring).
  4. **Insufficient Evidence:** `7` groups (records with blank descriptions/goals).

---

## 7. Estimated Storage Savings

- Removing the `2,007` confirmed exact duplicates in `marketplace_items` saves **`1,004 KB` (`0.98 MB`)** uncompressed (`~0.27 MB` compressed WiredTiger storage).

---

## 8. Files Changed

- [S3MarketplaceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/S3MarketplaceService.js) — Added and exported `classifyS3Layer`, replacing the blanket `"macro"` default.
- [p2UnifiedBridge.test.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p2UnifiedBridge.test.js) — Added Test 15 covering S3 `micro`/`nano`/`macro`/`unclassified` mapping.
- [MARKETPLACE_PHASE5_DUPLICATE_CLEANUP_MANIFEST.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_DUPLICATE_CLEANUP_MANIFEST.json) — Read-only duplicate dry-run manifest.

---

## 9. Regression Results (After Final Edits)

| Suite | Result |
|---|---|
| `careers-backend-node-v.1/tests/p2UnifiedBridge.test.js` | **PASS (15/15)** |
| `careers-backend-node-v.1/tests/p0Security.test.js` | **PASS** |
| `careers-backend-node-v.1/tests/p6MarketplaceAdminIntelligence.test.js` | **PASS (14/14)** |
| `careers-backend-node-v.1/tests/p7MarketplaceTransactions.test.js` | **PASS (17/17)** |
| `careers-backend-node-v.1/tests/p8PartnerManagement.test.js` | **PASS (20/20)** |
| `p5_verify_s3_layers.js` (Live S3 counts & reps) | **PASS (`nano=248, micro=748, unclassified=4`)** |
| `p252_admin_auth_audit.py` | **PASS (8 security scenarios + 14 routes)** |
| `p21_e2e.py` | **PASS (12/12 HTTP 200; live S3 surfacing in CASE 05)** |
| `navi-agent/frontend` `npm run build` | **PASS (262 modules)** |

*(Note: MongoDB Atlas M0 write-quota `516 MB / 512 MB` remains an external infrastructure limitation for any live DB write operations.)*

---

## 10. Remaining Risks & Infrastructure Requirements (Awaiting Approval)

1. **MongoDB Atlas M0 Quota (`516 MB / 512 MB`):** Cluster-wide storage cleanup (inspecting/pruning other databases on the M0 cluster) or tier upgrade is required before executing the duplicate cleanup or importing Phase 4 curated datasets.
2. **Duplicate Cleanup Approval:** Review [MARKETPLACE_PHASE5_DUPLICATE_CLEANUP_MANIFEST.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_DUPLICATE_CLEANUP_MANIFEST.json) before approving deletion/archival of the `2,007` exact-duplicate `marketplace_items` records.
3. **Unconfigured Price Thresholds:** `NAAVI_MICRO_MAX_PRICE_*` and `NAAVI_NANO_MIN_PRICE_*` remain unset pending approval.
