# NaaviVerse Marketplace – Phase 6.4.2.1: Historical Analytics Read-Model Rules

**Date:** 2026-12-01  
**Mode:** Design Specification Only (zero code/DB changes)

---

## 1. Strict Data Distinctions

1. **Canonical Analytics (`marketplace_analytics`):** Live counters/ratings directly tied to `canonical._id`.
2. **Historical Candidate Analytics (`marketplace_analytics_history`):** Preserved original candidate documents retaining original `service_id` + `linkedCanonicalId` + `uncertaintyClass`.
3. **Confirmed Independent Historical Activity (`SAFE_TO_SUM`):** `0` records in Phase 6.4.1.
4. **Possible Overlapping Activity (`POSSIBLE_DUPLICATE_ACTIVITY`):** `60` records.
5. **Insufficient-Evidence / Manual-Review Activity (`INSUFFICIENT_EVIDENCE` / `MANUAL_REVIEW_REQUIRED`):** `58` records (`56` + `2`).

---

## 2. Hard Exclusion Rules

Uncertain historical counters (`POSSIBLE_DUPLICATE_ACTIVITY`, `MANUAL_REVIEW_REQUIRED`, `INSUFFICIENT_EVIDENCE`) **MUST NOT** be aggregated into:
- Student Marketplace ranking (`MarketplaceRankingService.attachAnalyticsToItems`)
- Partner performance scores (`MarketplaceAdminIntelligenceService.getPartnerInsights`)
- Marketplace quality scores (`marketplace_score`, `naavi_score`)
- Purchase conversion metrics

They may only be returned in a separate `historicalReferenceInfo` block clearly labeled with `originalServiceId`, `uncertaintyClass`, and `provenance: "preserved_historical_candidate"`.

## 3. Canonical Item With No Analytics Document

When a canonical item has no `marketplace_analytics` document:
- `canonicalAnalytics` is `null`.
- Live ranking uses `views: 0`, `purchase_count: 0`, and `average_rating: 4.0` (matching existing `MarketplaceRankingService.js` line 284).
- `historicalReferenceInfo` may still display preserved candidate history separately without altering canonical counters.
