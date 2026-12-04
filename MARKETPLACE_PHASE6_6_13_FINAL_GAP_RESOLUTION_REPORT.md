# NaaviVerse Marketplace — Phase 6.6.13: Remaining Dataset Gap Resolution & Final Revalidation

**Final Verdict:** **CONDITIONAL PASS**
*(Resolved **7 of 11** remaining dataset gaps, bringing the 20-combination matrix to **16 / 20 PASS** with **0** cross-leakage and verified Path Engine UI rendering; **4 / 20** combinations remain `< 2` dataset items and AI generation was **mocked** pending a staging `GROQ_API_KEY`.)*

---

## 1. Root Causes, Retrieval Fixes & Newly Verified Resources
1. **Retrieval Root Causes Fixed (Narrow & Reversible):**
   - **Jobs & Careers `portfolio` Domain Hijack ([RagMarketplaceService.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/services/RagMarketplaceService.js#L157)):** `DOMAIN_CONCEPTS.arts.terms` contained bare `"portfolio"`, which misclassified `"Resume Preparation for Software Developer"` (description containing `"technical portfolio review"`) as `arts` and caused `_passesDomainGate` to reject `Naavi Tech Portfolio Review & Mentorship` and `Industry Software Engineer Mock Interview Coach`. Replaced bare `"portfolio"` with `"art portfolio"`, `"design portfolio"`, and `"architecture portfolio"`.
   - **Top-K Truncation Starving `Talkspace` ([MarketPlaceController.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/controllers/MarketPlaceController.js#L1498)):** `topK` (`36`) truncated `retrievedList` before controller-level deduplication when duplicated MongoDB rows filled top slots, pushing `Talkspace: 1-on-1 Licensed Online Therapy` out of `Exam Stress Management (Nano)`. Increased `topK` headroom to `Math.min(120, Math.max(limit * 15, 80))` without changing ranking weights, credit costs, or timeouts.
2. **Newly Verified Staging Resources ([p6613_staging_additional_resources.json](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/data/p6613_staging_additional_resources.json), all `HTTP 200` with content & pricing verified):**
   - **Jobs Macro (Free):** `Tech Interview Handbook: Software Engineer Resume Guide` (`techinterviewhandbook.org/resume`), `Harvard Mignone Center for Career Success` (`careerservices.fas.harvard.edu/`).
   - **Jobs Micro:** `Resume Worded` (`resumeworded.com/`, `Price on provider website`), `Kickresume` (`kickresume.com/`, `Price on provider website`).
   - **Exam Stress Micro:** `Calm` (`calm.com/`, `INR 2399` evidenced).
   - **NEET Biology Macro/Nano:** `BYJU'S NEET Biology` (`byjus.com/neet/neet-biology/`, `Free`), `Vedantu NEET` (`vedantu.com/neet`, `Price on provider website`).
   - **ICSE Class 10 Chemistry Macro:** `BYJU'S ICSE Class 10 Chemistry` (`byjus.com/icse-class-10-chemistry/`, `Free`), `ICSEHelp` (`icsehelp.com/`, `Free`).
   - **Rejected Candidates:** `geeksforgeeks.org/biology/human-physiology/` (`404`), `superprof.co.in/` (`403`).

---

## 2. Final 20-Combination Acceptance Matrix (Dataset [Offline] vs AI [Mocked])

| Category | View | Path Step | Dataset (Offline) | AI (Mocked) | Leakage | Status |
|---|---|---|---:|---:|---:|---|
| `academic` | `macro` | NEET UG Biology — Human Physiology | 1 | 2 | 0 | **GAP (`-1`)** |
| `academic` | `micro` | NEET UG Biology — Human Physiology | 2 | 2 | 0 | **PASS** |
| `academic` | `nano` | NEET UG Biology — Human Physiology | 2 | 2 | 0 | **PASS** |
| `academic` | `nano` | JEE Main Physics — Rotational Motion | 2 | 2 | 0 | **PASS** |
| `academic` | `macro` | SAT Mathematics Preparation | 4 | 2 | 0 | **PASS** |
| `academic` | `macro` | TOEFL iBT Preparation | 3 | 2 | 0 | **PASS** |
| `academic` | `nano` | TOEFL iBT Preparation | 2 | 2 | 0 | **PASS** |
| `academic` | `nano` | IELTS Academic Writing & Speaking | 2 | 2 | 0 | **PASS** |
| `jobs` | `macro` | Resume Preparation for Software Developer | 4 | 2 | 0 | **PASS** |
| `jobs` | `micro` | Resume Preparation for Software Developer | 4 | 2 | 0 | **PASS** |
| `jobs` | `nano` | Resume Preparation for Software Developer | 4 | 2 | 0 | **PASS** |
| `school_k12` | `macro` | Class 8 Science — Force and Pressure | 2 | 2 | 0 | **PASS** |
| `school_k12` | `micro` | Class 8 Science — Force and Pressure | 2 | 2 | 0 | **PASS** |
| `school_k12` | `nano` | Class 8 Science — Force and Pressure | 0 | 2 | 0 | **GAP (`-2`)** |
| `school_k12` | `macro` | ICSE Class 10 Chemistry — Acids, Bases & Salts | 2 | 2 | 0 | **PASS** |
| `school_k12` | `micro` | ICSE Class 10 Chemistry — Acids, Bases & Salts | 1 | 2 | 0 | **GAP (`-1`)** |
| `school_k12` | `nano` | ICSE Class 10 Chemistry — Acids, Bases & Salts | 0 | 2 | 0 | **GAP (`-2`)** |
| `non_academic` | `macro` | Exam Stress Management | 2 | 2 | 0 | **PASS** |
| `non_academic` | `micro` | Exam Stress Management | 2 | 2 | 0 | **PASS** |
| `non_academic` | `nano` | Exam Stress Management | 2 | 2 | 0 | **PASS** |

---

## 3. Regression, UI Verification, Remaining Gaps & Safety
- **Regression Suites (all exit `0`):** [p664_topic_coverage.test.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p664_topic_coverage.test.js) (`5/5 PASSED`), [p666_generation_reliability.test.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p666_generation_reliability.test.js) (`5/5 PASSED`), [p663_fallback_validation.test.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p663_fallback_validation.test.js) (`10/10 PASSED`).
- **Path Engine UI (`p6612_ui_acceptance.js`, exit `0`, Vite `5185` → FastAPI `8015` → Offline Node `4603`):** Verified `Dataset (MongoDB)` and **mocked** `Naavi AI Generated` cards, credit labels (`Free`, `2 Naavi Credits`, `4 Naavi Credits`), prices (`Free`, `INR 2399`, `Price unavailable`), empty-state (`No Distributors for this filter`), and responsive layout (`desktopOverflow: false`, `mobileOverflow: false`).
- **Live vs Mocked AI:** **Mocked** (`_getGroqClient` stubbed); live Groq validation was not executed (no staging `GROQ_API_KEY` provisioned).
- **Remaining 4 Gaps:** `NEET Biology (macro)` (`1/2`), `Class 8 Science (nano)` (`0/2`), `ICSE Class 10 Chemistry (micro)` (`1/2`), and `ICSE Class 10 Chemistry (nano)` (`0/2`) — credible third-party Indian K-12/coaching pages returned `403`/`404`/`410` or bot gates and gaps were preserved honestly.
- **Production Safety Confirmed:** **0** writes to production MongoDB or S3; Phase 6.6.11's **14** records were **not** imported; no base `.env` files were loaded.
