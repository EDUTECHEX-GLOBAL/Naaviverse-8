# NaaviVerse Marketplace – Phase 6.4.6: Historical Compatibility Report

**Date:** 2026-12-01  
**Implementation:** [MarketplaceAnalyticsHistoryModel.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/models/MarketplaceAnalyticsHistoryModel.js), [MarketplaceAdminIntelligenceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceAdminIntelligenceService.js), [MarketplaceRouter.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/routes/MarketplaceRouter.js)

---

## Historical Read-Model Guarantees

1. **Preserved Original Records:** `marketplace_analytics_history` stores original `service_id`, `linkedCanonicalId`, `uncertaintyClass`, `originalAnalyticsId`, and original counters without modifying them.
2. **Hard Exclusion from Live Scores:** `MarketplaceRankingService.attachAnalyticsToItems`, `getSuperAdminOverview`, and `getPartnerPerformance` query only `marketplace_analytics` (active canonical IDs). Uncertain historical counters (`999` views / `88` purchases in test 7 & 8) are **never** summed into student ranking, partner quality scores, or conversion metrics.
3. **Admin-Only Historical Endpoint:** `GET /api/marketplace/admin/analytics/historical` (protected by `verifyAdmin`: `401` unauthenticated, `403` non-admin, `200` admin) returns preserved historical records clearly tagged `excludedFromLiveScoring: true` and `provenance: "preserved_historical_candidate"`.
4. **Reference Migration Plan Preserved:** `46` non-colliding analytics, `118` preserved historical analytics, `2` payments, and `1` platformsubscription remain unexecuted against production.
