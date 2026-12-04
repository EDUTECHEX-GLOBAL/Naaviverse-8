# NaaviVerse Marketplace — Phase 6.5.2: Live Revalidation Report

## 1. Strictly Read-Only Production Revalidation (`naavi-mock`)

- **Audited At:** `2026-12-01T11:48:48.771Z`
- **Manifest SHA-256 (`MARKETPLACE_PHASE6_5_0_DRY_RUN_MANIFEST.json`):** `6bab64a718aa4f67f11375954acfe8ec5dbb543a9e01a9a5243be49b289aa95b`
- **Live Collection Counts:**
  - `marketplace_items`: `2,644` (`173` confirmed duplicate groups, `1,837` candidate IDs; `0` missing canonicals, `0` missing candidates, `0` `partner_email` changes)
  - `marketplace_analytics`: `495` (`0` missing refs among `164` candidates, `0` occupied targets among the `46` non-colliding mappings, `0` counter changes among the `118` colliding records)
  - `payments`: `115` (`2` candidate `productId` references intact)
  - `platformsubscriptions`: `33` (`1` candidate `productId` reference intact)
  - `event_buffer`: `0` docs | `applied_events`: `0` docs | `marketplace_analytics_history`: `0` docs
  - New references to any of the `1,837` candidate IDs: `0`
- **Blocked Operations:** `0` (all `167` operations match Phase 6.5.0/6.5.1 baselines). Note: `2` `MANUAL_REVIEW_REQUIRED` records remain flagged `manualApprovalRequired: true` for isolated historical preservation without counter merging.
