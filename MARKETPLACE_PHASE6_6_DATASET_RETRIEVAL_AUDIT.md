# NaaviVerse Marketplace — Phase 6.6: Dataset Retrieval Audit

**Status:** Read-Only Audit Complete  
**Data Sources Inspected (Read-Only):**
- MongoDB Atlas `marketplace_items`: **2,644** documents (**2,644** active)
- AWS S3 `navvi-edutechex/US_Class9_12_College_Prep_Institutions_1000_v2.xlsx`: **1,000** records (verified via `node_e2e_server.js` startup & retrieval)

---

## 1. Catalog Coverage & Structural Findings

### 1.1 MongoDB `marketplace_items` Distribution (Observed)
- **Total / Active:** `2,644` / `2,644`
- **Top `role` + `category` pairs:**
  - `University / institution`: `450`
  - `Mentor / mentor`: `409`
  - `Course / vendor`: `312`
  - `Platform / vendor`: `202`
  - `Book / distributor`: `183`
  - `Institute / institution`: `162`
  - `Coaching / mentor`: `130`
  - `Newsletter / distributor`: `105`, `Publication / distributor`: `91`, `Tutor / mentor`: `88`, `Subscription / distributor`: `81`, `Provider / vendor`: `80`, `Library / distributor`: `77`, `Guide / distributor`: `45`, `Bootcamp / vendor`: `35`
  - **Role/Category Mismatches:** `role: "distributor", category: "vendor"` (`29`), `role: "institution", category: "vendor"` (`12`), `role: "mentor", category: "vendor"` (`9`).
- **Access & Currency Fields:**
  - `access`: `"paid"` (`1,601`), `"free"` (`960`), `"Covered under Subscription"` (`40`), `"Free"` (`23`), `"Paid"` (`19`), `"Subscription"` (`1`).
  - **Missing `currency` field:** Most `marketplace_items` documents do **not** have a `currency` field stored in MongoDB, causing `resolvePriceAndCurrency` to return `currency: null` and `costDisplay: "<number>"` (without `USD` or `INR`) when raw cost lacks a currency prefix.

### 1.2 Keyword Coverage Gaps for Student Path Steps (Observed)
Targeted read-only regex count across `name`, `goal`, `features`, and `outcomes` in the `2,644` `marketplace_items` documents:
- `"stress"`: **0**
- `"burnout"`: **0**
- `"counselling"`: **0** (and `"counseling"`: **6**, mostly admissions counseling)
- `"quadratic"`: **0**
- `"force"`: **0**
- `"pressure"`: **0**
- `"linear equations"`: **0**
- `"trees"`: **0**
- `"resume"`: **1**
- `"algorithms"`: **3**
- `"motivation"`: **3**
- `"confidence"`: **12**
- `"mental"`: **15**
- `"cbse"`: **26**

---

## 2. 14-Step Live Read-Only Retrieval Results (`p66_step_results.json`)

All 42 calls (`14 steps × 3 views`) were executed in read-only mode against `node_e2e_server.js` (live Atlas + S3):

