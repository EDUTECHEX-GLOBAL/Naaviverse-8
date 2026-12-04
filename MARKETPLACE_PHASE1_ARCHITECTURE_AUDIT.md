# NaaviVerse Marketplace – Phase 1: Python Frontend and Backend Architecture Audit

**Status:** Phase 1 Complete (Read-Only Audit — No Source Code Modified; Awaiting Approval for Phase 2)

---

## 1. Actual Architecture and Request Flow

The Python Path Engine UI (`navi-agent/frontend`) and the main NaaviVerse app (`naaviverse-frontend`) currently use **two completely separate Marketplace backends**:

```
navi-agent/frontend/src/pages/Marketplace.jsx
  ├─ 1. Checks embedded step data: getViewMarketplaceItems(step, activeView, activeCategory)
  │     └─ Reads step.marketplace[category] / step.{macro,micro,nano}_view.marketplace / step.marketplace.all_recommendations
  └─ 2. If empty, calls Python FastAPI:
        GET ${VITE_API_URL}/api/marketplace/recommendations/${pathId || "default"}/${step.id}?title=...&stage=...&budget_tier=...
          └─ Handled by: navi-agent/code/main.py:5190 (api_get_activity_marketplace_recommendations)
               └─ Calls: navi-agent/code/marketplace_service.py:313 (MarketplaceService.get_recommendations_for_activity)
                    └─ Queries: In-memory 15-item hardcoded catalog (_seed_verified_catalog)
```

By contrast, the production Node.js Marketplace (`careers-backend-node-v.1`) serves `naaviverse-frontend`:
```
POST /api/marketplace/recommendations/step (routes/MarketplaceRouter.js:87, verifyToken + ragRecommendLimiter)
  └─ MarketPlaceController.getSmartStepRecommendations
       └─ S3MarketplaceService (1,000 records from US_Class9_12_College_Prep_Institutions_1000_v2.xlsx)
        + MarketplaceModel (2,644 records from MongoDB)
        + RagMarketplaceService (TF-IDF + local_dense hybrid retrieval + 65/35 ranking)
```

**Confirmed Issue:** `navi-agent/frontend` never reaches the Node.js S3 Excel dataset or MongoDB `marketplace_items` collection.

---

## 2. Exact Files and Functions Responsible

| Layer | File | Function / Symbol | Responsibility |
|---|---|---|---|
| Python Frontend | `navi-agent/frontend/src/pages/Marketplace.jsx` | `Marketplace`, `getViewMarketplaceItems`, `classifyMarketplaceItem`, `formatCardItem`, `resolveProviderUrl` | Renders Macro/Micro/Nano + 4 category tabs; falls back to Python GET API when embedded step items are empty |
| Python Frontend | `navi-agent/frontend/src/components/StudentProgressDashboard.jsx:220` | `fetch(/api/marketplace/recommendations/...)` | Also calls the Python GET endpoint |
| Python Backend | `navi-agent/code/main.py:5190` | `api_get_activity_marketplace_recommendations` | Resolves roadmap step from MongoDB (`_resolve_pathway_roadmap`), calls `marketplace_service`, normalizes fields |
| Python Backend | `navi-agent/code/marketplace_service.py:35` | `MarketplaceService._seed_verified_catalog`, `get_recommendations_for_activity` | Holds 15 hardcoded US-admissions resources and scores them via keyword matching |
| Python Backend | `navi-agent/code/academic_generator.py:353, 800` | `VERIFIED_ACADEMIC_MARKETPLACE_CATALOG`, `generate_comprehensive_academic_marketplace` | Embeds marketplace items into Academic steps from a 38-item static catalog |
| Python Backend | `navi-agent/code/main.py:2082, 2158, 3334` | `get_default_marketplace_by_category`, `build_and_store_final_path` | Embeds LLM/default fallback marketplace items for non-academic & jobs tracks |

---

## 3. Four-Category Audit Results

1. **Academics (`cat == "academic"`)** — *Partially Working (Static Catalog)*:
   - Steps generated via `academic_generator.py` receive embedded `step.marketplace` items from the 38-item `VERIFIED_ACADEMIC_MARKETPLACE_CATALOG`.
   - API fallback hits `marketplace_service.py`, which only covers 9 US-admissions sub-categories (`sat_prep`, `english_prep`, `academic_tutoring`, `competitive_programming`, `stem_robotics`, `portfolio_mentorship`, `application_guidance`, `essay_review`, `visa_guidance`).
2. **Jobs & Careers (`cat == "jobs"`)** — *Broken on API Fallback / Generic Embedded Fallback*:
   - `main.py:2158` provides hardcoded default templates when LLM generation omits items.
   - `Marketplace.jsx:303` **omits `content_category` and `sub_segment` from the GET query string**.
   - `marketplace_service.py` contains **zero** Jobs & Careers items (no interview prep, resume, job boards, or industry mentors), so `score > 0` yields `0` items (`[]`) for non-academic/job steps.
