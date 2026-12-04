# NaaviVerse Marketplace — Phase 6.6.10: Final Staging Resource Validation & Import Approval

**Recommendation:** **APPROVE FOR ADMIN IMPORT** (**14** validated records in [staging_verified_gap_resources.json](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/data/staging_verified_gap_resources.json); **2** failed records excluded; **4** unverified static prices corrected to `Price on provider website`).

---

## 1. Validation & Retrieval Results for All 16 Staging Records

Live HTTP content/pricing inspection (`p6610_verify_16_urls.js`) and offline controller retrieval/leakage testing (`p6610_retrieval_audit.js`) were executed on all 16 records:

| ID | Resource Title | Live HTTP & Content | Pricing Evidence | Retrieval | Decision |
|---|---|---|---|---|---|
| `stg_gap_sat_macro_1` | SAT Suite Practice and Preparation – College Board | `200` (College Board Practice) | `Free` (`free` on page) | Retrieved | **KEEP** |
| `stg_gap_toefl_macro_1` | ETS TOEFL iBT Official Preparation | `200` (`toefl.org`, official portal) | `Free` (`free` on page) | Retrieved | **KEEP** |
| `stg_gap_toefl_macro_2` | Magoosh TOEFL Study Resources | `200` (Magoosh TOEFL Blog) | `Free` (`free` on page) | Retrieved | **KEEP** |
| `stg_gap_ielts_nano_1` | IELTS Coach – British Council | `200` (British Council IELTS Coach) | `Price on provider website` | Retrieved | **KEEP** |
| `stg_gap_jee_nano_1` | ALLEN JEE Online Coaching | `200` (ALLEN JEE 2027) | Live shows `₹1,00,360–₹2,06,070` (not `INR 40000`) | Retrieved | **KEEP (Price Corrected)** |
| `stg_gap_neet_macro_1` | NTA NEET-UG Official Portal | `200` (NTA exam portal, no Bio/Free) | `Free` | **Not Retrieved** | **EXCLUDED** *(portal, not Bio study)* |
| `stg_gap_neet_micro_1` | PW NEET Online Preparation Batches | `200` (PW NEET 2027) | `INR 3000` not on static HTML | Retrieved | **KEEP (Price Corrected)** |
| `stg_gap_neet_nano_1` | ALLEN NEET Online Coaching | `200` (ALLEN NEET 2026/2027) | Live shows `₹93,781–₹1,98,594` (not `INR 40000`) | Retrieved | **KEEP (Price Corrected)** |
| `stg_gap_k8sci_macro_1` | PhET: Forces and Motion Basics | `200` (PhET CU Boulder sim) | `Free` (`free` on page) | Retrieved | **KEEP** |
| `stg_gap_k8sci_macro_2` | The Physics Classroom: Newton's Laws | `200` (Physics Tutorial) | `Free` (`free` on page) | Retrieved | **KEEP** |
| `stg_gap_k8sci_micro_1` | Vedantu K12 Science Online Classes | `200` (Vedantu K1-K12) | `Price on provider website` | Retrieved | **KEEP** |
| `stg_gap_icse_chem_micro_1` | Oswaal ICSE Class 10 Chemistry Question Bank | `200` (Oswaal Books) | `INR 399` not on homepage | Retrieved | **KEEP (Price Corrected)** |
| `stg_gap_stress_macro_1` | APA: Stress Management | `200` (**empty body / no title**) | `Free` | Retrieved | **EXCLUDED** *(empty HTML)* |
| `stg_gap_stress_macro_2` | Mindful.org: Mindfulness & Stress Relief | `200` (Mindful.org guides) | `Free` (`free` on page) | Retrieved | **KEEP** |
| `stg_gap_stress_macro_3` | NIMH: I'm So Stressed Out! Fact Sheet | `200` (NIMH student fact sheet) | `Free` (`free` on page) | Retrieved | **KEEP** |
| `stg_gap_stress_nano_1` | BetterHelp: 1-on-1 Licensed Counselling | `200` (BetterHelp therapy) | `Price on provider website` | Retrieved | **KEEP** |

