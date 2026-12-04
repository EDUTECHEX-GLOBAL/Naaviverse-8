# NaaviVerse Marketplace — Phase 6.6.3: Fallback Architecture Audit

## 1. Existing Integrations & Configuration Inspected
- **Node Environment (`careers-backend-node-v.1/.env`):** Contains **no** `GROQ_API_KEY`, `GROQ_MODEL`, or external web-search API keys (no SerpAPI/Tavily/Google Search key).
- **Python Environment (`navi-agent/code/.env`):** Contains `GROQ_API_KEY_1`, `GROQ_API_KEY_2`, and `GROQ_API_KEY1`–`GROQ_API_KEY5` (active 5-key pool used by `navi-agent/code/main.py`).
- **Node Groq Client (`RagMarketplaceService._getGroqClient`):** Checks `process.env.GROQ_API_KEY || process.env.GROQ_API_KEY_1 || process.env.GROQ_API_KEY1`. Candidate models: `process.env.GROQ_MODEL` or `["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"]` (external) and `["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "llama-3.1-8b-instant"]` (generation).
- **No Duplicate Engine Created:** Reused `RagMarketplaceService` (`retrieveVerifiedExternalResources`, `_verifyExternalUrl`) and orchestrated fallback inside `MarketPlaceController.getInternalStepRecommendations`.

## 2. Why Fallback Was Previously Bypassed
In Phase 6.6.1/6.6.2, `RagMarketplaceService.recommendForStep` checked `finalRecs.length < Math.min(3, limit)` **before** `MarketPlaceController` ran Phase 6.6.2 filtering. When `Class 8 Science — Force and Pressure` (`9` raw hits) or `Exam Stress Management` (`36` raw hits) returned raw candidates that were all subsequently rejected by Phase 6.6.2, external fallback was never triggered.

## 3. New Fallback Decision Flow (Implemented)
1. Retrieve `topK` dataset candidates (`allowExternal: false`).
2. Apply Phase 6.6.2 category, sub-segment, grade/stage, topic, partner, exclusion, deduplication, and view/price filters.
3. Retain all eligible `dataset` resources first.
4. If `filtered.length < limit`, attempt `retrieveVerifiedExternalResources` within a bounded timeout (`RAG_EXTERNAL_VERIFY_BUDGET_MS`, default `4500ms`) and apply all Phase 6.6.2 filters + URL/name dedup.
5. If `filtered.length < limit` and `view === "macro"`, attempt `generateStepSpecificResources` within a bounded timeout (`RAG_GENERATION_TIMEOUT_MS`, default `6000ms`) and apply strict structural/safety validation.
6. Return eligible resources with explicit `source_type` (`dataset` | `external` | `generated`) and full internal `diagnostics` (`fallbackStatus`).
