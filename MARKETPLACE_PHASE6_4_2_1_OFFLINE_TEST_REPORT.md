# NaaviVerse Marketplace – Phase 6.4.2.1: Offline Test Report

**Date:** 2026-12-01  
**Test Script:** `scratch/p6421_offline_tests.js` (synthetic in-memory fixtures only; **zero production MongoDB writes**)

---

## Test Results (`15 passed, 0 failed`)

1. **Two legitimate same-actor events in same time bucket:** **PASS** — Unique UUIDv4 `eventId`s preserved both (`views: 2`).
2. **Duplicate `eventId` submitted concurrently:** **PASS** — Rejected second submission (`DUPLICATE_EVENT_ID`).
3. **Two workers claiming the same event:** **PASS** — Atomic `claimEvent` granted `worker_A` and returned `null` to `worker_B` (`views: 1`).
4. **Crash after analytics mutation before completion:** **PASS** — `appliedEventIds` prevented double-apply on retry (`views: 1`).
5. **Crash before analytics mutation:** **PASS** — Retry applied cleanly (`views: 1`).
6. **Retry after partial replay:** **PASS** — `e1` skipped (`APPLIED`), `e2` applied (`views: 2`).
7. **Refund and cancellation real semantics:** **PASS** — Incremented `refund_count` (`1`) and `cancellation_count` (`1`) while leaving `purchase_count` (`3`) unchanged.
8. **Partial refund vs full refund:** **PASS** — Confirmed `partial_refund` has no `normalizeAction` alias (`refund_count` unchanged at `0`).
9. **Rollback after legitimate post-migration decrement:** **PASS** — Replayed `value: -1` from snapshot (`4 -> 3`).
10. **Rollback after duplicate replay attempt:** **PASS** — Replayed `dup_k` once (`10 + 2 = 12`).
11. **Historical uncertain analytics excluded from live ranking:** **PASS** — `POSSIBLE_DUPLICATE_ACTIVITY` (`100`) and `INSUFFICIENT_EVIDENCE` (`50`) excluded (`rankingInput.views === 5`).
12. **Historical data displayed separately:** **PASS** — `historicalReferenceInfo` preserved `views: 40` (`INSUFFICIENT_EVIDENCE`) without altering `canonicalAnalytics.views` (`8`).
13. **Canonical item with no analytics record:** **PASS** — `canonicalAnalytics === null`, `rankingInput.average_rating === 4.0`, `historicalReferenceInfo` preserved.
14. **Multiple candidate records linked to one canonical item:** **PASS** — Exposed both in `historicalReferenceInfo`.
15. **Restart recovery with incomplete ledger state:** **PASS** — Resumed `IN_PROGRESS` (`CANONICAL_SAVED`) cleanly to `COMPLETED`.
