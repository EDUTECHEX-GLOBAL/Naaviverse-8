# NaaviVerse Marketplace — Phase 6.4.9: Isolated Test Report

## 1. Test Environment

- **Database:** Disposable Docker container `naavi-p649-mongo-rs0` (`mongo:8.0`, single-node replica set `rs0` on `127.0.0.1:27019`, `rs.status().myState === 1`), removed via `docker rm -f naavi-p649-mongo-rs0` after testing.
- **Suites Run Against Real Isolated MongoDB 8.0 `rs0`:**
  - `node careers-backend-node-v.1/tests/p646EventBufferAndHistory.test.js`: **8 passed, 0 failed**
  - `node careers-backend-node-v.1/tests/p648DurableIntegration.test.js`: **8 passed, 0 failed**
  - `node careers-backend-node-v.1/tests/p649RetryAndCrashRecovery.test.js`: **11 passed, 0 failed**

---

## 2. Phase 6.4.9 Cases Verified (`p649RetryAndCrashRecovery.test.js`)

1. Unkeyed request explicitly returns `retrySafe: false`, `idempotencyKeySource: "server_generated"`, and `warning`.
2. Keyed retry returns `retrySafe: true`, `duplicate: true`, `DUPLICATE_EVENT_ID`, and increments once.
3. Lost-response retry reusing the same client key increments once.
4. Distinct legitimate views with distinct keys increment separately (`views === 4`).
5. Same key with different payload returns `409 IDEMPOTENCY_CONFLICT`.
6. **Child process crash (`process.exit(1)`)** after `Payment` save and before enqueue recovers via `reconcileFailedEnqueues()` (`recoveredPayments === 1`) and applies `purchase_count += 1`.
7. **Child process crash (`process.exit(1)`)** after `Feedback` save and before enqueue recovers via `reconcileFailedEnqueues()` (`recoveredFeedbacks === 1`) and applies `helpful_feedback += 1`.
8. Repeated `reconcileFailedEnqueues()` runs are idempotent.
9. Reconciliation does not duplicate already-`PENDING` events in `event_buffer`.
10. Reconciliation does not duplicate already-`APPLIED` events in `applied_events`.
11. `PaymentRouter` `/marketplace-verify` and `MarketplaceTransactionService.handleWebhook` share `payment:razorpay:<id>:purchase` and increment once.
12. Multi-item `/marketplace-verify` creates distinct per-item purchase events and increments both items (`item1` +1, `item2` +1).
13. Invalid payment signature returns `400` and creates zero `event_buffer` records.
14. Worker lease expiry, `STALE_WORKER_FENCING_REJECTED`, and `GET /admin/analytics/dead-letter` remain intact.
