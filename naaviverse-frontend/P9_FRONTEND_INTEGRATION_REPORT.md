# P9 – Marketplace Frontend Integration & Admin Governance Report

## 1. Existing Frontend Audit (Phase 1)
Inspected `naaviverse-frontend/src`:
- **Routing (`src/App.js`)**: React Router v6 with lazy-loaded role portals:
  - Student: `/dashboard/users/*` (`dashboard.jsx`, `UserMarketplace.jsx`, `UserPurchasesPage.jsx`, `Wallet`, `CurrentStep/StepPage.jsx`)
  - Partner: `/dashboard/accountants/*` (`accDashboard.jsx`, `accDashbaoard/Marketplace.jsx`) and `/partner/exclusive-dashboard` (`PartnerExclusiveDashboard.jsx`)
  - Path Engine Admin: `/admin/dashboard/*` (`AdminAccDashbaoard/index.jsx`, `AdminMarketplace.jsx`)
  - Super Admin: `/admin-dashboard/*` (`AdminDashboard/pages/AdminDashboard.js`)
- **Authentication**:
  - Students & Partners: `localStorage.getItem("authToken")` + `user` / `partner` JSON objects.
  - Path Engine Admin: `localStorage.getItem("adminuser")` + `adminToken` (saved on login in `AdminLogin/index.jsx`).
  - Super Admin: `localStorage.getItem("superAdminToken")`.
- **Backend Route Alignment Fix**:
  - Aligned `src/services/marketplaceApi.js` to exact `MarketplaceRouter.js` routes:
    - `GET /api/marketplace/intelligence/history` (student recommendation history)
    - `GET /api/marketplace/super-admin/overview` (Super Admin P6 overview)
    - `GET /api/marketplace/path-engine/curation` (Path Engine Admin P6 curation insights)
    - `POST /api/marketplace/transactions/reconcile` (P7 Razorpay reconciliation)
    - `POST /api/marketplace/transactions/refund` (P7 Razorpay refund processing)

---

## 2. Admin-Centric Marketplace Governance (`MarketplaceGovernance.jsx`)

### A. Super Admin Financial Management (P6 + P7 + P8)
- **KPIs from Real Backend APIs**: Displays `totalRevenue`, `totalPlatformFee`, `totalPartnerCommissions`, `totalRefunds`, `successfulPayments`, `pendingPayments`, `failedPayments`, `refundedPayments`, `creditsAllocated`, and `creditsConsumed` directly from `GET /api/marketplace/transactions/admin/analytics`.
- **Internal vs External Breakdown**: Summarizes `internal_purchase` vs `external_direct` transaction counts and settled amounts from actual `transactions` records.
- **Filtering**: Supports server-side filters (`startDate`, `endDate`, `partnerId`, `status`) plus client-side resource/order/payment ID search.

### B. Razorpay – Admin Point of View (P7)
- **Payment Monitoring**: Lists `razorpayOrderId`, `razorpayPaymentId`, `workflowType`, `grossAmount`, `platformFee`, `partnerAmount`, `refundAmount`, `refundId`, `failureReason`, and timestamps.
- **Verification Distinction**: Distinguishes `"Razorpay Verified"` (`status === "paid"` with `razorpayPaymentId`), `"DB Paid (No RZP ID)"`, `"Unverified / Pending"` (`status === "pending"`), and `"External Confirmed"` (`externalConfirmationRef`). Admin cannot manually mark an unverified payment as paid.
- **Reconciliation & Refunds**: Provides **Reconcile Pending Razorpay** (`POST /api/marketplace/transactions/reconcile`) with confirmation dialog and `{ checked, reconciled }` summary, plus authorized full/partial **Refund** (`POST /api/marketplace/transactions/refund`) with confirmation.
- **Secret Protection**: No Razorpay secret keys or webhook secrets are stored or exposed in the frontend.

