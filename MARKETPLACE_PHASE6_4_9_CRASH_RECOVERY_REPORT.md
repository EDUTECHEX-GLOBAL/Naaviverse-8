# NaaviVerse Marketplace — Phase 6.4.9: Crash-Recovery Report

## 1. Why Catch-Only Recovery Was Insufficient

If the Node process crashes (`SIGKILL` / power loss / `process.exit`) **after** saving `Payment` (`status: "paid"`) or `Feedback` (`type: "marketplace"`) and **before** `enqueueAnalyticsEvent()` runs, no JavaScript `catch` block executes. Previously, `analyticsEnqueueStatus` remained `"none"`, indistinguishable from legacy pre-6.4.8 records.

---

## 2. Durable `pending` Outbox State Implemented

1. **Schema Distinction ([PaymentModel.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/models/PaymentModel.js#L76-L83), [FeedbackModel.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/models/FeedbackModel.js#L78-L85)):**
   - `analyticsEnqueueStatus` enum updated to `["none", "pending", "enqueued", "enqueue_failed"]`.
   - `"none"`: pre-feature / non-applicable record.
   - `"pending"`: business record committed with `analyticsEventId` set, awaiting/interrupted before `event_buffer` enqueue.
   - `"enqueued"`: `event_buffer` document confirmed created.
   - `"enqueue_failed"`: synchronous enqueue error captured with `analyticsEnqueueError`.
2. **Atomic Pre-Save State Assignment:**
   - [FeedbackController.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/FeedbackController.js#L143-L163), [MarketplaceTransactionService.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceTransactionService.js#L429-L438), and [PaymentRouter.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/routes/PaymentRouter.js#L664-L685) set `analyticsEventId` and `analyticsEnqueueStatus: "pending"` **before** committing the `Payment`/`Feedback` write.
3. **Idempotent Reconciliation (`MarketplaceEventBufferService.reconcileFailedEnqueues`):**
   - Queries `Payment` (`status: "paid"`, `analyticsEnqueueStatus: { $in: ["pending", "enqueue_failed"] }`, `resourceId: { $ne: "" }`) and `Feedback` (`type: "marketplace"`, `analyticsEnqueueStatus: { $in: ["pending", "enqueue_failed"] }`, `resourceId: { $ne: "" }`).
   - Enqueues using the deterministic `analyticsEventId`; if already in `event_buffer` or `applied_events`, `enqueueAnalyticsEvent` returns `{ accepted: false, reason: "DUPLICATE_EVENT_ID" }`, marks `analyticsEnqueueStatus: "enqueued"`, and does **not** increment `recoveredPayments`/`recoveredFeedbacks` or double-apply.

---

## 3. Real Process-Crash Verification (`p649RetryAndCrashRecovery.test.js`)

- **Test #6 (Payment Crash):** Spawned child Node process saved `Payment` (`status: "paid"`, `analyticsEnqueueStatus: "pending"`) and called `process.exit(1)` immediately before `enqueueAnalyticsEvent`. Confirmed `event_buffer` had `null` entry -> ran `reconcileFailedEnqueues()` (`recoveredPayments === 1`) -> worker applied `purchase_count === 1`.
- **Test #7 (Feedback Crash):** Spawned child Node process saved `Feedback` (`analyticsEnqueueStatus: "pending"`) and called `process.exit(1)` immediately before `enqueueAnalyticsEvent`. Ran `reconcileFailedEnqueues()` (`recoveredFeedbacks === 1`) -> worker applied `helpful_feedback === 1`.
- **Tests #8–10 (Idempotent Re-runs):** Confirmed running `reconcileFailedEnqueues()` repeatedly on already-`PENDING` and already-`APPLIED` records creates zero duplicate events and zero duplicate analytics increments.
