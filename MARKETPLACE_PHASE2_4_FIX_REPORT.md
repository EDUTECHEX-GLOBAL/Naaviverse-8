# NaaviVerse Marketplace – Phase 2.4: Pricing Accuracy, Relevance and Frontend Integration Fixes Report

**Date:** 2026-11-26  
**Scope:** Targeted fixes in `careers-backend-node-v.1` and `navi-agent/frontend`, plus Python bridge and regression validation.  
**Status:** Phase 2.4 Fixes Complete — Ready for Review (Phase 3 not started).

---

## 1. Root Cause of Each Issue

1. **Currency Detection:** `parseNumericCost` in `MarketPlaceController.js` stripped all non-numeric characters (`$`, `₹`, `USD`), and `getInternalStepRecommendations` / `matchesViewTier` defaulted missing `raw.currency` to `"INR"`, causing USD strings like `"$49"` or `"$30"` to display as `"INR 49"` / `"INR 30"`.
2. **False Relevance Matches:** `RagMarketplaceService.js` counted isolated generic words (`"management"`, `"essentials"`, `"coaching"`, `"review"`, `"readiness"`, etc.) toward `exactTokenHits` for passing `minSemanticGate`, and `MarketPlaceController.js` `non_academic` isolation did not block unrelated operations/business courses (`Logistics & Inventory Management Essentials`) on counselling/burnout/time-management steps. Title-only records with empty `goal`/`features` (such as `IEEE Software & Computing Magazine`) could also qualify on weak single-token overlap.
3. **School K-12 Grade & Subject Matching:** `passesContentCategoryIsolation` (`school_k12`) checked US college-prep and `<= Grade 8` advanced-college restrictions, but did not distinguish science lab/experiment steps from general readiness assessments (`Mathematics and Physics Readiness Assessment`) or enforce subject alignment across K-12 steps.
4. **Frontend Cross-Step Deduplication:** Node `internal-step` and Python `/api/marketplace/recommendations/{path_id}/{activity_id}` supported `excludeIds` / `exclude_ids`, but `Marketplace.jsx` did not track per-path displayed IDs or pass `exclude_ids` across steps.
5. **Macro Generated Guidance & Thresholds:** Verified end-to-end; all four `NAAVI_*` price-threshold env vars remain unset, so Micro has no upper cap and Nano has no minimum floor.

---

## 2. Files Changed

