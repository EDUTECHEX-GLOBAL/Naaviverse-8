# NaaviVerse Marketplace — Phase 6.4.7: Regression & Performance Report

## 1. Test Matrix by Execution Environment

| Suite | Command | Environment Type | Result | Details |
|---|---|---|---|---|
| **P6.4.6 Event Buffer & History** | `node careers-backend-node-v.1/tests/p646EventBufferAndHistory.test.js` | **Real Isolated MongoDB 8.0 (`rs0` Docker)** | **8 passed, 0 failed** | Real replica-set transactions, concurrent claim race, lease expiry + fencing, rollback recovery, historical exclusion |
| **P6.4.7 Full App Integration** | `node careers-backend-node-v.1/tests/p647FullAppIntegration.test.js` | **Real Isolated MongoDB 8.0 (`rs0` Docker)** + stubbed Razorpay refund & Agent feedback HTTP | **9 passed, 0 failed** | All 10 Section 3 flows verified against real Mongoose models, Express routers, and `rs0` transactions |
| **P0 Security** | `node careers-backend-node-v.1/tests/p0Security.test.js` | **Mocked DB / In-Memory Express** (sandboxed) | **PASS** (2/2 suites) | SSRF blocking, auth (`401`/`403`/`200`), rate limiting (`429`), Macro/Micro gating, prod error masking |
| **P2 Unified Bridge** | `node careers-backend-node-v.1/tests/p2UnifiedBridge.test.js` | **In-Memory / Local Dense Embeddings** (sandboxed; S3/LLM fallback paths exercised) | **15 passed, 0 failed** | Internal secret auth, academic/layer separation, step-to-resource relevance, strict S3 layer classification |
| **P6 Admin Intelligence** | `node careers-backend-node-v.1/tests/p6MarketplaceAdminIntelligence.test.js` | **Live S3 Read (`navvi-edutechex`) + Mocked MongoDB** (`BypassSandbox: true`) | **PASS** (14/14 assertions) | Super Admin overview, curation insights, partner isolation, lifecycle transitions, resilience |
| **P7 Transactions** | `node careers-backend-node-v.1/tests/p7MarketplaceTransactions.test.js` | **Mocked DB / In-Memory** (sandboxed) | **PASS** (17/17 assertions) | Razorpay order/signature/idempotency, webhooks, credits concurrency, external isolation, RBAC |
| **P8 Partner Management** | `node careers-backend-node-v.1/tests/p8PartnerManagement.test.js` | **Mocked DB / In-Memory** (sandboxed) | **20 passed, 0 failed** | Partner onboarding/approval/suspension, resource workflow, commission/refunds, payout lock & state machine |
| **Python-to-Node E2E** | `node_e2e_server.js` + `p21_e2e.py` | **Live Read-Only Atlas + Live S3** (`BypassSandbox: true`) | **12/12 cases `http=200 status=ok`** | `dupWithin=0`, `crossStepOverlap=0` across academic, jobs, non-academic, and K12 cases |
| **Python Admin Auth Audit** | `uvicorn main:app` (`127.0.0.1:8002`) + `p252_admin_auth_audit.py` | **Live FastAPI + Atlas Read-Only** (`BypassSandbox: true`) | **Exit code `0`** | FastAPI server started and `p252_admin_auth_audit.py` exited `0` |
| **Frontend Build** | `npm --prefix navi-agent/frontend run build` | **Local Vite Build** (sandboxed) | **PASS** (`262` modules, `11.14s`) | Production bundle generated (`dist/assets/index-OFETJIsx.js`, `1,009.26 kB`) |

> **Note:** No production MongoDB writes, migrations, collection creations, or index creations were performed in any test. No headless browser UI suite was run in Phase 6.4.7.

---

## 2. Observed Performance & Latency Notes

- **Isolated MongoDB 8.0 `rs0` Transaction Throughput:** `p646EventBufferAndHistory.test.js` (8 transaction-heavy tests) completed in under `10s`; `p647FullAppIntegration.test.js` (9 full-app tests including HTTP + `rs0` transactions + `MarketplaceAdminIntelligenceService` aggregations) completed cleanly with `0` lock/write-conflict failures.
- **S3 Dataset Download (`navvi-edutechex/US_Class9_12_College_Prep_Institutions_1000_v2.xlsx`):** Initial miss `2,186–3,313 ms` for `1,000` records; subsequent in-memory/Mongo cache hits `0 ms`.
- **Frontend Bundle:** `vite build` completed in `11.14s` (existing chunk-size warning for `index-OFETJIsx.js` > 500 kB, unrelated to Phase 6.4.7).
