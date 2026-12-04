# NaaviVerse Marketplace – Phase 5.1: Duplicate Manifest Reconciliation & Nano Classification Audit Report

**Date:** 2026-11-27  
**Mode:** Strictly Read-Only Audit & Reconciliation (zero MongoDB writes, deletions, archival, merging, imports, or Atlas config changes; Phase 6 not started)  
**Deliverables:**
- [MARKETPLACE_PHASE5_1_RECONCILED_DUPLICATE_MANIFEST.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_1_RECONCILED_DUPLICATE_MANIFEST.json)
- [MARKETPLACE_PHASE5_1_NANO_CLASSIFICATION_AUDIT.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_1_NANO_CLASSIFICATION_AUDIT.json)
- [MARKETPLACE_PHASE5_1_RECONCILIATION_REPORT.md](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_1_RECONCILIATION_REPORT.md)

---

## 1. Original vs. Reconciled Duplicate Counts (`marketplace_items`)

All `2,644` documents in `naavi-mock.marketplace_items` (`avgObjSize: 512 bytes`) were re-audited using full meaningful-field comparison (excluding `_id`, `createdAt`, `updatedAt`, `__v`) and cross-collection reference checks, with **zero overlapping record IDs** across reconciled sections.

| Metric | Phase 5 Original | Phase 5.1 Reconciled | Notes |
|---|---:|---:|---|
| Confirmed Safe Duplicate Groups | 176 | **173** | Zero external refs, zero extra candidate fields, canonical & candidates verified to exist |
| Confirmed Safe Duplicate Candidates | 2,007 | **1,837** | Safe for future archival/deletion (est. `919 KB` / `0.897 MB` uncompressed) |
| Records with External References / Dependencies | *(not checked)* | **164** | Exact payload matches referenced by `marketplace_analytics`, `payments`, or `platformsubscriptions`; **blocked** until references are migrated |
| Likely Duplicates Requiring Manual Review | 1 group (1 candidate) | **4 groups (4 candidates)** | Minor role/category/price-string/wording differences (e.g., Coursera Data Science, IIT Hyderabad) |
| Legitimate Separate Offering Groups | 30 | **27** | Distinct tiers, prices, universities, degrees, or offerings |
| Insufficient Evidence Groups | 7 | **11** | Missing/blank `goal`, `features`, or `description` metadata |
| Overlapping `normalizedName`s Across Sections | 5 | **0** | All 5 conflicts resolved |
| Overlapping Record IDs Across Sections | 8 | **0** | Disjoint classification sets |
| Large Groups (60+ candidates) | *(not broken out)* | **24** | Repeated batch-seeding runs (`ObjectId` clusters in `2026-07-28T07/08` and `2026-09-09T04/05`) |

---

## 2. Classification Conflicts & Their Resolution

Phase 5 placed canonical `_id`s of exact-duplicate sub-groups into `legitimateSeparateOfferings`, `likelyDuplicatesRequiringReview`, or `insufficientEvidence` whenever multiple distinct signatures shared a `normalizedName`. All 5 conflicts (`8` overlapping `_id`s) are resolved in `MARKETPLACE_PHASE5_1_RECONCILILED_DUPLICATE_MANIFEST.json`:

1. **`coursera data science specialization`** (`6` docs; Phase 5 overlap IDs: `6a685ff1639385f167af4dc5`, `6a685ff1639385f167af4dd0`)
   - **Finding:** 3 docs have `name: "Coursera Data Science Specialization"`, `category: "vendor"`, `role: "Platform"`, `cost: "Paid, $49-$79 per month"`; 3 docs have `name: "Coursera: Data Science Specialization"`, `category: "distributor"`, `role: "Course"`, `cost: "$39-$79 per month"`.
   - **Resolution:** Within each variant, the 2 exact duplicates stay in exact-duplicate/dependency buckets; the 2 variant canonicals are reclassified to **`likelyDuplicatesRequiringManualReview`** (same Coursera specialization with conflicting metadata, not two independent offerings).