### C. Commission, Payout & Partner Governance (P8)
- **Partner Onboarding**: Filterable/searchable table (`GET /api/marketplace/partners/admin/all`) with **Verify**, **Approve** (optional `commissionRate`), **Reject** (required reason), **Suspend**, **Reactivate**, and **Audit History** inspection (`POST /api/marketplace/partners/admin/:partnerId/review`).
- **Payout Review & Settlement**: Super Admin payout action form (`start_review`, `approve`, `process`, `complete` with `settlementRef`, `fail`, `retry`, `reject`) backed by `POST /api/marketplace/partners/admin/payouts/:payoutId/review` with confirmation dialogs.
- **Resource Lifecycle**: Lifecycle transitions (`approve`, `activate`, `deactivate`, `reject`) and verification history viewer (`POST /api/marketplace/admin/lifecycle/:id`, `GET /api/marketplace/admin/verification-history/:id`).

---

## 3. Path Engine Admin (`PathEngineCurationPanel.jsx`)
- Mounted under **Curation Insights** tab in `src/pages/AdminAccDashbaoard/AdminMarketplace.jsx`.
- Displays coverage gaps, poor-quality alerts, unavailable/stale counts, cross-step duplicates, and external resource dependency from `GET /api/marketplace/path-engine/curation` and `GET /api/marketplace/admin/stale-check`.
- Allows permitted resource lifecycle curation (`approve`, `deactivate`) via `POST /api/marketplace/admin/lifecycle/:id`.
- **RBAC Isolation**: Does not expose financial analytics, Razorpay reconciliation/refunds, partner onboarding/suspension, or payout controls.

---

## 4. API Endpoint Mapping

| Feature | Method & Endpoint | Role |
|---|---|---|
| Step Recommendations | `POST /api/marketplace/recommendations/step` | Student |
| Recommendation History | `GET /api/marketplace/intelligence/history` | Student |
| Razorpay Order / Verify / Credit / External | `POST /api/marketplace/transactions/{order,verify,credit-unlock,external-confirm}` | Student |
| Partner Onboarding & Resubmit | `POST /api/marketplace/partners/{register,resubmit}` | Partner |
| Partner Resources | `POST/GET/PATCH /api/marketplace/partners/me/resources*` | Partner |
| Partner Earnings & Payouts | `GET /partners/me/earnings`, `POST/GET /partners/me/payouts`, `GET /partners/me/analytics` | Partner |
| Path Engine Curation & Stale | `GET /api/marketplace/path-engine/curation`, `GET /api/marketplace/admin/stale-check` | Path Engine Admin |
| Super Admin Overview & Analytics | `GET /api/marketplace/super-admin/overview`, `GET /api/marketplace/transactions/admin/analytics` | Super Admin |
| Razorpay Reconcile & Refund | `POST /api/marketplace/transactions/{reconcile,refund}` | Super Admin |
| Partner & Payout Governance | `GET /partners/admin/all`, `POST /partners/admin/:id/review`, `POST /partners/admin/payouts/:id/review` | Super Admin |

---

## 5. Verification Results
- **ESLint (`npx eslint`)**: Passed with **0 errors** (2 warnings: unused `pendingAssistanceCount` in `AdminMarketplace.jsx` and hook dependency in `UserMarketplace.jsx`) across `marketplaceApi.js`, `MarketplaceGovernance.jsx`, `AdminDashboard.js`, `PathEngineCurationPanel.jsx`, `AdminMarketplace.jsx`, `PartnerMarketplacePortal.jsx`, `UserMarketplace.jsx`, and `App.js`.
- **Production Build (`npm run build`)**: Blocked inside sandbox by `EPERM: operation not permitted, open 'C:\Users\Dell\.config\svgrrc'` (and unsandboxed execution was declined by user policy). Run `npm run build` in a normal local terminal to generate the production `build/` output and capture live browser screenshots.
- **Backend P0–P8 Suites**: Preserved intact with zero backend modifications during P9.

---

## 6. Remaining Production Tasks
1. Run `npm run build` in a normal local terminal (`naaviverse-frontend`) to confirm webpack bundling and capture live UI screenshots across Student, Partner, Path Engine Admin, and Super Admin views.
2. Ensure `/api/admin/login` issues a signed JWT (`token`) for Path Engine Admin sessions if not already enabled.
3. Configure `REACT_APP_API_BASE_URL` and `REACT_APP_RAZORPAY_KEY_ID` in staging/production `.env`.
