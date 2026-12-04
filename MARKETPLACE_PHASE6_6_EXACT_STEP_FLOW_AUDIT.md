# NaaviVerse Marketplace — Phase 6.6: Exact-Step Flow Audit

**Status:** Read-Only Audit Complete  
**Scope:** End-to-end request/response lifecycle from `navi-agent/frontend/src/pages/Marketplace.jsx` through `navi-agent/code/main.py` and `careers-backend-node-v.1` (`MarketplaceRouter.js`, `MarketPlaceController.js`, `RagMarketplaceService.js`).

---

## 1. End-to-End Request Lifecycle

```mermaid
flowchart LR
    FE["Marketplace.jsx\n(React / Vite)"] -->|"GET /api/marketplace/recommendations/{pathId}/{stepId}"| PY["navi-agent/code/main.py\napi_get_activity_marketplace_recommendations"]
    PY -->|"POST /api/marketplace/recommendations/internal-step\n(x-internal-service-secret)"| RT["MarketplaceRouter.js\nverifyInternalService + internalRecommendLimiter"]
    RT --> CTRL["MarketPlaceController.js\ngetInternalStepRecommendations"]
    CTRL -->|"recommendForStep(body, { dbItems, dbSignature })"| RAG["RagMarketplaceService.js\nHybrid TF-IDF + Dense + 65/35 Ranker"]
    RAG -->|"Fallback if < min(3, limit)"| EXT["retrieveVerifiedExternalResources\n(Groq LLM + SSRF-safe HTTP verify, 2000ms budget)"]
    RAG --> CTRL
    CTRL -->|"Post-filters: category isolation, view tier, excludeIds, dedup"| PY
    PY -->|"Normalized JSON { recommendations, counts, emptyReason }"| FE
```

### 1.1 Frontend Caller (`navi-agent/frontend/src/pages/Marketplace.jsx`)
- **Trigger (`useEffect`, L297–L367):** Fires whenever `[step?.id, step?.title, step?.academic_stage, activeView, contentCategory, subSegment, reloadTrigger, pathId]` changes.
- **Request URL (L339):**
  ```text
  GET ${API}/api/marketplace/recommendations/${targetPathId}/${step.id}
      ?title=${titleParam}&stage=${stageParam}&view=${activeView}
      &budget_tier=${budgetParam}&content_category=${catParam}&sub_segment=${subParam}${excludeParam}
  ```
- **What IS passed:** `pathId` (falls back to `"default"` if `pathData?._id || pathData?.id` is absent, even if `pathData.db_id` is set — observed in Chrome verification), `step.id`, `title`, `stage`, `view`, `budget_tier`, `content_category`, `sub_segment`, `exclude_ids`.
- **What is NOT passed:** `step.description`, `step.subject`, `step.curriculum`, `step.goal`, or `step.grade` (beyond `academic_stage`).
- **Merge & Fallback (L387–L399):** Merges `[...filteredApi, ...rawEmbedded]` where `rawEmbedded` comes from `getViewMarketplaceItems(step, activeView, currentCategory)` (reading embedded `step.macro_view.marketplace` / `step.micro_view.marketplace` / `step.nano_view.marketplace` or `step.marketplace[section]`), deduplicating by `id || resourceId || _id || name || title`.

### 1.2 Python Bridge (`navi-agent/code/main.py`, L5310–L5520)
- **Endpoint:** `@app.get("/api/marketplace/recommendations/{path_id}/{activity_id}")` (`api_get_activity_marketplace_recommendations`).
- **Path Resolution:** Calls `doc, roadmap_data = await _resolve_pathway_roadmap(path_id)` and searches for `act` matching `activity_id`.
- **Fallback for unsaved/unmatched steps:** When `path_id` is `"default"` or `act` is not found in MongoDB, it constructs a synthetic `act` with `description: ""` and `subject: ""`.
- **Node Forwarding:** Posts to `${node_base}/api/marketplace/recommendations/internal-step` with header `x-internal-service-secret` and body:
  `{ pathId, stepId, stepTitle, stepDescription, contentCategory, subSegment, partnerCategory, view, budgetTier, subject, grade, stage, excludeIds, limit }`.

