# NaaviVerse Marketplace — Phase 6.6.3: Regression Test Report

**Test Suite:** [p663_fallback_validation.test.js](file:///C:/Users/Dell/Naaviverse-8/careers-backend-node-v.1/tests/p663_fallback_validation.test.js)  
**Run Result (`task-3601`, exit `0`):** **10 / 10 test blocks PASSED** (covering all 18 required regression scenarios using offline mocks/stubs; clearly separated from live browser integration).

## Coverage Matrix (All 18 Requirements)
1. **Sufficient dataset coverage skips external & generation:** Verified (`fallbackStatus: "dataset_covered"`).
2. **Missing dataset coverage triggers external retrieval:** Verified (`fallbackStatus: "external_fallback_used"`).
3. **External URL verification rejects inaccessible URLs:** Verified (`HTTP_404` rejected).
4. **External URL verification rejects irrelevant HTTP 200 pages:** Verified (`Cooking Blog` claiming `Physics` rejected by fetched-page content check).
5. **External candidates cannot bypass category isolation:** Verified (`Data Science` rejected for `school_k12`).
6. **External candidates cannot bypass grade/stage checks:** Verified (`MIT Linear Algebra Graduate Lectures` rejected for `Class 8`).
7. **External URLs are not fabricated:** Verified (`google.com/search` URLs rejected).
8–11. **Generated output step-specific, malformed/fabricated/clinical claims rejected, labelled `generated`:** Verified (`fabricated_url_claim`, `fabricated_price_or_provider_claim`, `unsafe_clinical_claim`, `incomplete_generated_fields`).
12. **Generated resources do not appear in paid Micro/Nano views:** Verified (`generationStatus: "view_ineligible_for_generation"`).
13–14. **Missing Groq config, timeout, and rate-limit errors handled safely:** Verified (`generation_unavailable`, `generation_rate_limited`, `generation_timeout`).
15–16. **Dataset preserved when fallback fails; exclusion & URL/name dedup across sources:** Verified (`excluded: 1`, `duplicate: 1`).
17. **Ranking formulas unchanged (`0.55/0.45`, `0.65/0.35`) & UI provenance `"AI Generated"`:** Verified.
18. **No generated or external item persisted to MongoDB or S3:** Verified (`writeAttempted: false`).
