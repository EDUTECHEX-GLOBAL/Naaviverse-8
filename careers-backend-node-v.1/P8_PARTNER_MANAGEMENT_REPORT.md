# P8 – Partner Management & Commission Operations Report

## 1. Objective & Scope
Implemented a complete partner management, onboarding, verification, resource ownership, commission ledger, payout lifecycle, and Super Admin governance system inside `careers-backend-node-v.1`, while preserving all P0–P7 implementations and keeping internal and external partner workflows strictly separated.

---

## 2. Architecture & Reuse of Existing Systems

### Reused Models & Services (Zero Duplication)
- **`models/PartnerModel.js`**: Extended with onboarding lifecycle (`onboardingStatus`), business metadata (`services`, `categories`, `supportedDomains`), `verificationDocuments`, `settlementConfig` (including optional per-partner `commissionRate`, `payoutMethod`, masked `accountLast4`, `upiId`, `taxId`), rejection/approval/suspension metadata, `auditHistory`, and `loginHistory`.
- **`models/MarketplaceModel.js`**: Reused for partner resource submission, status lifecycle (`pending_review`, `approved`, `active`, `inactive`, `rejected`), and `verificationHistory`.
- **`models/PaymentModel.js` (P7)**: Used as the **single source of truth** for gross transaction amounts, configured commission rates, platform fees, partner shares, and refund adjustments.
- **`services/MarketplaceAdminIntelligenceService.js` (P6)** & **`services/MarketplaceTransactionService.js` (P7)**: Reused for partner performance metrics and transaction summaries.

### New Components
- **`models/PartnerPayoutModel.js`**: Tracks payout requests (`partner_payouts` collection) with `idempotencyKey` (unique sparse), status state machine (`requested → under_review → approved → processing → completed / failed / rejected`), `settlementRef`, `failureReason`, `retryCount`, and full `auditHistory`.
- **`services/PartnerManagementService.js`**: Centralizes partner onboarding, resubmission, Super Admin review, partner resource lifecycle, earnings ledger computation, per-partner atomic payout locking (`_withPartnerLock`), payout state transitions, and extended analytics.

---

## 3. Workflows Implemented

### A. Partner Onboarding & Verification Workflow
```
Self-Registration (POST /api/marketplace/partners/register)
  └─> pending_review (accountStatus: pending)
        ├─> Super Admin: start_verification ─> under_verification
        ├─> Super Admin: approve            ─> approved (accountStatus: active)
        └─> Super Admin: reject (comment)   ─> rejected (accountStatus: inactive)
              └─> Partner Resubmit (POST /api/marketplace/partners/resubmit) ─> pending_review
  Active Partner
        ├─> Super Admin: suspend            ─> suspended (isBlocked: true, immediate 403)
        └─> Super Admin: reactivate         ─> approved (accountStatus: active)
```
- Duplicate email registrations are rejected with `409 Conflict`.
- `verifyPartner` in `middlewares/authJwt.js` enforces immediate `403` blocking for `isBlocked`, `accountStatus: "inactive"`, or `onboardingStatus` in `["pending_review", "under_verification", "rejected", "suspended"]`.

### B. Partner Resource Management & Ownership
- **Submit (`POST /api/marketplace/partners/me/resources`)**: Always created with `status: "pending_review"` and `access: "Internal" | "External"` derived from `partner.partnerType`. Partners can never auto-approve resources.
- **List (`GET /api/marketplace/partners/me/resources`)**: Scoped strictly to the authenticated partner (`partnerId` / `partnerEmail` / `partner_email`).
- **Update (`PATCH /api/marketplace/partners/me/resources/:id`)**:
  - Enforces strict partner ownership (`403` on cross-partner access).
  - Blocks attempts to self-approve or activate unapproved resources (`403`).
  - Editing a `rejected` resource automatically resubmits it to `pending_review`.
  - Approved/active/inactive resources can toggle `availability` (`"active"` / `"inactive"`).

### C. Commission Ledger & Refund Adjustments
- **Formulas** (from P7 `PaymentModel` + `PartnerModel` / `NAAVI_PLATFORM_COMMISSION_RATE`):
  - `platformFee = grossAmount * commissionRate`
  - `partnerAmount = grossAmount - platformFee`
  - `refundRatio = min(1, refundAmount / grossAmount)`
  - `partnerRefundAdjustment = partnerAmount * refundRatio`
  - `netPayable = max(0, partnerAmount - partnerRefundAdjustment)`
  - `withdrawableBalance = max(0, (approvedCommission + pendingCommission) - reservedPayouts - completedPayouts)`
