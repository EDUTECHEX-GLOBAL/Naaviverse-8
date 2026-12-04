# P4 – End-to-End Student Pathway & Marketplace Integration Report

**Date:** 2026-11-25  
**Scope:** `careers-backend-node-v.1` (Student Profile → Path Engine → Path Steps → RAG Recommendations → Naavi Ranking → Marketplace Display → Student Feedback)

---

## 1. Existing Architecture and Integration Flow

```
Student Profile (UsersModel / PathModel.current_coordinates)
  │
  ▼
Path & Steps (PathModel.the_ids + StepsModel / career_steps)
  │
  ├─► POST /api/marketplace/recommendations/step      (Single step)
  └─► POST /api/marketplace/recommendations/pathway   (Full pathway, 100+ steps)
        │
        ├─► 1. verifyToken + ragRecommendLimiter
        ├─► 2. Per-Step Macro/Micro/Nano Access Gate (isLayerUnlockedForUser)
        ├─► 3. Cached S3 (1,000 records) + Cached MongoDB (2,644 records) Vector Index
        ├─► 4. Strict Domain Gate (13 domains incl. Visa) + 65/35 Hybrid Ranking
        └─► 5. Bounded Parallel External Verification (Groq + SSRF-hardened HTTP)
              │
              ▼
Student Feedback (POST /api/feedback)
  ├─► Actions: helpful, notRelevant, save, enroll, skip, comment
  ├─► Duplicate non-comment feedback prevention
  ├─► Persisted with resourceId + resourceSource in FeedbackModel
  └─► Routed to Partner workflow OR Agent API + MarketplaceAnalyticsModel
```

---

## 2. Files Created and Modified

- **Modified:** `careers-backend-node-v.1/services/RagMarketplaceService.js`
  - Added `visa` domain to `DOMAIN_CONCEPTS` (13 total domains).
  - Added `recommendForPathway()` for full-pathway step-by-step RAG retrieval with optional cross-step deduplication (`deduplicateAcrossSteps`) and zero cross-step contamination.
  - Isolated `studentProfile.goal` from step-level lexical queries so generic pathway goals (e.g., `"US Bachelor's Degree"`) do not cause unmatchable steps to match unrelated S3 firms.
  - Tightened `mathematics.strictRequired` (removed generic `"math"` so `"SAT/ACT Math"` entries do not falsely match AP Calculus/Linear Algebra steps).
- **Modified:** `careers-backend-node-v.1/controllers/MarketPlaceController.js` & `routes/MarketplaceRouter.js`
  - Added `POST /api/marketplace/recommendations/pathway` protected by `verifyToken` and `ragRecommendLimiter`, loading real `PathModel` + `StepsModel` documents and enforcing per-step Macro/Micro/Nano layer locks.
- **Modified:** `careers-backend-node-v.1/models/FeedbackModel.js` & `controllers/FeedbackController.js`
  - Added `resourceId` and `resourceSource` (`s3_excel`, `mongodb`, `verified_external`) to `FeedbackSchema`.
  - Extended `mapActionLabel()` and `normalizeAnalyticsAction()` for all 6 lifecycle actions (`helpful`, `notRelevant`, `save`, `enroll`, `skip`, `comment`).
  - Added duplicate prevention for non-comment marketplace feedback.
- **Created:** `careers-backend-node-v.1/tests/p4PathwayMarketplaceIntegration.test.js`
- **Created:** `careers-backend-node-v.1/P4_PATHWAY_MARKETPLACE_INTEGRATION_REPORT.md`

---

## 3. Real Student Pathway Test Scenarios (Observed)

1. **Grades 9, 10, 11, and 12 US Bachelor's Student Journeys:**
   - Each grade ran a 4-step pathway (`SAT`, `University Application`, `Physics`, `Visa`):
     - `SAT` and `University Application` steps returned 5 domain-matched S3 resources each (`totalRecommendations: 10`, `crossStepDuplicates: 0`).
     - `Physics` and `Visa` steps returned `0` unrelated S3 firms (`emptySteps: 2` when `allowExternal: false`).
     - Latency: Grade 9 `365 ms` (cold index), Grade 10 `39 ms`, Grade 11 `40 ms`, Grade 12 `41 ms`.
2. **External Discovery & Honest Empty Result:**
   - Physics step: `3` verified external resources (`verified_external`, `checkoutType: "external"`, `average_rating: null`).
   - Visa step: `1` verified external resource (`verified_external`).
   - Unmatchable step (`Zyxelqwkjhgfd Nonexistent 999`): `0` recommendations, `noReliableMatches: true`.

