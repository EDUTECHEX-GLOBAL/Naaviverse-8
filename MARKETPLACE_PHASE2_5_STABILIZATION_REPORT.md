# NaaviVerse Marketplace – Phase 2.5: Stabilization and Final Validation Report

**Date:** 2026-11-26  
**Scope:** Currency ambiguity stabilization, relevance-aware cross-step deduplication, headless Chrome UI verification, and full regression suite.  
**Status:** Phase 2.5 Complete — Ready for Phase 3 Review (Phase 3 not started).

---

## 1. Root Cause of Remaining Issues

1. **Ambiguous `$` Currency Inference:** `inferCurrencyFromRaw` in `MarketPlaceController.js` previously inferred `"USD"` for any bare `$` prefix (`$49`, `$30`, `$600`) even when the MongoDB record lacked an explicit `USD` code or US country/region context.
2. **Strict Cross-Step Exclusion:** `getInternalStepRecommendations` previously dropped any item in `excludeSet` unconditionally (`if (excludeSet.has(id)) continue`), causing consecutive related steps (such as `AP Physics Mechanics` → `AP Physics Electricity and Magnetism`) to return `0` items when only 2 AP Physics micro items existed.
3. **Frontend Runtime `ReferenceError` Caught by Real Browser:** `navi-agent/frontend/src/pages/Marketplace.jsx` called `React.useRef(new Map())` without importing `React` or `useRef`, which passed `vite build` but threw `ReferenceError: React is not defined` at runtime in Chrome until fixed.

---

## 2. Files Changed & Exact Changes

- [MarketPlaceController.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/MarketPlaceController.js)
  - `inferCurrencyFromRaw(rawValue, context)`: Only infers `"USD"` from bare `$` when reliable US dataset/country/region context is present (`source === "s3"`, or `country`/`region` in `us`/`usa`/`united states`). Ambiguous bare `$49` without US context returns `currency: null` and `costDisplay: "$49"`. Explicit codes/symbols (`USD`, `US$`, `CAD`, `C$`, `AUD`, `A$`, `SGD`, `S$`, `HKD`, `NZD`, `INR`, `₹`, `Rs`, `EUR`, `€`, `GBP`, `£`) and explicit `raw.currency` fields remain preferred.
  - `getInternalStepRecommendations`: Replaced hard exclusion of `excludeSet` with relevance-aware soft deduplication (`freshCandidates` prioritized first; `repeatedCandidates` with `relevanceScore === null || relevanceScore >= 40` allowed only when `freshCandidates.length < limit`, tagged with `reusedAcrossSteps: true` and `dedupStatus: "reused_relevant_no_alternative"`).
