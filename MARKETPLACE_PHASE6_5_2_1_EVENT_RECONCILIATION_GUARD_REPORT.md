# NaaviVerse Marketplace — Phase 6.5.2.1: Event Reconciliation Guard Report

## 1. Event Sources Inspected

Inspected `p652_production_migration_runner.js`, `MarketplaceEventBufferService.js`, `MarketplaceEventWorker.js`, `PaymentModel.js`, `FeedbackModel.js`, `PaymentRouter.js`, `FeedbackController.js`, and `MarketplaceTransactionService.js`.

Durable event state spans three collections:
1. `event_buffer` (`PENDING`, `PROCESSING`, `FAILED`, `PERMANENTLY_FAILED`, `APPLIED`)
2. `applied_events` (`eventId` unique ledger)
3. Business source records (`payments` and `feedbacks` carrying `analyticsEventId` and `analyticsEnqueueStatus`)

---

## 2. Guard Implemented (`preflightEventReconciliation(db)`)

[p652_production_migration_runner.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/migrations/p652_production_migration_runner.js) now blocks migration if:
1. `event_buffer` contains any `PENDING`, `PROCESSING`, or `FAILED` document.
2. `payments` contains any document with `analyticsEnqueueStatus` in `["pending", "enqueue_failed"]`.
3. `feedbacks` contains any document with `analyticsEnqueueStatus` in `["pending", "enqueue_failed"]`.
4. Any eligible `Payment` or `Feedback` (`analyticsEnqueueStatus` in `["enqueued", "pending", "enqueue_failed"]`) is missing `analyticsEventId`.
5. Any `enqueued` `Payment` or `Feedback` lacks a matching `event_buffer` (`status === "APPLIED"`) AND `applied_events` record.

Preflight is strictly read-only: no events are enqueued, replayed, modified, or deleted.
