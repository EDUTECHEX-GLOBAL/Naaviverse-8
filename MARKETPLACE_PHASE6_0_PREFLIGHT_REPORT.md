# NaaviVerse Marketplace – Phase 6.0: Controlled Data Remediation Preflight Report

**Date:** 2026-11-27  
**Mode:** Strictly Read-Only Preflight Audit (zero MongoDB writes/deletes/merges/migrations, zero S3 updates, zero production code changes; Phase 6 execution and Phase 7 not started)

---

## 1. Deliverables & Files Inspected / Created

**Inspected:**
- [MARKETPLACE_PHASE5_1_RECONCILED_DUPLICATE_MANIFEST.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_1_RECONCILED_DUPLICATE_MANIFEST.json)
- [MARKETPLACE_PHASE5_1_NANO_CLASSIFICATION_AUDIT.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_1_NANO_CLASSIFICATION_AUDIT.json)
- [MARKETPLACE_PHASE5_1_RECONCILIATION_REPORT.md](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_1_RECONCILIATION_REPORT.md)
- [MARKETPLACE_PHASE5_2_REGRESSION_REPAIR_REPORT.md](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_2_REGRESSION_REPAIR_REPORT.md)
- Live MongoDB `naavi-mock` (`53` collections, `24,088` objects) and live AWS S3 `navvi-edutechex/US_Class9_12_College_Prep_Institutions_1000_v2.xlsx` (`1,000` records).

**Created:**
1. [MARKETPLACE_PHASE6_0_MONGODB_CLEANUP_PREFLIGHT.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_0_MONGODB_CLEANUP_PREFLIGHT.json)
2. [MARKETPLACE_PHASE6_0_S3_CLASSIFICATION_PREFLIGHT.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_0_S3_CLASSIFICATION_PREFLIGHT.json)
3. [MARKETPLACE_PHASE6_0_REFERENCE_MIGRATION_PLAN.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_0_REFERENCE_MIGRATION_PLAN.json)
4. [MARKETPLACE_PHASE6_0_ATLAS_STORAGE_INVESTIGATION.md](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_0_ATLAS_STORAGE_INVESTIGATION.md)
5. [MARKETPLACE_PHASE6_0_PREFLIGHT_REPORT.md](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_0_PREFLIGHT_REPORT.md)

---

## 2. Phase 5.1 vs. Live Verification Counts

### A. MongoDB Duplicate Cleanup Preflight (`marketplace_items`: `2,644` docs)

| Category | Phase 5.1 Expected | Live Verified (Phase 6.0) | Discrepancies |
|---|---:|---:|---|
| Confirmed Safe Duplicate Groups | 173 | **173** | `0` |
| Confirmed Safe Duplicate Candidates | 1,837 | **1,837** | `0` |
| Candidates with External References | 164 | **164** | `0` |
| Total External Reference Occurrences | 167 | **167** | `0` |
| Likely Duplicates Requiring Manual Review | 4 | **4** | `0` |
| Legitimate Separate Offering Groups | 27 | **27** | `0` |
| Insufficient Evidence Groups | 11 | **11** | `0` |
| Missing / Inactive Canonicals | — | **0 / 0** | All 173 canonicals exist and are active |
| Missing Candidates / Changed Fields / New Refs | — | **0 / 0 / 0** | Zero drift since Phase 5.1 |

- **Estimated Storage Impact (Safe Cleanup of `1,837` records):** `940,544` bytes (`0.897 MB`) uncompressed; `~258,650` bytes (`0.247 MB`) WiredTiger compressed (`ratio: 0.275`). Deleting records marks WiredTiger space reusable internally and does not immediately shrink Atlas disk usage.

### B. Cross-Collection Reference Migration Plan (`164` Candidate IDs / `167` References)

- **Referencing Collections:**
  - `marketplace_analytics::service_id`: `164` references
  - `payments::productId`: `2` references
  - `platformsubscriptions::productId`: `1` reference
- **Migration Safety:** `0` blockers — all `164` canonicals exist, are active, and match their candidate payloads across all meaningful fields. **Execution rule:** References must be migrated to `canonicalId` before archiving or deleting any of these `164` candidate IDs.

### C. S3 Nano Classification Preflight (`1,000` Records)

| Layer | Before (Live Phase 5) | After (Proposed Strict Audit) | Discrepancies vs Phase 5.1 |
|---|---:|---:|---|
| `macro` | 0 | **0** | `0` |
| `micro` | 748 | **748** | `0` |
| `nano` | 248 | **61** | `0` (explicit `1-on-1` evidence verified) |
| `unclassified` | 4 | **191** (`187` proposed + `4` existing) | `0` |