3. **Non-Academic Counselling / Mental Health (`cat == "non_academic"`)** — *Broken on API Fallback*:
   - `main.py:2082` embeds static life-skills/coaching items if LLM omits them.
   - `marketplace_service.py` contains **zero** counselling, mental health, or wellbeing resources, returning `[]` on API fallback.
4. **School K-12 (`schoolK12` / `practical`)** — *Missing Dedicated Category*:
   - `CATEGORY_VARIANTS` (`main.py:1965`) only defines `academic`, `practical`, `jobs`, and `non_academic` — there is no `school_k12` category. School K-12 profiles are routed into `academic` (inheriting US-college-prep items) or `practical`.

---

## 4. Step-Level Coverage Results

- **Steps Receiving Resources**: Academic steps matching SAT, IELTS, CBSE PCM, USACO, MIT OCW, GitHub, EducationUSA, Essay, or F-1 Visa keywords.
- **Steps Receiving No Resources (`[]`)**: Any Jobs/Careers, Counselling/Mental Health, or general K-12 step whose embedded `step.marketplace` is empty for the active category/view and whose title lacks those 9 US-admissions keywords.
- **Category Tab Drop-Off (`Marketplace.jsx:360-363`)**:
  ```js
  const filteredApi = apiItems.filter(item => classifyMarketplaceItem(item) === currentCategory);
  chosenRaw = filteredApi.length > 0 ? filteredApi : (currentCategory === "vendors" ? apiItems : []);
  ```
  - Only `vendors` falls back to showing all `apiItems`; `mentors`, `institutions`, and `distributors` show **empty** whenever `classifyMarketplaceItem()` does not map items to them.
- **Fixed Limit**: `api_get_activity_marketplace_recommendations` clamps `limit` to `max(3, min(limit, 12))` (default `6`).

---

## 5. Current Data-Source Analysis

| Source | Record Count | Categories Covered | Used by Python UI? |
|---|---|---|---|
| `navi-agent/code/marketplace_service.py` | **15** hardcoded items | US undergrad admissions only | **Yes** (active API fallback) |
| `navi-agent/code/academic_generator.py` | **38** hardcoded items | Academic CS/STEM/US admissions | **Yes** (embedded in academic steps) |
| AWS S3 `US_Class9_12_College_Prep_Institutions_1000_v2.xlsx` | **1,000** records | K-12 & college prep institutions, vendors, mentors, distributors | **No** (Node.js only) |
| Node.js MongoDB `marketplace_items` | **2,644** records | Multi-domain partner & curated items | **No** (Node.js only) |

---

## 6. Macro / Micro / Nano Business Rules Audit

**Intended Rules:**
- **Macro**: Mainly free resources and suitable generated resources.
- **Micro**: Affordable, lower-cost resources.
- **Nano**: Premium, higher-cost resources and appropriate 1-on-1 support.

**Confirmed Violations:**
1. **Micro and Nano send identical `budget_tier` (`Marketplace.jsx:301`)**:
   `const budgetParam = activeView === "macro" ? "low_cost" : "standard";` — Nano is indistinguishable from Micro at the API level.
2. **Soft boost instead of tier gating (`marketplace_service.py:360-364`)**:
   `low_cost` only adds `+2.0` to `score` for `is_free=True`, so paid items (`$99`) can still appear in `Macro`, and `standard` has no price range separation between Micro and Nano.
3. **Cross-view fallback repeats items (`Marketplace.jsx:97-99` & `main.py:3351-3359`)**:
   When a view (`macro`/`micro`/`nano`) has no matching items, `getViewMarketplaceItems` returns `catList` unfiltered and `main.py` falls back to `all_recs[:2]`, showing identical cards in Macro, Micro, and Nano.
4. **Price masking (`Marketplace.jsx:214`)**:
   Missing prices are silently labeled `"Free"` in Macro or `"Varies"` in Micro/Nano.

*Recommended Price Thresholds for Approval (INR / USD):*
- **Macro**: `cost == 0` / `"Free"` (plus generated guidance).
- **Micro**: `0 < cost <= ₹5,000` (or `<= $60`) — affordable courses, workbooks, test banks.
- **Nano**: `cost > ₹5,000` (or `> $60`) or verified 1-on-1 mentorship/advising.

---

## 7. Source-Label Implementation Status

- **Missing**: `MarketplaceResource` (`marketplace_service.py:17`), `api_get_activity_marketplace_recommendations` (`main.py:5222`), and `formatCardItem` (`Marketplace.jsx:211`) do **not** track or expose `source_type` (`generated` | `dataset` | `external`).
- **Misleading URL Synthesis (`Marketplace.jsx:195-209`)**: `resolveProviderUrl()` fabricates a `https://www.google.com/search?q=...` link when `url` is absent, and `formatCardItem` hardcodes `isRecommended: true` (`line 236`), making unverified LLM-generated items appear as verified providers.

---

## 8. Repetition and Relevance Root Causes