- **Cross-Leakage Checks (`p6610_retrieval_audit.js`):** `0` leaked items across `SAT vs IELTS/TOEFL`, `JEE vs NEET`, `NEET vs JEE`, `K8 Science vs JEE/NEET/ICSE`, and `ICSE Chem vs JEE/NEET`.

---

## 2. Reconciled 17-Combination Coverage Matrix

**Environment Labels:** Dataset counts (`Dataset`) reflect **offline** retrieval (`Phase 6.4.5 MongoDB 2,644` + `14 validated staging` + `S3 1,000`). AI counts (`AI [Mocked]`) reflect **mocked** Groq responses (`2` per view) — **not** live Groq validation and **not** a substitute for the `>= 2` dataset target.

| Category | View | Topic | Dataset (Offline) | AI (Mocked) | Dataset Target (`>=2`) |
|---|---|---|---:|---:|---|
| `academic` | `macro` | SAT Mathematics Preparation | 2 | 2 | Met |
| `academic` | `macro` | TOEFL iBT Preparation | 3 | 2 | Met |
| `academic` | `nano` | TOEFL iBT Preparation | 1 | 2 | Gap (`-1`) |
| `academic` | `nano` | IELTS Academic Writing & Speaking | 2 | 2 | Met |
| `academic` | `macro` | NEET UG Biology — Human Physiology | 0 | 2 | Gap (`-2`) |
| `academic` | `micro` | NEET UG Biology — Human Physiology | 1 | 2 | Gap (`-1`) |
| `academic` | `nano` | NEET UG Biology — Human Physiology | 1 | 2 | Gap (`-1`) |
| `academic` | `nano` | JEE Main Physics — Rotational Motion | 1 | 2 | Gap (`-1`) |
| `school_k12` | `macro` | Class 8 Science — Force and Pressure | 2 | 2 | Met |
| `school_k12` | `micro` | Class 8 Science — Force and Pressure | 2 | 2 | Met |
| `school_k12` | `nano` | Class 8 Science — Force and Pressure | 0 | 2 | Gap (`-2`) |
| `school_k12` | `macro` | ICSE Class 10 Chemistry — Acids, Bases & Salts | 0 | 2 | Gap (`-2`) |
| `school_k12` | `micro` | ICSE Class 10 Chemistry — Acids, Bases & Salts | 1 | 2 | Gap (`-1`) |
| `school_k12` | `nano` | ICSE Class 10 Chemistry — Acids, Bases & Salts | 0 | 2 | Gap (`-2`) |
| `non_academic` | `macro` | Exam Stress Management | 2 | 2 | Met |
| `non_academic` | `micro` | Exam Stress Management | 0 | 2 | Gap (`-2`) |
| `non_academic` | `nano` | Exam Stress Management | 1 | 2 | Gap (`-1`) |

- **Headless Chrome Path Engine UI (`p669_browser_verify.js`, Vite `5182` → FastAPI `8012` → Offline Node `4600`):** Verified rendering of `Dataset (MongoDB)` cards (`PhET`, `The Physics Classroom`, `Oswaal` as `Price unavailable`, `NIMH`, `Mindful.org`) alongside mocked `Naavi AI Generated` cards (`Free`, `2 Naavi Credits`, `4 Naavi Credits`).

---

## 3. Final Import-Ready Summary & Remaining Gaps
- **Final Import-Ready Count:** **14** validated records in [staging_verified_gap_resources.json](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/data/staging_verified_gap_resources.json). No production MongoDB or S3 writes were performed.
- **Remaining Dataset Gaps:** **11** of the 17 combinations remain below 2 verified dataset items (`NEET UG Biology` macro/micro/nano, `JEE Main Physics` nano, `TOEFL iBT` nano, `Class 8 Science` nano, `ICSE Class 10 Chemistry` macro/micro/nano, `Exam Stress Management` micro/nano).
- **Final Recommendation:** **APPROVE FOR ADMIN IMPORT** for the 14 validated records into `marketplace_items`; source additional live-verified dataset items separately for the 11 remaining `< 2` combinations, and run live Groq validation in the isolated staging environment when a staging `GROQ_API_KEY` is provisioned.
