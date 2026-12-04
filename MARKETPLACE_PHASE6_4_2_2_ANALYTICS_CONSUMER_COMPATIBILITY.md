# NaaviVerse Marketplace – Phase 6.4.2.2: Analytics Consumer Compatibility

**Date:** 2026-12-01  
**Mode:** Read-Only Audit (zero production code modified)

---

## Consumer Behavior Under Separated Preservation

1. **Student Ranking (`MarketplaceRankingService.attachAnalyticsToItems`):**
   - Queries `marketplace_analytics` by active `canonical._id`.
   - `46` non-colliding canonicals keep their migrated analytics; `118` colliding historical records remain excluded from live ranking/scores (`0` uncertain counters leak into student ranking). If a canonical has no live analytics doc, `rankingInput` uses `views: 0, average_rating: 4.0`.
2. **Score Breakdown (`MarketPlaceController.getMarketplaceItemScoreBreakdown`):**
   - Reads live `canonical._id` analytics; optionally displays `historicalReferenceInfo` separately with `uncertaintyClass`.
3. **Admin & Partner Insights (`MarketplaceAdminIntelligenceService.getSuperAdminOverview`, `getPartnerInsights`):**
   - Live metrics read active `canonical._id` docs; preserved `marketplace_analytics_history` records can be surfaced in a separate historical panel labeled with original `service_id` and `uncertaintyClass` without altering conversion or quality scores.
4. **Event Writers (`trackMarketplaceEvent`, `FeedbackController`, `PaymentRouter`, `MarketplaceTransactionService`):**
   - All new events use verified actual semantics (`purchase -> purchase_count`, `refund -> refund_count`, `cancellation -> cancellation_count`, `complaint -> complaint_count`; no `partial_refund`, `refund_reversal`, `cancellation_reversal`, or `complaint_correction` in production code).
