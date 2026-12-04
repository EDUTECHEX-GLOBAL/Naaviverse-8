# NaaviVerse – Marketplace Diagnosis and Stabilization Report

## 1. Architecture Trace: Who Handles `/api/marketplace/recommendations/default/1`?

There are **two distinct Marketplace implementations** in the codebase:

1. **Python Path Engine Marketplace (`navi-agent/code/main.py` & `marketplace_service.py`)**:
   - **Active route for `GET /api/marketplace/recommendations/default/1?...budget_tier=...`**: Handled by `navi-agent/code/main.py:5190` (`@app.get("/api/marketplace/recommendations/{path_id}/{activity_id}")`), called by `navi-agent/frontend/src/pages/Marketplace.jsx:303`.
   - **Data Source**: Uses `navi-agent/code/marketplace_service.py` (`_seed_verified_catalog()` — a static in-memory catalog of verified academic items). It does **not** read the AWS S3 Excel dataset (`US_Class9_12_College_Prep_Institutions_1000_v2.xlsx`) or the Node.js `marketplace_items` collection.

2. **Node.js Production Marketplace (`careers-backend-node-v.1`)**:
   - **Active route for `naaviverse-frontend`**: `POST /api/marketplace/recommendations/step` (`routes/MarketplaceRouter.js` → `MarketPlaceController.js` → `RagMarketplaceService.js` + `S3MarketplaceService.js` + `MarketplaceModel`), called by `naaviverse-frontend/src/pages/UserMarketplace.jsx` via `src/services/marketplaceApi.js`.
   - **Data Source**: Merges live **AWS S3 Excel dataset** (`s3://navvi-edutechex/US_Class9_12_College_Prep_Institutions_1000_v2.xlsx`, **1,000 records**) with **MongoDB `marketplace_items`** (**2,644 records**) and optional verified external resources, ranked by `0.65 * normalizedSemanticScore + 0.35 * naaviScore`.

---

## 2. Root Cause & Fix: Repeated `/api/marketplace/recommendations/default/1` Requests

### Root Cause (`navi-agent/frontend/src/pages/Marketplace.jsx`)
1. The `useEffect` hook fetching `${API}/api/marketplace/recommendations/${targetPathId}/${step.id}?...&budget_tier=${budgetParam}` included `activeCategory` in its dependency array. Every click between category tabs (`mentors`, `vendors`, `institutions`, `distributors`) re-fired the exact same HTTP request even though the endpoint does not filter by `category`.
2. Switching between `micro` and `nano` views both mapped to `budget_tier=standard`, re-firing an identical `budget_tier=standard` request because there was no client-side response cache per `(pathId, step.id, budget_tier)`.

### Fix Applied (`navi-agent/frontend/src/pages/Marketplace.jsx`)
- Removed `activeCategory` from the `useEffect` dependency array.
- Added `apiCacheRef` keyed by `${targetPathId}:${step.id}:${budgetParam}` so revisiting views or switching between `micro` and `nano` (`standard`) reuses the cached response instead of firing duplicate HTTP calls, while keeping `low_cost` (`macro`) vs `standard` (`micro`/`nano`) and explicit `reloadTrigger` refreshes intact.
- **Before vs After Request Count** (for 1 step, browsing 3 views × 4 categories):
  - **Before**: Up to **12** HTTP calls per step (`low_cost` × 4, `standard` × 8).
  - **After**: At most **2** HTTP calls per step (`1` for `low_cost`, `1` for `standard`).

---

## 3. S3 Excel Dataset Verification (`navvi-edutechex`)

Verified directly against live AWS S3 (`US_Class9_12_College_Prep_Institutions_1000_v2.xlsx`):
- **Cold Download & Parse**: **1,000 records** loaded and normalized in **2,074 ms**, `Cache: Miss`, `Version/ETag: 697a4f2dbbeb22dcc1041056ef797d4b:1000`.
- **Warm Cache Hit**: **1,000 records** served in **0 ms**, `Cache: Hit`.
- **ETag Revalidation & Error Handling**: Verified via `tests/s3Marketplace.test.js` (all tests passed).

---

## 4. MongoDB Atlas Quota Diagnosis (`516 MB / 512 MB`)

Read-only `listDatabases` and `collStats` inspection across both configured MongoDB URIs revealed:

