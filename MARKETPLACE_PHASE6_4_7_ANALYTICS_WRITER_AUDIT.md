# NaaviVerse Marketplace — Phase 6.4.7: Analytics Writer Audit

## 1. Executive Summary

A repository-wide audit of `careers-backend-node-v.1` (excluding `node_modules/` and `tests/`) found **5 active analytics write call sites** across 4 modules. Only **1 of the 5 call sites** (`MarketPlaceController.updateMarketplaceAnalytics`) can route through `MarketplaceEventBufferService`, and even that route falls back to direct `trackMarketplaceEvent` writes when no `idempotencyKey` / `x-idempotency-key` is supplied and `NAAVI_EVENT_BUFFER_MODE !== "true"`.

The remaining **4 write paths** (`FeedbackController`, `PaymentRouter` x2, and `MarketplaceTransactionService`) call `trackMarketplaceEvent` directly and bypass `event_buffer` and `applied_events`.

---

## 2. Complete Inventory of Analytics Writers

| # | Module & Location | Trigger / Endpoint | Storage Path Used | Idempotency Key? | Missing-Key Behavior | Retry / Double-Count Risk |
|---|---|---|---|---|---|---|
| 1 | `controllers/MarketPlaceController.js` (`updateMarketplaceAnalytics`, L595–665) | `POST /api/marketplace/analytics` | Conditional: `MarketplaceEventBufferService` (`enqueueAnalyticsEvent` -> `claimEvent` -> `processClaimedEvent`) if `idempotencyKey`, `x-idempotency-key`, or `NAAVI_EVENT_BUFFER_MODE === "true"`; else `trackMarketplaceEvent` (L652) | Optional (`req.body.idempotencyKey` or `req.headers["x-idempotency-key"]`) | Falls back to direct `trackMarketplaceEvent` unless `NAAVI_EVENT_BUFFER_MODE === "true"` (in which case `crypto.randomUUID()` is generated per request in `enqueueAnalyticsEvent`, L51) | **High for unkeyed clients**: without client key, retries generate either direct increments or new UUIDs and double-count |
| 2 | `controllers/FeedbackController.js` (`createFeedback`, L155–158) | `POST /api/feedback` | Direct `trackMarketplaceEvent({ serviceId: analyticsServiceId, action: analyticsAction })` (fire-and-forget `.catch(...)`) | None | N/A (bypasses `event_buffer`) | **Medium**: non-comment feedback with valid `pathId`+`stepId` is deduplicated by `Feedback.findOne` (L115–131), but comment feedback or feedback without valid `pathId`/`stepId` retries can double-count |
| 3 | `routes/PaymentRouter.js` (L720) | Payment verification callback | Direct `await trackMarketplaceEvent({ serviceId, action: "purchase" })` | None | N/A (bypasses `event_buffer`) | **High on replay/retry**: relies solely on caller/payment state; analytics layer has no `applied_events` check |
| 4 | `routes/PaymentRouter.js` (L784) | Payment webhook / confirmation path | Direct `await trackMarketplaceEvent({ serviceId, action: "purchase" })` | None | N/A (bypasses `event_buffer`) | **High on replay/retry**: analytics write itself has no idempotency ledger check |
| 5 | `services/MarketplaceTransactionService.js` (`verifyMarketplacePayment`, L437) | Order payment verification | Direct `trackMarketplaceEvent({ serviceId: existing.resourceId, action: "purchase" }).catch(() => {})` | None at analytics layer (guarded upstream by `existing.status === "paid"` check at L422) | N/A (bypasses `event_buffer`) | **Low-Medium**: guarded by `Payment` status check (`alreadyProcessed`), but crash between `existing.save()` (L432) and `trackMarketplaceEvent` loses the analytics increment, and concurrent verifications before commit could race |

### Additional Notes
- `MarketplaceRankingService.js` (`trackMarketplaceEvent`, L239) performs non-transactional read-modify-write (`findOne` -> increment -> `save()`) directly on `marketplace_analytics`.
- `MarketplaceTransactionService.processRefund` (L566–605) revokes entitlement and updates `Payment`, and does **not** call `trackMarketplaceEvent` (neither `purchase_count` nor `refund_count` is mutated).
- Frontend search across `navi-agent/frontend/src` found **no** client callers sending `idempotencyKey` or `x-idempotency-key` to `/api/marketplace/analytics`.

---

## 3. Writer-to-Storage Flow Diagram

```text
+----------------------------------+     +-------------------------------------------+
| POST /api/marketplace/analytics  |     | FeedbackController (L155)                 |
| (MarketPlaceController.js L595)  |     | PaymentRouter (L720, L784)                |
+----------------+-----------------+     | MarketplaceTransactionService (L437)      |
                 |                       +---------------------+---------------------+
                 |                                             |
     idempotencyKey / x-idempotency-key                        | Direct call (bypasses buffer)
     OR NAAVI_EVENT_BUFFER_MODE==="true"?                      v
        /                    \                    +------------+------------+
      YES                     NO                  | trackMarketplaceEvent() |
      /                         \                 | (non-transactional)     |
     v                           v                +------------+------------+
+----+--------------------+  +---+-------------------------+   |
| MarketplaceEventBuffer  |  | trackMarketplaceEvent()     |   |
| Service.enqueue()       |  | (direct write)              |   |
+----+--------------------+  +---+-------------------------+   |
     |                           |                             |
     +--> [event_buffer]         +--------------+--------------+
     |                                          |
     v (if asyncBuffer !== true, inline claim)  |
+----+--------------------+                     |
| MongoDB Transaction     |                     |
| (withTransaction):      |                     |
|  1. Fencing check       |                     |
|  2. Insert applied_events                     |
|  3. Mutate marketplace_analytics              |
|  4. Update event_buffer=APPLIED               |
+----+--------------------+                     |
     |                                          |
     +--------------------+---------------------+
                          |
                          v
             +------------+------------+
             |  marketplace_analytics  |  (Live reads: Ranking, Partner, Admin, SuperAdmin)
             +-------------------------+

             +-------------------------------+
             | marketplace_analytics_history |  (Isolated historical uncertain records;
             +-------------------------------+   read ONLY by Admin/SuperAdmin summaries)
```

---

## 4. Required Remediation Before Full Cutover

1. Route `FeedbackController` (L155), `PaymentRouter` (L720, L784), and `MarketplaceTransactionService` (L437) through `MarketplaceEventBufferService` using deterministic idempotency keys (e.g., `feedback:<feedbackId>`, `payment:<razorpayPaymentId>:purchase`).
2. Add `x-idempotency-key` to `corsOptions.allowedHeaders` in `careers-backend-node-v.1/app.js` (L120) so browser clients can send idempotency headers cross-origin.
3. Update frontend/SDK analytics callers to supply `idempotencyKey` per user action.