### 1.3 Node Router & Controller (`MarketplaceRouter.js` & `MarketPlaceController.js`)
- **Routes (`MarketplaceRouter.js`):**
  - `POST /api/marketplace/recommendations/step` (`verifyToken`, `ragRecommendLimiter`) -> `getSmartStepRecommendations` (enforces `isLayerUnlockedForUser` for `micro`/`nano`).
  - `POST /api/marketplace/recommendations/internal-step` (`verifyInternalService`, `internalRecommendLimiter`) -> `getInternalStepRecommendations` (used by Python Path Engine bridge).
  - `POST /api/marketplace/recommendations/pathway` (`verifyToken`, `ragRecommendLimiter`) -> `getPathwayMarketplaceRecommendations`.
- **`getInternalStepRecommendations` (`MarketPlaceController.js`, L1258–L1409):**
  1. Loads cached active MongoDB `marketplace_items` (`loadCachedDbMarketplaceItems`).
  2. Calls `ragMarketplaceService.recommendForStep({ step: ..., studentProfile: { activeSegment: contentCategory, subSegment, budgetTier }, layer: view, topK: Math.max(limit * 4, 24) }, ...)`.
  3. Post-filters the returned `recommendations` through:
     - `passesContentCategoryIsolation(item, contentCategory, stepContext)`
     - `partnerCategory` filter (if provided)
     - `normalizeResourceName` deduplication
     - `resolvePriceAndCurrency` + `matchesViewTier(item, view, budgetTier, thresholdCfg)`
     - `excludeIds` filtering
  4. Returns `{ status: true, recommendations, counts: { total, dataset, external, generated }, emptyReason }`.

---

## 2. Critical Flow Defects Identified

1. **Silent Context Loss on `Marketplace.jsx` -> `main.py` (`Marketplace.jsx` L339 & `App.jsx` L771):**
   - `App.jsx` passes `pathId={pathData?._id || pathData?.id || "default"}`, ignoring `pathData?.db_id`, so unsaved or `db_id`-keyed paths send `pathId = "default"`.
   - `Marketplace.jsx` does not send `description` or `subject` query parameters. When `act` cannot be resolved from MongoDB, `stepDescription` and `subject` arrive at Node as `""`.
   - **Verified Impact (Chrome vs Script Comparison):** For `Class 8 Science — Force and Pressure`, passing `stepTitle` + `stepDescription` in the 14-step audit yielded 3 `macro` items, whereas in headless Chrome (where `Marketplace.jsx` omitted `stepDescription`), Node logged `returning 0 dataset matches` and rendered `0` cards.

2. **`topK` Ignored / Premature Slice Before Post-Filtering (`MarketPlaceController.js` L1293 vs `RagMarketplaceService.js` L1203):**
   - `MarketPlaceController.js` passes `topK: Math.max(limit * 4, 24)` expecting a broad candidate pool before controller-level post-filtering (`passesContentCategoryIsolation`, `matchesViewTier`, `excludeIds`).
   - However, `RagMarketplaceService.recommendForStep` reads `const limit = Number(payload.limit || options.limit || 8)` and slices `internalRecs.slice(0, limit)` **before** returning to `MarketPlaceController`.
   - Because `topK` is ignored, at most 8 candidates ever reach `MarketPlaceController` post-filtering, causing avoidable empty results when several of the top 8 fail category isolation or view-tier checks.

3. **Duplicate View/Layer Filtering Across Service & Controller:**
   - `RagMarketplaceService._passesMetadataFilters` filters by `meta.layer !== stepCtx.layer`, and then `MarketPlaceController.getInternalStepRecommendations` filters again by `matchesViewTier(...)`. Items whose catalog `layer` disagrees with `resolvePriceAndCurrency` are dropped at one stage or the other without replenishment from the candidate pool.
