# NaaviVerse Marketplace – Phase 6.4.2.1: Event Semantics Audit

**Date:** 2026-12-01  
**Inspected Files:** [MarketplaceRankingService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceRankingService.js#L172-L266), [MarketplaceTransactionService.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/MarketplaceTransactionService.js#L436-L438), [PaymentRouter.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/routes/PaymentRouter.js#L720-L787), [FeedbackController.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/FeedbackController.js#L152-L158).

---

## Actual Application Event Behavior (No Invented Semantics)

| Event / Action | Supported in Code? | Increments | Decrements | Unchanged / Notes |
|---|---|---|---|---|
| **Purchase** (`purchase` / `purchased`) | **Yes** (`PaymentRouter.js` L720, L784; `MarketplaceTransactionService.js` L437) | `purchase_count += amount` | None | `refund_count`, `cancellation_count` unchanged |
| **Full Refund** (`refund`) | **Partial** (`normalizeAction` maps `refund -> refund_count`, but `MarketplaceTransactionService.js` does **not** invoke `trackMarketplaceEvent` on refunds) | `refund_count += amount` (when called via `/api/marketplace/analytics`) | **None** (`purchase_count` is NOT decremented) | `purchase_count` unchanged |
| **Partial Refund** | **Not Supported** | N/A | N/A | No `partial_refund` alias in `normalizeAction`; `MarketplaceTransactionService` does not call analytics on partial refunds |
| **Cancellation** (`cancellation`) | **Partial** (`normalizeAction` maps `cancellation -> cancellation_count`; no payment-service caller) | `cancellation_count += amount` (when called via `/api/marketplace/analytics`) | **None** (`purchase_count` is NOT decremented) | `purchase_count` unchanged |
| **Cancellation Reversal** | **Not Supported** | N/A | N/A | Not present in `normalizeAction` or any service |
| **Refund Reversal** | **Not Supported** | N/A | N/A | Not present in `normalizeAction` or any service |
| **Complaint** (`complaint`) | **Yes** (`normalizeAction` + `FeedbackController.js`) | `complaint_count += amount` | None | `purchase_count` unchanged |
| **Complaint Correction** | **Not Supported** | N/A | N/A | Not present in `normalizeAction` or any service |