- [MarketPlaceController.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/MarketPlaceController.js) — Added `inferCurrencyFromRaw` and `resolvePriceAndCurrency`; preserved `rawPrice` and explicit `currency` overrides; avoided inventing `"INR"`/`"USD"` for ambiguous/bare prices; updated `matchesViewTier` to avoid defaulting missing currency to `"INR"`; tightened `non_academic` and `school_k12` isolation in `passesContentCategoryIsolation`; exported `resolvePriceAndCurrency`, `passesContentCategoryIsolation`, and `extractStudentGrade`.
- [RagMarketplaceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/RagMarketplaceService.js) — Added `GENERIC_LOW_SIGNAL_TOKENS` gating and stricter multi-token / TF-IDF evidence for title-only / empty-description records (`doc.tokenSet.size <= 6`).
- [Marketplace.jsx](file:///C:/Users/Dell/Naaviverse-8/navi-agent/frontend/src/pages/Marketplace.jsx) — Added per-user/per-path `pathDisplayedIdsRef` (`activePathScopeRef`), resetting on user/path change, and passed `exclude_ids` from other steps of the active path to Python `/api/marketplace/recommendations/...`.

---

## 3. Currency Detection Before and After

**Unit Tests (`resolvePriceAndCurrency`, 10/10 passed):**
- `$49` → `{ price: 49, currency: "USD", costDisplay: "USD 49", rawPrice: "$49" }` (was `INR 49`)
- `$250` → `{ price: 250, currency: "USD", costDisplay: "USD 250", rawPrice: "$250" }` (was `INR 250`)
- `USD 150` → `{ price: 150, currency: "USD", costDisplay: "USD 150", rawPrice: "USD 150" }`
- `INR 499` → `{ price: 499, currency: "INR", costDisplay: "INR 499", rawPrice: "INR 499" }`
- `₹1,299` → `{ price: 1299, currency: "INR", costDisplay: "INR 1299", rawPrice: "₹1,299" }`
- `$100` with explicit `currency: "CAD"` → `{ price: 100, currency: "CAD", costDisplay: "CAD 100", rawPrice: "$100" }`
- `S$100` → `{ price: 100, currency: "SGD", costDisplay: "SGD 100", rawPrice: "S$100" }`
- `499` (ambiguous/no symbol) → `{ price: 499, currency: null, costDisplay: "499", rawPrice: "499" }` (no guessed currency)
- `NA` → `{ price: null, currency: null, costDisplay: "Price unavailable", rawPrice: "NA" }`
- `Free` → `{ price: 0, currency: null, costDisplay: "Free", rawPrice: "Free" }`

**Live Python→Node E2E Verification (`p21_e2e.py`):**
- `AP Physics Self-Study Kit`: `USD 49` (before: `INR 49`)
- `Barron's SAT / ACT 1500+ Vocabulary & Math Set`: `USD 30` (before: `INR 30`)
- `Scaler Academy Foundational Software Track`: `USD 600`
- `Coursera AP Computer Science`: `USD 49`
- `Python & Data Analysis Certification Course`: `4500` (ambiguous bare numeric preserved without inventing currency)
- `Arya SAT Preparation Program`: `INR 30000`

---

## 4. Exact-Step Relevance Before and After

| Step Query (Live Node + Python Bridge) | Before (Phase 2.3) | After (Phase 2.4) |
|---|---|---|
| **Student Burnout and Time Management Coaching** (`non_academic`, `micro`/`nano`) | False match: `Logistics & Inventory Management Essentials` (`INR 1299`) | **`0` matches** (`No verified micro/nano resources matched this non_academic step.`) |
| **Exam Stress and Anxiety Counselling** (`non_academic`, `macro`) | `0` matches | **`0` matches** (`No verified macro resources matched this non_academic step.`) |
| **Data Analyst Resume and Portfolio Review** (`jobs`, `micro`/`nano`) | `0` dataset matches | **`0` matches** (no false filler) |
| **Software Engineer System Design Interview** (`jobs`, `micro`) | `0` matches on narrow Node probe; Python E2E `macro` returns free CS courses (`Coursera`, `MIT OCW`, `Harvard CS50`), `micro` returns `Scaler Academy`, `Python & Data Analysis`, `Coursera AP CS` | Preserved in Python E2E; `0` false matches on narrow query |
| **AP Physics Mechanics Preparation** (`academic`, `micro`) | `AP Physics Self-Study Kit`, `Mathematics and Physics Readiness Assessment` | `AP Physics Self-Study Kit` (`USD 49`), `Mathematics and Physics Readiness Assessment` (`499`) |

**Dataset Investigation Notes (No Dataset Records Rewritten):**
- `IEEE Software & Computing Magazine` (2 MongoDB docs): `goal: ""`, `features: ""` (title-only); now gated by `doc.tokenSet.size <= 6` requiring multi-token/TF-IDF evidence.
- `Edutechex` (13 MongoDB docs): broad SAT/AP/Ivy/tutoring keyword packing in `features`; not rewritten automatically.

---

## 5. School K-12 Grade & Subject Matching Results

Live Node `internal-step` (`school_k12`, `micro`) results:
- **Class 8 Science Lab Experiments** (`grade: Class 8`): **`0` matches** (previously returned `Mathematics and Physics Readiness Assessment` — now cleanly rejected).
- **Class 8 Mathematics** (`grade: Class 8`): `Mathematics and Physics Readiness Assessment` (`499`, `cur=null`) — preserved.
- **Class 10 CBSE Mathematics Foundations** (`grade: Class 10`): `Mathematics and Physics Readiness Assessment` (`499`, `cur=null`) — preserved.
- **Class 11 Physics** (`grade: Class 11`): `AP Physics Self-Study Kit` (`USD 49`), `Mathematics and Physics Readiness Assessment` (`499`) — preserved.
- **Class 12 Advanced Mathematics** (`grade: Class 12`): `Mathematics and Physics Readiness Assessment` (`499`) — preserved.

---

## 6. Cross-Step Deduplication Results & Trade-offs

- **Implementation:** `Marketplace.jsx` tracks `pathDisplayedIdsRef` scoped by `${userScope}::${pathId}` (resetting when switching users or paths) and sends `&exclude_ids=...` containing IDs already displayed in *other* steps of the current path.
- **Observed Backend/Bridge Behavior:**
  - Academic Path (`AP Physics Mechanics` → `AP Physics Electricity and Magnetism` → `Digital SAT Math Prep`): Step 1 returns 2 AP Physics items; Step 2 with `excludeIds` excludes those 2 items (`[]`), preventing repetition; Step 3 (`Digital SAT Math Prep`) returns 5 SAT items cleanly.
  - Jobs Path (`System Design Interview Prep` → `Backend Portfolio and Resume Review` → `Technical Mock Interviews`): Step 1 `[]`, Step 2 `['Developer Code Review Specialist']`, Step 3 `[]`.
- **Trade-off Reported:** Because MongoDB currently only has 2 `micro` AP Physics records, hard exclusion via `excludeIds` across consecutive AP Physics steps leaves the second step with `0` dataset matches rather than reusing a genuinely relevant multi-step resource. Keeping exclusions strictly scoped per-path/per-step prevents global blacklisting across paths/users.

---

## 7. Macro Generated Guidance Results

- **Source Inspection (`navi-agent/code/main.py` & `Marketplace.jsx`):**
  - The Path Engine supplies step-level `macro_free` items in `step.macro_view.marketplace` / `step.marketplace` during roadmap generation (and domain-aware `macro_free` fallback templates when LLM output is missing).
  - `Marketplace.jsx` merges verified API results (`Dataset (MongoDB)` / `Dataset (S3)` / `External`) with step-embedded `macro_free` items labeled with the `Generated` badge, keeping `source_type: "generated"` distinct from `dataset` and `external`, without fabricating URLs (`"No external provider link available"`), ratings, or prices (`"Price unavailable"` when missing).
  - When both API and embedded items are empty for a tab, `Marketplace.jsx` renders `"No <Category> for this filter"` without injecting generic filler.

---

## 8. Price Configuration Status

All four environment variables remain **unset**:
- `NAAVI_MICRO_MAX_PRICE_INR` (unset)
- `NAAVI_MICRO_MAX_PRICE_USD` (unset)
- `NAAVI_NANO_MIN_PRICE_INR` (unset)
- `NAAVI_NANO_MIN_PRICE_USD` (unset)

**Current behavior while unconfigured:**
- `macro` strictly permits only `price === 0`, explicit `Free`, or `generated` items.
- `micro` rejects free items and enforces **no upper price cap**.
- `nano` rejects free items and enforces **no minimum price floor** (`isOneOnOne || price > 0`), so paid items qualify for both `micro` and `nano`.
- INR and USD are never compared against each other, and items with unknown/ambiguous currency (`currency: null`) are not compared against INR or USD thresholds.

---

## 9. Frontend Test Evidence & Limitations

- **Frontend Production Build:** `cd navi-agent/frontend && npm run build` (`vite build`) **passed** (`✓ built in 14.50s`, 262 modules transformed).
- **Live Browser Session Limitation:** We attempted to launch `vite preview` (`127.0.0.1:5179`) with the `browser` subagent, but Chrome remote debugging is not enabled on this host (`Could not find DevToolsActivePort for chrome at C:\Users\Dell\AppData\Local\Google\Chrome\User Data\DevToolsActivePort (ENOENT)`), and `navi-agent/frontend` has no Vitest/Jest DOM test runner installed in `package.json`. Therefore, card rendering (`sourceBadge`, `"Price unavailable"`, `"No external provider link available"`, and zero admin controls) is verified by **source inspection + production Vite build + live Python/Node API payloads**, not an interactive authenticated Chrome browser session.

---

## 10. Regression Results

| Suite | Environment / Mode | Result |
|---|---|---|
| `careers-backend-node-v.1/tests/p2UnifiedBridge.test.js` | Live S3 + MongoDB (`BypassSandbox: true`) | **PASS (10/10)** |
| `careers-backend-node-v.1/tests/p0Security.test.js` | Live S3 + MongoDB (`BypassSandbox: true`) | **PASS** |
| `careers-backend-node-v.1/tests/p6MarketplaceAdminIntelligence.test.js` | Live S3 + MongoDB (`BypassSandbox: true`) | **PASS (14/14)** |
| `careers-backend-node-v.1/tests/p7MarketplaceTransactions.test.js` | Live MongoDB + Mocked Razorpay | **PASS (17/17)** |
| `careers-backend-node-v.1/tests/p8PartnerManagement.test.js` | Live MongoDB (`20 passed, 0 failed`) | **PASS (20/20)** |
| Python FastAPI Bridge (`p21_e2e.py`) | Live Python FastAPI TestClient → Live Node (`4599`) → S3 + MongoDB | **PASS (12/12 HTTP 200)** |
| Phase 2.4 Currency Unit + Live API Probe (`p24_verify_all.js`) | Unit + Live Node (`4599`) → S3 + MongoDB | **PASS (10/10 unit + 10/10 live API)** |
| `navi-agent/frontend` (`npm run build`) | Production Vite build | **PASS (`14.50s`, 262 modules)** |
