# NaaviVerse Marketplace — Phase 6.4.10: Regression Report

| Suite / Build | Environment Type | Result |
|---|---|---|
| `p646EventBufferAndHistory.test.js` | **Real Isolated MongoDB 8.0 (`rs0` Docker)** | **8 passed, 0 failed** |
| `p648DurableIntegration.test.js` | **Real Isolated MongoDB 8.0 (`rs0` Docker)** | **8 passed, 0 failed** (19 scenarios) |
| `p649RetryAndCrashRecovery.test.js` | **Real Isolated MongoDB 8.0 (`rs0` Docker)** + spawned child crash processes | **11 passed, 0 failed** (14 scenarios) |
| `p6410Closure.test.js` | **Real Isolated MongoDB 8.0 (`rs0` Docker)** | **5 passed, 0 failed** |
| `p0Security.test.js` | **Mocked DB / In-Memory Express** (sandboxed) | **PASS** (2/2 suites) |
| `p2UnifiedBridge.test.js` | **In-Memory / Local Embeddings** (sandboxed) | **15 passed, 0 failed** |
| `p6MarketplaceAdminIntelligence.test.js` | **Live S3 (`navvi-edutechex`) + Mocked MongoDB** | **PASS** (14/14 assertions) |
| `p7MarketplaceTransactions.test.js` | **Mocked DB / In-Memory** (sandboxed) | **PASS** (17/17 assertions) |
| `p8PartnerManagement.test.js` | **Mocked DB / In-Memory** (sandboxed) | **20 passed, 0 failed** |
| `node_e2e_server.js` + `p21_e2e.py` | **Live Read-Only Atlas + Live S3** | **12/12 cases `http=200 status=ok`** (`dupWithin=0`, `crossStepOverlap=0`) |
| `npm --prefix navi-agent/frontend run build` | **Local Vite Build** (sandboxed) | **PASS** (`262` modules, `4.28s`) |
| `npm --prefix naaviverse-frontend run build` | **Local CRA Build** (sandboxed) | **FAILED (pre-existing Phase P9 JSX error at `UserMarketplace.jsx:567:8`)**; committed `HEAD` (`2bdfd3c15`) parsed cleanly (`PARSE_OK`) |
