# NaaviVerse Marketplace — Phase 6.4.8: Isolated Integration Tests

## 1. Test Environment

- **Database:** Disposable Docker container `naavi-p648-mongo-rs0` (`mongo:8.0`, single-node replica set `rs0` on `127.0.0.1:27019`, `rs.status().myState === 1`). Removed via `docker rm -f naavi-p648-mongo-rs0` after testing.
- **Production Isolation:** URI guard aborts if `mongodb+srv` or `cluster0.o9lpe` is detected.
- **Stubs:** `AdminUser.findById` (admin JWT), `marketplaceTransactionService._getRazorpayClient` (refund), `axios.post` (`/api/marketplace-feedback` forwarding).

---

## 2. Verified Test Suites on Isolated MongoDB 8.0 `rs0`

- `node careers-backend-node-v.1/tests/p646EventBufferAndHistory.test.js`: **8 passed, 0 failed**
- `node careers-backend-node-v.1/tests/p648DurableIntegration.test.js`: **8 passed, 0 failed** (covering all 19 scenarios):
  1. Feedback creation enqueues 1 durable event (`feedback:<id>:<action>`).
  2. Retrying identical feedback does not double-increment analytics.
  3. `verifyMarketplacePayment` followed by `payment.captured` webhook + `PaymentRouter` `/marketplace-verify` increments `purchase_count` once.
  4. Repeated webhook delivery does not double-increment `purchase_count`.
  5. `MarketplaceTransactionService` and `PaymentRouter` share `payment:razorpay:<id>:purchase`.
  6. Invalid Razorpay signatures create no purchase event.
  7. `enqueue_failed` records on `Payment` recover cleanly via `reconcileFailedEnqueues()`.
  8. Worker processes `PENDING` events.
  9. Worker respects `nextRetryAt` backoff before retrying `FAILED` events.
  10. Expired `PROCESSING` leases are recovered.
  11. Stale workers are rejected with `STALE_WORKER_FENCING_REJECTED`.
  12. Concurrent workers (`conc1`, `conc2`) apply the same event only once.
  13. Worker `stop()` drains cleanly and restart processes subsequent work without double-applying.
  14. `GET /api/marketplace/admin/analytics/dead-letter` and `POST .../replay` inspect & replay `PERMANENTLY_FAILED` events with admin audit trail.
  15. Replaying an already-applied event returns `409 ALREADY_APPLIED` without changing analytics.
  16. Conflicting payload on an existing `eventId` returns `409 IDEMPOTENCY_CONFLICT` without mutating the original event.
  17. Historical uncertain records (`marketplace_analytics_history`) remain excluded from `attachAnalyticsToItems` and `getPartnerPerformance`.
  18. Existing refund (`processRefund`) behavior remains unchanged.
  19. Buffer-only mode (`NAAVI_EVENT_BUFFER_MODE=true`) with worker disabled returns `202 PENDING` and performs **zero** direct-write fallback.
