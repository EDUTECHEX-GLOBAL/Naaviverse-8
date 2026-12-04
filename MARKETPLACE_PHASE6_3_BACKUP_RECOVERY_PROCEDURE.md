# NaaviVerse Marketplace – Phase 6.3: Backup & Recovery Procedure

**Database:** `naavi-mock`  
**Backup Location:** `C:\Users\Dell\NaaviVerse_Backups\naavi-mock_2026-11-27T12-52-25-974Z`  
**Manifest:** [MARKETPLACE_PHASE6_3_BACKUP_MANIFEST.json](file:///C:/Users/Dell/Naaviverse-8/MARKETPLACE_PHASE6_3_BACKUP_MANIFEST.json)

---

## 1. Pre-Restore Checklist

1. Verify SHA-256 checksums of every `collections/<name>.ejson` and `collections/<name>.meta.json` file against `MARKETPLACE_PHASE6_3_BACKUP_MANIFEST.json` before touching any target database.
2. Confirm the target database is either an isolated test database (for rehearsal) or that application writes are paused (for production recovery).
3. Never print or commit `DATABASE_URI` or credentials.

---

## 2. Recovery Procedure (EJSON + Index/Options Replay)

For each collection listed in `BACKUP_MANIFEST.json`:

1. **Create Collection with Options/Validators:**
   - Read `collections/<name>.meta.json`.
   - Create the collection via `db.createCollection(meta.name, meta.options)` (skip if `name` starts with `system.`).
2. **Deserialize & Insert Documents (Lossless BSON):**
   - Stream `collections/<name>.ejson` line by line.
   - Parse each line with `EJSON.parse(line, { relaxed: false })` (from `bson` package) so `ObjectId`, `Date`, `Decimal128`, `Binary`, `Int32`, and `Null` are restored with exact BSON types.
   - Insert in batches (`insertMany(batch, { ordered: true })`).
3. **Recreate Indexes & Unique Constraints:**
   - Read `meta.indexes` from `collections/<name>.meta.json`.
   - Filter out the default `_id_` index and replay each remaining index using `col.createIndex(ix.key, { name: ix.name, unique: ix.unique, sparse: ix.sparse, expireAfterSeconds: ix.expireAfterSeconds, partialFilterExpression: ix.partialFilterExpression })`.
4. **Post-Restore Verification:**
   - Assert `col.countDocuments() === meta.liveCount` for all `53` collections (`24,088` total documents).
   - Assert `col.indexes().length === meta.indexes.length` and verify all `13` unique indexes are active.
   - Spot-check `marketplace_items` (`2,644` docs), `marketplace_analytics` (`437` docs), `payments`, and `platformsubscriptions`.