2. **`iit hyderabad foundation program`** (`69` docs; Phase 5 overlap IDs: `6a685ff1639385f167af4dd6`, `6a6896053557024a2db976ac`)
   - **Finding:** 67 docs have `role: "Institute"`, `features: "Register for the online weekend lectures."`; 2 docs have `role: "University"`, `features: "Register for online weekend lectures."` — all `$150`, `institution`, `micro`.
   - **Resolution:** 66 + 1 exact duplicates remain in exact-duplicate/dependency buckets; the 2 variant canonicals are reclassified to **`likelyDuplicatesRequiringManualReview`** (same program, minor `role` and `"the "` phrasing difference).
3. **`university alumni mentorship circle`** (`6` docs; Phase 5 overlap IDs: `6a6896053557024a2db976b8`, `6a7df6fcb19e0eadfb6d6c58`)
   - **Finding:** 3 docs target `Master's • Data Science • University of Michigan • USA`; 3 docs target `Bachelor's • Economics • University of Toronto • Canada`.
   - **Resolution:** Each variant has 2 exact duplicates; the 2 canonicals are genuinely distinct and belong in **`legitimateSeparateOfferings`**.
4. **`academic writing course`** (`4` docs; Phase 5 overlap ID: `6a9fbff6e90c4ce2f6dce3a9`)
   - **Finding:** 2 exact `$49` `Platform` docs (`"Certified writing skills"`), 1 distinct `$180` `Course` (`"Advanced writing techniques"`), and 1 `$49` `Course` (`"Improves writing skills"`).
   - **Resolution:** The 1 exact `$49` duplicate is in confirmed safe duplicates; distinct offerings remain in **`legitimateSeparateOfferings`** (with the `$49` `Platform` vs `Course` pair flagged for review).
5. **`college board`** (`4` docs; Phase 5 overlap ID: `6ab6521fef3e62c937a195d1`)
   - **Finding:** 2 exact `Free`/`macro` docs (`"Official SAT provider"`), 1 `Free`/`macro` variant (`"Official SAT resources."`), and 1 `$1,200`/`nano` doc with empty `goal` and `features`.
   - **Resolution:** 1 exact duplicate in confirmed safe duplicates; variant canonicals remain in **`insufficientEvidence`** pending manual review of the `$1,200`/`nano` record.

---

## 3. Cross-Collection Dependency Findings (`naavi-mock`)

All `52` other collections in `naavi-mock` (`24,088` total objects across the DB) were scanned in full for both `ObjectId` and string references to any `marketplace_items._id`.

- **Total references to any `marketplace_items._id`:** `513`
- **References to duplicate candidate IDs:** `167` references across **`164` unique candidate IDs**

| Collection & Field | Total Refs | Candidate Refs | Canonical Replacement Safe? |
|---|---:|---:|---|
| `marketplace_analytics::service_id` | 437 | **164** | Yes — exact payload match, zero extra candidate fields (requires migration before deletion) |
| `payments::productId` | 19 | **2** | Yes — exact payload match, zero extra candidate fields (requires migration before deletion) |
| `platformsubscriptions::productId` | 11 | **1** | Yes — exact payload match, zero extra candidate fields (requires migration before deletion) |
| `marketplace_replacement_requests::*` | 18 | 0 | N/A |
| `career_steps::*` | 28 | 0 | N/A |

All `164` referenced candidate IDs are isolated in `recordsWithExternalReferencesOrDependencies` inside [MARKETPLACE_PHASE5_1_RECONCILED_DUPLICATE_MANIFEST.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_1_RECONCILED_DUPLICATE_MANIFEST.json) and **must not be deleted** until foreign references are migrated to their `canonicalId` (or kept untouched).

---

## 4. Large Duplicate-Group Analysis (60+ Candidates)

