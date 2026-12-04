# NaaviVerse Marketplace — Phase 6.6.1: Regression Test Report

## 1. Test Suites Executed
1. **Node.js Regression Suite (`careers-backend-node-v.1/tests/p661_marketplace_context_topk_pricing.test.js`):** **6 / 6 PASSED** (`task-3467`, exit `0`)
2. **Python Bridge Context Test (`p661_python_bridge_test.py`):** **2 / 2 PASSED** (`task-3456`, exit `0`)

---

## 2. Verified Assertions

### Context Restoration
- `App.jsx` resolves `pathData?._id || pathData?.id || pathData?.db_id || "default"` (`PASS`).
- `Marketplace.jsx` encodes and sends `title`, `description`, `subject`, `curriculum`, `grade`, `stage`, `goal`, `view`, `budget_tier`, `content_category`, `sub_segment`, `exclude_ids`, and never fabricates `INR` (`PASS`).
- `navi-agent/code/main.py` preserves `stepDescription`, `subject`, `curriculum`, `grade`, `stage`, `goal` for unsaved paths (`"default"`) AND resolves saved paths via `_resolve_pathway_roadmap` (`PASS`).

### Candidate Retrieval & `topK` Replenishment
- `RagMarketplaceService.recommendForStep` with `15` relevant synthetic DB items, `limit=5`, `topK=12` returned all `12` candidates (`PASS`).
- `MarketPlaceController.getInternalStepRecommendations` with `14` candidates where the first `8` failed controller filters (`4` free in `micro`, `2` excluded, `2` wrong partner category) replenished cleanly from candidates #9..#14, deduplicated `Algebra Mastery Course`, excluded `excl_0`/`excl_1`, and returned exactly `limit=4` items (`PASS`).

### Layer, Pricing & Category Isolation
- With `NAAVI_MICRO_MAX_PRICE_USD=200` and `NAAVI_NANO_MIN_PRICE_USD=150`, `$6,400` was rejected from `micro`, `$20` book was rejected from `nano`, `$99` S3 item without US country/region did **not** auto-infer `USD` (`currency: null`), `"499"` formatted as `"499 (currency unspecified)"`, `"INR 499"` preserved `INR`, and missing `NAAVI_MICRO_MAX_PRICE_INR` / `NAAVI_NANO_MIN_PRICE_INR` were reported in `thresholdConfigStatus.warnings` (`PASS`).
- Representative `non_academic` and `jobs` category isolation checks passed without cross-category leakage (`PASS`).