| # | Category | Step Title | Macro | Micro | Nano | Key Relevance & Quality Observation |
|---|---|---|---|---|---|---|
| 1 | `academic` | Class 10 CBSE Mathematics — Quadratic Equations | 3 | 2 | 1 | Generic math/AI items (`AI Foundations Mentor`, `Calculus Workbook`, `AP/IB Math Advisor`); no Class 10 Quadratic Equations match |
| 2 | `academic` | Class 11 Physics — Laws of Motion | 1 | 2 | 0 | `Crash Course AP Physics`, `AP Physics Self-Study Kit` ($49), `Math & Physics Readiness Assessment` ($499); `nano` empty |
| 3 | `academic` | SAT Mathematics Preparation | 2 | 5 | 5 | **Strong:** `Khan Academy Standardized Test Prep`, `Official Digital SAT Study Guide`, `Barron's SAT/ACT`, SAT academies ($5,200–$6,400 in `micro`!), `Texas Review` (100,000 INR) |
| 4 | `academic` | Data Structures and Algorithms — Trees | 5 | 2 | 1 | Broad CS matches (`MIT OCW Intro CS`, `Harvard CS50`, `O'Reilly`, `Udemy`); no tree-specific match |
| 5 | `academic` | US Bachelor of Computer Science Admission | 3 | 3 | 4 | **Strong:** `Common App` (returned twice!), `Yocket`, `Rostrum`, `Naavi Counselor`, `Yale Alumni Mentorship` |
| 6 | `jobs` | Data Analyst Career Preparation | 4 | 6 | 1 | Relevant Python/Data Science items (`Python & Data Analysis Certification` $4,500 in `micro`, `Python for Data Analysis` $30/$49) |
| 7 | `jobs` | Resume Preparation for Software Developer | 5 | 6 | 6 | **Severe mismatch:** `Niche - University Rankings` (#1 in `macro`), `Application Writing Club`, `Ascend Madison Prep Systems` ($5,700), `Kailash Satyarthi` ($250), `University Application Document Check` ($779) |
| 8 | `jobs` | Data Structures and Algorithms Interview Preparation | 5 | 3 | 3 | Good CS/interview items (`MIT OCW Python & Algorithms`, `Industry Software Engineer Mock Interview Coach` $175) |
| 9 | `non_academic` | Exam Stress Management | 2 | 3 | 4 | **Severe mismatch:** `edX - Data Science Essentials` (#1 `macro`), `University of Toronto Admissions` ($249 `micro`), `NIFT Design & Innovation Seminar` ($150 `micro`), `Princeton Review AP Tutor` (`nano`) |
| 10 | `non_academic` | Academic Burnout Counselling | 2 | 0 | 2 | **Severe mismatch:** `Economics Subject Expert`, `Forage Virtual Internship`, `Zeera` (1100 INR), `University Application Document Check` ($779); `micro` empty |
| 11 | `non_academic` | Student Confidence and Motivation | 3 | 4 | 6 | Mixed: `Dale Carnegie Youth Leadership` ($25), `BNI Leadership`; polluted by `Khan Academy - Economics`, `EconEdLink`, `Data Science Portfolio Project Mentorship` ($3,000) |
| 12 | `school_k12` | Class 8 Science — Force and Pressure | 3 | 0 | 1 | **Severe mismatch:** `macro` returns 3 **Data Science** guides (token `"science"` matched `"data science"`); `nano` returns `The Economist's Guide to Economics` ($20) |
| 13 | `school_k12` | Class 9 Mathematics — Linear Equations | 0 | 3 | 0 | `macro` & `nano` empty; `micro` returns `Linear Algebra Done Right` (university-level) & `Calculus Workbook` |
| 14 | `school_k12` | Class 10 CBSE Science Preparation | 1 | 2 | 0 | `Crash Course AP Physics`, `AP Physics Self-Study Kit` ($49), `Math & Physics Readiness Assessment` ($499); `nano` empty |

---

## 3. Retrieval & Ranking Mechanism Findings (`RagMarketplaceService.js`)

1. **65/35 Hybrid Scoring Works as Implemented, But Token Overlap Causes False Positives:**
   - `retrieveFromInternalIndex` computes `0.55 * tfidfScore + 0.45 * denseScore` with `minSemanticGate = 0.26` (`hybrid`), then reranks with `0.65 * semPct + 0.35 * naaviScore` after `attachAnalyticsToItems`.
   - Because `GENERIC_LOW_SIGNAL_TOKENS` and `DOMAIN_CONCEPTS` only guard a small set of domains, generic tokens (`"science"`, `"preparation"`, `"application"`, `"academic"`, `"exam"`, `"economics"`) allow unrelated items (e.g., Data Science for Class 8 Science, University Admissions for Software Developer Resume Prep and Exam Stress Management) to clear `0.26`.
2. **Duplicate Names Passing Deduplication:**
   - Step 5 (`US Bachelor of Computer Science Admission`) returned `Common App` twice in `macro` (`rel: 72.4` and `rel: 63.4`).
   - Step 6 (`Data Analyst Career Preparation`) returned `Python for Data Analysis` twice in `micro` (`$49` and `$30`), and `Python & Data Analysis Certification Course` alongside `python & Data Analysis Online Course` (`$4,500` each).
3. **S3 Dataset Layer Classification (`S3MarketplaceService.js`, L43–L69):**
   - `classifyS3Layer` classifies free items (`feeValue === 0`) as `macro`, mentor/advisory items with explicit `1-on-1` / `1:1` / `one-on-one` text as `nano`, and structured vendor/institution/distributor programs as `micro`.
   - S3 items are US college-prep institutions (`US_Class9_12_College_Prep_Institutions_1000_v2.xlsx`), so they legitimately surface for US admissions / SAT steps (e.g., `OmniPrep Ann Arbor`, `Ascend SAT/ACT Academy`, `PrimeScore Exam Mastery`), though their `$3,800–$6,400` annual fees land in `micro` because `NAAVI_MICRO_MAX_PRICE_USD` is unset.