- **Flagged Micro `Mentor Network / Advisory` records (`2`):** `s3_mkt_11` (`Quad Education Group`, `$9,000`) and `s3_mkt_37` (`Pioneer Academics`, `$6,850`).
- **Existing Unclassified records (`4`):** `s3_mkt_10` (`Solomon Admissions Consulting`), `s3_mkt_15` (`Ivy Coach`), `s3_mkt_16` (`Admissionado`), `s3_mkt_38` (`Lumiere Education`).
- All source IDs, original categories, prices, currencies (`USD`), URLs, and provenance remain preserved in [MARKETPLACE_PHASE6_0_S3_CLASSIFICATION_PREFLIGHT.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_0_S3_CLASSIFICATION_PREFLIGHT.json).

---

## 3. Protected & Manual-Review Records (Must Remain Untouched)

- `4` candidates in `likelyDuplicatesRequiringManualReview` (`coursera data science specialization` variant, `iit hyderabad foundation program` University variant, `academic writing course` `$49` Course variant, `college board` SAT resources variant)
- `27` `legitimateSeparateOfferings` groups
- `11` `insufficientEvidence` groups
- `164` referenced candidates until reference migration succeeds

---

## 4. GO / NO-GO Recommendations by Remediation Category

| Remediation Category | Recommendation | Rationale |
|---|---|---|
| **1. MongoDB Safe Duplicate Archival/Cleanup (`1,837` records)** | **GO (with backup/archive-first)** | Zero discrepancies, zero external references, all 173 canonicals active and verified. |
| **2. Cross-Collection Reference Migration (`164` IDs / `167` refs)** | **GO (staged transaction / backup-first)** | Zero blockers (`164/164` canonicals active & identical); must run before deleting those 164 IDs. |
| **3. Manual Review / Legitimate / Insufficient Groups (`4` + `27` + `11`)** | **NO-GO (Hold)** | Requires human editorial sign-off; do not automate deletion. |
| **4. S3 Strict Nano Reclassification (`187` `nano` → `unclassified`)** | **GO (upon approval of `classifyS3Layer` tightening)** | All 61 strict Nano and 187 Unclassified proposals verified with zero discrepancies; preserves all 1,000 records' metadata. |
| **5. Atlas `516 MB` Quota Remediation via Duplicate Cleanup** | **NO-GO (Not Applicable)** | Cluster `cluster0.o9lpe.mongodb.net` visible DBs total `10 MB`; `marketplace_items` is `0.42 MB`. Inspect Atlas Cloud Manager UI/billing separately. |

---

## 5. Regression Verification

All checks were run against the unchanged Phase 5.2 codebase:

| Check | Outcome | Exact Details |
|---|---|---|
| `p2UnifiedBridge.test.js` | **PASS (`15/15`)** | All 15 bridge, relevance, dedup, currency & S3 layer tests passed (`BypassSandbox: true` for live S3). |
| `p0Security.test.js` | **PASS** | SSRF blocking, 401/403/200 auth, rate limiting (429), Macro/Micro gating, and error masking passed (`BypassSandbox: true` for live S3). |
| `p6MarketplaceAdminIntelligence.test.js` | **PASS (`14/14`)** | All 14 admin & partner intelligence tests passed (`BypassSandbox: true` for live S3). |
| `p7MarketplaceTransactions.test.js` | **PASS (`17/17`)** | All 17 transactions, payments, webhooks & credits tests passed. |
| `p8PartnerManagement.test.js` | **PASS (`20/20`)** | All 20 partner management & commission tests passed. |
| `p5_verify_s3_layers.js` | **PASS** | Live S3 counts verified: `{"nano":248,"micro":748,"unclassified":4}`. |
| `p252_admin_auth_audit.py` | **PASS** | All 8 admin authorization security scenarios & 14 direct route checks passed (`uvicorn` on `127.0.0.1:8002`). |
| `p21_e2e.py` | **PASS (`12/12` HTTP 200)** | All 12 cases returned `status=ok`, including live `dataset:s3` results in `CASE 05` (`node_e2e_server.js` on `127.0.0.1:4599`). |
| `navi-agent/frontend` `npm run build` | **PASS (`262` modules)** | `vite build` succeeded in `12.33s`. |

**Final Restriction:** Preflight audit complete. Waiting for explicit user approval before executing any MongoDB cleanup, reference migration, or S3 classification updates.
