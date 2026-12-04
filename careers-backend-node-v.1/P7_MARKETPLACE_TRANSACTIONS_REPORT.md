# P7 – Marketplace Transactions, Payments & Credit Management Report

**Date:** 2026-11-25  
**Scope:** `careers-backend-node-v.1` (Marketplace Orders, Razorpay Verification & Webhooks, Atomic Credit Ledger, Macro/Micro/Nano Entitlements, Partner Commissions, Refunds & Reconciliation)

---

## 1. Existing Payment Architecture Audit

- **Razorpay (`routes/PaymentRouter.js` & `controllers/PaymentController.js`):** Existing routes handled `/create-order`, `/verify`, `/webhook`, `/marketplace-order`, and `/marketplace-verify`, but lacked order/webhook idempotency keys, `timingSafeEqual` signature checks, refund/reconciliation workflows, and commission split tracking.
- **Credits (`routes/VaultRouter.js` & `models/VaultTransactionModel.js`):** Existing ledger implements `WELCOME_BONUS = 50` credits with 14-day unspent expiry, but lacked atomic per-user concurrency locking and `idempotencyKey` protection.
- **Entitlements (`models/SubscriptionModel.js`):** Tracks `tier` (`micro`, `nano`, `credit_only`) and `unlockedSteps` (`step_id`, `layer`, `credits_spent`).

---

## 2. Transaction Lifecycle & Workflows

- **Internal Checkout Lifecycle:** `Order Creation (idempotent) → Razorpay Order → Server-Side HMAC Payment/Webhook Verification → Entitlement Activation (PlatformSubscription / unlockedSteps) → Commission Approval`.
- **External Provider-Direct Workflow:** Resources with `resourceSource: "verified_external"` or `"s3_excel"` are blocked from Naavi Razorpay payment collection (`400 EXTERNAL_DIRECT_ONLY`) unless `allowExternalCheckout: true` is explicitly set. Provider-direct transactions are recorded only when `confirmationRef` evidence is supplied.

---

## 3. Razorpay Integration & Security

- **Signature Verification:** Both payment verification (`order_id|payment_id`) and webhook verification (`x-razorpay-signature` via `RAZORPAY_WEBHOOK_SECRET`) use `crypto.createHmac("sha256", ...)` with `crypto.timingSafeEqual`.
- **Idempotency & Deduplication:** Duplicate `idempotencyKey` orders return the existing `Payment` without calling `razorpay.orders.create`; duplicate `x-razorpay-event-id` webhooks are tracked in `webhookEventIds` and ignored.
- **Reconciliation & Refunds:** `reconcilePendingPayments()` polls `razorpay.orders.fetchPayments` for stale `pending` orders; `processRefund()` invokes `razorpay.payments.refund`, reverses `commissionStatus` to `"reversed"`, and expires active entitlements.
- **Data Safety:** Card numbers, CVVs, `razorpaySignature`, and `webhookEventIds` are never exposed in analytics APIs.

---

## 4. Credit Ledger & Macro/Micro/Nano Entitlements

- **Preserved Rules:** Login bonus = `50` credits (14-day expiry), Micro step unlock = `2` credits, Nano step unlock = `4` credits, Macro = free.
- **Atomic Concurrency:** `MarketplaceTransactionService._withUserLock(email, fn)` serializes per-student balance checks and debits; verified with 10 concurrent 10-credit deductions against a 50-credit balance (5 succeeded, 5 rejected with `INSUFFICIENT_CREDITS`, final balance `0`).
- **Entitlement Idempotency:** Repeated `unlockStepWithCredits()` calls for an already-unlocked `(stepId, layer)` return `alreadyUnlocked: true` with `0` additional credits deducted.

---

## 5. Commission Formulas & Configuration

- Configured via `NAAVI_PLATFORM_COMMISSION_RATE` (defaults to `0` when unset — never invents rates):
  $$\text{platformFee} = \text{round}(\text{grossAmount} \times \text{commissionRate},\; 2), \quad \text{partnerAmount} = \text{grossAmount} - \text{platformFee}$$
- Tracks `commissionStatus` (`none` → `pending` → `approved` → `settled`, or `reversed` on refund).

---

## 6. Files Created and Modified

- **Created:** `careers-backend-node-v.1/services/MarketplaceTransactionService.js`
- **Created:** `careers-backend-node-v.1/tests/p7MarketplaceTransactions.test.js`
- **Created:** `careers-backend-node-v.1/P7_MARKETPLACE_TRANSACTIONS_REPORT.md`
- **Modified:** `careers-backend-node-v.1/models/PaymentModel.js` (added `idempotencyKey`, `stepId`, `resourceId`, `resourceSource`, `workflowType`, `externalConfirmationRef`, commission fields, refund fields, `webhookEventIds`)
- **Modified:** `careers-backend-node-v.1/models/VaultTransactionModel.js` (added `idempotencyKey`, `referenceId`)
- **Modified:** `careers-backend-node-v.1/controllers/MarketPlaceController.js` & `routes/MarketplaceRouter.js` (added 9 P7 endpoints: `/transactions/order`, `/verify`, `/credit-unlock`, `/external-confirm`, `/webhook`, `/refund`, `/reconcile`, `/admin/analytics`, `/partner/summary`)

---

## 7. Test Results

- **`p7MarketplaceTransactions.test.js` — Passed** (all 17 scenarios: Razorpay test-mode order & signature, invalid signature `400`, invalid webhook signature `400`, duplicate webhook & duplicate order idempotency, 10x concurrent credit deductions, insufficient balance, credit refunds, Micro `2` / Nano `4` / Macro free entitlements, external-direct isolation, `0.15` commission split & reversal, refund lifecycle, `401`/`403` authorization, missing-credential `503` handling, and pending payment reconciliation; Mongoose stores & Razorpay SDK were mocked in-memory for deterministic isolation).
- **All 10 Regression Suites (`p6` through `pathFit`) — Passed.**

---

## 8. Pending Gateway & Deployment Configuration

- Set `RAZORPAY_WEBHOOK_SECRET` and `NAAVI_PLATFORM_COMMISSION_RATE` in `careers-backend-node-v.1/.env` (alongside existing `RAZORPAY_KEY_ID` and `RAZORPAY_SECRET_KEY`).
- For multi-instance deployments, move `_withUserLock` from process memory to a Redis distributed lock or MongoDB transaction session (`mongoose.startSession()`).
