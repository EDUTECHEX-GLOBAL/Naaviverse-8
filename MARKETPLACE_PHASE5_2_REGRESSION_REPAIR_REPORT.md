# NaaviVerse Marketplace – Phase 5.2: Regression Failure Investigation & Repair Report

**Date:** 2026-11-27  
**Mode:** Strictly Test & Runtime Reliability Repair (zero MongoDB writes/deletes/merges, zero S3 classification/data changes, zero ranking/pricing/threshold changes, Phase 6 not started)  
**Deliverable:** [MARKETPLACE_PHASE5_2_REGRESSION_REPAIR_REPORT.md](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE5_2_REGRESSION_REPAIR_REPORT.md)

---

## 1. Root Cause of Each Failure

### A. `p2UnifiedBridge.test.js` – Tests 12 & 14 (`request is not defined`)
- **Root Cause:** Test setup bug. Helper `httpReq(port, method, reqPath, { headers, body })` was defined at the top of `p2UnifiedBridge.test.js`, and Tests 1–9 called `httpReq(...)` directly. Tests 12 and 14 (added in earlier phases) called `request("POST", "/api/marketplace/recommendations/internal-step", { ... })`, which had never been defined in `runTests()`.
- **Impact:** Tests 12 and 14 threw `ReferenceError: request is not defined` before making any HTTP call.

### B. `p2UnifiedBridge.test.js` – Test 6 (`assert.ok(!firstIds.includes(r.id))`)
- **Root Cause:** Test assumption vs. Phase 2.5 cross-step reuse + 2,000 ms external verification budget.
  - `mockDbItems` only contained **one** `jobs` / `micro` career coaching item (`db_missing_price_url`).
  - Previously, when external verification returned an external career-coaching resource within 2,000 ms, `step2` (`excludeIds: firstIds`) had a fresh external alternative.
  - When external verification exceeded the 2,000 ms budget, `freshCandidates` had `0` items (or `< limit` when `limit: 5` was requested). Per `MarketPlaceController.js` lines `1318–1321`, when `filtered.length < limit` and `repeatedCandidates.length > 0`, `MarketPlaceController.js` intentionally pads with eligible `repeatedCandidates` (`dedupStatus: "reused_relevant_no_alternative"`), causing `firstIds[0]` to appear in `step2`.
- **Fix:** Added a second distinct `jobs`/`micro` career-coaching mock item (`db_career_coach_alt`) in `mockDbItems` and set `limit: 1` on both Step 1 and Step 2 in Test 6 so a genuine fresh dataset alternative exists (`freshCandidates.length >= limit`) and `excludeIds` strictly excludes `firstIds` without depending on external verification timing or altering production deduplication rules.

### C. `p0Security.test.js` – Line 232 (`validRec.body.recommendations.length > 0`)
- **Root Cause:** Test mock assumption invalidated by Phase 5 S3 layer classification fix + 2,000 ms external verification budget.
  - `p0Security.test.js` mocked `marketplaceModel.find = () => ({ lean: async () => [] })` (0 MongoDB items) while querying `{ step: { title: "Digital SAT Prep", subject: "SAT" }, layer: "macro", limit: 3 }`.
  - Before Phase 5, all 1,000 S3 items were mistakenly tagged `layer: "macro"`, so S3 supplied items. After Phase 5's `classifyS3Layer()` fix, S3 has `0` `macro` items (`748` micro, `248` nano, `4` unclassified).
  - With `0` MongoDB items and `0` S3 `macro` items, the request depended solely on external verification; when external verification exceeded the 2,000 ms budget, `0` recommendations were returned.
- **Fix:** Updated the `marketplaceModel.find` mock in `p0Security.test.js` to return one realistic active free `macro` SAT dataset item (`db_sat_macro`, `"Official Digital SAT Study Guide"`) so the authenticated student `/recommendations/step` security test verifies live dataset retrieval deterministically even when external verification times out.

