# NaaviVerse Marketplace — Phase 6.6.3.6: Staging Credentials & Live Smoke Test Final Report

**Final Verdict:** **BLOCKED** (Regression suites pass, but live staging smoke test cannot run because dedicated read-only MongoDB and staging-only Groq credentials have not yet been provisioned in `careers-backend-node-v.1/staging.local.env`.)

---

## 1. Credential Readiness (No Secret Values Exposed)
Checked `careers-backend-node-v.1/staging.local.env` and the current process environment:
- **`staging.local.env` exists:** `false`
- **Dedicated read-only MongoDB `DATABASE_URI` (`read` role):** **Missing** (`envDbUri: false`). Base `.env` fallback remains disabled.
- **Dedicated read-only S3 IAM credentials (`s3:GetObject`, `s3:ListBucket`):** **Missing** (`envAwsKey: false`). S3 retrieval remains safely disabled in staging.
- **Dedicated staging-only `GROQ_API_KEY`:** **Missing** (`envGroqKey: false`). `navi-agent/code/.env` was not read or copied.

---

## 2. Live Smoke Test Status
- **Class 8 Science — Force and Pressure (Python → Node `127.0.0.1:4599` → Marketplace UI):** **STOPPED / NOT EXECUTED** — required read-only MongoDB `DATABASE_URI` and staging-only `GROQ_API_KEY` are missing.

---

## 3. Regression Test Results
1. [p6635_staging_isolation.test.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p6635_staging_isolation.test.js) (`task-3738`, exit `0`): **4 / 4 test blocks PASSED** (missing `DATABASE_URI` refused, privileged roles rejected, missing/non-read-only S3 disabled, valid read-only startup + `403` route isolation).
2. [p663_fallback_validation.test.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p663_fallback_validation.test.js) (`task-3739`, exit `0`): **10 / 10 test blocks PASSED** (all 18 Phase 6.6.3 requirements verified).

---

## 4. Limitations & Next Prerequisite
- **Prerequisite to Unblock:** Provision untracked `careers-backend-node-v.1/staging.local.env` containing:
  1. `DATABASE_URI` for a MongoDB user with **only** the `read` role.
  2. `GROQ_API_KEY` (staging-only).
  3. `INTERNAL_SERVICE_SECRET` (matching Python bridge).
  4. *(Optional)* Read-only `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `AWS_S3_BUCKET`, `AWS_MARKETPLACE_FILE_KEY` restricted to `s3:GetObject` / `s3:ListBucket` (otherwise S3 remains disabled and the smoke test validates MongoDB + Groq only).
