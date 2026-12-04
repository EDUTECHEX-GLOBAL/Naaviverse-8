# NaaviVerse Marketplace — Phase 6.4.9: Regression Report

## 1. Test & Build Matrix

| Suite / Build | Environment Type | Result |
|---|---|---|
| `p646EventBufferAndHistory.test.js` | **Real Isolated MongoDB 8.0 (`rs0` Docker)** | **8 passed, 0 failed** |
| `p648DurableIntegration.test.js` | **Real Isolated MongoDB 8.0 (`rs0` Docker)** + stubbed Razorpay refund & Agent feedback HTTP | **8 passed, 0 failed** (19 scenarios) |
| `p649RetryAndCrashRecovery.test.js` | **Real Isolated MongoDB 8.0 (`rs0` Docker)** + spawned child Node crash processes | **11 passed, 0 failed** (14 scenarios) |
| `p0Security.test.js` | **Mocked DB / In-Memory Express** (sandboxed) | **PASS** (2/2 suites) |
| `p2UnifiedBridge.test.js` | **In-Memory / Local Embeddings** (sandboxed) | **15 passed, 0 failed** |
| `p6MarketplaceAdminIntelligence.test.js` | **Live S3 (`navvi-edutechex`) + Mocked MongoDB** | **PASS** (14/14 assertions) |
| `p7MarketplaceTransactions.test.js` | **Mocked DB / In-Memory** (sandboxed) | **PASS** (17/17 assertions) |
| `p8PartnerManagement.test.js` | **Mocked DB / In-Memory** (sandboxed) | **20 passed, 0 failed** |
| `node_e2e_server.js` + `p21_e2e.py` | **Live Read-Only Atlas + Live S3** | **12/12 cases `http=200 status=ok`** (`dupWithin=0`, `crossStepOverlap=0`) |
| `npm --prefix navi-agent/frontend run build` | **Local Vite Build** (sandboxed) | **PASS** (`262` modules, `3.23s`) |
| `npm --prefix naaviverse-frontend run build` | **Local CRA Build** (sandboxed) | **FAILED (pre-existing unrelated JSX error)** at `src/pages/UserMarketplace.jsx:567:8` (`Adjacent JSX elements must be wrapped in an enclosing tag`); our Phase 6.4.9 change at L1667–1697 is syntactically clean |

---

## 2. Separate Pre-Existing Python Admin Auth Issue

- As observed in Phase 6.4.8, `p252_admin_auth_audit.py` Scenario 2 against Python FastAPI `/api/admin/paths?status=all` returned `401` instead of `403` for a valid student token. Per Phase 6.4.9 scope, unrelated Python admin authentication behavior was not modified.
