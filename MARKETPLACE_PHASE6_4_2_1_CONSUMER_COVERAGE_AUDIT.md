# NaaviVerse Marketplace – Phase 6.4.2.1: Consumer Coverage Audit

**Date:** 2026-12-01  
**Scope:** Repository-wide search across `careers-backend-node-v.1` and `navi-agent` (excluding `node_modules`, `dist`, `build`, `__pycache__`) for `MarketplaceAnalytics`, `marketplace_analytics`, `trackMarketplaceEvent`, `refund_count`, `cancellation_count`, `complaint_count`, and `service_id`.

---

## Verified Production Readers & Writers

| Consumer | File & Line | Actual Query / Call | Input ID Source | Expects Active IDs or Historical IDs? |
|---|---|---|---|---|
| **Student Ranking** | [MarketplaceRankingService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceRankingService.js#L268-L275) | `MarketplaceAnalytics.find({ service_id: { $in: ids } }).lean()` | Active `marketplace_items._id` array | **Active IDs** |
| **Event Writer** | [MarketplaceRankingService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceRankingService.js#L204-L266) | `MarketplaceAnalytics.findOne({ service_id: item._id })` / `.create(...)` | `MarketplaceItem.findById(serviceId)` | **Active IDs** |
| **Score Breakdown** | [MarketPlaceController.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/MarketPlaceController.js#L562-L565) | `MarketplaceAnalytics.findOne({ service_id: id }).lean()` | `req.params.id` | **Active IDs** |
| **Analytics API** | [MarketPlaceController.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/MarketPlaceController.js#L595-L627) | `trackMarketplaceEvent({ serviceId: itemId, action, ... })` | `req.body.service_id \|\| serviceId \|\| marketplaceItemId` | **Active IDs** |
| **Super Admin Overview** | [MarketplaceAdminIntelligenceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceAdminIntelligenceService.js#L114-L129) | `MarketplaceAnalyticsModel.find().lean()` mapped to `dbItems` | Full collection scan mapped by `String(a.service_id)` | **Active IDs** |
| **Partner Insights** | [MarketplaceAdminIntelligenceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceAdminIntelligenceService.js#L318-L331) | `MarketplaceAnalyticsModel.find({ service_id: { $in: itemIds } }).lean()` | Partner's `MarketplaceModel` `_id`s | **Active IDs** |
| **Feedback Controller** | [FeedbackController.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/FeedbackController.js#L152-L158) | `trackMarketplaceEvent({ serviceId: marketplaceItemId \|\| service_id, action })` | `req.body.marketplaceItemId \|\| service_id` | **Active IDs** |
| **Payment Router (Verify & Mock)** | [PaymentRouter.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/routes/PaymentRouter.js#L720-L787) | `trackMarketplaceEvent({ serviceId: item._id \|\| item.service_id, action: "purchase" })` | Purchased `items[]` | **Active IDs** |
| **Transaction Service** | [MarketplaceTransactionService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceTransactionService.js#L436-L438) | `trackMarketplaceEvent({ serviceId: existing.resourceId, action: "purchase" })` | `Payment.resourceId` | **Active IDs** |
| **In-Memory Intelligence** | [MarketplaceIntelligenceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceIntelligenceService.js#L457) | `getMarketplaceAnalyticsSummary()` (in-memory only, no DB query) | In-memory events | N/A |

- **Scheduled/Background Jobs:** None found querying `MarketplaceAnalyticsModel`.
- **Conclusion:** Every DB reader/writer expects active `marketplace_items._id` values.
