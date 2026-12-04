# NaaviVerse Marketplace – Phase 6.4.2: Analytics Preservation Options

**Date:** 2026-11-27  
**Mode:** Design Evaluation Only (not implemented)

---

## Comparison Matrix

| Criterion | Option 1: Archive-Only (original `service_id`) | Option 2: Separate Historical Collection linked to `canonicalId` | Option 3: Preserve Original IDs + Canonical Read-Model / Alias Aggregation |
|---|---|---|---|
| **Historical Data Preservation** | `100%` preserved | `100%` preserved | `100%` preserved |
| **Ranking Compatibility** | Drops candidate history from live ranking | Requires ranking query update | Compatible via `aliasMap` read-model |
| **Admin Dashboard Compatibility** | Drops archived rows from live overview | Requires dashboard query update | Compatible via read-model |
| **Partner Reporting Compatibility** | Drops archived rows from `getPartnerInsights` | Requires `getPartnerInsights` update | Compatible via read-model |
| **Unique Index (`service_id_1`)** | Zero conflicts (archived out of live collection) | Zero conflicts (stored in history collection) | Zero conflicts (history stored separately or by `_id`) |
| **Query Performance** | Fast (live collection shrinks) | Fast with index on `linkedCanonicalId` | Fast with in-memory `aliasMap` or `linkedCanonicalId` index |
| **Reversibility** | `100%` reversible | `100%` reversible | `100%` reversible |
| **Migration Complexity** | Low | Medium | Medium (requires consumer read-model) |
| **Risk of Double-Counting** | **Zero** (no counter summing) | **Zero** (no counter summing) | **Zero** (read-time only; raw docs untouched) |

## Safest Option

**Option 3 (Preserve original historical analytics documents untouched in `marketplace_analytics_history` with `linkedCanonicalId` + expose a Canonical Read-Model)** — or **Option 1** if historical candidate metrics do not need to appear in live ranking/dashboards. Option 3 avoids blind counter summing (`0` double-counting risk), avoids `service_id_1` unique index collisions, and is `100%` reversible.
