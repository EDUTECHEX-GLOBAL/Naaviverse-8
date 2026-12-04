# P6 – Marketplace Admin Intelligence & Partner Performance Report

**Date:** 2026-11-25  
**Scope:** `careers-backend-node-v.1` (Super Admin Intelligence, Path Engine Admin Curation, Internal/External Partner Performance, Resource Lifecycle Management)

---

## 1. Existing Architecture Findings

- **Admin Roles (`AdminUserModel.js`):** Existing schema defines `role: ["admin", "super-admin"]` signed with `JWT_SECRET`. Added `verifySuperAdmin` (strictly `role === "super-admin"`) and `verifyPartner` (`PartnerModel` via `JWT_SECRET_KEY`) to `middlewares/authJwt.js`, alongside existing `verifyAdmin` and `verifyToken`.
- **Partner Workflows (`PartnerModel.js`):** Internal vs. external partners are distinguished by `creationSource === "admin_created"` or `partnerType.toLowerCase() === "internal"`.
- **Resource Lifecycle (`MarketplaceModel.js`):** Previously only had `status: { type: String, default: "active" }`. Extended with lifecycle enum (`draft`, `pending_review`, `approved`, `active`, `inactive`, `rejected`, `expired`), `approvedAt`/`approvedBy`, `rejectedAt`/`rejectedBy`/`rejectionReason`, `lastVerifiedAt`, `expiresAt`, `adminComments`, and `verificationHistory`.

---

## 2. Roles and Permission Matrix

| Endpoint | Student (`verifyToken`) | Partner (`verifyPartner`) | Path Engine / Admin (`verifyAdmin`) | Super Admin (`verifySuperAdmin`) |
|---|---|---|---|---|
| `GET /api/marketplace/super-admin/overview` | 401/403 | 401/403 | 403 | **200** |
| `GET /api/marketplace/path-engine/curation` | 401/403 | 401/403 | **200** | **200** |
| `GET /api/marketplace/partner-intelligence/performance` | 401/403 | **200 (Own Only, 403 cross-partner)** | 401/403 | 401/403 |
| `POST /api/marketplace/admin/lifecycle/:id` | 401/403 | 401/403 | **200** | **200** |
| `POST /api/marketplace/partner-intelligence/lifecycle/:id` | 401/403 | **200 (Own Only; 403 on approve/reject)** | 401/403 | 401/403 |
| `GET /api/marketplace/admin/verification-history/:id` | 401/403 | 401/403 | **200** | **200** |
| `GET /api/marketplace/admin/stale-check` | 401/403 | 401/403 | **200** | **200** |

---

## 3. Files Created and Modified

- **Created:** `careers-backend-node-v.1/services/MarketplaceAdminIntelligenceService.js`
- **Created:** `careers-backend-node-v.1/tests/p6MarketplaceAdminIntelligence.test.js`
- **Created:** `careers-backend-node-v.1/P6_MARKETPLACE_ADMIN_INTELLIGENCE_REPORT.md`
- **Modified:** `careers-backend-node-v.1/middlewares/authJwt.js` (added `verifySuperAdmin`, `verifyPartner`)
- **Modified:** `careers-backend-node-v.1/models/MarketplaceModel.js` (added lifecycle states, audit comments, verification history, expiry)
- **Modified:** `careers-backend-node-v.1/services/RagMarketplaceService.js` (exported `DOMAIN_CONCEPTS`)
- **Modified:** `careers-backend-node-v.1/controllers/MarketPlaceController.js` & `routes/MarketplaceRouter.js` (added all 7 P6 admin/partner/lifecycle endpoints)

---

## 4. Analytics Formulas & Partner Performance Calculations

- **Super Admin Quality Distribution:** Uses `computeResourceQualityScore()` (`high >= 80`, `medium 50–79`, `low < 50`), keeping `internal_db`, `s3_excel`, and `verified_external` metrics strictly separated.
- **Partner Comparisons (Fairness):** Normalized per resource (`avgQualityScore`, `savesPerResource`, `enrollmentsPerResource`) so partners are never rewarded merely for listing volume or raw impressions.
- **Resource Lifecycle State Machine:** Enforces `ALLOWED_TRANSITIONS` across `draft → pending_review → approved → active ↔ inactive → expired` and `pending_review → rejected → draft`, recording immutable `verificationHistory` entries and `lastVerifiedAt` timestamps.
- **65/35 Formula:** Preserved completely unchanged.

---

## 5. Test Results

- **`p6MarketplaceAdminIntelligence.test.js` — Passed** (all 14 scenarios: Super Admin global overview & pagination, Path Engine Admin curation insights, Internal & External partner isolation + 403 cross-partner guard, `401`/`403` role enforcement, approval/rejection & invalid transition `400`, verification history, date/domain filtering, empty dataset & MongoDB/S3 failure resilience, Macro/Micro/Nano lock preservation).
- **All 9 Regression Suites (`p5` through `pathFit`) — Passed.**

---

## 6. Known Limitations & Pending Frontend / Deployment Work

- **Limitations:** P6 integration tests stubbed Mongoose model calls for deterministic isolation; live MongoDB Atlas collection counts (`marketplace_items: 2,644`, `feedbacks: 72`, `career_steps: 249`) were verified separately.
- **Pending Frontend & Deployment Work:**
  - Connect Super Admin, Path Engine Admin, and Partner frontend dashboards (`naaviverse-frontend`) to the new P6 endpoints.
  - Populate `AWS_*`, `GROQ_API_KEY`, `NODE_ENV=production`, and `REDIS_URL` in `careers-backend-node-v.1/.env`.
