# NaaviVerse Marketplace — Phase 6.4.8: Analytics Writer Integration & Post-Edit Audit

## 1. Summary

All 5 active application analytics write paths have been routed through `MarketplaceEventBufferService` (`enqueueAnalyticsEvent` / `enqueueAndMaybeProcess`), and **zero** direct `trackMarketplaceEvent` calls or direct `marketplace_analytics` writes remain in any controller, router, or transaction service.

---

## 2. Complete Post-Implementation Analytics Writer Inventory

| # | File & Function | Trigger | Event Type(s) | Deterministic Idempotency Identity | Persistence Route | Retry Behavior | Direct-Write Bypass? |
|---|---|---|---|---|---|---|---|
| 1 | `controllers/MarketPlaceController.js` (`updateMarketplaceAnalytics`) | `POST /api/marketplace/analytics` | Dynamic (`view`, `click`, `wishlist`, `cart`, `purchase`, etc.) | Client `idempotencyKey` or `x-idempotency-key` (or generated UUID if omitted) | `enqueueAnalyticsEvent` -> `event_buffer`; if `NAAVI_EVENT_BUFFER_MODE=true`, `NAAVI_EVENT_WORKER_ENABLED=true`, or `asyncBuffer=true`, returns `202 PENDING`; else inline `claimEvent` + `processClaimedEvent` | Keyed retries return `200 DUPLICATE_EVENT_ID`; payload mismatch returns `409 IDEMPOTENCY_CONFLICT` | **None** |
| 2 | `controllers/FeedbackController.js` (`createFeedback`) | `POST /api/feedback` (`type === "marketplace"`) | `helpful_feedback`, `not_relevant_feedback`, `comments`, etc. | `feedback:<feedback._id>:<normalizedAction>` | Persists `Feedback` first, then calls `enqueueAndMaybeProcess` -> `event_buffer` -> `applied_events` + `marketplace_analytics` | Non-comment duplicates blocked by `Feedback.findOne` AND `event_buffer` / `applied_events` unique `eventId` | **None** |
| 3 | `routes/PaymentRouter.js` (`/marketplace-verify`) | `POST /api/payment/marketplace-verify` | `purchase` | `payment:razorpay:<razorpay_payment_id>:purchase` (or `:<itemId>` if multi-item cart) | `enqueueAndMaybeProcess` after Razorpay HMAC verification & `Payment` update | Same `razorpay_payment_id` from callback/webhook/TxService shares canonical key and deduplicates | **None** |
| 4 | `routes/PaymentRouter.js` (`/mock-purchase`) | `POST /api/payment/mock-purchase` | `purchase` | `payment:mock:<razorpayPaymentId>:purchase` | `enqueueAndMaybeProcess` after `Payment.create` | Deduplicated by `event_buffer` / `applied_events` | **None** |
| 5 | `services/MarketplaceTransactionService.js` (`verifyMarketplacePayment`) | Order verification (`POST /api/marketplace/transactions/verify`) | `purchase` | `payment:razorpay:<razorpay_payment_id>:purchase` | `enqueueAndMaybeProcess` after `Payment.save()` + entitlement activation | Shares exact canonical ID with `PaymentRouter` `/marketplace-verify` and `handleWebhook` | **None** |
| 6 | `services/MarketplaceTransactionService.js` (`handleWebhook`) | Razorpay `payment.captured` webhook | `purchase` | `payment:razorpay:<paymentId>:purchase` | `enqueueAndMaybeProcess` after `Payment.save()` + entitlement activation | Deduplicated by `webhookEventIds` AND canonical `payment:razorpay:<paymentId>:purchase` | **None** |

---

## 3. Crash Window & Recovery Design

- **Identified Crash Window:** `Payment.save()` or `Feedback.save()` commits before `enqueueAnalyticsEvent()` executes. If the process crashes or MongoDB rejects the enqueue call, the business record is committed without an `event_buffer` entry.
- **Mitigation Implemented:**
  - `PaymentModel.js` and `FeedbackModel.js` now track `analyticsEventId`, `analyticsEnqueueStatus` (`"none" | "enqueued" | "enqueue_failed"`), and `analyticsEnqueueError`.
  - Enqueue failures no longer silently swallow errors: they log the error and persist `analyticsEnqueueStatus: "enqueue_failed"` + `analyticsEnqueueError`.
  - `MarketplaceEventBufferService.reconcileFailedEnqueues()` scans `enqueue_failed` `Payment` and `Feedback` records and re-enqueues them using their deterministic `analyticsEventId`.
- **Refund & Cancellation Semantics:** Preserved unchanged (`processRefund` and `refund.processed` webhook update `Payment` and `Subscription`, without mutating `purchase_count` or inventing unapproved analytics events).
