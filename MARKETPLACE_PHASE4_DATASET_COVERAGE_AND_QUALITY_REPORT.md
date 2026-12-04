# NaaviVerse Marketplace – Phase 4: Dataset Coverage, Quality & Resource Curation Report

**Date:** 2026-11-27  
**Scope:** Read-only inventory audit of MongoDB (`marketplace_items`) and AWS S3 (`navvi-edutechex`), 16-topic coverage gap analysis, metadata quality & duplicate audit, controlled curation workflow design, and ingestion/storage recommendations.  
**Status:** Phase 4 Audit & Design Complete — Awaiting Approval Before Importing Any New Data (Phase 5 not started).

---

## 1. Existing Dataset Inventory (Verified Read-Only)

| Source | Total Records | Notes |
|---|---|---|
| **MongoDB `marketplace_items`** | **2,644** | Primary source currently surfacing in live Marketplace recommendations. |
| **AWS S3 (`navvi-edutechex / US_Class9_12_College_Prep_Institutions_1000_v2.xlsx`)** | **1,000** | US Class 9–12 college-prep institutions & counselors (`0` duplicates, `100%` URLs). |
| **Combined Dataset Total** | **3,644** | Plus step-embedded `Generated` guidance (`macro_view.marketplace`) & 2s-budgeted `External` verification. |

---

## 2. Category-Wise Resource Coverage (Inferred Content Categories)

| Naavi Content Category | MongoDB (`2,644`) | S3 (`1,000`) | Observations |
|---|---:|---:|---|
| **Academics (`academic`)** | 2,047 | 477 | Dominant category (SAT, AP, US admissions, university courses). |
| **School K-12 (`school_k12`)** | 507 | 136 | S3 rows are US Grades 9–12 high schools/prep; very few Indian/CBSE/middle-school records. |
| **Jobs & Careers (`jobs`)** | 84 | 1 | Sparse compared to Academics; mostly Python/CS/System Design/Mock Interview items. |
| **Non-Academic Counselling / Mental Health (`non_academic`)** | 6 | 386* | *All 386 S3 hits are US college admissions counseling (\$4,200–\$65,000), not mental health/burnout. |

**Partner Category Breakdown:**
- **MongoDB:** `vendor: 727`, `mentor: 659`, `institution: 630`, `distributor: 628` (across 37 distinct `role` strings).
- **S3:** `mentor: 254`, `institution: 253`, `vendor: 252`, `distributor: 241`.

---

## 3. Macro / Micro / Nano Coverage & Critical S3 Layer Mismatch

| Layer | MongoDB (`2,644`) | S3 (`1,000`) |
|---|---:|---:|
| **`macro` (Free / Awareness)** | 1,030 (`974` free) | **1,000** (`0` free; fees \$4,200–\$65,000) |
| **`micro` (Structured Paid)** | 865 | **0** |
| **`nano` (Premium / 1:1)** | 749 | **0** |

**Verified Root-Cause Finding:** All 1,000 S3 Excel records have `layer: "macro"` AND paid fees (`$4,200–$65,000`). Because `RagMarketplaceService._passesMetadataFilters` enforces `meta.layer === stepCtx.layer` and `MarketPlaceController.matchesViewTier` rejects paid items from `macro`, **S3 records are filtered out of `macro` (because they are paid) AND filtered out of `micro`/`nano` (because `layer === "macro"`).**

---

## 4. Missing-Resource Analysis (16 Priority Topics)

