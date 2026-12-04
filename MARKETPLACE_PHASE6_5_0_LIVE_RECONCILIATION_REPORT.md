# NaaviVerse Marketplace — Phase 6.5.0: Live Reconciliation Report

## 1. Read-Only Production MongoDB State (`naavi-mock`)

- **Audited At:** `2026-12-01T11:12:28.773Z` (strictly read-only `MongoClient` queries; zero writes/deletes/index changes).
- **`marketplace_items`:** `2,644` live documents (matches Phase 5.1 baseline `2,644`).
- **173 Confirmed Duplicate Groups / 1,837 Candidate IDs:**
  - Missing canonicals: `0`
  - Missing candidates: `0`
  - Ownership / `partner_email` changes: `0`
- **External References (`164` candidates / `167` references):**
  - `marketplace_analytics`: `495` live documents; all `164` candidate analytics references (`46` non-colliding + `118` colliding) match Phase 6.0 / 6.4.1 / 6.4.3 exactly (`0` missing, `0` occupied targets among the `46`, `0` counter changes among the `118`).
  - `payments`: `2` candidate `productId` references present and unchanged (`0` missing).
  - `platformsubscriptions`: `1` candidate `productId` reference present and unchanged (`0` missing).
  - New references to any of the `1,837` candidate IDs: `0`.

---

## 2. Classification of Duplicate & Offering Groups (No Auto-Merging)

| Category | Count | Action |
|---|---|---|
| **Safe reference migration** | **49 operations** (`46` non-colliding `marketplace_analytics.service_id` + `2` `payments.productId` + `1` `platformsubscriptions.productId`) | Remap to verified canonical ID inside replica-set transaction |
| **Safe historical archival candidate** | `56` `INSUFFICIENT_EVIDENCE` + `60` `POSSIBLE_DUPLICATE_ACTIVITY` (`116` colliding `marketplace_analytics` docs) + `1,837` confirmed duplicate `marketplace_items` (after reference migration/history preservation) | Preserve colliding analytics in `marketplace_analytics_history` (never merge counters); archive `1,837` candidate `marketplace_items` only after references are migrated |
| **Possible duplicate activity — preserve & manually review** | `2` `MANUAL_REVIEW_REQUIRED` colliding analytics docs + `4` `likelyDuplicatesRequiringManualReview` groups (`4` candidates) | Preserve; require explicit manual approval |
| **Insufficient evidence — preserve** | `11` `insufficientEvidence` groups (from Phase 5.1) | Preserve untouched |
| **Legitimate separate offerings — preserve** | `27` `legitimateSeparateOfferings` groups (from Phase 5.1) | Preserve untouched |
