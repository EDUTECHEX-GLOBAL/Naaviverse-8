# NaaviVerse Marketplace — Phase 6.6.1: Browser Verification Report

**Test Run:** `task-3477` (exit `0`)  
**Live Stack:** `navi-agent/frontend` (Vite `127.0.0.1:5181`) -> `navi-agent/code/main.py` (FastAPI `127.0.0.1:8011`) -> `node_e2e_server.js` (`127.0.0.1:4599`, live read-only MongoDB Atlas + S3 `navvi-edutechex` 1,000 records) in **headless Chrome** via CDP.

---

## 1. Per-Step Live Browser Results

| # | Step & View | Path ID & Context in Request URL | Rendered Cards Observed | Bare Price Detected? |
|---|---|---|---|---|
| 1 | `Class 8 Science — Force and Pressure` (`macro`, `school_k12`) | `p661_k12_sci`, `description`, `subject=Science`, `curriculum=NCERT`, `grade=Class 8`, `goal=Master Class 8 Science` | **Vendors (2):** `Free Data Science Career Starter Guide` (`Free`), `Data Science Career Starter Guide` (`Free`) | `false` |
| 2 | `Class 10 CBSE Mathematics — Quadratic Equations` (`micro`, `academic`) | `p661_acad_math`, `description`, `subject=Mathematics`, `curriculum=CBSE`, `grade=Class 10`, `goal=CBSE Board Exam Math` | **Vendors (1):** `Mathematics and Physics Readiness Assessment` (`499 (currency unspecified)`) | `false` |
| 3 | `Resume Preparation for Software Developer` (`micro`, `jobs`) | `p661_jobs_res`, `description`, `subject=Software Engineering`, `stage=Job Seeker`, `goal=Software Developer Job` | **Vendors (1):** `Codecademy Pro / Udemy Project Track` (`39 (currency unspecified)`); **Institutions (1):** `Scaler Academy Foundational Software Track` (`600 (currency unspecified)`) | `false` |
| 4 | `Exam Stress Management` (`macro`, `non_academic`) | `p661_na_stress`, `description`, `subject=Mental Wellbeing`, `stage=High School`, `goal=Manage exam anxiety` | **Mentors (1):** `High School Top-Scorer Study Circle` (`Free`); **Vendors (1):** `Khan Academy High School Orientation Modules` (`Free`); **Institutions (1):** `Stanford Online Free High School Seminars` (`Free`); **Distributors (1):** `Academic Excellence Open Access Library` (`Free`) | `false` |
| 5 | `US Bachelor of Computer Science Admission` (`micro`, `academic`) | `p661_us_cs`, `description`, `subject=Computer Science`, `grade=Class 12`, `goal=US BS Computer Science Admission` | **Vendors (2):** `Udemy - Computer Science Fundamentals` (`200 (currency unspecified)`), `Coursera AP Computer Science` (`49 (currency unspecified)`); **Distributors (1):** `O'Reilly Student Annual Book Set` (`45 (currency unspecified)`) | `false` |

---

## 2. Backend & Network Verification
- **Python FastAPI logs:** Confirmed `HTTP/1.1 200 OK` on `/api/marketplace/recommendations/{pathId}/{stepId}` with full `description`, `subject`, `curriculum`, `grade`, `stage`, and `goal`.
- **Node Telemetry (`nodeLogsSample`):** Confirmed `resultCount: 36` from `RagMarketplaceService.recommendForStep` (`topK = 36` honored before controller filtering).
- **UI Pricing:** Zero bare numbers (`barePriceDetected: false` across all 5 steps); items without currency rendered `"<amount> (currency unspecified)"`.
