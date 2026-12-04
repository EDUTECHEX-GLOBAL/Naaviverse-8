# NaaviVerse Marketplace – Phase 6.4.6: Regression Report

**Date:** 2026-12-01  
**Working Directory:** `C:\Users\Dell\Naaviverse-8\careers-backend-node-v.1`

---

## Regression Results

| Suite | Command | Environment / DB Mode | Result |
|---|---|---|---|
| `p646EventBufferAndHistory.test.js` | `node tests/p646EventBufferAndHistory.test.js` | **Real Isolated MongoDB `8.0` (`rs0`)** | **PASS (`8/8`)** |
| `p2UnifiedBridge.test.js` | `node tests/p2UnifiedBridge.test.js` | Mocked `MarketplaceModel`/`MarketplaceAnalyticsModel` + **Live S3** (`BypassSandbox: true`) | **PASS (`15/15`)** |
| `p0Security.test.js` | `node tests/p0Security.test.js` | Mocked models + **Live S3** (`BypassSandbox: true`) | **PASS** |
| `p6MarketplaceAdminIntelligence.test.js` | `node tests/p6MarketplaceAdminIntelligence.test.js` | Mocked models + **Live S3** (`BypassSandbox: true`) | **PASS (`14/14`)** |
| `p7MarketplaceTransactions.test.js` | `node tests/p7MarketplaceTransactions.test.js` | In-memory mocked models | **PASS (`17/17`)** |
| `p8PartnerManagement.test.js` | `node tests/p8PartnerManagement.test.js` | In-memory mocked models | **PASS (`20/20`)** |