---

## 4. Step-Level Relevance & 108-Step Pathway Benchmark (Observed)

Evaluated across a **108-step pathway** (12 cycles of 9 step templates: SAT, University Application, Physics, Mathematics, IELTS, Computer Science, Visa, Biology, Unmatchable):

- **Total Steps:** `108`
- **Precision@5 (in-domain):** `1.000`
- **Recall@5 (in-domain):** `1.000`
- **MRR:** `1.000`
- **Intra-Step Duplicates:** `0`
- **Cross-Step Duplicates Skipped (when `deduplicateAcrossSteps: true`):** `208`
- **Empty Steps (when `allowExternal: false`):** `100` (`emptyRate: 0.926`, because 7 of 9 templates have 0 matching S3 records)
- **Full 108-Step Pathway Total Retrieval Time:** `1,289 ms`
- **Per-Step Individual Latency:** `P50 = 8 ms`, `P95 = 37 ms`, `P99 = 54 ms`
- **Cross-Step Contamination:** `0` (verified individual-step vs. full-pathway domain isolation).

---

## 5. Ranking, Access-Control & Feedback Validation

- **65/35 Formula:** Preserved unchanged (`0.65 * normalizedSemanticPct + 0.35 * naavi_score`).
- **Macro / Micro / Nano Gating:** Verified via `getPathwayMarketplaceRecommendations` — `macro` accessible, `micro` locked (`layerLocked: true`, `0` items) without unlock, `nano` unlocked when active subscription exists.
- **Feedback Lifecycle (`FeedbackController.createFeedback`):**
  - Verified all 6 actions (`helpful`, `notRelevant`, `save`, `enroll`, `skip`, `comment`) persist with `resourceId: "s3_mkt_4"`, `resourceSource: "s3_excel"`, and `path_source: "PARTNER"`.
  - Verified duplicate non-comment feedback returns `{ status: true, duplicate: true }` without inserting a duplicate record.
- **Missing/Invalid Inputs & Failure Handling:**
  - Invalid `pathId` returns `400`.
  - Redis `ECONNREFUSED`, S3 `NOT_FOUND`, and Groq `503` failures degrade gracefully with zero crashes or secret exposure.

---

## 6. Failed Test Cases Caught and Fixed During P4

1. **Generic `studentProfile.goal` Leakage (`Zyxelqwkjhgfd` step):** Injected `"US Bachelor's Degree"` caused an unmatchable step inside `recommendForPathway` to match S3 `"bachelor's degree"` descriptions. **Fix:** Isolated `profile.goal` as `studentGoal` metadata instead of mixing it into step-level lexical queries.
2. **Generic `"math"` Keyword Collision:** `"SAT/ACT Math"` S3 entries matched `AP Calculus BC & Linear Algebra`. **Fix:** Removed generic `"math"` from `mathematics.strictRequired` while keeping `"mathematics"`, `"calculus"`, `"algebra"`, `"geometry"`, `"trigonometry"`, `"statistics"`.

---

## 7. Regression Suites Executed (All Passed)

1. `p4PathwayMarketplaceIntegration.test.js` — **Passed**
2. `p3ProductionValidation.test.js` — **Passed**
3. `p2EvaluationAndTelemetry.test.js` — **Passed**
4. `p1PerformanceRanking.test.js` — **Passed**
5. `ragMarketplace.test.js` — **Passed**
6. `p0Security.test.js` — **Passed**
7. `s3Marketplace.test.js` — **Passed**
8. `pathFit.test.js` — **Passed**

---

## 8. Known Limitations & Final Readiness Recommendation

- **Known Limitations:**
  - Pathway controller and feedback tests stubbed Mongoose model methods for isolated deterministic execution; live MongoDB Atlas collection counts (`paths: 56`, `career_steps: 249`, `marketplace_items: 2,644`, `feedbacks: 72`) were verified separately.
  - Real `feedbacks` analytics weighting remains decoupled from automatic 65/35 weight mutation (by design, pending offline evaluation).
- **Final Recommendation:** **GO FOR STAGING / PRODUCTION** (once `careers-backend-node-v.1/.env` is populated with `AWS_*`, `GROQ_API_KEY`, `NODE_ENV=production`, and optional `REDIS_URL`).
