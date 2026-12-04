# NaaviVerse Marketplace — Phase 6.6: Category Isolation & View Separation Audit

**Status:** Read-Only Audit Complete  
**Inspected Components:**
- `careers-backend-node-v.1/controllers/MarketPlaceController.js` (`passesContentCategoryIsolation`, `matchesViewTier`, `getPriceThresholdConfig`, `resolvePriceAndCurrency`)
- `careers-backend-node-v.1/services/RagMarketplaceService.js` (`_passesMetadataFilters`)
- `careers-backend-node-v.1/.env` (price threshold environment variables)

---

## 1. Content Category Isolation Audit (`passesContentCategoryIsolation`)

Examined `MarketPlaceController.js` L1182–L1255 against live 14-step outputs:

| Content Category | Code Rule (`MarketPlaceController.js`) | Live 14-Step Behavior & Leakage Observed |
|---|---|---|
| `academic` | **Unconditional `return true;`** (zero isolation checks) | No filtering at all; relies solely on RAG score. |
| `jobs` | Blocks strict academic/school items unless job-relevant | **Leaked:** Step 7 (`Resume Preparation for Software Developer`) returned `Niche - University Rankings` (#1 in `macro`), `Application Writing Club`, `Ascend Madison Prep Systems` ($5,700 SAT/college prep), `University Application Document Check` ($779), and `Kailash Satyarthi` ($250). |
| `non_academic` | Blocks narrow regex (`logistics\|inventory\|supply chain\|...`) or `isStrictAcademic` | **Leaked:** Step 9 (`Exam Stress Management`) returned `edX - Data Science Essentials`, `University of Toronto Admissions`, `NIFT Design & Innovation Seminar`, `Princeton Review AP Tutor`. Step 10 (`Academic Burnout Counselling`) returned `Economics Subject Expert`, `Forage Virtual Internship Experience`, `University Application Document Check`. Step 11 (`Student Confidence and Motivation`) returned `Khan Academy - Economics` and `EconEdLink`. |
| `school_k12` | Enforces `school_k12` checks | **Leaked:** Step 12 (`Class 8 Science — Force and Pressure`) returned 3 **Data Science** guides in `macro` and `The Economist's Guide to Economics` ($20) in `nano`. Step 13 (`Class 9 Mathematics — Linear Equations`) returned `Linear Algebra Done Right` (university textbook) and `Calculus Workbook` in `micro`. |

---

## 2. Macro / Micro / Nano View Separation Audit

### 2.1 `matchesViewTier` (`MarketPlaceController.js` L1134–L1172)
- **Macro (`macro`):** Requires `isExplicitFree || source_type === "generated"`; rejects `numericCost > 0`.
  - **Live result:** All returned `macro` items across all 14 steps had `price: 0` (`Free`).
- **Micro (`micro`):** Rejects free items (`numericCost === 0`); enforces `numericCost <= microMax` **only if** `NAAVI_MICRO_MAX_PRICE_USD` / `NAAVI_MICRO_MAX_PRICE_INR` is configured.
- **Nano (`nano`):** Rejects free items (`numericCost === 0`); requires `numericCost >= nanoMin || isOneOnOne` **only if** `NAAVI_NANO_MIN_PRICE_USD` / `NAAVI_NANO_MIN_PRICE_INR` is configured.

### 2.2 Unset Price Threshold Environment Variables (Observed)
Checked `careers-backend-node-v.1/.env` (read-only):
- `NAAVI_MICRO_MAX_PRICE_INR`: **(unset)**
- `NAAVI_MICRO_MAX_PRICE_USD`: **(unset)**
- `NAAVI_NANO_MIN_PRICE_INR`: **(unset)**
- `NAAVI_NANO_MIN_PRICE_USD`: **(unset)**

Because `getPriceThresholdConfig()` returns `null` for all 4 thresholds when unset:
- **High-cost programs leaked into `micro`:** `$5,800` (`OmniPrep Ann Arbor SAT/ACT Academy`), `$6,400` (`Ascend SAT/ACT Academy`), `$5,200` (`OmniPrep San Diego`), `$5,700` (`Ascend Madison`), `$4,300` (`Strive Atlanta`), `$4,500` (`Python & Data Analysis Certification Course`).
- **Low-cost books leaked into `nano`:** `$20` (`The Economist's Guide to Economics` appeared in `nano` for Step 12).

### 2.3 Currency Serialization Gap
- In `p66_step_results.json`, most MongoDB items returned `currency: null` (e.g., `price: 499 null`, `price: 30 null`, `price: 200 null`), while only a subset had explicit `INR` or `USD` (e.g., `100000 INR`, `900 INR`, `200 USD`).
- `MarketPlaceController.resolvePriceAndCurrency` (L1079–L1084) sets `costDisplay = String(rawValue).trim()` when `currency` is `null`, producing bare numbers like `"499"` with no currency code.
