# NaaviVerse Marketplace — Phase 6.5.2.1: Database Target Guard Report

## Guard Implemented (`verifyDatabaseTarget(db, ...)`)

[p652_production_migration_runner.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/migrations/p652_production_migration_runner.js) no longer relies on `--confirm-db` alone:
1. Verifies connected `db.databaseName === "naavi-mock"` (`APPROVED_DB_NAME`).
2. Verifies `db.databaseName === args.confirmDb`.
3. Verifies `manifest.databaseName === db.databaseName` (when present) and `backupManifest.databaseName === db.databaseName`.
4. Queries `db.admin().command({ hello: 1 })` to verify replica-set support (`hello.setName`) and matches `expectedSetName` if supplied (`--expected-set-name`).
5. Never prints MongoDB credentials or full connection strings.
