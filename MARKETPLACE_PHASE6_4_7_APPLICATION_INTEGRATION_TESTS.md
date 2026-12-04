# NaaviVerse Marketplace — Phase 6.4.7: Application Integration Tests Report

## 1. Test Environment

- **Database:** Isolated disposable Docker container `naavi-p647-mongo-rs0` running `mongo:8.0` (`image e5d4f450ea26`) configured as single-node replica set `rs0` on `127.0.0.1:27019` (`rs.status().myState === 1`).
- **Production Safety:** Suite aborts if `TEST_URI` matches `mongodb+srv` or `cluster0.o9lpe`. Container was removed via `docker rm -f naavi-p647-mongo-rs0` after testing; existing containers `pgadmin-container` and `pgvector-container` were untouched.
- **External Service Stubs:**
  - `AdminUser.findById` stubbed for test admin ID `admin_p647` (to test real JWT middleware `verifyAdmin`).
  - `marketplaceTransactionService._getRazorpayClient` stubbed for refund API call (`rfnd_p647_mock_001`).
  - `axios.post` stubbed for `FeedbackController` forwarding to `AGENT_API_URL/api/marketplace-feedback`.
- **Test Suites Executed Against Real Isolated MongoDB 8.0 `rs0`:**
  1. `careers-backend-node-v.1/tests/p646EventBufferAndHistory.test.js` — **8 passed, 0 failed**
  2. `careers-backend-node-v.1/tests/p647FullAppIntegration.test.js` — **9 passed, 0 failed** (covering all 10 required flows)

---

## 2. Phase 6.4.7 Integration Results (`p647FullAppIntegration.test.js`)

| Flow(s) | Test Case | Result | Key Observed Assertions |
|---|---|---|---|
| 1 | Student views a marketplace item | **PASS** | `POST /api/marketplace/analytics` (`action: "view"`, `idempotencyKey`) -> `200`, `data.status === "APPLIED"`, `analytics.views === 1`, `marketplace_score > 0`; seeded `900` historical views excluded |
| 2 | Student saves/wishlists & submits marketplace feedback | **PASS** | `action: "wishlist"` buffered -> `wishlist_count === 1`; `POST /api/feedback` (`helpful`) -> `200`, `helpful_feedback === 1` via direct writer (`applied_events` count remained `2`, confirming bypass) |
| 3 & 4 | Student enrolls/purchases + payment success vs failure | **PASS** | Invalid Razorpay signature rejected (`Invalid payment signature`) with `purchase_count === 0`; valid HMAC signature marked payment `paid` and incremented `purchase_count === 1`; duplicate `verifyMarketplacePayment` returned `alreadyProcessed: true` with `purchase_count === 1` |
| 5 | Refund / cancellation | **PASS** | `marketplaceTransactionService.processRefund` transitioned payment to `refunded`, `commissionStatus: "reversed"`, `purchase_count` unchanged (`1`) |
| 6 | Partner performance dashboard | **PASS** | `getPartnerPerformance` returned `totalListedResources: 1`, `recommendationImpressions: 1`, `enrollments: 1` (historical `900` views / `85` purchases excluded) |
| 7 | Admin marketplace analytics & score breakdown | **PASS** | `GET /api/marketplace/admin/score-breakdown/:id` returned `200` with live `views: 1`, `purchase_count: 1` |
| 8 | Super-admin marketplace overview | **PASS** | `getSuperAdminOverview()` returned `totals.totalSaves === 1`, `sourcePerformance.internal_db.totalEnrollments === 1`, and separated `historicalAnalyticsSummary` (`totalPreservedRecords: 1`, `excludedFromLiveScoring: true`, `POSSIBLE_DUPLICATE_ACTIVITY: 1`) |
| 9 | Historical analytics endpoint authorization | **PASS** | `GET /api/marketplace/admin/analytics/historical` returned `401` (no token), `403` (student token), `200` (admin token, `excludedFromLiveScoring: true`, `totalRecords: 1`) |
| 10 | Duplicate/retry request handling | **PASS** | Buffered duplicate key -> `200` `DUPLICATE_EVENT_ID`; conflicting payload -> `409` `IDEMPOTENCY_CONFLICT`; `asyncBuffer: true` -> `202` `PENDING` in `event_buffer` until manual `claimEvent`+`processClaimedEvent` -> `APPLIED`; unkeyed legacy retries (`NAAVI_EVENT_BUFFER_MODE` unset) incremented `clicks` twice |

---

## 3. Historical Exclusion Verification

Across all live read paths (`attachAnalyticsToItems`, `getPartnerPerformance`, `getMarketplaceItemScoreBreakdown`, `getSuperAdminOverview`), the seeded `marketplace_analytics_history` document (`views: 900`, `clicks: 300`, `purchase_count: 85`, `uncertaintyClass: "POSSIBLE_DUPLICATE_ACTIVITY"`) had **zero** effect on live counters, ranking scores, partner conversion metrics, or live enrollment totals.
