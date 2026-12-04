# NaaviVerse Marketplace — Phase 6.6: Frontend Verification (`Marketplace.jsx`)

**Status:** Verified in Headless Chrome (`task-3382`, exit `0`)  
**Stack Tested:** `navi-agent/frontend` (Vite dev server on `127.0.0.1:5181`) + headless Chrome CDP + `node_e2e_server.js` (port `4599`, live read-only Atlas + S3).

---

## 1. Test Cases Executed in Real Browser

1. **Academic Step 1 (`Class 10 CBSE Mathematics — Quadratic Equations`)** across `macro`, `micro`, `nano` views and all 4 partner category tabs (`Mentors`, `Vendors`, `Institutions`, `Distributors`).
2. **School K-12 Step 12 (`Class 8 Science — Force and Pressure`)** across `macro` and `micro` views and all 4 partner category tabs.

---

## 2. Observed Browser Findings

### 2.1 Card Rendering, Source Badges & Empty States (`task-3382`)
- **Academic Step 1 (`macro`):**
  - `Mentors` tab: `2 MENTORS · FREE OPTIONS` — rendered `Global Quantitative Skills Coach – Free Foundations` (`Dataset (MongoDB)`, `Free`, no external URL) and `AI Foundations Mentor – IIT Hyderabad Alumni Network` (`Dataset (MongoDB)`, `Free`, no external URL).
  - `Vendors` tab: `1 VENDORS · FREE OPTIONS` — rendered `MIT OpenCourseWare: Mathematics` (`Dataset (MongoDB)`, `Free`, no external URL).
  - `Institutions` & `Distributors` tabs: rendered clean empty state `"No Institutions for this filter"` / `"No Distributors for this filter"`.
- **Academic Step 1 (`micro`):**
  - `Vendors` tab: `1 VENDORS · STRUCTURED OPTIONS` — rendered `Mathematics and Physics Readiness Assessment` (`Dataset (MongoDB)`, `price: "499"`, no external URL).
  - `Mentors`, `Institutions`, `Distributors` tabs: rendered clean empty states.
- **Academic Step 1 (`nano`):**
  - `Mentors` tab: `1 MENTORS · EXPERT OPTIONS` — rendered `AP/IB Math & Statistics Advisor (India)` (`Dataset (MongoDB)`, `price: "$200 for 8‑week intensive package"`, no external URL).
- **School K-12 Step 12 (`macro` & `micro`):**
  - All 4 tabs rendered `0` cards and empty states (`"No Mentors for this filter"`, etc.).
  - **Root cause verified live:** `Marketplace.jsx` omitted `stepDescription` and `subject` in its `GET` request, so `RagMarketplace` received `stepDescription: ""` and logged `[RagMarketplace] External verification exceeded 2000ms budget; returning 0 dataset matches.`

### 2.2 Frontend & Integration Defects Observed in Chrome
1. **Bare Price Without Currency (`"499"`):**
   - `MarketPlaceController` returned `currency: null` and `costDisplay: "499"`. Because `Marketplace.jsx` L212 checks `item.costDisplay` first, the card displayed `Investment: 499` with no `INR` or `USD` symbol.
2. **Inconsistent Price Display (`item.discount` precedence):**
   - `AP/IB Math & Statistics Advisor (India)` displayed `"$200 for 8‑week intensive package"` because `costDisplay` was absent/overridden or `item.discount` was populated, whereas structured items without `currency` displayed bare numbers.
3. **`pathId` Resolution Ignores `db_id` (`App.jsx` L771):**
   - `App.jsx` passes `pathId={pathData?._id || pathData?.id || "default"}`, so paths stored with `db_id` send `/api/marketplace/recommendations/default/step_1` (`apiUrlsSample` in `task-3382`), preventing Python `main.py` from looking up the saved path document in MongoDB.
4. **Missing External Provider URLs:**
   - All 5 rendered dataset cards across Step 1 (`macro`, `micro`, `nano`) had `hasUrl: false`, displaying `"No external provider link available"` instead of an outbound CTA.
5. **No Duplicate Cards Observed Within Views:**
   - Deduplication in `Marketplace.jsx` prevented duplicate cards inside Step 1's rendered views, and switching `macro` -> `micro` -> `nano` triggered distinct API requests (`apiCallsCount: 5`).
