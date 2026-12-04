# NaaviVerse Marketplace – Phase 6.4: Offline Test Report

**Date:** 2026-11-27  
**Test Script:** `scratch/p64_offline_merge_tests.js` (in-memory synthetic `InMemoryAnalyticsStore` with `service_id_1` unique index simulation; **zero production MongoDB connections or writes**)

---

## Test Results (`6 passed, 0 failed`)

1. **Test 1 – One candidate mapped to one existing non-zero canonical:** **PASS** — Sums `views` (`10+5=15`), `clicks` (`4+2=6`), `purchase_count` (`1+1=2`), `rating_count` (`2+2=4`), computes weighted `average_rating` (`4.5`), and selects latest `last_updated` (`2026-09-01T00:00:00.000Z`).
2. **Test 2 – Multiple candidates mapped to one canonical without existing canonical doc:** **PASS** — Aggregates sibling counters (`3+7=10`), backfills `partner_email`, and assigns `service_id = can_2`.
3. **Test 3 – Zero-valued counters, missing optional fields, and null values:** **PASS** — Coerces `null`/`undefined` safely to `0` without `NaN` propagation and backfills `partner_rating: 4.2`.
4. **Test 4 – Overlapping timestamps & differing descriptive metadata:** **PASS** — Preserves canonical `partner_id` (`canon_p`) and `partner_email` (`canon@naavi.test`) while summing counters.
5. **Test 5 – Unique-index collision prevention & idempotent re-run:** **PASS** — Confirms direct duplicate `service_id` insert throws `E11000` (`code: 11000`), confirms `upsertMerged` removes candidate rows before inserting/updating canonical, and confirms re-running `batch_1` is a no-op (`views` stays `18`, zero double-counting).
6. **Test 6 – Partial failure handling, snapshot verification, and full rollback:** **PASS** — Simulates Batch 1 succeeding (`views: 15`) and Batch 2 failing mid-flight, then restores from pre-migration snapshot and verifies exact `SHA-256` parity (`docs.size === 4`, `views: 10` & `5`).
