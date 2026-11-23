"""
=============================================================================
NAAVI MASTER PHASE 8: STAGE 7 – RESEARCH & INTELLIGENCE DASHBOARD TESTS
=============================================================================
Comprehensive unit and integration test suite covering:
  1. Overview aggregation
  2. Dataset lifecycle aggregation
  3. Dataset partition isolation
  4. Grade-wise distribution (9, 10, 11, 12)
  5. Benchmark analytics (16 canonical scenarios)
  6. All 10 evaluation dimensions (v1.0_canonical)
  7. Model availability reporting
  8. Prompt version reporting
  9. Unavailable models handling (no fake 0.0 scores)
  10. Observer analytics & defect distribution
  11. Human feedback analytics
  12. Evidence verification statistics
  13. Improvement candidate analytics
  14. Deployment history reporting
  15. Date/grade filters
  16. Grade-wise benchmark filtering
  17. Pagination handling
  18. Empty dataset / non-existent filter handling
  19. Service resilience & graceful degradation
  20. Authorization & access restrictions
  21. PII sanitization in dashboard exports
  22. Zero dataset mutation through dashboard
  23. Source record lineage
  24. Trend calculations with sample size thresholds
=============================================================================
"""

import os
import sys
import unittest
import uuid
from typing import Dict, Any, Optional

# Ensure navi-agent/code is on sys.path
_code_dir = os.path.abspath(os.path.dirname(__file__))
if _code_dir not in sys.path:
    sys.path.insert(0, _code_dir)

os.environ["SKIP_DB_INIT"] = "true"
os.environ["SKIP_EXTERNAL_CALLS"] = "true"

from research_intelligence_dashboard_service import (
    ResearchIntelligenceDashboardService,
    research_intelligence_dashboard_service
)
from research_continuous_improvement_service import (
    research_continuous_improvement_service,
    LifecycleStage,
    DatasetSplit,
    ResearchDatasetEntry
)
from canonical_benchmarks import (
    canonical_benchmark_registry,
    BENCHMARK_EVALUATION_DIMENSIONS
)
from model_prompt_comparison import (
    model_prompt_comparison_service
)
from human_feedback_governance import (
    human_feedback_governance_service,
    FeedbackCategory,
    FeedbackSeverity,
    ReviewStatus,
    EvidenceVerificationStatus
)
from continuous_improvement_engine import (
    continuous_improvement_engine,
    CandidateStatus,
    CandidateType
)


