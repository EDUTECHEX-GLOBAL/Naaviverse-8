# NaaviVerse Marketplace – Phase 6.4.5: Case-Safe Export Implementation

**Date:** 2026-12-01  
**Tooling Files:** `scratch/p645_case_safe_backup.js`, `scratch/p645_filename_mapping.test.js`, `scratch/p645_restore_and_revalidate.js` (zero production application code, schema, or S3 changes)

---

## 1. Case-Safe Filename Scheme

```js
function toCaseSafeCollectionKey(collectionName) {
  const slug = String(collectionName).replace(/[^a-zA-Z0-9._-]/g, '_');
  const hash = crypto.createHash('sha256').update(String(collectionName), 'utf8').digest('hex').slice(0, 12);
  return `${slug}__${hash}`;
}
```

- `users` -> `users__7dfb4cf67742` (`collections/users__7dfb4cf67742.ejson`, `.meta.json`)
- `Users` -> `Users__6b0cc904d081` (`collections/Users__6b0cc904d081.ejson`, `.meta.json`)
- Manifest preserves exact `collection` name (`"users"`, `"Users"`) and restore reads `ejsonFile` / `metaFile` directly from `BACKUP_MANIFEST.json`.

## 2. Automated Filename Mapping Unit Tests (`4 passed, 0 failed`)

1. `users` vs `Users` produce distinct lowercase-normalized NTFS keys: **PASS**
2. Multi-case variants (`orders`, `Orders`, `ORDERS`, `OrDeRs`) never collide: **PASS**
3. Special-character collisions (`a/b`, `a_b`, `a:b`) never collide: **PASS**
4. All `53` live `naavi-mock` collection names map to `53` distinct NTFS-safe keys: **PASS**
