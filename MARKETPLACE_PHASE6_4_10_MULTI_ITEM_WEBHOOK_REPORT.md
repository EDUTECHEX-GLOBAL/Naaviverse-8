# NaaviVerse Marketplace — Phase 6.4.10: Multi-Item Webhook Identity Report

## 1. Audit & Targeted Fix

Audited `payment.captured` across `PaymentRouter.js`, `MarketplaceTransactionService.js`, and `MarketplaceEventBufferService.js`:
- **Gap Found & Fixed:** `/marketplace-order` in [PaymentRouter.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/routes/PaymentRouter.js#L575-L615) previously did not persist `resourceIds` on multi-item `Payment` documents, and `MarketplaceTransactionService.handleWebhook` (`payment.captured`) only checked `payment.resourceId`.
- **Fix Applied:**
  1. Added `resourceIds: [{ type: String }]` to [PaymentModel.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/models/PaymentModel.js#L40).
  2. `/marketplace-order` (free & paid) and `/marketplace-verify` in [PaymentRouter.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/routes/PaymentRouter.js) now persist `resourceIds` (and `resourceId` when `items.length === 1`).
  3. `MarketplaceTransactionService.handleWebhook` (`payment.captured`) and `MarketplaceEventBufferService.reconcileFailedEnqueues()` resolve `resourceIds` (or fallback `[resourceId]`) and generate:
     - Single-item: `payment:razorpay:<paymentId>:purchase`
     - Multi-item: `payment:razorpay:<paymentId>:purchase:<itemServiceId>` per item.

---

## 2. Verification Results (`p6410Closure.test.js` on Isolated MongoDB 8.0 `rs0`)

- **Test #3 (Verify -> Repeated Webhooks, 2 Items):** `/marketplace-verify` followed by two `payment.captured` webhooks incremented each item exactly once (`item1` +1, `item2` +1).
- **Test #4 (Webhook First -> Verify -> Repeated Webhook, 2 Items):** `payment.captured` webhook arriving before `/marketplace-verify`, followed by `/marketplace-verify` and another `payment.captured` webhook after application, incremented each item exactly once.
- **Test #5 (Invalid Signature & `payment.failed`):** Rejected invalid webhook signature and processed `payment.failed` with zero purchase analytics created.
