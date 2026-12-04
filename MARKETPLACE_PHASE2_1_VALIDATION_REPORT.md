# NaaviVerse Marketplace – Phase 2.1: End-to-End Validation & Bug Verification Report

**Status:** Validation Complete — **4 Real Integration Issues Identified** (Awaiting Approval Before Phase 2.2 / Phase 3 Fixes)

---

## 1. End-to-End Flow Verified
Executed a **live end-to-end integration run** (`task-1253`) without mocked Node controllers:
```
Python FastAPI (navi-agent/code/main.py via TestClient)
  └─> GET /api/marketplace/recommendations/default/{step_id}?view=...&budget_tier=...&content_category=...
        └─> Node.js Express (127.0.0.1:4599, x-internal-service-secret)
              └─> POST /api/marketplace/recommendations/internal-step
                    ├─> S3MarketplaceService (Live AWS S3: 1,000 records, 2,437 ms cold / 0 ms warm)
                    ├─> MarketplaceModel (Live MongoDB Atlas: 2,644 records)
                    └─> RagMarketplaceService (Hybrid TF-IDF + local_dense + 65/35 ranking)
```

---

## 2. Live E2E Results Across All 4 Categories & Macro/Micro/Nano

| Case | Category | View / Tier | Step Title | HTTP / Bridge Status | Count | Top Returned Items (Live Data) |
|---|---|---|---|---|---|---|
| 01 | `academic` | `macro` / `free` | AP Physics Mechanics Preparation | `200` / `ok` | 3 | `Crash Course AP Physics` (`dataset:mongodb`, `Free`, repeated ×3) |
| 02 | `academic` | `micro` / `low_cost` | AP Physics Mechanics Preparation | `200` / `timeout` | 0 | *Timed out at 5.0s* (Node took `7,648 ms`: `7,064 ms` external verification) |
| 03 | `academic` | `nano` / `premium` | AP Physics Mechanics Preparation | `200` / `timeout` | 0 | *Timed out at 5.0s* (Node took `5,774 ms`: `4,570 ms` external verification) |
| 04 | `academic` | `macro` / `free` | Digital SAT Math and Reading Prep | `200` / `ok` | 5 | `Khan Academy Standardized Test Prep` (×2), `Official Digital SAT Study Guide` |
| 05 | `academic` | `micro` / `low_cost` | Digital SAT Math and Reading Prep | `200` / `ok` | 5 | `Barron's SAT / ACT 1500+` (`INR 30`, ×2), `Arya SAT Preparation Program` (`INR 30000`) |
| 06 | `jobs` | `macro` / `free` | Software Engineer System Design Interview | `200` / `ok` | 5 | `Coursera - Intro to CS`, `MIT OCW - Intro to CS`, `Harvard CS50` (`Free`) |
| 07 | `jobs` | `micro` / `low_cost` | Software Engineer System Design Interview | `200` / `ok` | 4 | `Python Data Coach` (`INR 110`), `Scaler Academy` (`INR 600`), `python & Data Analysis` (`INR 4500`) |
| 08 | `jobs` | `nano` / `premium` | Data Analyst Resume and Portfolio Review | `200` / `timeout` | 0 | *Timed out at 5.0s* (external verification exceeded 5s) |
| 09 | `non_academic` | `macro` / `free` | Exam Stress and Anxiety Counselling | `200` / `ok` | 2 | `Academic Target & GPA Excellence Newsletter` (`Free`, ×2 — **off-topic leakage**) |
| 10 | `non_academic` | `nano` / `premium` | Student Burnout and Time Management Coaching | `200` / `timeout` | 0 | *Timed out at 5.0s* |
| 11 | `school_k12` | `macro` / `free` | Class 8 Science Lab Experiments | `200` / `ok` | 3 | `Crash Course AP Physics` (`Free`, ×3 — **AP college-level leakage into Grade 8**) |
| 12 | `school_k12` | `micro` / `low_cost` | Class 10 CBSE Mathematics Foundations | `200` / `ok` | 4 | `Linear Algebra Done Right` (`INR 30`), `Math & Physics Assessment` (`INR 499`), `Quantitative Skills Coach` (`INR 95`) |

---

## 3. Source Badge & Frontend Build Verification

