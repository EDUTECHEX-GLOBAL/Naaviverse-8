# NaaviVerse Marketplace — Phase 6.4.9: Payment Identity Audit

## 1. Canonical Event Identity Formula

`buildPaymentPurchaseEventId(provider, providerPaymentId, serviceId = null)` in [MarketplaceEventBufferService.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceEventBufferService.js#L16-L19):
- **Single-item payment:** `payment:razorpay:<razorpay_payment_id>:purchase`
- **Multi-item payment (`items.length > 1`):** `payment:razorpay:<razorpay_payment_id>:purchase:<itemServiceId>`

---

## 2. Path-by-Path Verification

| Path | Location | Identity Generated | Behavior Verified |
|---|---|---|---|
| `PaymentRouter` `/marketplace-verify` | [PaymentRouter.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/routes/PaymentRouter.js#L730-L770) | Single-item: `payment:razorpay:<id>:purchase`; Multi-item: `payment:razorpay:<id>:purchase:<itemId>` | Single-item shares exact ID with `MarketplaceTransactionService`; multi-item keeps each item distinct; invalid signature returns `400` with zero events |
| `PaymentRouter` `/webhook` | [PaymentRouter.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/routes/PaymentRouter.js#L412-L496) | Handles `payment.failed` only (does not emit purchase analytics) | Verified: no duplicate or unauthenticated purchase event |
| `MarketplaceTransactionService.verifyMarketplacePayment` | [MarketplaceTransactionService.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceTransactionService.js#L429-L465) | `payment:razorpay:<razorpay_payment_id>:purchase` | Deduplicated against `PaymentRouter` `/marketplace-verify` and `handleWebhook` |
| `MarketplaceTransactionService.handleWebhook` | [MarketplaceTransactionService.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceTransactionService.js#L556-L585) | `payment:razorpay:<paymentId>:purchase` (on `payment.captured`) | Deduplicated by `webhookEventIds` AND `event_buffer`/`applied_events` canonical key |
| `PaymentRouter` `/mock-purchase` | [PaymentRouter.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/routes/PaymentRouter.js#L825-L855) | `payment:mock:<razorpayPaymentId>:purchase` | Uses `MarketplaceEventBufferService` |