| Category | Priority Topic | Raw Matches (Mongo / S3) | Gap Root Cause |
|---|---|---|---|
| **Academics** | Data Structures & Algorithms | 3 / 0 | Missing `micro`/`nano` depth (`macro` only). |
| **Academics** | AP Physics | 4 / 0 | Missing `nano` 1:1 AP Physics mentors. |
| **Academics** | SAT Mathematics | 87 / 1 | Covered in `macro`/`micro`; S3 blocked by layer mismatch. |
| **Academics** | US College Admissions | 183 / 291 | Mongo covered; 291 S3 records blocked by `layer: "macro"` + paid mismatch. |
| **Jobs & Careers** | Data Analyst Resume & Portfolio | 13 / 0 | Tangential coding hits only; missing dedicated Data Analyst portfolio/resume reviews. |
| **Jobs & Careers** | System Design | 4 / 0 | Exists (`System Design Handbook by Alex Xu`), sparse across views. |
| **Jobs & Careers** | SWE Interview Prep | 2 / 0 | Sparse (`Industry Software Engineer Mock Interview Coach`). |
| **Jobs & Careers** | Python Programming | 23 / 0 | Good `macro` coverage (`MIT OCW`, `Khan Academy`, `Python Docs`). |
| **Non-Academic** | Exam Stress & Anxiety | **0 / 0** | **Missing resources** (no student mental-health records). |
| **Non-Academic** | Student Burnout & Time Mgmt | 2 / 0 | **Missing resources** (only generic study-circle hits). |
| **Non-Academic** | Career Confusion Counselling | 9 / 1 | **Missing resources** (admissions/program-specific hits only). |
| **Non-Academic** | Student Wellbeing Support | **0 / 0** | **Missing resources** (no wellbeing/mindfulness records). |
| **School K-12** | Class 8 Science Lab Experiments | **0 / 152*** | **Missing resources** (*S3 152 hits are US Grades 9–12 high schools). |
| **School K-12** | Class 9 Science Learning Resources | **0 / 0** | **Missing resources**. |
| **School K-12** | Class 10 CBSE Mathematics | 2 / 0 | Incomplete/tangential (`CBSE Board`, `Quantitative Economics Tutor`). |
| **School K-12** | Grade-Specific Resources | 9 / 152 | S3 covers US Grades 9–12 only; Grades 1–8 & CBSE/ICSE absent. |

---

## 5. Metadata-Quality Analysis

| Quality Metric | MongoDB (`2,644`) | S3 (`1,000`) |
|---|---:|---:|
| Missing/short description (`<10` chars) | **88** | 0 |
| Missing `goal` | **806** | 0 |
| Placeholder `goal` (`"S2 → S6"`) | **39** | 0 |
| Missing `price` / `cost` | **35** | 0 |
| Paid items missing explicit `currency` | **1,591** | 0 (USD in `S3MarketplaceService`) |
| Missing provider `url` / `website` | **2,644 (100%)** | **0** (100% present) |
| Invalid URL format | 0 | 0 |
| Explicitly `verified` | **0** | **1,000** |

---

## 6. Duplicate & Invalid-Record Analysis

- **MongoDB `marketplace_items` (`2,644` docs):**
  - **Exact duplicates** (`name + category + layer`): **`2,042`** (77.2%).
  - **Near-duplicates** (same normalized `name`): **`2,069`** (~575 unique resource titles across 2,644 documents).
  - **Insufficient metadata:** 88 records with `<10` char descriptions/features (e.g. `IEEE Software & Computing Magazine` with empty `goal`/`features`) and 39 `"S2 → S6"` placeholder goals.
- **S3 (`1,000` docs):** `0` exact duplicates, `0` near-duplicates (deduplicated on ingestion by `S3MarketplaceService`).

---

## 7. Proposed Controlled Resource Curation Workflow

Leverage existing P6/P8 admin & partner infrastructure (`MarketplaceRouter.js` + `verifyAdmin` / `verifySuperAdmin` / `verifyPartner`) without bypassing authentication:
1. **Partner / Admin Staging (`pending_review`):** Newly imported or partner-submitted resources enter `pending_review` (never auto-published; external resources never auto-published).
2. **Metadata Validation Gate:** Require `name`, `contentCategory` (`academic`/`jobs`/`non_academic`/`school_k12`), `subject`/`domain`, `gradeFocus` (for K-12), `goal` (non-placeholder), `features`/`description` (>= 20 chars), `layer` (`macro`/`micro`/`nano`), `partnerCategory`, `price` + explicit `currency` (if paid), and valid `https://` `url`.
3. **Duplicate & Relevance Check:** Reject exact/near-duplicates against normalized `name + partnerCategory + layer`.
4. **Admin Review & Lifecycle Transition:** Authorized admin reviews via `POST /api/marketplace/admin/lifecycle/:id` (`pending_review` → `approved` / `rejected` / `archived`), recording reviewer, timestamp, and reason in `verification-history/:id`.
5. **Audit & Stale Monitoring:** Retain immutable audit trail and run `GET /api/marketplace/admin/stale-check` periodically.

