# NaaviVerse Marketplace – Phase 6.4.1: Offline Test Report

**Date:** 2026-11-27  
**Test Script:** `scratch/p641_offline_ledger_tests.js` (synthetic in-memory fixtures only; **zero production MongoDB connections or writes**)

---

## Test Results (`12 passed, 0 failed`)

1. **Failure after canonical save before reference migration:** **PASS** — Resumed from `IN_PROGRESS`, avoided double-counting (`views: 15`), and completed reference migration.
2. **Failure after candidate archival before reference migration:** **PASS** — Preserved archive copy and completed reference migration on retry.
3. **Failure during reference migration:** **PASS** — Resumed idempotently and updated all remaining references to `can3`.
4. **Process restart with `IN_PROGRESS` group:** **PASS** — Resumed without double-counting (`views: 25`).
5. **Missing candidates with no `COMPLETED` ledger entry:** **PASS** — Rejected and marked `FAILED` instead of falsely marking `COMPLETED`.
6. **New analytics events during migration:** **PASS** — Buffered live event (`c1`, `+2` views) while `liveWriteLock = true` and replayed onto `can6` after completion (`10 + 5 + 2 = 17`).
7. **Duplicate event submissions / overlapping counters:** **PASS** — Detected `<60s` timestamp overlap (`10s`) and flagged rather than blindly summing.
8. **Rollback after new events have arrived:** **PASS** — Preserved post-migration `+3` views delta onto restored canonical (`10 + 3 = 13`) while restoring `a_c1` (`5`).
9. **Multiple candidate groups targeting the same canonical:** **PASS** — Merged `c1`, `c2`, `c3` (`3+4+5=12`) without `E11000` collision.
10. **Re-running completed and failed batches:** **PASS** — Completed batch returned `SKIPPED_ALREADY_COMPLETED` with zero counter inflation.
11. **Canonical already containing non-zero counters:** **PASS** — Merged `100+25=125` views, `4+1=5` ratings, and weighted `average_rating = 4.2`.
12. **Verification mismatch and recovery:** **PASS** — Triggered `ROLLBACK_REQUIRED`, did **not** misclassify the corrupt `+999` write as a post-migration live delta, and restored exact `views: 10` and `5`.

*Note: Synthetic tests validate the ledger and rollback state machine offline and do not by themselves certify production readiness without quiescent backup and isolated restore verification.*
