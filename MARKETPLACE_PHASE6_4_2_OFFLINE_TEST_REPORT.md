# NaaviVerse Marketplace – Phase 6.4.2: Offline Test Report

**Date:** 2026-11-27  
**Test Script:** `scratch/p642_offline_separation_tests.js` (synthetic in-memory fixtures only; **zero production MongoDB writes**)

---

## Test Results (`12 passed, 0 failed`)

1. **Reference migration without analytics merging:** **PASS** — Migrated `payments` & `platformsubscriptions` to `can1` while preserving `cand1` analytics untouched (`views: 12`).
2. **Original analytics retained under candidate IDs:** **PASS** — Preserved `service_id: cand2` with `linkedCanonicalId: can2`.
3. **Canonical item with no analytics record:** **PASS** — Raw canonical lookup returns `null`; read-model returns `views: 15`.
4. **Canonical item with existing analytics:** **PASS** — Raw canonical stays `20`; read-model aggregates `20 + 8 = 28` without mutating raw docs.
5. **Ranking compatibility with separate historical analytics:** **PASS** — Read-model exposes combined `views: 55` without `E11000`.
6. **Partner and admin reporting compatibility:** **PASS** — Read-model exposes `purchase_count: 2` and `historicalSourceCount: 1`.
7. **Duplicate event replay:** **PASS** — Rejected duplicate `eventId: ev_1` (`DUPLICATE_EVENT_REJECTED`); `views` remained `1`.
8. **Partial event replay followed by restart:** **PASS** — Applied `e1` (`views: 2`), stopped, restarted, and applied `e2` (`views: 5`) without re-applying `e1`.
9. **Refund or cancellation correction:** **PASS** — `refund_reversal` decremented `purchase_count` (`3 -> 2`) and incremented `refund_count` (`0 -> 1`).
10. **Rollback after counter decrement:** **PASS** — Signed delta (`4 - 5 = -1`) restored `purchase_count` to `3 + (-1) = 2` (whereas `max(0, live - expected)` would have wrongly kept `3`).
11. **Multiple candidate references to one canonical item:** **PASS** — Migrated `p1`, `p2` to `can11` and aggregated `4 + 6 = 10` views in read-model.
12. **Reversal of reference migration without losing analytics history:** **PASS** — Restored `payments.productId` to `cand12` while keeping `cand12` analytics (`14` views) intact.
