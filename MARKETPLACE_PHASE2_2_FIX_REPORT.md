# NaaviVerse Marketplace – Phase 2.2: Targeted Bug Fixes Report

## 1. Files Changed
| File | Targeted Fix Applied |
|---|---|
| `careers-backend-node-v.1/services/RagMarketplaceService.js` | Added strict configurable `RAG_EXTERNAL_VERIFY_BUDGET_MS` (default `2000ms`) time budget around `retrieveVerifiedExternalResources()` in `recommendForStep()`, returning available S3 + MongoDB dataset matches immediately when external verification exceeds the budget. |
| `careers-backend-node-v.1/controllers/MarketPlaceController.js` | Added normalized `(name, partnerCategory)` deduplication (`normalizeResourceName`), structured grade/curriculum-aware `non_academic` and `school_k12` isolation (`extractStudentGrade`, `passesContentCategoryIsolation`), and currency-aware `getPriceThresholdConfig()` validation without hardcoding unapproved limits. |
| `navi-agent/code/main.py` | Increased Python bridge timeout to configurable `NODE_MARKETPLACE_TIMEOUT_SEC` (default `12.0s`) and forwarded `grade` and `stage` context to Node. |
| `careers-backend-node-v.1/tests/p2UnifiedBridge.test.js` | Expanded from 6 to **10** test scenarios covering normalized name deduplication, K-12 middle vs senior grade isolation, `non_academic` GPA/exam-paper rejection, currency-aware threshold config reporting, and external verification time-budget enforcement. |

---

## 2. Root Causes & Fixes Implemented

1. **P0 — Python-to-Node Bridge Timeout (`5.0s` aborting Micro/Nano)**:
   - *Root Cause*: `RagMarketplaceService.recommendForStep()` awaited `retrieveVerifiedExternalResources()` (`4.5s–7.0s` for Groq + URL probing) without a time cap, exceeding Python's `5.0s` timeout.
   - *Fix*: Raced `retrieveVerifiedExternalResources()` against `RAG_EXTERNAL_VERIFY_BUDGET_MS` (`2000ms` default) so dataset matches return immediately if external verification is slow, and raised Python's bridge safety timeout to `NODE_MARKETPLACE_TIMEOUT_SEC` (`12.0s`).
2. **P1 — Same-Title / Different-ID Duplicates Within a Step**:
   - *Root Cause*: MongoDB `marketplace_items` contains duplicate resource titles under different `_id`s; `getInternalStepRecommendations` only tracked `seenIds`.
   - *Fix*: Added `seenNormalizedKeys` keyed by `${normalizeResourceName(name)}::${partnerCategory}` while preserving distinct `partnerCategory` entries and legitimate cross-step reuse.
3. **P1 — Category & Educational-Level Leakage**:
   - *Root Cause*: `"Exam Stress..."` bypassed the `non_academic` filter because `"exam"` was exempted, and `school_k12` lacked grade-level checks for Class 8 vs AP Physics.
   - *Fix*: Tightened `non_academic` exemption to explicit academic-exam terms (`gpa`, `question paper`, `ncert`, `cbse`, `syllabus`, `board exam`), and added `extractStudentGrade()` so `grade <= 8` blocks college-level AP/university math unless explicitly requested.
4. **P1 — Unconfigured Currency-Aware Micro/Nano Price Thresholds**:
   - *Root Cause*: `NAAVI_MICRO_MAX_PRICE_INR` / `NAAVI_NANO_MIN_PRICE_INR` were unset, allowing `INR 30000` in Micro.
   - *Fix*: Added `getPriceThresholdConfig()` supporting separate `INR` and `USD` thresholds (`NAAVI_MICRO_MAX_PRICE_INR`, `NAAVI_MICRO_MAX_PRICE_USD`, `NAAVI_NANO_MIN_PRICE_INR`, `NAAVI_NANO_MIN_PRICE_USD`), validating values, never comparing INR to USD, and reporting `thresholdConfigStatus.warnings` without inventing hardcoded numeric thresholds.

