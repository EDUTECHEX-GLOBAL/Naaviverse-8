# NaaviVerse Marketplace — Phase 6.6.11: Import Package & Remaining Dataset Coverage

**Status:** **IMPORT PACKAGE READY FOR ADMIN REVIEW** (**14** records; **0** production writes performed).

---

## 1. Import & Rollback Package (`p6611_import_manifest.json` / `p6611_rollback_manifest.json`)
- **Source:** [staging_verified_gap_resources.json](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/data/staging_verified_gap_resources.json) (**14** live-verified records).
- **Schema Validation ([MarketplaceModel.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/models/MarketplaceModel.js)):** All 14 records passed `layer`, `category`, and `status` enum checks. Because `partner_email` is `required: true` on `marketplace_items`, the import manifest sets `"partner_email": "marketplace-curator@naaviverse.local"`, yielding `0` Mongoose validation errors (`validateSync()`).
- **Duplicate Checks:** Checked against **2,644** offline MongoDB backup docs (`marketplace_items__d6b67d984162.ejson`) and **1,000** S3 export docs (`p51_s3_items.json`): **0** duplicate `_id`s, **0** duplicate `name`s, **0** duplicate `website` URLs.
- **Deterministic Manifests Created (Batch ID: `p6611_staging_gap_import_v1`):**
  - **Import Manifest:** [p6611_import_manifest.json](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/data/p6611_import_manifest.json) — 14 records with `recordSha256` hashes, `sourceAttribution`, `verificationEvidence`, `layer`, `category`, `cost`, and `currency`.
  - **Rollback Manifest:** [p6611_rollback_manifest.json](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/data/p6611_rollback_manifest.json) — deterministic `delete_imported_batch` filter (`_id: { $in: [...] }`) covering all 14 `_id`s and `recordSha256` checksums.

---

## 2. Investigation of the 11 Remaining Dataset Gaps
- **Offline Dataset Search (`2,644` MongoDB + `1,000` S3):** `0` existing records matched `NEET Biology`, `JEE Physics`, `Class 8 Science`, `ICSE Class 10 Chemistry`, or `Exam Stress Management` (existing counseling hits were university admissions/academic counseling). `TOEFL (nano)` had only `Elite Test Prep Coaching` (1 deduplicated record).
- **Live Candidate Verification (`p6611_verify_new_candidates.js`):**
  - **5 Credible Candidates Verified (`HTTP 200` + real content, preserved for future curation):**
    1. `NEET Biology (Micro)`: `https://unacademy.com/goal/neet-ug/YOTUH` (`Unacademy NEET UG Coaching`, `Price on provider website`).
    2. `JEE Physics (Nano)`: `https://unacademy.com/goal/jee-main-and-advanced-preparation/TMUVD` (`Unacademy IIT JEE Preparation`, `Price on provider website`).
    3. `TOEFL (Nano)`: `https://www.manhattanreview.com/toefl-tutoring/` (`Manhattan Review TOEFL Tutoring`, `Price on provider website`).
    4. `Exam Stress Management (Micro)`: `https://www.wysa.com/` (`Wysa - Everyday Mental Health`, `Price on provider website`).
    5. `Exam Stress Management (Nano)`: `https://www.talkspace.com/` (`Talkspace - Online Therapy`, `$69`+ / insurance copay shown).
  - **6 Candidates Rejected (gaps preserved):** `khanacademy.org` (`Client Challenge` bot gate), `vedantu.com/biology/human-physiology` (`404`), `vedantu.com/tuition/class-8-science` (`404`), `vedantu.com/icse/...selina-solutions-chapter-3...` (`404`), `topperlearning.com/...` (`404`), and `kaptest.com/toefl` (prep book, not Nano 1:1 coaching).

---

