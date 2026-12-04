# NaaviVerse Marketplace — Phase 6.4.8: Regression Report

## Execution Matrix

| Suite | Environment Type | Result |
|---|---|---|
| `p646EventBufferAndHistory.test.js` | **Real Isolated MongoDB 8.0 (`rs0` Docker)** | **8 passed, 0 failed** |
| `p648DurableIntegration.test.js` | **Real Isolated MongoDB 8.0 (`rs0` Docker)** + stubbed Razorpay refund & Agent feedback HTTP | **8 passed, 0 failed** (19 scenarios) |
| `p0Security.test.js` | **Mocked DB / In-Memory Express** (sandboxed) | **PASS** (2/2 suites) |
| `p2UnifiedBridge.test.js` | **In-Memory / Local Embeddings** (sandboxed) | **15 passed, 0 failed** |
| `p6MarketplaceAdminIntelligence.test.js` | **Live S3 (`navvi-edutechex`) + Mocked MongoDB** | **PASS** (14/14 assertions) |
| `p7MarketplaceTransactions.test.js` | **Mocked DB / In-Memory** (sandboxed) | **PASS** (17/17 assertions) |
| `p8PartnerManagement.test.js` | **Mocked DB / In-Memory** (sandboxed) | **20 passed, 0 failed** |
| `node_e2e_server.js` + `p21_e2e.py` | **Live Read-Only Atlas + Live S3** | **12/12 cases `http=200 status=ok`** (`dupWithin=0`, `crossStepOverlap=0`) |
| `uvicorn main:app` + `p252_admin_auth_audit.py` | **Live FastAPI + Atlas Read-Only** | **Scenario 1 PASS (`401`); Scenario 2 FAILED (`401` instead of `403` on Python `/api/admin/paths?status=all`, unrelated to Node Phase 6.4.8 changes)** |
| `npm --prefix navi-agent/frontend run build` | **Local Vite Build** (sandboxed) | **PASS** (`262` modules, `17.42s`) |

*(No headless browser UI suite was executed in Phase 6.4.8.)*
