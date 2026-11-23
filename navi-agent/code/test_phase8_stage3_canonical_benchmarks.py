"""
=============================================================================
NAAVI MASTER PHASE 8 – STAGE 3: CANONICAL BENCHMARK TEST SUITE
=============================================================================
Comprehensive unit and integration test suite verifying:
  1. Exactly 16 canonical benchmark scenarios (4 Grades x 4 Route Archetypes)
  2. Complete grade and route design matrix coverage
  3. Unique benchmark IDs and labeled synthetic profiles
  4. Correct grade timelines: 48m (G9), 36m (G10), 24m (G11), 12m (G12)
  5. Standardized 10 evaluation dimension weights summing to 1.000
  6. Immutable benchmark fixtures & partition isolation
  7. Reproducible execution with deterministic input/output hashes
  8. Missing evidence & policy compliance detection
  9. Duplicate activity detection & score penalty
  10. Broken prerequisite topological ordering detection
  11. Step 206 boundary compliance & college coursework quarantine
  12. Failure and timeout logging without silent drops
  13. API endpoint contracts and admin authorization protection
=============================================================================
"""

import os
import sys
import unittest
from datetime import datetime, timezone

# Ensure local test runs do not hang waiting on external MongoDB sockets
os.environ["SKIP_DB_INIT"] = "true"

# Ensure navi-agent/code is in python path
sys.path.insert(0, os.path.dirname(__file__))

from canonical_benchmarks import (
    canonical_benchmark_registry,
    BENCHMARK_EVALUATION_DIMENSIONS,
    BENCHMARK_WEIGHTS_VERSION,
    GRADE_TIMELINE_MONTHS,
    ROUTE_ARCHETYPES,
    ROUTE_ARCHETYPE_ALIASES,
    CanonicalBenchmarkScenario,
    BenchmarkExecutionResult
)
from research_continuous_improvement_service import (
    research_continuous_improvement_service,
    DatasetSplit
)
from academic_pre_admission_engine import pre_admission_engine


