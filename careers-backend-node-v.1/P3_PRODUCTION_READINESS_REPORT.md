# NaaviVerse Marketplace RAG – P3 Production Readiness Report

**Date:** 2026-11-25  
**Scope:** `careers-backend-node-v.1` (S3 Excel Ingestion, RAG Retrieval, Ranking, Security, Telemetry, Multi-Instance Caching)

---

## 1. Implementation Changes

1. **Redis Multi-Instance Hardening (`services/SharedCacheService.js`):**
   - Installed `ioredis` in `careers-backend-node-v.1/package.json`.
   - Replaced blocking Redis `KEYS` with non-blocking `SCAN` (`COUNT 100`) in `delPrefix()`.
   - Added `.on("error")` and `.on("ready")` listeners, `isRedisHealthy()`, `disconnect()`, and automatic in-memory TTL fallback when `REDIS_URL` is unset or Redis is unreachable/disconnected.
2. **Persistent Telemetry (`services/RagTelemetryService.js`):**
   - Added JSONL disk persistence (`RAG_TELEMETRY_LOG_PATH`, default `logs/rag_telemetry.jsonl`) with automatic startup hydration (`_hydrateFromDisk()`) so request counters, token totals, cache hit/miss counts, and recent events survive backend restarts.
3. **Bounded External Concurrency & Subject Priority (`services/RagMarketplaceService.js`):**
   - Added a bounded worker pool (`MAX_EXTERNAL_VERIFY_CONCURRENCY`, capped at 5) for `retrieveVerifiedExternalResources()`.
   - Prioritized explicit `step.subject` domain detection before `step.title` to prevent mixed-title queries (e.g., `"IELTS Prep for US Admissions"` with `subject: "IELTS"`) from leaking unrelated S3 admissions firms.
   - Tightened `computer_science` strict domain keyword `"software"` → `"software engineering"` so `"High School Counseling Software"` entries do not match Computer Science steps.
4. **Expanded 116-Case Evaluation Dataset (`tests/ragEvaluationDataset.json`):**
   - Expanded from 12 cases to **116 cases** split evenly into **`dev` (58)** and **`held_out` (58)** across all 12 supported domains (`sat`, `university_application`, `physics`, `ielts`, `biology`, `chemistry`, `economics`, `robotics`, `arts`, `mathematics`, `computer_science`, `humanities`) plus gibberish/unmatchable/unrelated queries.

---

## 2. Files Modified and Created

- **Modified:** `careers-backend-node-v.1/package.json` & `package-lock.json` (added `ioredis`)
- **Modified:** `careers-backend-node-v.1/services/SharedCacheService.js`
- **Modified:** `careers-backend-node-v.1/services/RagTelemetryService.js`
- **Modified:** `careers-backend-node-v.1/services/RagMarketplaceService.js`
- **Modified:** `careers-backend-node-v.1/tests/ragEvaluationDataset.json` (expanded to 116 dev/held-out cases)
- **Created:** `careers-backend-node-v.1/tests/p3ProductionValidation.test.js`
- **Created:** `careers-backend-node-v.1/P3_PRODUCTION_READINESS_REPORT.md`

---

## 3. Redis Multi-Instance Test Results

- **Environment Reality Check:** No standalone Redis server or running Docker daemon is present on `127.0.0.1:6379` in this workspace environment. **Redis is not yet deployed in production/local host.**
- **Graceful Fallback Test:** `SharedCacheService({ redisUrl: "redis://127.0.0.1:6399" })` handled `ECONNREFUSED` without throwing unhandled errors and served reads/writes via in-memory TTL fallback.
- **Multi-Instance `ioredis` TCP Validation:** Two independent `SharedCacheService` instances connected via real `ioredis` over TCP to a local RESP2 test server:
  - Instance A wrote `db_mkt:macro`; Instance B read the exact cached payload over TCP.
  - Instance A called `delPrefix("db_mkt:")` using `SCAN` + `DEL`; Instance B observed eviction (`null`) after clearing its local fallback map.

---

## 4. Evaluation Dataset Coverage (116 Cases)

- **Splits:** `58` `dev` cases + `58` `held_out` cases.
- **Query Types Covered:** Exact subject, paraphrased (no keyword), misspellings, incomplete, ambiguous, mixed-subject, missing-S3 external discovery, and gibberish/unrelated.
- **Domains Covered (12):** `sat`, `university_application`, `physics`, `ielts`, `biology`, `chemistry`, `economics`, `robotics`, `arts`, `mathematics`, `computer_science`, `humanities`, plus `unmatchable`.

---

## 5. TF-IDF vs. Dense vs. Hybrid Comparison (Observed)

| Split | Mode | Cases | Precision@5 | Recall@5 | MRR | In-Domain FPR | Out-of-Scope S3 Leaks | Total Latency |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `dev` | `tfidf` | 58 | `1.000` | `1.000` | `1.000` | `0.000` | `0` | `1,050 ms` |
| `dev` | `dense` | 58 | `1.000` | `1.000` | `1.000` | `0.000` | `16` | `913 ms` |
| `dev` | **`hybrid`** | **58** | **`1.000`** | **`1.000`** | **`1.000`** | **`0.000`** | **`0`** | **`1,060 ms`** |
| `held_out` | `tfidf` | 58 | `1.000` | `1.000` | `1.000` | `0.000` | `0` | `991 ms` |
| `held_out` | `dense` | 58 | `1.000` | `1.000` | `1.000` | `0.000` | `10` | `1,087 ms` |
| `held_out` | **`hybrid`** | **58** | **`1.000`** | **`1.000`** | **`1.000`** | **`0.000`** | **`0`** | **`1,151 ms`** |

