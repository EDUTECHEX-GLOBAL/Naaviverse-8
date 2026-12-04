# NaaviVerse Marketplace — Phase 6.5.1: Failure Recovery & Idempotency Report

## Failure Injection Scenarios Verified on Isolated MongoDB 8.0 `rs0`

| Scenario | Injection Point | Observed Outcome |
|---|---|---|
| 1. Failure before tx begins | `beforeBeginHook` throws `FAIL_BEFORE_TX` | `0` partial changes; `marketplace_analytics` SHA-256 unchanged |
| 2. Failure during ref update | `AFTER_REF_UPDATE` throws `FAIL_REF_UPDATE` | `rs0` transaction aborted; `0` partial changes |
| 3. Failure during historical preservation | `AFTER_HISTORY_INSERT` throws `FAIL_HIST_INSERT` | `rs0` transaction aborted; `marketplace_analytics_history` count `0` |
| 4. Failure immediately before commit | `BEFORE_COMMIT` throws `FAIL_BEFORE_COMMIT` | `rs0` transaction aborted; `0` partial changes |
| 5. Failure after commit (caller timeout) + batch resume | `afterCommitHook` throws `CALLER_TIMEOUT_AFTER_COMMIT`, then resumed `[sampleRefOp, sampleHistOp]` | `p651_migration_ledger` skipped completed op (`skipped: 1`), applied remaining op (`applied: 1`), `0` duplication |
| 6. Missing / changed source document | Re-run `sampleRefOp` with new `operationId` after `service_id` already moved | Threw `SOURCE_DOCUMENT_MISMATCH` instead of silently skipping |
| 7. Failure during rollback + retry | `DURING_ROLLBACK` throws `FAIL_ROLLBACK`, then retried | Retry completed cleanly; exact pre-migration SHA-256 restored |
| 8. Deliberately interrupted batch (`10` committed, `11th` aborted) + rollback | `INTERRUPTED_AT_11` at `BEFORE_COMMIT` on op 11 | Rollback of ops `0..9` restored exact pre-migration SHA-256 (`0` drift) |
