# NaaviVerse Marketplace – Phase 2: Unified Recommendation Integration Report

## 1. Objective & Scope
Connected the Python Path Engine Marketplace (`navi-agent/frontend` + `navi-agent/code/main.py`) to the authenticated Node.js S3 + MongoDB RAG Marketplace (`careers-backend-node-v.1`) while preserving all P0–P8 functionality, the `0.65 * normalizedSemanticScore + 0.35 * naaviScore` ranking formula, and existing payment/credit rules.

---

## 2. Files Changed

| File | Changes |
|---|---|
| `careers-backend-node-v.1/middlewares/authJwt.js` | Added `verifyInternalService` using `crypto.timingSafeEqual` against `INTERNAL_SERVICE_SECRET` (`503` if unconfigured, `401` if missing, `403` if invalid). |
| `careers-backend-node-v.1/routes/MarketplaceRouter.js` | Added separate `internalRecommendLimiter` (`internal_rag_rec`, default `120 req/min`) and mounted `POST /api/marketplace/recommendations/internal-step`. |
| `careers-backend-node-v.1/controllers/MarketPlaceController.js` | Added `getInternalStepRecommendations`, `normalizeContentCategory`, `normalizePartnerCategory`, `parseNumericCost`, `matchesViewTier`, and `passesContentCategoryIsolation`. |
| `navi-agent/code/main.py` | Replaced the 15-item static catalog call in `GET /api/marketplace/recommendations/{path_id}/{activity_id}` with an authenticated `httpx` bridge (`5.0s` timeout) to Node's `/api/marketplace/recommendations/internal-step`, returning honest empty/unavailable states without silent static fallback. |
| `navi-agent/frontend/src/pages/Marketplace.jsx` | Sent `view`, distinct `budget_tier` (`free` / `low_cost` / `premium`), `content_category`, and `sub_segment`; removed cross-view fallback, `vendors` catch-all dump, and Google Search URL fabrication; rendered `sourceBadge` (`Dataset (S3)`, `Dataset (MongoDB)`, `External`, `Generated`) and `"Price unavailable"` for missing prices. |
| `navi-agent/frontend/src/components/StudentProgressDashboard.jsx` | Updated `/api/marketplace/recommendations/...` call to pass `view=macro&budget_tier=free`, `content_category`, and `sub_segment`. |
| `careers-backend-node-v.1/tests/p2UnifiedBridge.test.js` *(new)* | Added 6-scenario Phase 2 E2E test suite against live S3 (`1,000` records) + mocked DB items. |

---

## 3. Internal API Contract & Security

- **Endpoint**: `POST /api/marketplace/recommendations/internal-step`
- **Auth Header**: `x-internal-service-secret: <INTERNAL_SERVICE_SECRET>` (backend-only env var; never exposed in frontend code or responses).
- **Rate Limit**: Dedicated `internalRecommendLimiter` (`120 req/min` default) isolated from student `ragRecommendLimiter`.
- **Request Payload**:
  `{ pathId, stepId, stepTitle, stepDescription, contentCategory, subSegment, partnerCategory, view, budgetTier, subject, excludeIds, limit }`
- **Response Payload**:
  `{ status, pathId, stepId, contentCategory, subSegment, view, budgetTier, recommendations: [{ id, resourceId, name, description, partnerCategory, contentCategory, view, budgetTier, price, costDisplay, currency, url, providerName, source_type, dataset_source, verified, relevanceScore, whyRecommended }], counts, emptyReason, thresholdConfigStatus }`

---

## 4. Category Mapping, Macro/Micro/Nano & Source Metadata

- **Content Categories (Strict Isolation)**:
  - `academic`, `jobs`, `non_academic`, `school_k12`
  - Blocks academic/US-college-prep/SAT/CBSE leakage into `jobs` and `non_academic` (Mental Health), and blocks US college-prep auto-population into `school_k12` unless requested by the step itself.
  - `partnerCategory` (`mentor`, `vendor`, `institution`, `distributor`) remains a separate filter.
- **Macro / Micro / Nano Separation**:
  - `macro` → `budget_tier=free` (only free or `generated` items; no paid fallback)
  - `micro` → `budget_tier=low_cost` (affordable paid items; configurable via `NAAVI_MICRO_MAX_PRICE_INR`)
  - `nano` → `budget_tier=premium` (1-on-1 mentorship / premium resources; configurable via `NAAVI_NANO_MIN_PRICE_INR`)
  - Exact numeric thresholds (`₹5,000` / `$60`) are **not hardcoded** — awaiting approval via env configuration (`thresholdConfigStatus` reports whether configured).
- **Source Metadata**:
  - Every item carries `source_type` (`dataset` | `external` | `generated`) and `dataset_source` (`s3` | `mongodb` | `null`), displayed as visible badges on cards.
  - Missing prices display `"Price unavailable"` (never `"Free"`); missing URLs remain `null` (no fabricated Google Search links).
- **Deduplication**:
  - Within-step exact ID deduplication + cross-step `excludeIds` filtering + frontend deduplication preferring dataset-backed API items over legacy embedded items.

---

## 5. Verification Results

- **Phase 2 Unified Bridge (`tests/p2UnifiedBridge.test.js`)**: **6 / 6 passed** (live S3 1,000-record dataset + mocked DB items):
  1. Rejects missing (`401`) and invalid (`403`) `x-internal-service-secret`.
  2. Academic category + Macro/Micro/Nano strict view separation.
  3. Jobs & Careers category excludes unrelated academic items and preserves `source_type`.
  4. Non-Academic Counselling / Mental Health blocks academic leakage.
  5. School K-12 blocks auto-populated US college-prep items.
  6. Missing price is `null` (`"Price unavailable"`), missing URL is `null`, and `excludeIds` deduplicates across steps.
- **Python Bridge Failure Handling (`main.py` via `TestClient`)**: Verified missing `INTERNAL_SERVICE_SECRET` and unreachable Node (`127.0.0.1:59999`) return `status: "unavailable"` and `recommendations: []` cleanly without falling back to the 15-item static catalog.
- **Regression Suites**: `p0Security.test.js` (**PASSED**) and `p8PartnerManagement.test.js` (**20 / 20 PASSED**).

---

## 6. Remaining Configuration / Limitations
1. Set matching `INTERNAL_SERVICE_SECRET` in both `careers-backend-node-v.1/.env` and `navi-agent/code/.env` (and `NODE_MARKETPLACE_URL` in `navi-agent/code/.env` for staging/production).
2. Confirm approved numeric price thresholds for `NAAVI_MICRO_MAX_PRICE_INR` and `NAAVI_NANO_MIN_PRICE_INR` before enforcing hard price cutoffs.
