# NaaviVerse Marketplace — Phase 6.6.1: `topK` Candidate Retrieval & Replenishment Report

## 1. Changed Files
1. `careers-backend-node-v.1/services/RagMarketplaceService.js`
2. `careers-backend-node-v.1/controllers/MarketPlaceController.js`

---

## 2. Exact Behavior Before vs After

### 2.1 `RagMarketplaceService.recommendForStep`
- **Before:** Ignored `payload.topK` / `options.topK` and sliced `internalRecs.slice(0, limit)` (default `8`) **before** returning to `MarketPlaceController`. When controller filters rejected candidates in the top 8, `MarketPlaceController` had no remaining pool to replenish from.
- **After:** Computes `candidatePoolLimit = rawTopK > 0 ? Math.min(100, Math.max(limit, rawTopK)) : limit` (with a safe upper bound of `100`) and slices `internalRecs.slice(0, candidatePoolLimit)`. Direct callers that do not pass `topK` continue to receive at most `limit` items.

### 2.2 `MarketPlaceController.getInternalStepRecommendations`
- **Before:** Requested `topK: Math.max(limit * 4, 24)` (which was ignored), and re-injected excluded items via `repeatedCandidates` when `freshCandidates.length < limit`.
- **After:**
  1. Requests `limit` and `topK: Math.min(60, Math.max(limit * 6, 36))` from `ragMarketplaceService.recommendForStep`. (Confirmed in live Node telemetry: `resultCount: 36`.)
  2. Applies `passesContentCategoryIsolation` (category isolation).
  3. Applies `partnerCategory` filtering.
  4. Applies `excludeIds` filtering strictly (no re-injection of excluded resources).
  5. Applies `normalizeResourceName` deduplication.
  6. Applies `matchesViewTier` (layer + price eligibility checks).
  7. Applies `.slice(0, limit)` only at the end so the final response never exceeds the requested display limit.
- **Ranking Formula Preserved:** No changes were made to the `0.55 * tfidfScore + 0.45 * denseScore` hybrid retrieval or the `0.65 * semPct + 0.35 * naaviScore` reranking weights.