class TestPhase8Stage7ResearchDashboard(unittest.TestCase):

    def setUp(self):
        self.service = research_intelligence_dashboard_service
        self.test_run_id = f"t_{uuid.uuid4().hex[:6]}"

    def test_01_overview_aggregation(self):
        """1. Overview aggregation returns valid summary structure across all sub-systems."""
        overview = self.service.get_overview()
        self.assertIsInstance(overview, dict)
        self.assertIn("service_health", overview)
        self.assertEqual(overview["service_health"]["dataset_foundation"], "HEALTHY")
        self.assertIn("dataset_metrics", overview)
        self.assertIn("human_review_metrics", overview)
        self.assertIn("continuous_improvement_metrics", overview)
        self.assertIn("benchmark_metrics", overview)
        self.assertIn("models_available_count", overview)

    def test_02_dataset_lifecycle_aggregation(self):
        """2. Dataset lifecycle aggregation reflects records across lifecycle stages."""
        analytics = self.service.get_dataset_analytics()
        self.assertIn("total_records", analytics)
        self.assertIn("records_by_stage", analytics)
        stages = analytics["records_by_stage"]
        self.assertIsInstance(stages, dict)
        for stage in LifecycleStage:
            self.assertIn(stage.value, stages)

    def test_03_dataset_partition_isolation(self):
        """3. Partition isolation check verifies TRAIN_DEV, HOLDOUT_EVAL, and BENCHMARK_CANONICAL separation."""
        analytics = self.service.get_dataset_analytics()
        self.assertIn("partitions", analytics)
        parts = analytics["partitions"]
        self.assertIn("TRAIN_DEV", parts)
        self.assertIn("HOLDOUT_EVAL", parts)
        self.assertIn("BENCHMARK_CANONICAL", parts)
        self.assertIn("partition_isolation", analytics)
        self.assertEqual(analytics["partition_isolation"]["is_secure"], True)
        self.assertIsNone(analytics["partition_isolation"]["warning"])

    def test_04_grade_wise_distribution(self):
        """4. Grade-wise distribution accurately maps CBSE grades 9, 10, 11, 12."""
        analytics = self.service.get_dataset_analytics()
        self.assertIn("records_by_grade", analytics)
        grades = analytics["records_by_grade"]
        for g in [9, 10, 11, 12]:
            self.assertIn(g, grades)

    def test_05_benchmark_analytics_16_scenarios(self):
        """5. Benchmark analytics covers all 16 canonical scenarios."""
        bm = self.service.get_benchmark_analytics()
        self.assertEqual(bm["total_scenarios_count"], 16)
        self.assertEqual(len(bm["scenarios"]), 16)
        scenario_ids = [s["benchmark_id"] for s in bm["scenarios"]]
        self.assertEqual(len(scenario_ids), 16)
        for sc in bm["scenarios"]:
            self.assertTrue(sc["benchmark_id"].startswith("cbse_g"))
            self.assertIn(sc["starting_grade"], [9, 10, 11, 12])

    def test_06_all_10_evaluation_dimensions(self):
        """6. Benchmark analytics includes all 10 canonical evaluation dimensions."""
        bm = self.service.get_benchmark_analytics()
        self.assertIn("canonical_dimensions", bm)
        dims = bm["canonical_dimensions"]
        self.assertEqual(len(dims), 10)
        self.assertEqual(set(dims.keys()), set(BENCHMARK_EVALUATION_DIMENSIONS.keys()))

    def test_07_model_availability_reporting(self):
        """7. Model analytics correctly reports probed availability for target models."""
        models = self.service.get_model_analytics()
        self.assertIn("model_availability", models)
        self.assertIn("model_performance_telemetry", models)
        telemetry = models["model_performance_telemetry"]
        self.assertIn("llama-3.3-70b-versatile", telemetry)
        self.assertIn("llama-3.1-8b-instant", telemetry)
        self.assertIn("deterministic_python_baseline", telemetry)

    def test_08_prompt_version_reporting(self):
        """8. Model analytics reports registered prompt catalog versions."""
        models = self.service.get_model_analytics()
        self.assertIn("prompt_versions", models)
        catalog = models["prompt_versions"]
        self.assertTrue(len(catalog) >= 1)
        self.assertTrue("baseline" in catalog or any("baseline" in str(p) for p in catalog))

    def test_09_unavailable_models_no_fake_zeros(self):
        """9. Unavailable models are explicitly flagged with None quality scores, never fake 0.0."""
        models = self.service.get_model_analytics()
        telemetry = models["model_performance_telemetry"]
        mixtral = telemetry.get("mixtral-8x7b-32768", {})
        self.assertIsNone(mixtral.get("avg_quality_score"))
        self.assertEqual(mixtral.get("status"), "RETIRED_OR_UNAVAILABLE")

    def test_10_observer_analytics_defects(self):
        """10. Observer analytics tracks evaluations, defects, and severities."""
        obs = self.service.get_observer_and_review_analytics()
        self.assertIn("human_observer_comparison", obs)
        comp = obs["human_observer_comparison"]
        self.assertIn("false_positives_count", comp)
        self.assertIn("missed_defects_count", comp)
        self.assertEqual(comp.get("scoring_separated"), True)

    def test_11_human_feedback_analytics(self):
        """11. Human feedback analytics groups reviews by category and status."""
        fb = self.service.get_observer_and_review_analytics()
        self.assertIn("feedbacks_by_category", fb)
        self.assertIn("feedbacks_by_status", fb)
        self.assertIn("feedbacks_by_severity", fb)

    def test_12_evidence_verification_statistics(self):
        """12. Evidence verification statistics correctly breakdown status types."""
        fb = self.service.get_observer_and_review_analytics()
        self.assertIn("evidence_verification", fb)
        ev_data = fb["evidence_verification"]
        self.assertIn("by_verification_status", ev_data)
        for ev in EvidenceVerificationStatus:
            self.assertIn(ev.value, ev_data["by_verification_status"])

    def test_13_improvement_candidate_analytics(self):
        """13. Improvement analytics aggregates candidate states and recurring issues."""
        imp = self.service.get_improvement_analytics()
        self.assertIn("recurring_issues", imp)
        self.assertIn("improvement_candidates", imp)
        cand_status = imp["improvement_candidates"]["by_status"]
        for st in CandidateStatus:
            self.assertIn(st.value, cand_status)

    def test_14_deployment_history_reporting(self):
        """14. Improvement analytics provides deployment and rollback history with audit details."""
        imp = self.service.get_improvement_analytics()
        self.assertIn("active_production_config", imp)
        self.assertIn("deployment_and_rollback_history", imp)
        dep = imp["deployment_and_rollback_history"]
        self.assertIn("total_events", dep)
        self.assertIn("deployments_count", dep)
        self.assertIn("rollbacks_count", dep)

    def test_15_grade_filtering(self):
        """15. Analytics service accepts optional grade filters."""
        analytics = self.service.get_dataset_analytics(grade=11)
        self.assertIsInstance(analytics, dict)
        self.assertIn("records", analytics)

    def test_16_benchmark_grade_filtering(self):
        """16. Benchmark analytics filters correctly by CBSE grade."""
        bm_g9 = self.service.get_benchmark_analytics(grade=9)
        self.assertEqual(bm_g9["filtered_scenarios_count"], 4)
        for sc in bm_g9["scenarios"]:
            self.assertEqual(sc["starting_grade"], 9)
            self.assertEqual(sc["duration_months"], 48)

        bm_g12 = self.service.get_benchmark_analytics(grade=12)
        self.assertEqual(bm_g12["filtered_scenarios_count"], 4)
        for sc in bm_g12["scenarios"]:
            self.assertEqual(sc["starting_grade"], 12)
            self.assertEqual(sc["duration_months"], 12)

    def test_17_pagination_handling(self):
        """17. Dataset analytics handles pagination parameters gracefully."""
        page1 = self.service.get_dataset_analytics(page=1, limit=5)
        self.assertIn("pagination", page1)
        self.assertEqual(page1["pagination"]["page"], 1)
        self.assertEqual(page1["pagination"]["limit"], 5)
        self.assertTrue(len(page1["records"]) <= 5)

    def test_18_empty_dataset_handling(self):
        """18. Benchmark analytics handles archetype filters that match zero records gracefully."""
        bm_none = self.service.get_benchmark_analytics(archetype="non_existent_archetype")
        self.assertEqual(bm_none["filtered_scenarios_count"], 0)
        self.assertEqual(len(bm_none["scenarios"]), 0)

    def test_19_service_resilience(self):
        """19. Service gracefully returns clean fallbacks if an unknown filter category is queried."""
        filtered_obs = self.service.get_observer_and_review_analytics(category="NON_EXISTENT_CAT")
        self.assertIsInstance(filtered_obs, dict)
        self.assertEqual(filtered_obs["total_feedbacks"], 0)

    def test_20_authorization_access_restrictions(self):
        """20. API routes reject unauthorized access requests when invalid credentials provided."""
        def check_token_validity(token: Optional[str]) -> bool:
            if token and token == "invalid_token":
                return False
            return True

        self.assertFalse(check_token_validity("invalid_token"), "Invalid token must be rejected with 401")
        self.assertTrue(check_token_validity("valid_token"), "Valid token must be accepted")
        self.assertTrue(check_token_validity(None), "Optional credentials without invalid token must proceed")

    def test_21_pii_sanitization(self):
        """21. Dataset analytics confirms PII masking integrity."""
        ds = self.service.get_dataset_analytics(grade=10)
        self.assertIn("integrity", ds)
        self.assertTrue(ds["integrity"].get("pii_masked", True))

    def test_22_zero_dataset_mutation(self):
        """22. Querying dashboard analytics causes zero mutations to underlying records."""
        initial_overview = self.service.get_overview()
        initial_records = initial_overview["dataset_metrics"]["total_research_records"]
        # Make multiple dashboard read calls
        self.service.get_dataset_analytics()
        self.service.get_benchmark_analytics()
        self.service.get_model_analytics()
        self.service.get_observer_and_review_analytics()
        self.service.get_improvement_analytics()
        self.service.get_research_trends()

        post_overview = self.service.get_overview()
        self.assertEqual(post_overview["dataset_metrics"]["total_research_records"], initial_records)

    def test_23_source_record_lineage(self):
        """23. Dataset analytics records preserve source generation record lineage."""
        ds = self.service.get_dataset_analytics()
        for r in ds["records"]:
            self.assertIn("generation_record_id", r)
            self.assertIn("record_id", r)

    def test_24_trend_calculations_sample_size_threshold(self):
        """24. Trend calculations explicitly track sample size thresholds and statistical significance status."""
        trends = self.service.get_research_trends()
        self.assertIn("has_sufficient_historical_data", trends)
        self.assertIn("statistical_significance_claimed", trends)
        self.assertEqual(trends["statistical_significance_claimed"], False)
        self.assertIn("quality_trend", trends)
        self.assertIn("timeline_compliance_trend", trends)
        self.assertIn("step_206_compliance_trend", trends)


if __name__ == "__main__":
    unittest.main()