- Commission rate and minimum payout (`NAAVI_MIN_PAYOUT_AMOUNT`) are strictly configuration-driven (no hardcoded/invented defaults).

### D. Payout Lifecycle & Concurrency Protection
```
requested ─> under_review ─> approved ─> processing ─> completed (settlementRef)
                                              │
                                              └─> failed ─> retry ─> processing
```
- **Per-partner lock (`_withPartnerLock`)**: Serializes concurrent payout requests per partner to prevent double-withdrawal race conditions.
- **Idempotency (`idempotencyKey`)**: Duplicate requests replay the existing payout record (`200 OK`, `idempotentReplay: true`) without reserving balance twice.
- **No unconfigured bank transfers**: Settlements record manual/configured `settlementRef` without executing live bank API calls.

---

## 4. Role & Access Matrix

| Endpoint | Public | Student (`verifyToken`) | Partner (`verifyPartner`) | Rejected Partner (`verifyPartnerForOnboarding`) | Admin (`verifyAdmin`) | Super Admin (`verifySuperAdmin`) |
|---|---|---|---|---|---|---|
| `POST /partners/register` | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed |
| `POST /partners/resubmit` | 401 | 401/403 | Allowed | Allowed (unless suspended/blocked) | 401/403 | 401/403 |
| `POST/GET/PATCH /partners/me/resources*` | 401 | 401/403 | Allowed (Active only, own only) | 403 | 401/403 | 401/403 |
| `GET /partners/me/earnings` | 401 | 401/403 | Allowed (Active only, own only) | 403 | 401/403 | 401/403 |
| `POST/GET /partners/me/payouts` | 401 | 401/403 | Allowed (Active only, own only) | 403 | 401/403 | 401/403 |
| `GET /partners/me/analytics` | 401 | 401/403 | Allowed (Active only, own only) | 403 | 401/403 | 401/403 |
| `GET /partners/admin/all` | 401 | 401/403 | 401/403 | 401/403 | 403 | Allowed |
| `POST /partners/admin/:partnerId/review` | 401 | 401/403 | 401/403 | 401/403 | 403 | Allowed |
| `POST /partners/admin/payouts/:payoutId/review` | 401 | 401/403 | 401/403 | 401/403 | 403 | Allowed |

---

## 5. Files Created & Modified
- `models/PartnerModel.js` (extended with P8 onboarding, verification, settlement, suspension, and audit fields)
- `models/PartnerPayoutModel.js` (new Mongoose model `partner_payouts`)
- `middlewares/authJwt.js` (hardened `verifyPartner` for pending/under_verification/rejected/suspended statuses)
- `services/PartnerManagementService.js` (new P8 service)
- `controllers/MarketPlaceController.js` (added 12 P8 controller handlers)
- `routes/MarketplaceRouter.js` (mounted P8 routes + self-contained `verifyPartnerForOnboarding` before `/:id`)
- `tests/p8PartnerManagement.test.js` (20 comprehensive P8 test scenarios)

---

## 6. Test Verification Results
- **P8 Test Suite (`tests/p8PartnerManagement.test.js`)**: **20 / 20 passed** (onboarding, duplicate prevention, blocked statuses, resubmission, suspension/reactivation, resource submission & ownership, self-approval block, commission ledger, partial/full refunds, payout validation, idempotency, concurrent double-spend lock, payout state machine + retry, admin listing, analytics, RBAC).
- **Existing Regression Suites**: All existing suites (`p0Security`, `p1PerformanceRanking`, `p2EvaluationAndTelemetry`, `p3ProductionReadiness`, `p3ProductionValidation`, `p4PathwayIntegration`, `p5MarketplaceIntelligence`, `p6MarketplaceAdminIntelligence`, `p7MarketplaceTransactions`, `pathFit`) passed without regressions.

---

## 7. Production Configuration Checklist
- Set `NAAVI_PLATFORM_COMMISSION_RATE` (e.g., `0.2` for 20%) in environment variables if a platform-wide default commission rate is desired; per-partner overrides can be set via `settlementConfig.commissionRate` during Super Admin approval.
- Set `NAAVI_MIN_PAYOUT_AMOUNT` in environment variables to enforce a minimum withdrawal threshold.
- Configure automated payout provider credentials (e.g., RazorpayX) only when ready to replace manual settlement reference tracking.