1. **Same catalog across neighboring steps**: `generate_comprehensive_academic_marketplace()` (`academic_generator.py:866-874`) pads from the top of the 38-item catalog whenever step keywords don't match specifically.
2. **No cross-step deduplication in Python**: Unlike Node's `RagMarketplaceService` (which tracks `usedIds` across pathway steps in P4), Python recommends the same top items (`NCERT`, `Khan Academy`, `EducationUSA`) on consecutive steps.
3. **Category-agnostic API response**: `GET /api/marketplace/recommendations/{path_id}/{activity_id}` ignores `content_category`, `sub_segment`, and `category` (`mentors`/`vendors`/`institutions`/`distributors`).
4. **View-agnostic fallback**: `getViewMarketplaceItems` ignores `view` when `viewFiltered` is empty (`Marketplace.jsx:99`).

---

## 9. Node.js API Integration Recommendation

**Can Python reuse the Node.js S3 + MongoDB Marketplace safely?**
Yes — **recommended**, with a clean compatibility & auth bridge:
- **Why not copy S3 Excel into Python?** Copying S3 + TF-IDF/dense indexing into Python duplicates `S3MarketplaceService.js` and `RagMarketplaceService.js` (P0–P8) and splits cache invalidation.
- **Compatibility & Security Assessment**:
  - Node's `POST /api/marketplace/recommendations/step` requires `verifyToken` (Student JWT) and `ragRecommendLimiter` (`20 req/min`), and uses `POST` JSON `{ stepId, stepTitle, stepDescription, layer, subject, category, limit }`.
  - **Recommended Integration**: Add an authenticated internal service-to-service header/token (or dedicated `/api/marketplace/recommendations/internal-step` route protected by a shared `INTERNAL_SERVICE_SECRET` env var) on Node.js so `navi-agent/code/main.py` can call Node's `RagMarketplaceService` with `(stepTitle, stepDescription, category, content_category, layer, budget_tier)` and receive real S3 + MongoDB + verified-external items with `source` metadata intact.

---

## 10. Prioritized Root-Cause List

| Priority | Type | Root Cause | Location |
|---|---|---|---|
| **P0 (Critical)** | Confirmed | Python Marketplace uses 15-item static US-admissions catalog instead of S3 (1,000) + MongoDB (2,644) | `navi-agent/code/marketplace_service.py:48` |
| **P0 (Critical)** | Confirmed | Zero resources for `jobs`, `non_academic`, and general `school_k12` in `marketplace_service.py`; `content_category` not sent by frontend | `Marketplace.jsx:303`, `main.py:5190` |
| **P1 (High)** | Confirmed | Micro and Nano both send `budget_tier=standard`; no price-band enforcement for Macro/Micro/Nano | `Marketplace.jsx:301`, `marketplace_service.py:360` |
| **P1 (High)** | Confirmed | Missing `source_type` (`generated`/`dataset`/`external`) + `resolveProviderUrl` fabricates Google Search URLs | `Marketplace.jsx:195, 211` |
| **P2 (Medium)** | Confirmed | View fallback (`return catList`) & `all_recs[:2]` repeat identical items across Macro/Micro/Nano | `Marketplace.jsx:99`, `main.py:3351` |
| **P2 (Medium)** | Confirmed | Non-`vendors` tabs drop `apiItems` while `vendors` dumps all unmatched `apiItems` | `Marketplace.jsx:362` |

---

## 11. Recommended Phase 2 Implementation Plan (Pending Approval)

1. **Bridge Python → Node Marketplace RAG**: Add a service-authenticated Node endpoint (or `INTERNAL_SERVICE_SECRET` check) exposing `RagMarketplaceService.recommendForStep` with S3 (1,000) + MongoDB (2,644) + `source_type` metadata, and call it from `main.py:5190` (keeping `marketplace_service.py` only as a labeled `verified_official` fallback when Node is unreachable).
2. **Pass Full Context from `Marketplace.jsx`**: Send `content_category`, `sub_segment`, `category`, and distinct `view=macro|micro|nano` (`budget_tier=free|low_cost|premium`) in API requests.
3. **Enforce Approved Macro/Micro/Nano Thresholds**: Filter strictly by approved price bands without cross-view duplication.
4. **Propagate `source_type` Badges & Honest URLs**: Display `Dataset (S3/MongoDB)`, `Generated`, or `External` badges on cards; remove fabricated Google Search fallback URLs.
5. **Cross-Step Deduplication**: Pass recently recommended `excludeIds` across adjacent steps so neighboring steps don't repeat identical cards unless genuinely justified.

---

## 12. Risks and Regression Tests Required

- **Risks**: Latency if Python calls Node without timeout/fallback (mitigate with 5s timeout + Node's warm vector cache); rate-limit hits on `ragRecommendLimiter` if internal service calls share IP bucket; category leakage if K-12/Jobs filters are too loose.
- **Required Regression Tests (Phase 2)**:
  1. All 4 categories (`Academics`, `Jobs & Careers`, `Non-Academic Counselling`, `School K-12`) returning domain-relevant resources.
  2. Macro/Micro/Nano strict price-tier separation and zero cross-view leakage.
  3. Accurate `source_type` serialization (`dataset` vs `generated` vs `external`).
  4. Adjacent-step uniqueness & zero fabricated URLs.
  5. Existing Node.js P0–P8 suites (`p0Security` through `p8PartnerManagement`).
