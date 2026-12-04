# NaaviVerse Marketplace — Phase 6.6: Generation & External Fallback Audit

**Status:** Read-Only Audit Complete  
**Inspected Components:**
- `careers-backend-node-v.1/services/RagMarketplaceService.js` (`retrieveVerifiedExternalResources`, `recommendForStep`)
- `careers-backend-node-v.1/.env` & `navi-agent/code/.env` (presence checks only)
- `navi-agent/frontend/src/pages/Marketplace.jsx` (`formatCardItem`, `handleRegenerateMarketplaceItem`, `getViewMarketplaceItems`)

---

## 1. Live Test Outcome Across All 42 API Calls (14 Steps × 3 Views)

- **`external` count across all 42 calls:** **`0`**
- **`generated` count across all 42 calls:** **`0`**
- **`dataset` count:** `100%` of returned items came from `dataset` (`mongodb` / `s3_excel`).
- Even when dataset retrieval returned **`0` items** (e.g., Step 2 `nano`, Step 10 `micro`, Step 12 `micro`, Step 13 `macro`/`nano`, Step 14 `nano`), **neither external verified resources nor generated step-specific guidance were returned**.

---

## 2. Root Causes Verified in Code & Environment

### 2.1 External Verified Fallback (`retrieveVerifiedExternalResources`, `RagMarketplaceService.js` L850–L960)
1. **Trigger Threshold (`recommendForStep`):**
   - External verification is only attempted when `allowExternal && finalRecs.length < Math.min(3, limit)`.
2. **Missing Groq Key in Node `.env`:**
   - `careers-backend-node-v.1/.env` does **not** define `GROQ_API_KEY` or `GROQ_MODEL` (`has GROQ_API_KEY: false`). When running the Node server standalone, `_getGroqClient()` returns `null` and external lookup immediately returns `[]`.
3. **2,000ms Timeout Budget (`externalVerifyBudgetMs = 2000`):**
   - Even when a Groq key is loaded (as observed in `node_e2e_server.js` during Chrome verification, which loads `navi-agent/code/.env` fallback), `RagMarketplaceService` enforces a strict `2000ms` budget for **both** the Groq LLM completion **and** up to 5 outbound HTTP URL verifications (`_verifyExternalUrl`).
   - In live runs (`task-3377` and `task-3382`), this budget was repeatedly exceeded:
     `[RagMarketplace] External verification exceeded 2000ms budget; returning 1 dataset matches.`
     `[RagMarketplace] External verification exceeded 2000ms budget; returning 0 dataset matches.`
   - Consequently, external verified resources never arrived in time to rescue empty or sparse steps.

### 2.2 Absence of Step-Specific `generated` Resource Synthesis in Node
- `MarketPlaceController.js` (L1142, L1324, L1394) explicitly checks `source_type === "generated"` when counting and view-filtering recommendations.
- However, `RagMarketplaceService.recommendForStep` **never creates `source_type: "generated"` items**. When dataset + external results are empty, it returns `recommendations: []` with `emptyReason` (e.g., `"No verified micro resources matched this school_k12 step."`).

### 2.3 Frontend Embedded & Regeneration Paths (`Marketplace.jsx`)
- **Embedded Step Marketplace (`getViewMarketplaceItems`, L101–L148):**
  - If the Python Path Generator pre-populated `step.macro_view.marketplace` / `step.micro_view.marketplace` / `step.nano_view.marketplace` (or `step.marketplace[section]`), `Marketplace.jsx` merges those embedded items after the API results (`[...filteredApi, ...rawEmbedded]`).
  - Items without `source_type` default to `sourceType = "generated"` (`Marketplace.jsx` L220) and render a `"Generated"` badge.
- **Per-Card Regeneration (`handleRegenerateMarketplaceItem`, L415–L488):**
  - The `"Generate Next Best"` button calls `POST ${API}/api/path/patch-step` on Python (`main.py`), which mutates the embedded step marketplace array in the roadmap rather than calling Node's `RagMarketplaceService`.
  - For dynamic API-returned items (`apiItems`), `item.sourceIndex` is their index in the merged `matchedDynamic` list, which does **not** correspond to a persisted slot in `step.marketplace` if the step had no embedded items for that view/category.

---

## 3. Summary Assessment

- **Is the Marketplace generating relevant step-specific resources when dataset coverage is missing?** **No.**
  - Node's `RagMarketplaceService` produces `0` `generated` items and `0` `external` items (blocked by missing `GROQ_API_KEY` in Node `.env` and a `2000ms` combined LLM+HTTP timeout when a key is present).
  - As a result, steps with zero catalog coverage (CBSE Class 8–10 topics, Exam Stress Management, Academic Burnout Counselling) either return unrelated token-overlap dataset items or an empty state.