---

## 8. Ingestion & Storage Recommendations

- **Preserve Existing MongoDB + S3 Architecture:** Do not create a second resource database.
- **Fix S3 Layer Classification at Ingestion (Pending Approval):** In `S3MarketplaceService.js`, map paid US college-prep programs/counselors (`$4,200–$65,000`) to `micro`/`nano` (or `1-on-1` mentors to `nano`) instead of defaulting all 1,000 paid rows to `macro`, so verified S3 records become eligible for `micro`/`nano` recommendations.
- **Idempotent Deduplicated MongoDB Ingestion:** Upsert by normalized `(name, partnerCategory, layer, provider)` with `source: "curated_import"` / `"mongodb"`, rejecting rows missing required metadata and writing an ingestion summary/failure log.
- **Keep `Generated` Guidance Separate:** Never store LLM-generated `macro_free` guidance as verified provider records in MongoDB/S3.

---

## 9. Files Changed

- **None (Read-Only Audit Phase).** No production dataset records, recommendation logic, ranking formulas, or payment/auth code were modified during Phase 4.

---

## 10. Regression Test Results

All existing Phase 2, 2.5.2, and 3 suites remain green (verified after the final code edit in Phase 3; no code changes in Phase 4):
- `p2UnifiedBridge.test.js`: **PASS (14/14)**
- `p0Security.test.js`: **PASS**
- `p6MarketplaceAdminIntelligence.test.js`: **PASS (14/14)**
- `p7MarketplaceTransactions.test.js`: **PASS (17/17)**
- `p8PartnerManagement.test.js`: **PASS (20/20)**
- `p252_admin_auth_audit.py`: **PASS (8 security scenarios + 14 admin routes)**
- `p21_e2e.py`: **PASS (12/12 HTTP 200)**
- `navi-agent/frontend` `npm run build`: **PASS (`9.30s`, 262 modules)**
- `p251_chrome_verify.js`: **PASS (`0` console errors)**

---

## 11. Remaining Gaps & Risks

1. **Empty Categories:** `non_academic` mental health/burnout/wellbeing and `school_k12` Class 8–10 Indian/CBSE science & math have `0`–`2` verified records.
2. **MongoDB Missing URLs & Duplicates:** `100%` (2,644/2,644) of MongoDB `marketplace_items` lack `url`/`website`, and `77.2%` are exact duplicates.
3. **S3 Layer Mismatch:** All 1,000 verified S3 records are currently tagged `layer: "macro"` despite being paid (\$4,200–\$65,000).
4. **MongoDB Atlas M0 Quota:** Cluster storage is at `516 MB / 512 MB`, blocking new writes until storage is freed or upgraded.

---

## 12. Recommended Next Steps (Awaiting Approval)

1. **Free/Upgrade MongoDB Atlas Storage** (or deduplicate the `2,042` exact-duplicate `marketplace_items` records after backup) before importing any new records.
2. **Approve S3 Layer Mapping Fix** in `S3MarketplaceService.js` so paid S3 institutions/mentors map to `micro`/`nano`.
3. **Approve Curated Resource Acquisition** for the 4 critical empty areas (`non_academic` mental health/burnout, `school_k12` Class 8–10 science/math, `jobs` Data Analyst/System Design, `academic` DSA/AP Physics `nano` mentors) using the proposed `pending_review` curation pipeline.
