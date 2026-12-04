# NaaviVerse Marketplace — Phase 6.6.1: Layer & Pricing Safety Report

## 1. Changed Files
1. `careers-backend-node-v.1/controllers/MarketPlaceController.js`
2. `navi-agent/frontend/src/pages/Marketplace.jsx`

---

## 2. Layer Filtering Consistency
- **Before:** `RagMarketplaceService._passesMetadataFilters` filtered by `meta.layer !== stepCtx.layer`, and `MarketPlaceController.matchesViewTier` checked price/access rules without checking `item.layer`. Because `RagMarketplaceService` truncated to `limit` before `matchesViewTier`, any item whose `layer` passed `_passesMetadataFilters` but failed `matchesViewTier` reduced the final result count without replenishment.
- **After:**
  - `matchesViewTier` also rejects items whose explicit `layer` (`macro`, `micro`, `nano`) disagrees with the requested view, while keeping `unclassified` S3 items governed by `matchesViewTier` price/access rules.
  - Because `topK` replenishment is now active, candidates rejected by `matchesViewTier` are replenished from the `topK` pool.
  - **S3 Classification Preserved:** No changes were made to `S3MarketplaceService.classifyS3Layer` or the existing S3 dataset classification (748 Micro, 61 Nano, 191 Unclassified records untouched).

---

## 3. Pricing & Currency Safety
- **`inferCurrencyFromRaw` (`MarketPlaceController.js`):** Removed `String(context.source || "").toLowerCase() === "s3"` so USD is **not** inferred merely because a resource comes from S3. Explicit currency codes (`USD`, `INR`, `EUR`, `GBP`, `CAD`, `AUD`, `SGD`, `HKD`, `NZD`) and unambiguous symbols (`₹`, `€`, `£`, `US$`, `C$`, etc.) are preserved; bare `$` requires explicit US country/region context.
- **`resolvePriceAndCurrency` (`MarketPlaceController.js`):** When `numericCost > 0` and `currency === null`, returns `currency: null`, `currencyUnknown: true`, and `costDisplay: "${numericCost} (currency unspecified)"` instead of a bare number like `"499"`.
- **`formatDisplayPrice` (`Marketplace.jsx`):** Removed the `${item.currency || "INR"} ${item.price}` fallback that fabricated `INR` when `currency` was missing, and formats any bare numeric cost as `"<amount> (currency unspecified)"`.

---

## 4. Environment Threshold Settings Inspection
Checked `careers-backend-node-v.1/.env` (unmodified):
- `NAAVI_MICRO_MAX_PRICE_USD`: **Missing (unset)**
- `NAAVI_MICRO_MAX_PRICE_INR`: **Missing (unset)**
- `NAAVI_NANO_MIN_PRICE_USD`: **Missing (unset)**
- `NAAVI_NANO_MIN_PRICE_INR`: **Missing (unset)**

**Impact:** When these 4 env vars are unset, `getPriceThresholdConfig()` returns `null` for each threshold and reports them in `thresholdConfigStatus.warnings`. Consequently, expensive paid programs (e.g., `$5,800` S3 institutions) are not price-capped out of `micro` in live queries unless thresholds are configured in `.env`. As required, no threshold values were invented and production `.env` was not modified.
