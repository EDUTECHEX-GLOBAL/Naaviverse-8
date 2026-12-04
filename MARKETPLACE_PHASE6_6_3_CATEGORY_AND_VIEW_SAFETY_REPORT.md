# NaaviVerse Marketplace — Phase 6.6.3: Category & View Safety Report

## 1. Macro / Micro / Nano Eligibility
- **Macro (`macro`):** Accepts eligible `dataset` (`Free`), verified `external` (`Free`), and validated `generated` (`Free`) step guidance.
- **Micro (`micro`):** Accepts eligible `dataset` and verified `external` paid resources. **AI-generated resources are blocked from `micro`** (`generationStatus: "view_ineligible_for_generation"`).
- **Nano (`nano`):** Accepts eligible `dataset` and verified `external` 1:1/premium resources. **AI-generated resources are blocked from `nano`**.
- **S3 Layer Classification Preserved:** No changes to `S3MarketplaceService.classifyS3Layer` (`Macro: 0, Micro: 748, Nano: 61, Unclassified: 191`).

## 2. Category Isolation Across All Sources
- `evaluateCategoryAndSubSegment`, `evaluateGradeAndStage`, and `evaluateTopicRelevance` run uniformly in `MarketPlaceController.evaluateAndAddCandidate` for `dataset`, `external`, and `generated` candidates.
- Confirmed in offline tests (Tests 5 & 6) and live browser tests (`task-3608`): Data Science guides cannot enter `school_k12`, academic courses cannot enter `non_academic` mental-health steps, and university rankings cannot enter `jobs` resume steps regardless of origin.

## 3. UI Provenance Separation (`Marketplace.jsx`)
- `getSourceBadgeText` renders `"Dataset (MongoDB)"` / `"Dataset (S3)"`, `"External"`, and `"AI Generated"`.
- `generatedItems` render in a dedicated **"AI-Generated Step Guidance (Free)"** section with role `"AI-Generated Step Guidance"`, `Learning Outcome`, `Actionable Steps`, optional `safetyNote`, `"Guidance only · Not a verified partner"`, and `Free` — with zero fake partner categories, zero fake ratings, zero fake enrollment buttons, and zero fabricated URLs.