- **`hybrid` (default) achieves 1.000 Precision@5, 1.000 Recall@5, 1.000 MRR, and 0 out-of-scope S3 leaks on both `dev` and `held_out` splits.**

---

## 6. Security Test Results

- `p0Security.test.js` **Passed**:
  - Blocked `127.0.0.1`, `localhost`, `sub.localhost`, `169.254.169.254`, `metadata.google.internal`, private IPv4 (`10/8`, `172.16/12`, `192.168/16`, `100.64/10`, `0/8`), private/loopback IPv6 (`::1`, `::`, `fc00::/7`, `fe80::/10`, `::ffff:127.0.0.1`, `::ffff:169.254.169.254`, `::ffff:7f00:1`), `file://`, `ftp://`, embedded credentials, DNS rebinding, and `301`/`302` redirects to private IPs.
  - Enforced `401`/`403` on unauthenticated and non-admin calls to `/recommendations/step`, `/s3/refresh`, and `/s3/status`.
  - Enforced Macro/Micro/Nano layer locks and production 5xx error masking (`"Internal server error"`).
- Concurrent rate-limit test (`25` simultaneous requests, `max: 10`): **10 × `200`, 15 × `429`**.
- Bounded external verification concurrency (`10` candidate URLs): **max observed in-flight = `5`** (`<= 5`).

---

## 7. Performance Test Results (1,000 S3 Records, Warm Index)

| Concurrency | Total Batch Time | P50 Latency | P95 Latency | P99 Latency |
|---:|---:|---:|---:|---:|
| `10` concurrent | `197 ms` | `195 ms` | `196 ms` | `196 ms` |
| `25` concurrent | `555 ms` | `553 ms` | `555 ms` | `555 ms` |
| `50` concurrent | `2,332 ms` | `2,328 ms` | `2,331 ms` | `2,332 ms` |
| `100` concurrent | `5,173 ms` | `5,139 ms` | `5,169 ms` | `5,173 ms` |

- **Heap Memory Delta (across 10→100 concurrent batches):** `+24.11 MB`.
- **Failure Modes:** S3 `NOT_FOUND` + Groq `503` failures returned graceful empty recommendations with structured `s3Error` metadata and zero credential leakage.

---

## 8. Telemetry and Cost Validation

- Verified `RagTelemetryService` persists events to JSONL and hydrates exact counters (`totalRequests: 1`, `groqInputTokens: 400`, `groqOutputTokens: 100`, `groqCostUsd: 0.000028` for `llama-3.1-8b-instant`) across simulated backend restarts.
- Verified unknown/unpriced models (e.g., `openai/gpt-oss-120b`) return `costUsd: null` rather than fabricated estimates.
- Verified `GET /api/marketplace/rag/telemetry` is protected by `verifyAdmin` and exposes no secrets or PII.

---

## 9. Regression Suites Executed

All 6 existing regression suites + P3 validation passed after the final edit:
1. `p3ProductionValidation.test.js` — **Passed**
2. `p2EvaluationAndTelemetry.test.js` — **Passed**
3. `p1PerformanceRanking.test.js` — **Passed**
4. `ragMarketplace.test.js` — **Passed**
5. `p0Security.test.js` — **Passed**
6. `s3Marketplace.test.js` — **Passed**
7. `pathFit.test.js` — **Passed**

---

## 10. Known Limitations & Pending Production Environment Configurations

- **Pending `.env` Configuration in `careers-backend-node-v.1/.env`:**
  - Set `AWS_REGION=us-west-1`, `AWS_S3_BUCKET=navvi-edutechex`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_MARKETPLACE_FILE_KEY=US_Class9_12_College_Prep_Institutions_1000_v2.xlsx`.
  - Set `GROQ_API_KEY` (or `GROQ_API_KEY_1`) for external discovery.
  - Set `NODE_ENV=production` and `REDIS_URL=redis://...` (if deploying multi-instance).
- **Known Limitations:**
  - No live Redis daemon was available on the test host (`127.0.0.1:6379`); multi-instance Redis was validated via `ioredis` over TCP against a local RESP2 server.
  - Local dense embeddings use 128-dim deterministic feature hashing unless `OPENAI_API_KEY` / external embedding provider is configured.
  - Under 100 concurrent requests on a single Node.js event loop, P99 latency reaches `5.17 s` due to synchronous cosine scoring across 1,000+ docs; horizontal scaling behind a load balancer + Redis is recommended for >50 concurrent req/s.

---

## 11. Final Go / No-Go Recommendation

**CONDITIONAL GO (Ready for Staging / Single-Instance Production immediately; Multi-Instance Production once `.env` + Managed Redis are provisioned).**

- **GO** for security, retrieval accuracy (`1.000` P@5 / R@5 / MRR on 116 dev+held-out cases), S3 caching, telemetry persistence, and failure-mode resilience.
- **Pre-launch checklist before production traffic:** Populate `AWS_*`, `GROQ_API_KEY`, `NODE_ENV=production`, and (for multi-instance) `REDIS_URL` in `careers-backend-node-v.1/.env`.