- [Marketplace.jsx](file:///C:/Users/Dell/Naaviverse-8/navi-agent/frontend/src/pages/Marketplace.jsx)
  - Imported `useRef` from `"react"` and replaced `React.useRef` with `useRef` (fixing runtime `ReferenceError: React is not defined`).
- [p2UnifiedBridge.test.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p2UnifiedBridge.test.js)
  - Added Test 11 (currency detection: ambiguous `$`, US-context `$`, `USD`, `CAD`, `AUD`, `₹`, `S$`, bare numeric, `Free`, `NA`) and Test 12 (relevance-aware cross-step deduplication fallback).

---

## 3. Currency Inference Behavior & Unit-Test Results

Verified in `p2UnifiedBridge.test.js` Test 11 (all assertions passed):
- `$49` (no US context) → `price: 49, currency: null, costDisplay: "$49"`
- `$49` (`{ source: "s3" }` US dataset context) → `price: 49, currency: "USD", costDisplay: "USD 49"`
- `USD 150` → `currency: "USD"`
- `$100` with explicit `currency: "CAD"` → `currency: "CAD"`
- `CAD 100` → `currency: "CAD"`
- `A$120` / `AUD 120` → `currency: "AUD"`
- `₹1,299` → `currency: "INR"`
- `S$100` → `currency: "SGD"`
- `499` (bare numeric) → `price: 499, currency: null, costDisplay: "499"`
- `Free` → `price: 0, costDisplay: "Free"`
- `NA` → `price: null, currency: null, costDisplay: "Price unavailable"`

**Price Thresholds:** `NAAVI_MICRO_MAX_PRICE_INR`, `NAAVI_MICRO_MAX_PRICE_USD`, `NAAVI_NANO_MIN_PRICE_INR`, and `NAAVI_NANO_MIN_PRICE_USD` remain **unset**. Unknown-currency items (`currency: null`) are never compared against INR or USD thresholds. While unset, Macro allows only free/generated items, Micro enforces no upper cap, and Nano enforces no minimum floor.

---

## 4. Cross-Step Deduplication Before / After Examples

Tested live against `POST /api/marketplace/recommendations/internal-step` (`p25_cross_step_probe.js`):

1. **AP Physics Mechanics → AP Physics Electricity and Magnetism:**
   - **Before (Phase 2.4):** Step 2 with `excludeIds` returned `[]` (empty).
   - **After (Phase 2.5):** Step 1 returns `AP Physics Self-Study Kit [fresh, price=$49]` and `Mathematics and Physics Readiness Assessment [fresh, price=499]`. Step 2 with `excludeIds` returns both items tagged `reused_relevant_no_alternative` because they are genuinely relevant and no alternative AP Physics micro items exist in the dataset.
2. **Digital SAT Math Prep after AP Physics steps (`excludeIds = Step 1 + 2`):**
   - Returns 4 fresh SAT items (`Barron's SAT / ACT 1500+ Vocabulary & Math Set [$30]`, `Arya SAT Preparation Program [INR 30000]`, `First Academy SAT Preparation [INR 18000]`, `Uwezo [INR 50000]`) with zero AP Physics overlap.
3. **Two Unrelated Academic Steps (`Linear Algebra Foundations` → `AP Biology Cellular Respiration`):**
   - Step 1: `['Linear Algebra Done Right [fresh]']`; Step 2: `[]` (no unrelated filler).
4. **Jobs Steps With No Matching Dataset Resources (`Product Marketing Positioning Strategy` → `Enterprise Sales Territory Forecasting`):**
   - Both return `[]` (`emptyReason: "No verified micro resources matched this jobs step."`).

---

## 5. Headless Chrome UI Test Results (`p25_chrome_ui_test.js`)

Executed in real Headless Chrome (`chrome.exe --headless=new` via CDP) against the live stack (`node_e2e_server.js` on `4599`, `uvicorn` on `8002`, `vite` on `5179`) with injected student session (`p25@naaviverse.test`) and multi-step `pathData`:
- **Macro Mentors (`step 1`):** `Generated` badge rendered (`true`), `Price unavailable` rendered (`true`), `No external provider link available` rendered (`true`), Marketplace card admin controls (`false`).
- **Macro Vendors (`step 1`):** `Crash Course AP Physics` (`true`), `Dataset (MongoDB)` badge (`true`), `Free` (`true`).
- **All 4 Category Tabs:** `Mentors`, `Vendors`, `Institutions`, `Distributors` all rendered cleanly (`true`).
- **Micro Vendors (`step 1`):** `AP Physics Self-Study Kit` (`true`), ambiguous `$49` preserved (`true`).
- **Nano Empty State (`step 3`, `Exam Stress and Anxiety Counselling`):** `"No ... for this filter"` rendered (`true`), no unrelated filler.
- **Console errors:** `0`.

---

## 6. Full Node Regression Results (After All Edits, `BypassSandbox: true`)

| Suite | Result |
|---|---|
| `careers-backend-node-v.1/tests/p2UnifiedBridge.test.js` | **PASS (12/12)** |
| `careers-backend-node-v.1/tests/p0Security.test.js` | **PASS** |
| `careers-backend-node-v.1/tests/p6MarketplaceAdminIntelligence.test.js` | **PASS (14/14)** |
| `careers-backend-node-v.1/tests/p7MarketplaceTransactions.test.js` | **PASS (17/17)** |
| `careers-backend-node-v.1/tests/p8PartnerManagement.test.js` | **PASS (20/20)** |

---

## 7. Python E2E Results (`p21_e2e.py`)

- **PASS (12/12 HTTP 200 `status=ok`):** Verified Python FastAPI → Node `internal-step` → live S3 + MongoDB across Academic, Jobs, Non-Academic, and School K-12 (`AP Physics Self-Study Kit` shows `$49`, `Barron's SAT` shows `$30`, `Arya SAT` shows `INR 30000`, `Python & Data Analysis` shows `4500`, empty sparse steps return `0` with `emptyReason`).

---

## 8. Frontend Build & Test Results

- **`navi-agent/frontend` `npm run build` (`vite build`):** **PASS** (`✓ built in 3.18s`, 262 modules).
- **Headless Chrome CDP UI test (`p25_chrome_ui_test.js`):** **PASS** (`0` console errors).

---

## 9. Remaining Limitations & Pending Business Decisions

1. **Chrome DevTools MCP:** Host interactive Chrome remote debugging (`DevToolsActivePort`) was unavailable, so automated UI verification used headless Chrome CDP (`chrome.exe --headless=new`) with seeded `sessionStorage`/`localStorage` rather than a manual OTP/email login flow.
2. **Badges Not Observed in the AP Physics Browser Steps:** `Dataset (S3)` and `External` badges did not appear in the AP Physics / Exam Stress browser steps (S3 covers US Class 9–12 college prep, and external verification hit its 2000ms budget); both badge mappings are verified in `Marketplace.jsx` (`getSourceBadgeText`) and S3/External handling in `p2UnifiedBridge.test.js`.
3. **Sidebar Nav Item:** `App.jsx`'s global left sidebar still displays an `"Admin Review"` nav link in the student shell, though `Marketplace.jsx` cards expose zero admin-only controls.
4. **Pending Business Decisions:** Numerical values for `NAAVI_MICRO_MAX_PRICE_INR`, `NAAVI_MICRO_MAX_PRICE_USD`, `NAAVI_NANO_MIN_PRICE_INR`, and `NAAVI_NANO_MIN_PRICE_USD` remain unconfigured pending approval, and dataset coverage gaps remain for `non_academic` mental health, Class 8 science labs, and `nano` AP Physics mentors.

---

## 10. Final Recommendation

**Ready for Phase 3.** All Phase 2.5 stabilization fixes (ambiguous `$` currency handling, relevance-aware cross-step deduplication, `Marketplace.jsx` `useRef` runtime fix) are implemented and verified across Node regressions, Python E2E, Vite production build, and Headless Chrome UI tests.