---

## 2. Files Changed & Exact Changes

Only test files were modified; **no production source files were changed**.

1. [p2UnifiedBridge.test.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p2UnifiedBridge.test.js)
   - Line `60`: Added `db_career_coach_alt` (`Career Coaching & Interview Strategy`, `jobs`, `micro`, `40 USD`) to `mockDbItems`.
   - Lines `87–91`: Defined `const request = (method, reqPath, body) => httpReq(port, method, reqPath, { headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET }, body });`.
   - Line `178` & `192`: Set `limit: 1` on Test 6 Step 1 and Step 2 so `excludeIds` deduplicates deterministically against `freshCandidates` without triggering `repeatedCandidates` padding.

2. [p0Security.test.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p0Security.test.js)
   - Lines `154–168`: Replaced `marketplaceModel.find = () => ({ lean: async () => [] })` with a single active free `macro` SAT record (`db_sat_macro`).

---

## 3. Before-and-After Test Results

| Check | Before (Phase 5.1) | After (Phase 5.2) | Exact Outcome |
|---|---|---|---|
| `p2UnifiedBridge.test.js` | `12 passed, 3 failed` | **`15 passed, 0 failed`** | All 15 tests passed (`BypassSandbox: true` for live S3). |
| `p0Security.test.js` | `FAILED` (line 232) | **PASS** | SSRF blocking, 401/403/200 auth, rate limiting (429), Macro/Micro gating, and error masking all passed (`BypassSandbox: true` for live S3). |
| `p6MarketplaceAdminIntelligence.test.js` | `14/14` PASS | **PASS (`14/14`)** | All 14 admin & partner intelligence tests passed (`BypassSandbox: true` for live S3). |
| `p7MarketplaceTransactions.test.js` | `17/17` PASS | **PASS (`17/17`)** | All 17 transaction, webhook & credit tests passed. |
| `p8PartnerManagement.test.js` | `20/20` PASS | **PASS (`20/20`)** | All 20 partner management & commission tests passed. |
| `p5_verify_s3_layers.js` | PASS | **PASS** | Live S3 counts verified: `{"nano":248,"micro":748,"unclassified":4}`. |
| `p252_admin_auth_audit.py` | PASS | **PASS** | All 8 admin authorization security scenarios & 14 direct endpoint checks passed (`uvicorn` on `127.0.0.1:8002`). |
| `p21_e2e.py` | `12/12` PASS | **PASS (`12/12` HTTP 200)** | All 12 Python-to-Node E2E cases returned `status=ok`, including live `dataset:s3` results in `CASE 05` (`node_e2e_server.js` on `127.0.0.1:4599`). |
| `navi-agent/frontend` `npm run build` | PASS (`262` modules) | **PASS (`262` modules)** | `vite build` succeeded in `5.01s`. |

---

## 4. Confirmation That Existing Security & Marketplace Rules Remain Intact

- **2,000 ms external verification budget:** Unchanged in `RagMarketplaceService.js` (observed firing cleanly in telemetry without blocking dataset results).
- **65/35 ranking, Phase 3 relevance thresholds, category isolation, Macro/Micro/Nano eligibility, cross-step reuse, price/currency detection, SSRF/auth protections, and S3 layer classification:** All untouched.
- **Data & manifests:** Zero MongoDB writes/deletes, zero S3 changes, and Phase 5.1 manifests untouched.

---

## 5. Remaining Blockers & Recommendations

- **No test failures remain.**
- **Note for CI/Local runs:** `p2UnifiedBridge.test.js`, `p0Security.test.js`, `p6MarketplaceAdminIntelligence.test.js`, `p5_verify_s3_layers.js`, and `p21_e2e.py` require network access to AWS S3 (`navvi-edutechex`) and/or MongoDB Atlas.
- **Ready for review:** Waiting for explicit approval before any Phase 6 duplicate cleanup or S3 classification updates.