- **Source Metadata**: All returned items carried `source_type="dataset"` and `dataset_source="mongodb"` cleanly through Python → JSON response. S3 items were loaded (`1,000` records) and indexed, though MongoDB's duplicate high-scoring entries occupied the top 5 slots.
- **Missing URL Handling**: Items without a valid `http(s)://` URL returned `url: null` (`url=False`) rather than fabricating Google Search URLs.
- **Python Frontend Build (`navi-agent/frontend`)**: `npm run build` (`vite build`) **PASSED in 5.56s** (`262 modules transformed`, `dist/` generated, 0 errors).

---

## 4. Confirmed Remaining Issues Found in Phase 2.1

1. **P0 — Bridge Timeout (`5.0s`) Causes Empty Results When External LLM/URL Verification Runs**:
   - In Cases 02, 03, 08, and 10, Node took `5.7s – 7.6s` (mostly `externalVerificationMs: 4.5s – 7.0s`), causing Python's `httpx.AsyncClient(timeout=5.0)` to abort and return `status=timeout, count=0`.
   - *Recommended Fix*: Increase Python bridge timeout (e.g. `12.0s`–`15.0s`) AND/OR skip slow external Groq+HTTP probing on the interactive internal-step path (or cap `externalVerification` timeout at `2.5s` in `RagMarketplaceService`).

2. **P1 — Same-Title / Different-ID Duplicates Within a Single Step**:
   - MongoDB `marketplace_items` (2,644 rows) contains multiple records with identical titles under different `_id`s (e.g. `Crash Course AP Physics` ×3 in Case 01, `Khan Academy Standardized Test Prep` ×2 in Case 04, `Barron's SAT / ACT 1500+` ×2 in Case 05, `Academic Target & GPA Excellence Newsletter` ×2 in Case 09).
   - `getInternalStepRecommendations` only deduplicates by `id` (`seenIds`), allowing identical resource names to repeat 2–3 times in one step.
   - *Recommended Fix*: Deduplicate by normalized `(name, partnerCategory)` in `getInternalStepRecommendations` as well as `id`.

3. **P1 — Category Leakage in `non_academic` and `school_k12`**:
   - Case 09 (`Exam Stress and Anxiety Counselling`) returned `Academic Target & GPA Excellence Newsletter` because `passesContentCategoryIsolation` did not block `gpa` / `academic target` terms.
   - Case 11 (`Class 8 Science`) returned `Crash Course AP Physics` (college-level AP).
   - *Recommended Fix*: Tighten `passesContentCategoryIsolation` for `non_academic` (exclude GPA/newsletter/academic-target items) and `school_k12` (exclude AP/Linear Algebra for middle-school steps).

4. **P1 — Unconfigured Micro/Nano Price Thresholds**:
   - Case 05 (`micro / low_cost`) returned `Arya SAT Preparation Program` at `INR 30000` because `NAAVI_MICRO_MAX_PRICE_INR` and `NAAVI_NANO_MIN_PRICE_INR` are not yet set in `.env`.
   - *Recommended Fix*: Approve and configure `NAAVI_MICRO_MAX_PRICE_INR` and `NAAVI_NANO_MIN_PRICE_INR` in `.env`.

---

## 5. Regression Suite Summary

| Suite | Scope & Type | Result |
|---|---|---|
| Live Python → Node → S3 + MongoDB E2E (`p21_e2e.py`) | Live S3 (1,000) + Live MongoDB (2,644) | **8/12 cases returned items; 4/12 timed out at 5s** |
| `navi-agent/frontend` `npm run build` | Production Vite build | **PASSED** (`5.56s`, 262 modules) |
| `careers-backend-node-v.1/tests/p2UnifiedBridge.test.js` | Live S3 + Mocked DB | **PASSED (6 / 6)** |
| `careers-backend-node-v.1/tests/p0Security.test.js` | Live S3 + Auth/SSRF/RateLimit | **PASSED** |
| `careers-backend-node-v.1/tests/p6MarketplaceAdminIntelligence.test.js` | Live S3 + Mocked DB | **PASSED** |
| `careers-backend-node-v.1/tests/p7MarketplaceTransactions.test.js` | Mocked DB + Razorpay HMAC | **PASSED** |
| `careers-backend-node-v.1/tests/p8PartnerManagement.test.js` | Mocked DB + Express RBAC | **PASSED (20 / 20)** |

---

## 6. Next Step
Awaiting your approval to apply the 4 targeted fixes above (bridge timeout/external-probe cap, normalized title deduplication, `non_academic`/`school_k12` isolation tightening, and approved Micro/Nano price thresholds) before proceeding to Phase 3.