## 3. Verification Results & Reconciled 17-Combination Matrix
- **Regression Suites (all exit `0`):**
  - [p664_topic_coverage.test.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p664_topic_coverage.test.js): `5 / 5 PASSED`.
  - [p666_generation_reliability.test.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p666_generation_reliability.test.js): `5 / 5 PASSED`.
  - [p663_fallback_validation.test.js](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p663_fallback_validation.test.js): `10 / 10 PASSED`.
- **14-Record Retrieval & Cross-Leakage (`p6610_retrieval_audit.js`, exit `0`):** `14 / 14` staging records retrieved for intended `(category, topic, view)`; `0` cross-leakage across `SAT vs IELTS/TOEFL`, `JEE vs NEET`, `NEET vs JEE`, `K8 Science vs JEE/NEET/ICSE`, and `ICSE Chem vs JEE/NEET`.
- **Headless Chrome Path Engine UI (`p669_browser_verify.js`, exit `0`, Vite `5183` → FastAPI `8013` → Offline Node `4601`):** Verified `Dataset (MongoDB)` cards (`PhET`, `Physics Classroom`, `Oswaal [Price unavailable]`, `NIMH`, `Mindful.org`) alongside **mocked** `Naavi AI Generated` cards (`Free`, `2 Naavi Credits`, `4 Naavi Credits`).

**Reconciled Matrix (`Dataset [Offline]` vs `AI [Mocked]` — mocked AI is NOT live Groq validation and does NOT replace dataset targets):**

| Category | View | Topic | Dataset (Offline) | AI (Mocked) | Gap Status |
|---|---|---|---:|---:|---|
| `academic` | `macro` | SAT Mathematics Preparation | 2 | 2 | Met |
| `academic` | `macro` | TOEFL iBT Preparation | 3 | 2 | Met |
| `academic` | `nano` | TOEFL iBT Preparation | 1 | 2 | Gap (`-1`; Manhattan Review candidate verified) |
| `academic` | `nano` | IELTS Academic Writing & Speaking | 2 | 2 | Met |
| `academic` | `macro` | NEET UG Biology — Human Physiology | 0 | 2 | Gap (`-2`, preserved) |
| `academic` | `micro` | NEET UG Biology — Human Physiology | 1 | 2 | Gap (`-1`; Unacademy candidate verified) |
| `academic` | `nano` | NEET UG Biology — Human Physiology | 1 | 2 | Gap (`-1`, preserved) |
| `academic` | `nano` | JEE Main Physics — Rotational Motion | 1 | 2 | Gap (`-1`; Unacademy candidate verified) |
| `school_k12` | `macro` | Class 8 Science — Force and Pressure | 2 | 2 | Met |
| `school_k12` | `micro` | Class 8 Science — Force and Pressure | 2 | 2 | Met |
| `school_k12` | `nano` | Class 8 Science — Force and Pressure | 0 | 2 | Gap (`-2`, preserved) |
| `school_k12` | `macro` | ICSE Class 10 Chemistry — Acids, Bases & Salts | 0 | 2 | Gap (`-2`, preserved) |
| `school_k12` | `micro` | ICSE Class 10 Chemistry — Acids, Bases & Salts | 1 | 2 | Gap (`-1`, preserved) |
| `school_k12` | `nano` | ICSE Class 10 Chemistry — Acids, Bases & Salts | 0 | 2 | Gap (`-2`, preserved) |
| `non_academic` | `macro` | Exam Stress Management | 2 | 2 | Met |
| `non_academic` | `micro` | Exam Stress Management | 0 | 2 | Gap (`-2`; Wysa candidate verified) |
| `non_academic` | `nano` | Exam Stress Management | 1 | 2 | Gap (`-1`; Talkspace candidate verified) |

**Next Step (Awaiting Explicit Admin Approval):** Review [p6611_import_manifest.json](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/data/p6611_import_manifest.json) and [p6611_rollback_manifest.json](file:///c:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/data/p6611_rollback_manifest.json) before authorizing any production `marketplace_items` import.
