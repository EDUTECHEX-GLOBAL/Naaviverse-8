# NaaviVerse Marketplace – Phase 6.4.4: Docker & Replica Set Report

**Date:** 2026-12-01  
**Status:** **PASS** (Real Isolated Docker MongoDB 8.0 Replica Set)

---

## 1. Existing Containers (Left Completely Untouched)

`docker ps -a` before and after testing:
- `401045ad8454` (`dpage/pgadmin4`, `pgadmin-container`, `Exited (255)`) — untouched.
- `1a3756b01ec6` (`pgvector/pgvector:pg17`, `pgvector-container`, `Exited (255)`) — untouched.

---

## 2. MongoDB 8.0 Image & Isolated Replica Set (`rs0`)

- **Image Pulled:** `mongo:8.0` (Image ID: `e5d4f450ea26`, Size: `952MB`, Digest: `sha256:479e85ced54ffb8a40dade1dcde2da2a9ae858515b9415e9cc54bfb8f0575d01`).
- **Disposable Container:** `naavi-p644-mongo-rs0` (`ebe38f4afda6d68b4e798bb138ba41e42289d2199264cb718008a42f82985212`), bound to `127.0.0.1:27019:27017` (`--replSet rs0`), no reused volumes.
- **Replica-Set Verification:**
  - `db.version()`: `8.0.38`
  - `db.adminCommand({ hello: 1 }).setName`: `rs0`
  - `rs.status().members[0].stateStr`: `PRIMARY`
- **Cleanup:** `docker rm -f naavi-p644-mongo-rs0` removed the disposable container cleanly after all tests; production Atlas was never used.
