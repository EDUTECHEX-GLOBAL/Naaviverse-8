# NaaviVerse Marketplace – Phase 6.4: Analytics Schema Audit

**Date:** 2026-11-27  
**Source Model:** [MarketplaceAnalyticsModel.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/models/MarketplaceAnalyticsModel.js)  
**Read/Write Services:** [MarketplaceRankingService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceRankingService.js) (`trackMarketplaceEvent`, `ensureAnalyticsForItem`, `recalculateAnalytics`, `attachAnalyticsToItems`), [MarketPlaceController.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/MarketPlaceController.js) (`updateMarketplaceAnalytics`, `getMarketplaceItemScoreBreakdown`), [MarketplaceAdminIntelligenceService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceAdminIntelligenceService.js) (read-only `.find().lean()`).

---

## Complete Field Classification

| Category | Fields | Service Evidence |
|---|---|---|
| **1. Additive Counters (15)** | `views`, `clicks`, `cart_additions`, `wishlist_count`, `purchase_count`, `completion_count`, `repeat_purchases`, `rating_count`, `helpful_feedback`, `not_relevant_feedback`, `comments`, `replacement_requests`, `refund_count`, `complaint_count`, `cancellation_count` | Incremented monotonically via `analytics[field] += amount` in `trackMarketplaceEvent` (`MarketplaceRankingService.js` lines 258–260). |
| **2. Time-Based Metrics (1)** | `last_updated` | Set to `new Date()` on every `recalculateAnalytics()` save (`MarketplaceRankingService.js` line 235). |
| **3. Snapshot / Current-State Values (19)** | `average_rating`, `partner_response_time_hours`, `partner_success_rate`, `partner_rating`, `marketplace_score`, `naavi_score`, `intent_score`, `path_match_score`, `step_match_score`, `personalization_score`, `rating_score`, `review_confidence_score`, `popularity_score`, `value_score`, `partner_trust_score`, `availability_score`, `freshness_score`, `exploration_score`, `score_breakdown` (`10` sub-fields) | `average_rating` is a running weighted mean (`totalRating / rating_count`). All `*_score` and `score_breakdown` fields are recomputed deterministically by `calculateMarketplaceScore(item, analytics)`. |
| **4. Unique Identifiers & References (2)** | `_id`, `service_id` | `service_id` has `unique: true, index: true` (`service_id_1`) referencing `marketplace_items._id`. |
| **5. Descriptive Metadata (2)** | `partner_id`, `partner_email` | Populated from `item.partner_email` / `partnerEmail` (`MarketplaceRankingService.js` lines 210–211, 262–263). |
| **6. System-Managed Fields (3)** | `createdAt`, `updatedAt`, `__v` | Managed by Mongoose `{ timestamps: true }`. |
