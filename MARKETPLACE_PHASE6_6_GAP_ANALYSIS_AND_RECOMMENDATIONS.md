# NaaviVerse Marketplace — Phase 6.6: Gap Analysis & Recommendations

**Status:** Read-Only Audit Complete (No Production Code Modified)  
**Overall Verdict:** **NOT READY** for claiming exact-step intelligent recommendation behavior across student categories. Dataset retrieval works for well-populated domains (SAT prep, US college admissions, Python/CS), but suffers from severe false-positive leakage, zero external/generated fallback output, missing price thresholds/currencies, and frontend context loss.

---

## 1. Prioritized Gap Summary

| Priority | Gap | Evidence Observed | Impact |
|---|---|---|---|
| **P0** | **False-positive token-overlap retrieval** | `"Class 8 Science"` -> 3 Data Science guides; `"Exam Stress Management"` -> `edX Data Science Essentials`, `NIFT Design Seminar`; `"Resume Preparation for Software Developer"` -> `Niche - University Rankings` | Students see completely irrelevant or wrong-level resources on core steps |
| **P0** | **Zero external & generated fallback (`0/42` calls)** | `GROQ_API_KEY` unset in Node `.env`; `2000ms` combined LLM+HTTP timeout exceeded when key is present; `RagMarketplaceService` never synthesizes `source_type: "generated"` items | Steps without catalog coverage (CBSE K-12 topics, Stress, Burnout) return empty or wrong matches |
| **P0** | **Frontend omits `description`/`subject` & ignores `db_id`** | `App.jsx` L771 ignores `pathData.db_id` -> sends `pathId="default"`; `Marketplace.jsx` L339 omits `description`/`subject` -> Chrome test for Step 12 returned `0` items | Breaks exact-step context for unsaved/new paths and degrades retrieval |
| **P1** | **`topK` ignored before controller post-filtering** | `MarketPlaceController.js` passes `topK: 24`, `RagMarketplaceService.js` L1203 slices `internalRecs.slice(0, limit)` (`8`) before isolation/tier/exclude filters | Valid matches are truncated away before post-filtering, causing false empty views |
| **P1** | **Price thresholds unset & missing `currency`** | All 4 `NAAVI_MICRO_MAX_*` / `NAAVI_NANO_MIN_*` env vars unset; `$5,800–$6,400` in `micro`, `$20` book in `nano`; `"499"` rendered without currency in Chrome | Breaks Macro/Micro/Nano pricing separation and UI clarity |
| **P1** | **Weak category isolation (`academic`, `non_academic`, `school_k12`)** | `academic` unconditionally returns `true`; `non_academic` only checks a narrow logistics/strict-academic regex; `school_k12` allows grad textbooks (`Linear Algebra Done Right`) | Cross-segment pollution across student types |
| **P2** | **Duplicate catalog names & missing URLs** | `Common App` returned twice in Step 5 `macro`; `Python for Data Analysis` twice in Step 6 `micro`; `hasUrl: false` on all 5 Chrome Step 1 cards | Redundant cards and dead-end CTAs (`"No external provider link available"`) |

---

## 2. Recommended Next Implementation Phases (Prioritized)

### Phase 6.6.1 — Context Plumbing, `topK` & Threshold Configuration (Low Risk, High Impact)
1. Pass `pathData?._id || pathData?.id || pathData?.db_id || "default"` in `App.jsx` and include `description` + `subject` (truncated/encoded safely) in `Marketplace.jsx` -> `main.py` -> Node.
2. Honor `payload.topK` in `RagMarketplaceService.recommendForStep` (return `topK` candidates to `MarketPlaceController`, then slice to `limit` *after* `passesContentCategoryIsolation`, `matchesViewTier`, and `excludeIds`).
3. Configure `NAAVI_MICRO_MAX_PRICE_USD`, `NAAVI_MICRO_MAX_PRICE_INR`, `NAAVI_NANO_MIN_PRICE_USD`, `NAAVI_NANO_MIN_PRICE_INR` in `.env` and default missing `currency` safely (e.g., USD for S3 / `$`-prefixed items, INR for India-tagged items) instead of rendering bare `"499"`.

### Phase 6.6.2 — Retrieval Precision & Category Isolation Hardening
1. Add phrase/compound-term disambiguation (`"data science"` != `"school science"`, `"linear algebra"` != `"linear equations"`, `"college application"` != `"job resume"`) and grade-band guards (`school_k12` vs `undergrad`/`grad`).
2. Strengthen `passesContentCategoryIsolation` for `jobs`, `non_academic` (mental health / wellness / soft skills), `school_k12`, and `academic`.
3. Deduplicate dataset items by normalized title+provider before returning final results.

### Phase 6.6.3 — Reliable External Verification & Step-Specific Generated Fallback
1. Configure `GROQ_API_KEY` in `careers-backend-node-v.1/.env` and tune/decouple `externalVerifyBudgetMs` (or cache verified external resources per step signature) so verified external resources actually complete within budget.
2. Implement deterministic/LLM-assisted `source_type: "generated"` step-specific fallback in `RagMarketplaceService` (or cleanly integrate Python's step-specific generation) when dataset + external counts are `< 1`, so students never hit dead-end empty states on uncovered steps.
