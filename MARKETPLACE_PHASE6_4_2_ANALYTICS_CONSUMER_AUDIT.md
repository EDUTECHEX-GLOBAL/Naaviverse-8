# NaaviVerse Marketplace – Phase 6.4.2: Analytics Consumer Audit

**Date:** 2026-11-27  
**Mode:** Read-Only Code Audit (zero application code modified)

---

## Every Reader & Writer of `MarketplaceAnalyticsModel` / `service_id`

| Consumer & File | Query / Operation | Impact if Candidate Analytics Retain Original `service_id` | Compatibility Support Needed? |
|---|---|---|---|
| **Student Ranking** ([MarketplaceRankingService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceRankingService.js#L268-L292)) | `attachAnalyticsToItems`: `MarketplaceAnalytics.find({ service_id: { $in: ids } })` | Queries only active `items._id`; preserved candidate analytics are ignored unless alias-resolved. | **Yes** (if historical metrics should feed ranking) |
| **Event Writer** ([MarketplaceRankingService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceRankingService.js#L204-L266)) | `ensureAnalyticsForItem` / `trackMarketplaceEvent`: `findOne({ service_id: item._id })` | New student events hit active `canonical._id`; candidate IDs stop receiving new writes once archived. | **Yes** (alias redirect if stale client sends candidate ID) |
| **Score Breakdown API** ([MarketPlaceController.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/MarketPlaceController.js#L562-L587)) | `getMarketplaceItemScoreBreakdown`: `findOne({ service_id: id })` | Returns only canonical's live analytics doc. | **Yes** (read-model lookup if historical metrics desired) |
| **Super Admin Overview** ([MarketplaceAdminIntelligenceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceAdminIntelligenceService.js#L114-L135)) | `getSuperAdminOverview`: `MarketplaceAnalyticsModel.find().lean()`, mapped by `String(a.service_id)` | Preserved candidate rows won't match active `dbItems` once candidates are archived. | **Yes** (aggregate via `linkedCanonicalId`) |
| **Partner Insights** ([MarketplaceAdminIntelligenceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceAdminIntelligenceService.js#L318-L355)) | `getPartnerInsights`: `MarketplaceAnalyticsModel.find({ service_id: { $in: itemIds } })` | Same as above: queries only active `itemIds`. | **Yes** (include `linkedCanonicalId` history) |
| **Feedback Controller** ([FeedbackController.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/FeedbackController.js#L152)) | Calls `trackMarketplaceEvent` with `marketplaceItemId \|\| service_id` | Routes to `MarketplaceRankingService`. | Covered by `trackMarketplaceEvent` alias |
| **Payments & Partner Services** | Query `PaymentModel` / `SubscriptionModel` / `PurchaseModel` (`productId`) | Do **not** query `MarketplaceAnalyticsModel`. | **No** (covered by `payments`/`platformsubscriptions` migration) |