There are **`24` large exact-duplicate groups** (each with `63` to `68` duplicate candidates, e.g., `columbia high school summer program` with `68`, `sat group coaching session` with `66`, `iit hyderabad foundation program` with `66`).
- **Seeding Pattern:** `ObjectId` creation-hour distributions show identical payloads repeatedly batch-seeded across import runs under `pathengine.admin@gmail.com` (for example, `sat group coaching session`: `2026-07-28T07` [33], `2026-07-28T08` [11], `2026-09-09T04` [12], `2026-09-09T05` [11]).
- **Safety Note:** Timestamp differences alone were not used to justify deletion; every record in these 24 groups was verified field-by-field, and any candidate with an external reference (e.g., `7` of `66` candidates in `sat group coaching session`) was moved to `recordsWithExternalReferencesOrDependencies`.

---

## 5. S3 Nano Classification Audit (`US_Class9_12_College_Prep_Institutions_1000_v2.xlsx`)

Inspecting `classifyS3Layer()` in [S3MarketplaceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/S3MarketplaceService.js) shows it currently grants `nano` when `rawCategory`/`mappedCategory` is mentor/advisory AND `deliveryText` matches broad terms (`mentorship`, `coaching`, `advising`, `counseling`, `former admissions officers`).

Applying the strict Phase 5.1 rule (**explicit evidence of individualized `1-on-1` / `1:1` / `one-on-one` / `individualized` delivery**, not general mentorship/counseling or `mentor` category):

| Audit Category | Count | Details |
|---|---:|---|
| Phase 5 `nano` records audited | **248** | All `248` have `originalCategory: "Mentor Network / Advisory"` |
| **Confirmed Strict `nano`** | **61** | Explicit `1-on-1` evidence in `Services Offered` / `Notes & Description` (including `58` `"Former Admissions Officer 1-on-1 Counseling & Essay Strategy"`, `"1-on-1 Former Admissions Officer Counseling, Interview Prep"`, `"1-on-1 PhD Research Mentorship, Passion Projects for Admissions"`, etc.) |
| **Proposed `unclassified` (pending delivery evidence)** | **187** | General mentorship/research/profile-building wording (`"pairing Grades 9-12 students with former admissions officers and university research mentors"`, `"STEM Olympiad, Capstone Research & Ivy League Alumni Mentorship"`, `"PhD-Guided Academic Research..."`, etc.) without explicit `1-on-1` delivery proof |
| **Micro spot-check (`748` records)** | **748** | `2` `Mentor Network / Advisory` records (`s3_mkt_11` `Quad Education Group` `$9,000`; `s3_mkt_37` `Pioneer Academics` `$6,850` credit-bearing online research institute) flagged for confirmation |
| **Unclassified spot-check (`4` records)** | **4** | `s3_mkt_10` `Solomon Admissions Consulting`, `s3_mkt_15` `Ivy Coach`, `s3_mkt_16` `Admissionado`, `s3_mkt_38` `Lumiere Education` remain `unclassified` |

Production `classifyS3Layer()` was **not** modified in this phase; the full per-record audit is in [MARKETPLACE_PHASE5_1_NANO_CLASSIFICATION_AUDIT.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_1_NANO_CLASSIFICATION_AUDIT.json).

---

## 6. Atlas Storage Findings & Limitations

Read-only `dbStats` and `admin.command({ listDatabases: 1 })` on `cluster0.o9lpe.mongodb.net`:

- **`naavi-mock` `dbStats`:** `53` collections, `24,088` objects, `dataSize: 6,347,512 bytes` (`6.05 MB`), `storageSize: 5,447,680 bytes` (`5.20 MB`), `indexSize: 3,833,856 bytes` (`3.66 MB`), total `8.85 MB`.
- **`marketplace_items` `collStats`:** `2,644` docs, `dataSize: 1.292 MB`, `storageSize: 0.355 MB`, `indexSize: 0.066 MB`.
- **Cluster-level `listDatabases` (`cluster0.o9lpe.mongodb.net`):**
  - `naavi-mock`: `9,281,536 bytes` (`8.85 MB`)
  - `assessaai-admin`: `974,848 bytes` (`0.93 MB`)
  - `NaaviVerse`: `241,664 bytes` (`0.23 MB`)
  - `TestWebNaavi`: `139,264 bytes` (`0.13 MB`)
  - `nvestportal`: `49,152 bytes` (`0.05 MB`)
  - `admin` / `local`: `0 bytes` reported
  - **Cluster `totalSize`:** `10,686,464 bytes` (`10 MB`)
