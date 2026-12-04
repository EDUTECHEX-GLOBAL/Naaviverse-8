# NaaviVerse Marketplace – Phase 6.4.2: Reference Migration Separation

**Date:** 2026-11-27  
**Mode:** Strictly Read-Only Design (zero production MongoDB writes)

---

## 1. Independent Workflows

| Workflow | Scope | Can Run Independently? |
|---|---|---|
| **Workflow A: Marketplace Reference Migration** | `payments.productId` (`2` refs), `platformsubscriptions.productId` (`1` ref), plus `46` non-colliding `marketplace_analytics.service_id` refs | **Yes** — `payments` and `platformsubscriptions` have no unique constraint and no counter-merge dependency. |
| **Workflow B: Analytics Preservation (`118` Collisions)** | `118` colliding `marketplace_analytics.service_id` docs (`60` `POSSIBLE_DUPLICATE_ACTIVITY`, `2` `MANUAL_REVIEW_REQUIRED`, `56` `INSUFFICIENT_EVIDENCE`, `0` `SAFE_TO_SUM`) | **Yes** — Original analytics docs can be preserved untouched under their original `service_id`s without summing counters. |

---

## 2. Conclusion

**Reference migration CAN safely proceed independently of analytics merging**, provided:
1. `payments.productId` (`2`) and `platformsubscriptions.productId` (`1`) are migrated to `canonicalId` without touching `marketplace_analytics` counters.
2. The `118` colliding `marketplace_analytics` documents are preserved under their original `service_id`s (or moved into `marketplace_analytics_history` with `linkedCanonicalId`) rather than merged/summed.
3. Compatibility support (read-model / alias lookup) is added to analytics consumers if historical candidate metrics must remain visible on canonical items.
