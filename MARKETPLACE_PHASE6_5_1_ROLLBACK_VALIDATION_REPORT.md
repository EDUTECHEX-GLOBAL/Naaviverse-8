# NaaviVerse Marketplace — Phase 6.5.1: Rollback Validation Report

## Full 167-Operation Rollback Verification

Executed complete rollback in reverse order inside `rs0` transactions after the full 167-operation migration rehearsal, and compared canonical EJSON SHA-256 checksums (sorted by `_id`) against the pre-migration snapshot:

| Collection | Pre-Migration Count & SHA-256 | Post-Rollback Count & SHA-256 | Drift |
|---|---|---|---|
| `marketplace_analytics` | `495` / `f58c8d915c605c8e7dd19118ddf716e1b49db0be6519186e96ae443b470b9c1b` | `495` / `f58c8d915c605c8e7dd19118ddf716e1b49db0be6519186e96ae443b470b9c1b` | **0** |
| `payments` | `115` / `f2409ebfddc18c8cfa81df61a720effa71a2ee34e4600beff12b556ad3ff3914` | `115` / `f2409ebfddc18c8cfa81df61a720effa71a2ee34e4600beff12b556ad3ff3914` | **0** |
| `platformsubscriptions` | `33` / `fd52672a7653d312b55f6e2dc9b988b6e363483dd82bd85a2d1cab60cf80cc38` | `33` / `fd52672a7653d312b55f6e2dc9b988b6e363483dd82bd85a2d1cab60cf80cc38` | **0** |
| `marketplace_items` | `2,644` / `0ec5398cf12409e847e191c50f009d2f6363ac72a236dea408633e446aa6a7b0` | `2,644` / `0ec5398cf12409e847e191c50f009d2f6363ac72a236dea408633e446aa6a7b0` | **0** |
| `marketplace_analytics_history` | `0` / `4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945` | `0` / `4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945` | **0** |

- `0` unique-index collisions during restoration.
- Both full-migration rollback and interrupted-batch rollback verified **zero drift**.