- **Limitation & Conclusion:** On `cluster0.o9lpe.mongodb.net`, total visible database storage across all 7 databases is only **`10 MB`**, not `516 MB / 512 MB`. Therefore, **duplicate cleanup (`~0.897 MB` uncompressed / `~0.25 MB` compressed) cannot be claimed to resolve a `516 MB / 512 MB` Atlas quota** (which may originate from a different cluster, historical snapshot, or Atlas-internal `local`/oplog accounting not exposed via `listDatabases`).

---

## 7. Actionable Summary for Approval

- **Eligible for future cleanup (only after explicit Phase 6 approval):** `1,837` candidate IDs in `confirmedSafeDuplicateCandidates` inside [MARKETPLACE_PHASE5_1_RECONCILED_DUPLICATE_MANIFEST.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_1_RECONCILED_DUPLICATE_MANIFEST.json).
- **Must remain untouched pending migration or manual review:**
  - `164` candidate IDs in `recordsWithExternalReferencesOrDependencies`
  - `4` candidate IDs in `likelyDuplicatesRequiringManualReview`
  - All records in `legitimateSeparateOfferings` (`27` groups) and `insufficientEvidence` (`11` groups)
  - All `187` S3 `nano` -> `unclassified` proposals in [MARKETPLACE_PHASE5_1_NANO_CLASSIFICATION_AUDIT.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_1_NANO_CLASSIFICATION_AUDIT.json) until approved.

---

## 8. Regression Verification

All checks were run against the unchanged Phase 5 codebase:

| Check | Outcome | Exact Details |
|---|---|---|
| `p6MarketplaceAdminIntelligence.test.js` | **PASS (14/14)** | All 14 admin & partner intelligence tests passed (`BypassSandbox: true` for S3). |
| `p7MarketplaceTransactions.test.js` | **PASS (17/17)** | All 17 transactions, payments, webhooks & credits tests passed. |
| `p8PartnerManagement.test.js` | **PASS (20/20)** | All 20 partner management & commission tests passed. |
| `p5_verify_s3_layers.js` | **PASS** | `{"nano":248,"micro":748,"unclassified":4}` verified on live S3 dataset (`1,000` records). |
| `p252_admin_auth_audit.py` | **PASS** | All 8 admin authorization security scenarios & 14 direct route checks passed against live `uvicorn` (`8002`). |
| `p21_e2e.py` | **PASS (12/12)** | All 12 cases returned `http=200 status=ok` against live `node_e2e_server.js` (`4599`) + S3 + MongoDB (`CASE 05` returned live `dataset:s3` records). |
| `navi-agent/frontend` `npm run build` | **PASS** | `vite build` succeeded (`262` modules transformed in `22.81s`). |
| `p2UnifiedBridge.test.js` | **12 passed, 3 failed** | Passed: Tests 1–5, 7–11, 13, 15. Failed: Test 6 (`assert.ok(!firstIds.includes(r.id))` under 2000ms external verification timeout), Test 12 (`request is not defined`), Test 14 (`request is not defined`). |
| `p0Security.test.js` | **FAILED at line 232** | `validRec.body.recommendations.length > 0` failed because `External verification exceeded 2000ms budget; returning 0 dataset matches` for `{ title: "Digital SAT Prep", layer: "macro" }`. |

No production data, MongoDB collections, S3 mappings, ranking rules, or pricing thresholds were modified in Phase 5.1. Waiting for explicit approval before any Phase 6 cleanup operation.
