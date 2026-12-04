# NaaviVerse Marketplace — Phase 6.5.2.1: Offline Failure Test Report

## 17/17 Scenarios Passed (`p6521ExecutionGuards.test.js` on Isolated MongoDB 8.0 `rs0`)

| # | Scenario Tested | Expected | Actual |
|---|---|---|---|
| 1 | Empty `event_buffer` + `Payment` `pending` | Block (`STOP_CONDITION`) | **PASS** (Blocked) |
| 2 | Empty `event_buffer` + `Payment` `enqueue_failed` | Block (`STOP_CONDITION`) | **PASS** (Blocked) |
| 3 | Empty `event_buffer` + `Feedback` `pending` | Block (`STOP_CONDITION`) | **PASS** (Blocked) |
| 4 | Empty `event_buffer` + `Feedback` `enqueue_failed` | Block (`STOP_CONDITION`) | **PASS** (Blocked) |
| 5 | Eligible `Payment` missing `analyticsEventId` | Block (`STOP_CONDITION`) | **PASS** (Blocked) |
| 6 | Inconsistent status (`event_buffer` APPLIED, missing `applied_events`) | Block (`STOP_CONDITION`) | **PASS** (Blocked) |
| 7 | Backup missing `event_buffer` | Block (`GUARD_FAILED`) | **PASS** (Rejected) |
| 8 | Backup with same count (9) but wrong collection names | Block (`GUARD_FAILED`) | **PASS** (Rejected) |
| 9 | Backup with SHA-256 checksum failure | Block (`GUARD_FAILED`) | **PASS** (Rejected) |
| 10 | Backup with BSON round-trip mismatch (`2`) | Block (`GUARD_FAILED`) | **PASS** (Rejected) |
| 11 | Backup belonging to `other_db` | Block (`GUARD_FAILED`) | **PASS** (Rejected) |
| 12 | Stale (`48h`) and malformed backup manifests | Block (`GUARD_FAILED`) | **PASS** (Rejected) |
| 13 | MongoDB URI resolving to `wrong_db` | Block (`GUARD_FAILED`) | **PASS** (Rejected) |
| 14 | Unexpected deployment replica-set (`atlas-prod-wrong`) | Block (`GUARD_FAILED`) | **PASS** (Rejected) |
| 15 | Incorrect manifest SHA-256 checksum | Block (`GUARD_FAILED`) | **PASS** (Rejected) |
| 16 | Out-of-scope operation appended to manifest | Block (`GUARD_FAILED`) | **PASS** (Rejected) |
| 17 | Fully reconciled isolated `naavi-mock` + valid backup + approved manifest | Pass all guards | **PASS** (Allowed) |
