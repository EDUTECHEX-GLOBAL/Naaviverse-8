# NaaviVerse Marketplace – Phase 6.0: Atlas Storage Investigation

**Date:** 2026-11-27  
**Mode:** Strictly Read-Only Diagnostics (zero Atlas configuration, tier, billing, index, or data changes)

---

## 1. Cluster & Database Identity

| Property | Observed Value |
|---|---|
| Connection Host | `cluster0.o9lpe.mongodb.net` |
| Primary / Connected Shard | `cluster0-shard-00-02.o9lpe.mongodb.net:27017` |
| Replica Set | `atlas-11sclk-shard-0` (`3` members) |
| MongoDB Version | `8.0.39-patch-a3d00565977` |
| Storage Engine | `wiredTiger` |
| Server Uptime | `326,596` seconds (~3.78 days) |
| Active Database (`DATABASE_URI`) | `naavi-mock` |

---

## 2. Database & Cluster Storage Breakdown

### `naavi-mock` (`db.stats()`)
- **Collections:** `53`
- **Objects:** `24,088`
- **Data Size (`dataSize`):** `6,347,512` bytes (`6.05 MB`)
- **Allocated Storage (`storageSize`):** `5,447,680` bytes (`5.20 MB`)
- **Index Size (`indexSize`):** `3,833,856` bytes (`3.66 MB`)
- **Total Storage + Index:** `9,281,536` bytes (`8.85 MB`)

### `marketplace_items` (`collStats`)
- **Documents:** `2,644` (`avgObjSize: 512 bytes`)
- **Data Size:** `1,354,849` bytes (`1.292 MB`)
- **Storage Size (WiredTiger compressed):** `372,736` bytes (`0.355 MB`)
- **Index Size (`1` index: `_id_`):** `69,632` bytes (`0.066 MB`)

### Cluster-Wide `listDatabases` (`cluster0.o9lpe.mongodb.net`)

| Database | `sizeOnDisk` (Bytes) | `sizeOnDisk` (MB) | Empty |
|---|---:|---:|---|
| `naavi-mock` | 9,281,536 | 8.85 MB | false |
| `assessaai-admin` | 974,848 | 0.93 MB | false |
| `NaaviVerse` | 241,664 | 0.23 MB | false |
| `TestWebNaavi` | 139,264 | 0.13 MB | false |
| `nvestportal` | 49,152 | 0.05 MB | false |
| `admin` | 0 | 0.00 MB | false |
| `local` | 0 | 0.00 MB | false |
| **Cluster `totalSize`** | **10,686,464** | **10 MB** | — |

---

## 3. Investigation of the `516 MB / 512 MB` Discrepancy & Limitations

1. **Duplicate Records Do Not Cause a 516 MB Quota:**
   - The entire `marketplace_items` collection occupies only **`0.355 MB` (`372,736` bytes)** of compressed storage and **`0.066 MB`** of index space.
   - Deleting all `1,837` safe duplicate candidates (`~0.897 MB` uncompressed) represents **`~0.25 MB`** of WiredTiger-compressed data, and WiredTiger marks deleted space reusable internally rather than shrinking disk files immediately without `compact`.
2. **Visible Databases Total `10 MB`:**
   - All 7 databases returned by `listDatabases` on `cluster0.o9lpe.mongodb.net` sum to **`10,686,464` bytes (`10 MB`)**.
3. **Access Limitations:**
   - `hostInfo` is restricted on Atlas M0 (`(Unauthorized) not authorized on admin to execute command { hostInfo: 1 }`).
   - Atlas Cloud Manager / Billing API metrics (which aggregate M0 shared-cluster snapshots, oplog retention in `local` not counted in `sizeOnDisk`, or historical peak alerts) are outside MongoDB wire-protocol read access.
4. **Conclusion:**
   - The `516 MB / 512 MB` Atlas quota report cannot be attributed to `marketplace_items` (`0.42 MB` total) or any visible database on `cluster0.o9lpe.mongodb.net` (`10 MB` total), and **duplicate cleanup will not resolve a `516 MB` Atlas quota**.
