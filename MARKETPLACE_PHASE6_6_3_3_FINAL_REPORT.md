# NaaviVerse Marketplace — Phase 6.6.3.3: Isolated Local Staging Setup Final Report

**Readiness Status:** **READY FOR LIVE SMOKE TEST** (once a dedicated staging-only `GROQ_API_KEY` is supplied via `staging.local.env` or process environment).

---

## 1. Files Created or Modified
1. [start_local_staging_marketplace.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/scripts/start_local_staging_marketplace.js) *(created)*: Isolated local staging launcher on `127.0.0.1:4599`.
2. [package.json](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/package.json) *(modified)*: Added `"start:staging": "node scripts/start_local_staging_marketplace.js"`.

*(No production `.env`, deployment workflows, or application/ranking files were modified.)*

---

## 2. Environment Isolation & Read-Only Safeguards
- **Separate Port & Mode:** Forces `PORT=4599`, `NODE_ENV=staging`, `NAAVI_EVENT_WORKER_ENABLED=false`, and `NAAVI_EVENT_BUFFER_MODE=false`.
- **Read-Only Database & Route Guard:** Connects Mongoose with `{ readPreference: "secondaryPreferred", autoIndex: false }` (prevents production index creation) and mounts only `MarketplaceRouter` behind a route guard that returns `HTTP 403` for any path outside `/recommendations/*`.
- **Untracked Secret Mechanism:** Loads `careers-backend-node-v.1/staging.local.env` (covered by `*.env` in `.gitignore`) first, then base `.env` (`override: false`) for read-only DB/S3 config. Never reads `navi-agent/code/.env` and never prints or commits secrets.

---

## 3. Staging Startup Instructions
1. Provision a staging-only `GROQ_API_KEY` in an untracked `careers-backend-node-v.1/staging.local.env` file or in the shell environment:
   ```powershell
   $env:GROQ_API_KEY="<staging-only-key>"
   $env:INTERNAL_SERVICE_SECRET="<staging-internal-secret>"
   cd C:\Users\Dell\Naaviverse-8\careers-backend-node-v.1
   npm run start:staging
   ```
2. Verify readiness at `GET http://127.0.0.1:4599/health` (`workerEnabled: false`, `readOnlyMode: true`, `groqConfigured: true`).

---

## 4. Startup Validation & Groq Status (`task-3691`)
- **Health Check (`GET http://127.0.0.1:4599/health`):** `200 OK` — `env: "staging"`, `port: 4599`, `workerEnabled: false`, `readOnlyMode: true`, `mongoState: 1`, `groqConfigured: false`.
- **Safe Unavailable Status (`POST /api/marketplace/recommendations/internal-step` for `Class 8 Science — Force and Pressure`, `macro`):** `200 OK` with `recommendations: []`, `externalStatus: "external_provider_unavailable"`, `generationStatus: "generation_unavailable"`, `fallbackStatus: "generation_unavailable"`.
- **Live Groq Smoke Test:** Not started (awaiting dedicated staging `GROQ_API_KEY`).
