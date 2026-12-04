# NaaviVerse Marketplace — Phase 6.6.3: Live Browser Verification Report

**Run (`task-3608`, exit `0`):** Executed in headless Chrome through **Vite (`127.0.0.1:5181`) → Python FastAPI (`127.0.0.1:8011`) → Node (`127.0.0.1:4599`, read-only `node_e2e_server.js` loading `navi-agent/code/.env` Groq key in-memory + live read-only MongoDB Atlas & S3)**.

| # | Step & View | Dataset | External | Generated | Rendered Cards & Provenance | Elapsed (Backend / Browser) |
|---|---|---|---|---|---|---|
| 1 | `Class 8 Science — Force and Pressure` (`school_k12`, `macro`) | `0` | `0` | `2` | Backend logged `fallback=generated_fallback_used ds=0 ext=0 gen=2`; browser wait loop exited early at `4192ms` while Node took `9570ms` | `9570ms` / `4192ms` |
| 2 | `Class 10 CBSE Mathematics — Quadratic Equations` (`academic`, `macro`) | `2` | `0` | `1` | **AI Generated:** `Quadratic Equations – Factorization Practice` (`Free`, `AI-Generated Step Guidance`, safety note, no URL); **Dataset (MongoDB):** `AI Foundations Mentor – IIT Hyderabad Alumni Network` (`Free`), `MIT OpenCourseWare: Mathematics` (`Free`) | `4403ms` / `8705ms` |
| 3 | `Resume Preparation for Software Developer` (`jobs`, `micro`) | `2` | `0` | `0` | **Dataset (MongoDB):** `Codecademy Pro / Udemy Project Track` (`39 (currency unspecified)`), `Scaler Academy Foundational Software Track` (`600 (currency unspecified)`) | `5826ms` / `9851ms` |
| 4 | `Exam Stress Management` (`non_academic`, `macro`) | `0` | `4` | `0` | **External (Verified):** `Headspace` (`https://www.headspace.com`), `Coursera – "The Science of Well‑Being" (Yale University)` (`https://www.coursera.org/learn/the-science-of-well-being`), `Mindful.org` (`https://www.mindful.org`), `American Psychological Association (APA)` (`https://www.apa.org`) — all `Free` | `8278ms` / `12151ms` |
| 5 | `US Bachelor of Computer Science Admission` (`academic`, `micro`) | `3` | `0` | `0` | **Dataset (MongoDB):** `Udemy - Computer Science Fundamentals` (`200 (currency unspecified)`), `Coursera AP Computer Science` (`49 (currency unspecified)`), `O'Reilly Student Annual Book Set` (`45 (currency unspecified)`) | `3610ms` / `7397ms` |

**Verification Notes:**
- Zero fabricated URLs, prices, or ratings appeared on any rendered card.
- Zero `generated` items appeared in `micro` views (`Resume Preparation`, `US BS CS Admission`).
- All 4 external links in Scenario 4 were live HTTP-verified and relevant to mental wellbeing/stress management.
