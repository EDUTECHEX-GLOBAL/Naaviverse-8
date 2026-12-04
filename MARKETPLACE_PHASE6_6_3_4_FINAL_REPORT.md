# NaaviVerse Marketplace — Phase 6.6.3.4: Local Staging Read-Only Safety Verification

**Final Verdict:** **BLOCKED** (for credential-enforced read-only staging; dedicated read-only MongoDB credentials, read-only S3 IAM credentials, and staging-only `GROQ_API_KEY` are required before running the live staging smoke test).

---

## 1. MongoDB Permission Findings
- **Credential Source:** [start_local_staging_marketplace.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/scripts/start_local_staging_marketplace.js) falls back to `DATABASE_URI` in [careers-backend-node-v.1/.env](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/.env) because no `staging.local.env` exists.
- **Actual DB Role (`db.command({ connectionStatus: 1 })`):** `[{"role":"atlasAdmin","db":"admin"}]`.
- **Risk:** `atlasAdmin` has **full administrative and read-write privileges**. Mongoose `readPreference: "secondaryPreferred"` and `autoIndex: false` do **not** enforce read-only access at the database permission layer.
- **Requirement:** Provision a dedicated MongoDB Atlas read-only user (`read` role on the target database) in `staging.local.env` / staging `DATABASE_URI` before live staging tests. Production DB users were not modified.

---

## 2. S3 Permission Findings
- **Credential Source:** In `careers-backend-node-v.1/.env`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` are commented out (`# AWS_ACCESS_KEY_ID`, `# AWS_SECRET_ACCESS_KEY`); `AWS_REGION` is set.
- **IAM Check (`STS.getCallerIdentity`):** Returned `CredentialsError` (no AWS credentials active in the Node staging environment).
- **Requirement:** Provision dedicated read-only IAM credentials (`s3:GetObject` on the marketplace dataset key / `s3:ListBucket` on the bucket, with explicit absence of `s3:PutObject` / `s3:DeleteObject`) in `staging.local.env` before live S3 + Groq smoke testing.

---

## 3. Route, Application & Background-Worker Findings
- **Indirect Write Audit:** Inspected `RagMarketplaceService.js`, `RagTelemetryService.js`, and `MarketplaceIntelligenceService.js` — zero MongoDB or S3 write calls (`create`, `insertMany`, `updateOne`, `save`, `putObject`, `deleteObject` are absent; the only `.create(` calls are `groq.chat.completions.create(`).
- **Workers & Background Jobs:** `start_local_staging_marketplace.js` does not import `app.js` and forces `NAAVI_EVENT_WORKER_ENABLED=false` and `NAAVI_EVENT_BUFFER_MODE=false`, so `MarketplaceEventWorker` never starts.
- **Route Isolation:** Unrelated routes are blocked with `HTTP 403`.

---

## 4. Local Corrections Applied
Updated [start_local_staging_marketplace.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/scripts/start_local_staging_marketplace.js):
1. Removed the misleading `readOnlyMode: true` field in `/health` and replaced it with `readOnlyEnforcedByCredentials: false` and `awsConfigured: Boolean(...)`.
2. Tightened the mounted route surface to **only** `POST /api/marketplace/recommendations/internal-step` and `GET /health` (all other routes return `HTTP 403`).

---

## 5. Final Verdict
- **BLOCKED:** Application code and route/worker isolation are safe, but `DATABASE_URI` currently authenticates as `atlasAdmin`, S3 credentials are absent, and `GROQ_API_KEY` is unset. Provision read-only MongoDB credentials, read-only S3 IAM credentials, and a staging-only `GROQ_API_KEY` in untracked `staging.local.env` before running the live smoke test.
