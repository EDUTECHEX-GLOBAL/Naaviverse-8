# NaaviVerse Marketplace – Phase 2.3: Coverage, Generated Guidance & Frontend Validation Report

**Date:** 2026-11-26  
**Scope:** Validation of `navi-agent/frontend` Marketplace cards, Macro generated guidance, dataset coverage (MongoDB + S3), exact-step relevance (`IEEE Software & Computing Magazine`, `Edutechex`), cross-step repetition, and unset price-threshold behavior.  
**Status:** Phase 2.3 Complete — Ready for Review (Phase 3 not started).

---

## 1. User-Facing Marketplace Cards (`navi-agent/frontend/src/pages/Marketplace.jsx`)

Verified directly in [Marketplace.jsx](file:///C:/Users/Dell/Naaviverse-8/navi-agent/frontend/src/pages/Marketplace.jsx), [MarketPlaceController.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/MarketPlaceController.js), and via production `vite build` (`7.13s`, 262 modules):

| Requirement | Observed Implementation & Behavior | Status |
|---|---|---|
| **Source Badges** | `getSourceBadgeText(sourceType, datasetSource)` renders `"Dataset (S3)"`, `"Dataset (MongoDB)"`, `"Dataset"`, `"External"`, or `"Generated"` inside `<span className="pill pill-blue">{displayItem.sourceBadge}</span>` on both `recommendedItems` (L657) and `standardItems` (L770). | Verified |
| **Price & Currency** | `formatCardItem` displays API `costDisplay`/`price`. **Defect noted:** in `MarketPlaceController.js` (L1182–1183), MongoDB items with `cost: "$49"` / `"$250"` / `"$150"` and no `currency` field default to `currency: "INR"` (e.g., `AP Physics Self-Study Kit` returned `"INR 49"` instead of `"USD 49"`). | Verified (Defect Logged) |
| **Missing Price Handling** | `MarketPlaceController.js` (L1182) returns `"Price unavailable"` when `numericCost === null`; `Marketplace.jsx` `formatCardItem` also defaults missing price to `"Price unavailable"`. | Verified |
| **Missing URL Handling** | `resolveProviderUrl` returns `null` if no valid `http(s)://` URL exists (no Google Search URL fabrication). Cards render `"No external provider link available"` (L690–692, L803–805). | Verified |
| **Student-Only UI** | `Select-String` across `Marketplace.jsx` confirmed zero admin-only controls (`admin`, `commission`, `payout`, `settlement`, `approve`, `reject`, `revenue`). | Verified |

*Note: Card rendering was verified via source inspection of `Marketplace.jsx`, `vite build`, and live Node API payloads rather than launching a full authenticated student browser session.*

---

## 2. Macro Generated Guidance Behavior

1. **Relevant free dataset items exist (`AP Physics`, `macro`):**
   - Live API (`POST /api/marketplace/recommendations/internal-step`) returned `1` dataset item: `Crash Course AP Physics` (`source_type: "dataset"`, `dataset_source: "mongodb"`, `price: 0`, `costDisplay: "Free"`).
   - `matchesViewTier` (L1018–1022) strictly blocks any item with `numericCost > 0` from entering `macro`.
2. **No relevant free dataset items exist / sparse categories (`Exam Stress and Anxiety Counselling`, `Jobs` `macro`):**
   - Live API returned `recommendations: []` and `emptyReason: "No verified macro resources matched this non_academic step."`
   - In `Marketplace.jsx`, `items` merges `filteredApi` with `rawEmbedded` (step-level LLM-generated `macro_free` guidance items from `step.macro_view.marketplace` or `step.marketplace`). Embedded items default to `source_type: "generated"` (`Generated` badge), do not fabricate URLs (`resolveProviderUrl` returns `null` when absent), and do not invent reviews or prices.
   - When both `filteredApi` and `rawEmbedded` are empty for the active tab, `Marketplace.jsx` (L823–831) renders `"No <Category> for this filter"`.

---

## 3. Dataset Coverage Investigation (Live MongoDB + AWS S3)

Read-only inventory of live stores:
- **MongoDB `marketplace_items`:** `2,644` documents
- **AWS S3 `US_Class9_12_College_Prep_Institutions_1000_v2.xlsx`:** `1,000` documents

| Query / Gap Investigated | MongoDB Matches | S3 Matches | Live API Result (`internal-step`) | Root Cause |
|---|---|---|---|---|
| **Exam Stress and Anxiety Counselling** (`non_academic`) | 19 regex hits (admissions counseling, edX, MIT, Economics — **0 mental-health/stress items**) | 386 regex hits (US college admissions counseling / boarding schools \$4,200–\$65,000 — **0 mental-health items**) | `macro`: `0` (`No verified macro resources matched...`)<br>`micro`: `0` (`No verified micro resources matched...`) | True dataset coverage gap (no student mental-health / exam-anxiety resources in MongoDB or S3). |
| **Student Burnout and Time Management Coaching** (`non_academic`, `micro`) | **0** burnout / student time-management coaching items | **0** burnout / time-management items | `1` false match: `Logistics & Inventory Management Essentials` (`INR 1299`, `mongodb`) | Dataset gap + keyword overlap on `"Management"` passing `non_academic` isolation. |
| **Class 8 Science Lab Experiments** (`school_k12`, `grade: Class 8`, `micro`) | **0** Class 8 / middle-school / science-lab items | **0** (S3 dataset is strictly Class 9–12 US college prep) | `1` tangential match: `Mathematics and Physics Readiness Assessment` (`INR 499`, `mongodb`) | Dataset gap for middle school (Class 8) and science labs. |
| **AP Physics Nano** (`academic`, `nano`) | `5` Physics/AP Physics total (`3x Crash Course AP Physics` Free `macro`, `1x AP Physics Self-Study Kit` `micro`, `1x Mathematics and Physics Readiness Assessment` `micro`; **0 `nano` / 1-on-1 `mentor` items**) | **0** | `macro`: `1` (`Crash Course AP Physics`)<br>`micro`: `2`<br>`nano`: **`0`** (`No verified nano resources matched...`) | No `nano` / 1-on-1 AP Physics mentor records in MongoDB or S3. |

---

## 4. Exact-Step Relevance: `IEEE Software & Computing Magazine` & `Edutechex`

- **`IEEE Software & Computing Magazine`** (2 duplicate MongoDB documents: `6a6896053557024a2db976e7`, `6a7df6fcb19e0eadfb6d6c87`):
  - `role: "Publication"`, `category: "distributor"`, `layer: "nano"`, `cost: "$90/year"`.
  - **`goal: ""` and `features: ""`** — completely empty description/features, so retrieval relevance depends solely on title tokens (`IEEE`, `Software`, `Computing`, `Magazine`).
- **`Edutechex`** (13 MongoDB documents across `macro`, `micro`, `nano`; `role: "distributor"`, `category: "vendor"`):
  - `goal`: `"Awareness "`, `"Assessment"`, or `"S2 → S6"`.
  - `features` across the 13 records pack broad multi-domain keywords (Yale Economics, SAT prep ₹65,000–₹1,20,000, AP prep ₹75,000–₹1,00,000, after-school tutoring ₹400–₹1,000/hr, Ivy League internships/extracurriculars/admissions ₹20,000–₹65,000 & \$200 USD), causing frequent keyword overlap across academic steps.

---

## 5. Cross-Step Repetition Check (2 Consecutive Multi-Step Paths)

Tested directly against `POST /api/marketplace/recommendations/internal-step` with and without `excludeIds`:

1. **Academic Path (`micro`, `limit: 5`):**
   - Step 1 (`AP Physics Mechanics`): `['AP Physics Self-Study Kit', 'Mathematics and Physics Readiness Assessment']`
   - Step 2 (`AP Physics Electricity and Magnetism`):
     - Without `excludeIds`: `['AP Physics Self-Study Kit', 'Mathematics and Physics Readiness Assessment']` (repeats)
     - With `excludeIds`: `[]` (deduplication excludes both previously used items)
   - Step 3 (`Digital SAT Math Prep`): `['Linear Algebra Done Right', "Barron's SAT / ACT 1500+ Vocabulary & Math Set", 'Quantitative Skills Coach', 'Arya SAT Preparation Program', 'First Academy SAT Preparation']`
2. **Jobs Path (`micro`, `limit: 5`):**
   - Step 1 (`System Design Interview Prep`): `[]`
   - Step 2 (`Backend Portfolio and Resume Review`): `['Developer Code Review Specialist']` (same with/without `excludeIds`)
   - Step 3 (`Technical Mock Interviews`): `[]`

*Note:* Node `internal-step` honors `excludeIds`, and Python `main.py` accepts `exclude_ids`, but `Marketplace.jsx` currently calls `GET /api/marketplace/recommendations/${targetPathId}/${step.id}` without passing prior steps' `exclude_ids`.

---

## 6. Price Threshold Environment Variables When Unset

Inspected in [MarketPlaceController.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/MarketPlaceController.js#L986-L1044) and confirmed via live `thresholdConfigStatus`:
- `NAAVI_MICRO_MAX_PRICE_INR`, `NAAVI_MICRO_MAX_PRICE_USD`, `NAAVI_NANO_MIN_PRICE_INR`, `NAAVI_NANO_MIN_PRICE_USD` are all **unset** (`false` in `thresholdConfigStatus`, emitting 4 warnings).
- **Exact current behavior when unset:**
  - `macro`: Allows only `numericCost === 0`, `isExplicitFree`, or `source_type === "generated"`; rejects `numericCost > 0`.
  - `micro`: Rejects `isExplicitFree`; with `microMaxInr`/`microMaxUsd` = `null`, **no upper price cap is enforced** (`numericCost === null || numericCost > 0`).
  - `nano`: Rejects `isExplicitFree`; with `nanoMinInr`/`nanoMinUsd` = `null`, **no minimum price floor is enforced** (`isOneOnOne || (numericCost !== null && numericCost > 0)`), so paid items with `numericCost > 0` can appear in both `micro` and `nano`.

---

## 7. Follow-Up Items Identified for Phase 3 Review (No Changes Made in Phase 2.3)

1. **Dataset coverage gaps:** Populate verified mental-health/burnout (`non_academic`), Class 8/middle-school (`school_k12`), and 1-on-1 `nano` AP Physics mentor items.
2. **Currency inference:** Parse `$` / `USD` from `raw.cost` when `raw.currency` is missing in MongoDB so USD items do not display as `INR`.
3. **False keyword match in `non_academic`:** Tighten `non_academic` isolation so `"Logistics & Inventory Management Essentials"` does not match `"Time Management Coaching"`.
4. **UI cross-step deduplication:** Pass prior steps' displayed `exclude_ids` from `Marketplace.jsx` if cross-step deduplication is desired in the UI.