---

## 3. Before vs. After Live E2E Results (All 12 Cases)

| Case | Category / View / Step | Before (Phase 2.1) | After (Phase 2.2 — `task-1307`) |
|---|---|---|---|
| 01 | `academic \| macro` AP Physics | 3 items (`Crash Course AP Physics` ×3 dup) | `200 ok`, **1** item (`Crash Course AP Physics`, `dupWithin=0`) |
| 02 | `academic \| micro` AP Physics | `timeout` (0 items) | `200 ok`, **2** items (`AP Physics Self-Study Kit`, `Math & Physics Readiness Assessment`) |
| 03 | `academic \| nano` AP Physics | `timeout` (0 items) | `200 ok`, **0** items (honest `emptyReason` in `3.4s`, no timeout) |
| 04 | `academic \| macro` Digital SAT | 5 items (`Khan Academy` ×2 dup) | `200 ok`, **2** items (`Khan Academy`, `Official Digital SAT Study Guide`, `dupWithin=0`) |
| 05 | `academic \| micro` Digital SAT | 5 items (`Barron's SAT` ×2 dup, `INR 30000` unconfigured) | `200 ok`, **5** items (`dupWithin=0`; `INR 30000` pending `NAAVI_MICRO_MAX_PRICE_INR` config) |
| 06 | `jobs \| macro` System Design | 5 items (`Coursera`, `MIT OCW`, `Harvard CS50`) | `200 ok`, **5** items (`dupWithin=0`) |
| 07 | `jobs \| micro` System Design | 4 items (`Python Data Coach`, `Scaler Academy`, etc.) | `200 ok`, **4** items (`dupWithin=0`) |
| 08 | `jobs \| nano` Data Analyst Portfolio | `timeout` (0 items) | `200 ok`, **1** item (`IEEE Software & Computing Magazine`) |
| 09 | `non_academic \| macro` Exam Stress Counselling | 2 items (**GPA Newsletter leakage** ×2) | `200 ok`, **0** items (honest `emptyReason`, **zero leakage**) |
| 10 | `non_academic \| nano` Student Burnout Coaching | `timeout` (0 items) | `200 ok`, **1** item (`Edutechex`) |
| 11 | `school_k12 \| macro` Class 8 Science | 3 items (`Crash Course AP Physics` ×3 leakage) | `200 ok`, **0** items (honest `emptyReason`, **zero AP leakage**) |
| 12 | `school_k12 \| micro` Class 10 CBSE Math | 4 items | `200 ok`, **4** items (`dupWithin=0`) |

---

## 4. Regression & Build Results

| Suite | Result |
|---|---|
| `careers-backend-node-v.1/tests/p2UnifiedBridge.test.js` (10 tests, live S3 + mocked DB) | **PASSED (10 / 10)** |
| `careers-backend-node-v.1/tests/p0Security.test.js` | **PASSED** |
| `careers-backend-node-v.1/tests/p6MarketplaceAdminIntelligence.test.js` | **PASSED** |
| `careers-backend-node-v.1/tests/p7MarketplaceTransactions.test.js` | **PASSED** |
| `careers-backend-node-v.1/tests/p8PartnerManagement.test.js` | **PASSED (20 / 20)** |
| `navi-agent/frontend` `npm run build` (`vite build`) | **PASSED (`7.13s`, 262 modules)** |

---

## 5. Price-Threshold Configuration Status & Remaining Limitations
- **Pending Approval**: `NAAVI_MICRO_MAX_PRICE_INR`, `NAAVI_MICRO_MAX_PRICE_USD`, `NAAVI_NANO_MIN_PRICE_INR`, and `NAAVI_NANO_MIN_PRICE_USD` are currently unset; `thresholdConfigStatus.warnings` reports this explicitly until approved values are added to `.env`.
- **Dataset Coverage**: Live MongoDB currently has sparse `non_academic` (Mental Health/Counselling) and `school_k12` middle-school free items, so those steps honestly return `0` items with `emptyReason` rather than leaking off-topic resources.
