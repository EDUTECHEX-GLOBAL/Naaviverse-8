# NaaviVerse Marketplace — Phase 6.6.3: Generation Validation Report

## 1. Implementation (`RagMarketplaceService.generateStepSpecificResources` & `validateGeneratedResource`)
- **Step Context Used:** `title`, `description`, `subject`, `grade`, `curriculum`, `stage`, `goal`, `contentCategory`, and `subSegment`.
- **View Restriction:** Strictly restricted to `view === "macro"` (`Free`). Never generates paid `micro` courses or `nano` 1:1 mentors.
- **Validation Rules Enforced:**
  1. Rejects `null`/malformed objects and incomplete fields (`title`, `description >= 20 chars`, `learningOutcome`, `actionableSteps.length >= 1`).
  2. Rejects any URL (`https?://`, `www.`) inside generated text (`fabricated_url_claim`).
  3. Rejects any price/currency/accreditation/rating/enrollment claim (`fabricated_price_or_provider_claim`).
  4. Rejects off-topic drift (e.g., Data Science on non-DS steps: `off_topic_generated_content`).
  5. Rejects clinical/medical claims (`diagnos*`, `clinical therapy`, `prescrib*`, `medical treatment`, `cure anxiety/depression`: `unsafe_clinical_claim`).
  6. Also passes Phase 6.6.2 `evaluateCategoryAndSubSegment`, `evaluateGradeAndStage`, and `evaluateTopicRelevance`.
- **Provenance & Non-Persistence:**
  - Sets `source_type: "generated"`, `aiGenerated: true`, `verified: false`, `generatedAt`, `generationModel`, `stepContextUsed`, `partnerCategory: null`, `price: 0`, `costDisplay: "Free"`, `url: null`.
  - Never writes to MongoDB or S3 and never mutates the saved Path Engine roadmap.

## 2. Live Generation Evidence (`task-3608`)
- **Scenario 1 (`Class 8 Science — Force and Pressure`, `macro`):** `fallback=generated_fallback_used ds=0 ext=0 gen=2 ms=9570` (2 validated step-specific generated activities).
- **Scenario 2 (`Class 10 CBSE Mathematics — Quadratic Equations`, `macro`):** `fallback=generated_fallback_used ds=2 ext=0 gen=1 ms=4403`; rendered in Chrome as `"Quadratic Equations – Factorization Practice"` with badge `"AI Generated"`, role `"AI-Generated Step Guidance"`, price `"Free"`, and `"Guidance only · Not a verified partner"`.