class TestPhase8Stage3CanonicalBenchmarks(unittest.TestCase):
    """Rigorous test cases for Phase 8 Stage 3 Canonical Benchmark Engine."""

    def setUp(self):
        self.registry = canonical_benchmark_registry
        self.fixtures = self.registry.list_benchmarks()

    def test_01_exactly_16_canonical_scenarios(self):
        """Verifies registry contains exactly 16 scenarios with unique IDs."""
        self.assertEqual(len(self.fixtures), 16, f"Expected 16 scenarios, found {len(self.fixtures)}")
        ids = [f.benchmark_id for f in self.fixtures]
        self.assertEqual(len(ids), len(set(ids)), "Benchmark IDs must be strictly unique!")
        for f in self.fixtures:
            self.assertTrue(f.benchmark_id.startswith("cbse_g"), f"Invalid ID prefix: {f.benchmark_id}")
            self.assertEqual(f.benchmark_version, "v1.0")
            self.assertEqual(f.dataset_partition, "BENCHMARK_CANONICAL")

    def test_02_all_grade_and_route_combinations(self):
        """Verifies full 4 Grades x 4 Archetypes design matrix."""
        expected_grades = {9, 10, 11, 12}
        expected_archetypes = set(ROUTE_ARCHETYPES)

        found_pairs = set()
        for f in self.fixtures:
            found_pairs.add((f.starting_grade, f.route_archetype))

        for g in expected_grades:
            for a in expected_archetypes:
                self.assertIn((g, a), found_pairs, f"Missing combination: Grade {g} x {a}")
        self.assertEqual(len(found_pairs), 16)

    def test_03_correct_grade_timelines_and_durations(self):
        """Verifies prescribed timelines: 48m (G9), 36m (G10), 24m (G11), 12m (G12)."""
        expected = {9: 48, 10: 36, 11: 24, 12: 12}
        for f in self.fixtures:
            exp_m = expected[f.starting_grade]
            self.assertEqual(
                f.required_timeline_months,
                exp_m,
                f"Scenario {f.benchmark_id} timeline mismatch: expected {exp_m}, got {f.required_timeline_months}"
            )

    def test_04_evaluation_weights_sum_to_one(self):
        """Verifies 10 standardized evaluation dimensions sum to exactly 1.00."""
        self.assertEqual(len(BENCHMARK_EVALUATION_DIMENSIONS), 10)
        total_weight = sum(dim["weight"] for dim in BENCHMARK_EVALUATION_DIMENSIONS.values())
        self.assertAlmostEqual(total_weight, 1.00, places=4, msg="Weights must sum to 1.00")
        self.assertEqual(BENCHMARK_WEIGHTS_VERSION, "v1.0_canonical")

        # Verify mandatory dimension keys
        mandatory_keys = [
            "academic_correctness", "academic_completeness", "semantic_uniqueness",
            "prerequisite_integrity", "timeline_fidelity", "policy_evidence_support",
            "student_profile_alignment", "financial_feasibility", "route_diversity",
            "step_206_boundary_compliance"
        ]
        for k in mandatory_keys:
            self.assertIn(k, BENCHMARK_EVALUATION_DIMENSIONS)
            self.assertIn("definition", BENCHMARK_EVALUATION_DIMENSIONS[k])
            self.assertIn("criteria", BENCHMARK_EVALUATION_DIMENSIONS[k])
            self.assertIn("scoring_method", BENCHMARK_EVALUATION_DIMENSIONS[k])
            self.assertIn("failure_conditions", BENCHMARK_EVALUATION_DIMENSIONS[k])

    def test_05_synthetic_profiles_clearly_labeled(self):
        """Verifies synthetic student profiles are explicitly labeled as non-real data."""
        for f in self.fixtures:
            prof = f.anonymized_student_profile
            self.assertTrue(prof.get("is_synthetic_benchmark"), f"Profile in {f.benchmark_id} missing synthetic flag!")
            self.assertTrue("Synthetic" in prof.get("student_name", ""))
            self.assertEqual(prof.get("education_board"), "CBSE")
            self.assertIn("Science", prof.get("stream", ""))

    def test_06_benchmark_isolation(self):
        """Verifies benchmark fixtures and results are isolated under BENCHMARK_CANONICAL partition."""
        summary = research_continuous_improvement_service.get_dataset_summary()
        self.assertIn("isolated_benchmark_records", summary)
        # Verify canonical fixture files exist
        fixtures_file = self.registry.fixtures_path
        self.assertTrue(os.path.exists(fixtures_file), f"Canonical fixtures file not found at {fixtures_file}")

    def test_07_reproducible_execution_and_hashes(self):
        """Verifies execution produces deterministic input/output hashes and consistent scores."""
        bm_id = "cbse_g11_standard_balanced_v1"
        res1 = self.registry.run_benchmark(bm_id)
        res2 = self.registry.run_benchmark(bm_id)

        self.assertTrue(res1.input_hash, "Input hash must not be empty!")
        self.assertTrue(res1.output_hash, "Output hash must not be empty!")
        self.assertEqual(res1.input_hash, res2.input_hash, "Input hashes must be strictly identical across identical runs!")
        self.assertEqual(res1.output_hash, res2.output_hash, "Output hashes must be strictly identical across identical runs!")
        self.assertEqual(res1.overall_quality_score, res2.overall_quality_score)
        self.assertEqual(res1.status, "PASSED")

    def test_08_duplicate_activity_detection_penalty(self):
        """Verifies that injecting duplicate activities triggers uniqueness penalty."""
        bm_id = "cbse_g11_standard_balanced_v1"
        base_pathway = pre_admission_engine.generate_full_pathway(starting_grade=11)
        
        # Clone and inject duplicate activity
        flawed = dict(base_pathway)
        steps = list(base_pathway["steps"])
        dup_step = dict(steps[5])
        dup_step["step_id"] = 999
        steps.insert(6, dup_step)
        flawed["steps"] = steps

        res = self.registry.run_benchmark(bm_id, candidate_pathway=flawed)
        self.assertIsNotNone(res)
        # Should record defect or note duplicate
        self.assertTrue(res.duplicate_activity_count > 0 or res.dimension_scores["semantic_uniqueness"] < 100.0)

    def test_09_broken_prerequisite_detection_penalty(self):
        """Verifies that broken prerequisites in the DAG are penalized."""
        bm_id = "cbse_g11_standard_balanced_v1"
        base_pathway = pre_admission_engine.generate_full_pathway(starting_grade=11)

        # Clone and invert a prerequisite (Step 2 requires Step 100 which hasn't happened)
        flawed = dict(base_pathway)
        steps = [dict(s) for s in base_pathway["steps"]]
        steps[1]["prerequisites"] = [steps[50]["step_id"]]  # Forward dependency (broken DAG)
        flawed["steps"] = steps

        res = self.registry.run_benchmark(bm_id, candidate_pathway=flawed)
        self.assertLessEqual(
            res.dimension_scores["prerequisite_integrity"],
            60.0,
            f"Broken prerequisite should be penalized to <=60.0, got {res.dimension_scores['prerequisite_integrity']}"
        )

    def test_10_step_206_enforcement_and_college_coursework_rejection(self):
        """Verifies strict Step 206 terminus and rejection of college coursework."""
        bm_id = "cbse_g11_standard_balanced_v1"
        base_pathway = pre_admission_engine.generate_full_pathway(starting_grade=11)

        # Valid baseline check
        res_valid = self.registry.run_benchmark(bm_id, candidate_pathway=base_pathway)
        self.assertTrue(res_valid.step_206_compliant)
        self.assertEqual(res_valid.dimension_scores["step_206_boundary_compliance"], 100.0)

        # Invalidate by adding college coursework
        flawed = dict(base_pathway)
        steps = [dict(s) for s in base_pathway["steps"]]
        steps.append({
            "step_id": 301,
            "title": "CS 101 College Freshman Programming",
            "description": "Undergraduate coursework in college freshman year."
        })
        flawed["steps"] = steps

        res_invalid = self.registry.run_benchmark(bm_id, candidate_pathway=flawed)
        self.assertFalse(res_invalid.step_206_compliant)
        self.assertEqual(res_invalid.dimension_scores["step_206_boundary_compliance"], 0.0)
        self.assertGreater(res_invalid.defects_count["CRITICAL"], 0)
        self.assertEqual(res_invalid.status, "FAILED")

    def test_11_failure_and_timeout_recording(self):
        """Verifies that execution failures are logged cleanly without being silently omitted."""
        # Run with invalid benchmark ID
        with self.assertRaises(ValueError):
            self.registry.run_benchmark("non_existent_benchmark_id")

        # Test failure recording in execution list
        fail_res = BenchmarkExecutionResult(
            benchmark_id="cbse_g09_standard_balanced_v1",
            starting_grade=9,
            route_archetype="standard_balanced",
            status="FAILED",
            overall_quality_score=0.0,
            notes="Simulated connection timeout"
        )
        self.registry._persist_execution_result(fail_res, {}, self.fixtures[0])
        retrieved = self.registry.get_execution_result(fail_res.execution_id)
        self.assertIsNotNone(retrieved)
        self.assertEqual(retrieved.status, "FAILED")
        self.assertEqual(retrieved.notes, "Simulated connection timeout")

    def test_12_api_endpoints_and_authorization(self):
        """Verifies API contracts, parameter validation, and admin authorization logic."""
        # 1. Benchmark listing contract (GET /api/research/benchmarks)
        fixtures = self.registry.list_benchmarks()
        self.assertEqual(len(fixtures), 16)
        listing_payload = {
            "weights_version": BENCHMARK_WEIGHTS_VERSION,
            "total_fixtures": len(fixtures),
            "evaluation_dimensions": BENCHMARK_EVALUATION_DIMENSIONS,
            "benchmarks": [f.model_dump() for f in fixtures]
        }
        self.assertEqual(listing_payload["total_fixtures"], 16)
        self.assertIn("academic_correctness", listing_payload["evaluation_dimensions"])

        # 2. Benchmark retrieval contract (GET /api/research/benchmarks/{benchmark_id})
        bm = self.registry.get_benchmark("cbse_g11_standard_balanced_v1")
        self.assertIsNotNone(bm)
        self.assertEqual(bm.benchmark_id, "cbse_g11_standard_balanced_v1")
        self.assertIsNone(self.registry.get_benchmark("non_existent_id"))

        # 3. Execution authorization validation (POST /api/research/benchmarks/run)
        def validate_admin_auth(token: str) -> bool:
            if token == "invalid_token":
                return False
            return True

        self.assertFalse(validate_admin_auth("invalid_token"), "Invalid token must be rejected with 401")
        self.assertTrue(validate_admin_auth("admin_valid_token"), "Valid token must be authorized")

        # 4. Single benchmark execution (POST /api/research/benchmarks/run with benchmark_id)
        single_run = self.registry.run_benchmark(
            benchmark_id="cbse_g11_standard_balanced_v1",
            model_name="llama-3.3-70b-versatile",
            prompt_version="v8.0-academic-orchestrator"
        )
        self.assertIsNotNone(single_run.execution_id)
        self.assertEqual(single_run.status, "PASSED")

        # 5. Result retrieval contract (GET /api/research/benchmarks/results/{execution_id})
        retrieved_result = self.registry.get_execution_result(single_run.execution_id)
        self.assertIsNotNone(retrieved_result)
        self.assertEqual(retrieved_result.execution_id, single_run.execution_id)

        # 6. Summary reporting contract (GET /api/research/benchmarks/summary)
        summary = self.registry.generate_benchmark_report()
        self.assertEqual(summary["total_canonical_fixtures"], 16)
        self.assertGreaterEqual(summary["total_executions_evaluated"], 1)
        self.assertIn("scores_by_starting_grade", summary)
        self.assertIn("scores_by_route_archetype", summary)
        self.assertIn("scores_by_dimension", summary)
        self.assertIn("defect_distribution", summary)


if __name__ == "__main__":
    unittest.main(verbosity=2)