1. **Node.js `DATABASE_URI` (`naavi-mock`, `NaaviVerse`, etc.)**: Total cluster footprint is **10.15 MB** (`naavi-mock` = `8.81 MB`; `marketplace_items` = `2,644` docs / `1.29 MB`; `marketplace_analytics` = `495` docs / `0.47 MB`). **Not over quota.**
2. **Python `MONGODB_URI` (`naaviagent` + `sample_mflix`)**:
   - `naaviagent.research_evaluations`: **35 docs = 295.63 MB uncompressed** (~8.4 MB/doc due to embedded full 200-step pathway JSON snapshots).
   - `naaviagent.pending_paths`: **70 docs = 94.11 MB uncompressed** (~1.34 MB/doc).
   - `naaviagent.student_progress`: **45 docs = 8.82 MB uncompressed**.
   - `naaviagent.marketplace_feedback`: **16 docs = 0.01 MB** (tiny, not the cause of bloat, though cluster-wide writes are blocked when Atlas M0 exceeds 512 MB).
   - `sample_mflix`: **117.14 MB on disk** (Atlas sample movie database sitting on the same M0 512 MB cluster).
   - Combined uncompressed logical data + indexes exceeds the 512 MB M0 Free Tier limit, causing Atlas to block writes across the cluster.

### Safe Storage Recommendations (No Data Deleted Without Approval)
1. **Drop `sample_mflix` database** on the M0 cluster (frees ~117 MB immediately with zero impact on NaaviVerse).
2. **Prune or externalize full pathway JSON snapshots** inside `naaviagent.research_evaluations` (35 docs = 295.63 MB) and archive stale `pending_paths` (70 docs = 94.11 MB) to S3 or retain summary metrics only.

---

## 5. Focused Marketplace Test Evidence

| Test Case | Endpoint / Service | HTTP / Result | Count | Source | Cache | Time |
|---|---|---|---|---|---|---|
| Python FastAPI (`budget_tier=low_cost`) | `GET /api/marketplace/recommendations/default/1` | `200 OK` | 6 | `marketplace_service.py` | N/A | 14.6 ms |
| Python FastAPI (`budget_tier=standard`) | `GET /api/marketplace/recommendations/default/1` | `200 OK` | 6 | `marketplace_service.py` | N/A | 4.69 ms |
| Node S3 Cold Dataset Fetch | `S3MarketplaceService.getMarketplaceDataset()` | `Success` | 1,000 | AWS S3 (`navvi-edutechex`) | Miss | 2,074 ms |
| Node S3 Warm Dataset Fetch | `S3MarketplaceService.getMarketplaceDataset()` | `Success` | 1,000 | AWS S3 (`navvi-edutechex`) | Hit | 0 ms |
| Grade 10 Physics (`macro`) | `RagMarketplaceService.recommendForStep()` | `Success` | 8 | MongoDB + S3 (top: `Crash Course AP Physics`, score `43.3`) | S3 Hit / Vec Miss | 6,371 ms |
| Grade 10 Physics (`micro`) | `RagMarketplaceService.recommendForStep()` | `Success` | 8 | Verified External + S3 + MongoDB (top: `Physics Classroom`, score `84.3`) | S3 Hit / Vec Hit | 4,433 ms |
| Digital SAT (`micro`) | `RagMarketplaceService.recommendForStep()` | `Success` | 8 | MongoDB + S3 (top: `Arya SAT Preparation Program`, score `72.7`) | S3 Hit / Vec Hit | 41 ms |
| Repeat Digital SAT (`micro`) | `RagMarketplaceService.recommendForStep()` | `Success` | 8 | MongoDB + S3 (top: `Arya SAT Preparation Program`, score `72.7`) | S3 Hit / Vec Hit | 42 ms |

---

## 6. Pending Items
1. Approve dropping `sample_mflix` / archiving `research_evaluations` snapshots on the `MONGODB_URI` M0 Atlas cluster to unblock cluster writes.
2. (Optional, if desired) Decide whether `navi-agent/code/main.py`'s `/api/marketplace/recommendations/{path_id}/{activity_id}` should proxy to the Node.js S3 + RAG Marketplace (`careers-backend-node-v.1`) so `navi-agent/frontend` also receives the 1,000 S3 + 2,644 MongoDB records instead of the 15-item Python seed catalog.
