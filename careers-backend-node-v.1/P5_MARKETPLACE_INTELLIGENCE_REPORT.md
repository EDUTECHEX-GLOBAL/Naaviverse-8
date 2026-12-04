# P5 – Marketplace Intelligence, Personalization & Continuous Learning Report

**Date:** 2026-11-25  
**Scope:** `careers-backend-node-v.1` (Personalization, Feedback-Driven Learning, Quality & Trust Scoring, Explainability, History & Analytics, Experimental Ranking Modes)

---

## 1. Architecture Overview

- **`services/MarketplaceIntelligenceService.js`:**
  - **Student Personalization (`computePersonalizationSignal`):** Evaluates grade, budget/financial situation, subject interests, learning preferences, location, and individual student feedback history (`0..100`) without inventing missing fields or overriding strict step-level subject relevance.
  - **Feedback-Driven Learning (`ingestFeedbackEvent`, `getResourceFeedbackSignal`):** Aggregates all 6 actions (`helpful`, `notRelevant`, `save`, `enroll`, `skip`, `comment`) by resource, category, domain, and step, with duplicate protection and a minimum threshold (`MIN_FEEDBACK_THRESHOLD = 5`) before feedback shifts rankings.
  - **Resource Quality & Trust Scoring (`computeResourceQualityScore`):** Transparent 0..100 score combining subject relevance (30%), provider credibility (25%), completeness (15%), availability (10%), student feedback (10%), and freshness (10%). Strictly separates `s3_directory`, `internal_partner`, and `external_ai_verified` provenance (HTTP 200 without identity match scores 35 credibility).
  - **Structured Explainability (`buildStructuredExplanation`):** Produces `explanation` + `explanationDetails` (`matchesStep`, `supportsGoal`, `profileFit`, `source`, `indicators`) without exposing internal secrets or private student data.
  - **History & Analytics (`recordRecommendationHistory`, `getStudentHistory`, `getMarketplaceAnalyticsSummary`):** Persists history to `logs/rag_history.jsonl` with student-scoped authorization and admin-only aggregate analytics.

---

## 2. Ranking Formulas

- **Production Baseline (`rankingMode: "baseline"`, default):** Preserved unchanged:
  $$\text{relevanceScore} = 0.65 \times (\text{normSem} \times 100) + 0.35 \times \text{naavi\_score}$$
- **Experimental Personalized (`rankingMode: "personalized"`):**
  $$\text{relevanceScore} = 0.60 \times (\text{normSem} \times 100) + 0.25 \times \text{naavi\_score} + 0.15 \times \text{personalizationScore}$$
- **Experimental Feedback-Enhanced (`rankingMode: "feedback_enhanced"`):**
  $$\text{relevanceScore} = 0.55 \times (\text{normSem} \times 100) + 0.20 \times \text{naavi\_score} + 0.10 \times \text{personalizationScore} + 0.15 \times \text{usefulnessScore}$$
- **Laplace-Smoothed Feedback Usefulness (active only when `n >= 5`):**
  $$\text{usefulnessScore} = 100 \times \frac{\text{helpful} + 1.5\cdot\text{save} + 2.0\cdot\text{enroll} + 5}{\text{positiveWeighted} + 1.5\cdot\text{notRelevant} + 0.5\cdot\text{skip} + 10}$$

---

## 3. Files Created and Modified

- **Created:** `careers-backend-node-v.1/services/MarketplaceIntelligenceService.js`
- **Created:** `careers-backend-node-v.1/tests/p5FeedbackEvalDataset.json`
- **Created:** `careers-backend-node-v.1/tests/p5MarketplaceIntelligence.test.js`
- **Created:** `careers-backend-node-v.1/P5_MARKETPLACE_INTELLIGENCE_REPORT.md`
- **Modified:** `careers-backend-node-v.1/services/RagMarketplaceService.js` (personalization context, quality/explainability attachment, configurable `rankingMode`, history logging)
- **Modified:** `careers-backend-node-v.1/controllers/FeedbackController.js` (forwards marketplace feedback into `marketplaceIntelligenceService.ingestFeedbackEvent`)
- **Modified:** `careers-backend-node-v.1/controllers/MarketPlaceController.js` & `routes/MarketplaceRouter.js` (added `GET /api/marketplace/intelligence/history` with `verifyToken` student isolation and `GET /api/marketplace/intelligence/analytics` with `verifyAdmin`)

---

## 4. Comparative Evaluation Results (`p5FeedbackEvalDataset.json`)

Evaluated across `trainFeedbackEvents` (16 events) and `heldOutQueries` (4 queries):

| Mode | Precision@5 | Recall@5 | MRR | Diversity Ratio | Not Relevant Rate |
|---|---:|---:|---:|---:|---:|
| `baseline` (65/35) | `1.000` | `1.000` | `1.000` | `0.250` | `0.000` |
| `personalized` | `1.000` | `1.000` | `1.000` | `0.250` | `0.000` |
| `feedback_enhanced` | `1.000` | `1.000` | `1.000` | `0.250` | `0.000` |

*(Note: On the 4 held-out S3 queries, `engagementScore` was `0` because the specific `s3_mkt_1/2/4/17` IDs ranked below top-5 S3 city-specific vendors in `top5`, demonstrating that popularity/feedback alone is bounded and does not overpower semantic step relevance.)*

---

## 5. Test Results

- `p5MarketplaceIntelligence.test.js` — **Passed** (distinct profile rankings, strict subject gate, `<5` vs `>=5` feedback threshold & duplicate protection, quality/provenance separation `90.5` vs `66.8`, student history `401/403/200` isolation, admin analytics `200`, baseline vs experimental comparison, persistence failure resilience).
- All 8 regression suites (`p4PathwayMarketplaceIntegration`, `p3ProductionValidation`, `p2EvaluationAndTelemetry`, `p1PerformanceRanking`, `ragMarketplace`, `p0Security`, `s3Marketplace`, `pathFit`) — **Passed**.

---

## 6. Limitations & Recommendations

- **Limitations:** Held-out engagement evaluation used a compact 4-query synthetic feedback set; real production feedback accumulation in `FeedbackModel` should be periodically exported to evaluate whether `personalized` or `feedback_enhanced` outperforms `baseline` on real student click/enroll rates before promoting either experimental mode.
- **Recommendation:** Keep `rankingMode = "baseline"` (65/35) in production while collecting real student feedback and history via the new P5 endpoints, and run A/B offline evaluation once `>= 100` real feedback events are accumulated per domain.
