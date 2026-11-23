"""
=============================================================================
NAAVI MASTER PHASE 3: INTELLIGENT PLANNING ENGINE COMPREHENSIVE TEST SUITE
=============================================================================
Validates all 15 acceptance criteria specified in Master Phase 3:
1. Correct goal interpretation.
2. Student profile-based route generation.
3. Missing profile information handling without fabrication.
4. Academic eligibility validation against verified institutional policy.
5. Prerequisite validation and DAG dependency integrity.
6. Budget-based route decisions and financial feasibility.
7. Timeline-based route decisions and authoritative duration enforcement.
8. Multiple route differentiation and structural divergence.
9. Route ranking (Pareto frontier and goal-dependent MAUT utility).
10. Route explanations distinguishing verified requirements from estimates.
11. Route switching integration.
12. Completed activity preservation and history immutability.
13. Observer Agent validation across academic dimensions.
14. Invalid route rejection (Observer score < 75 or critical flaws).
15. End-to-end orchestrator execution from intake to pre-departure terminus.
=============================================================================
"""

import copy
import time
import unittest
from typing import Any, Dict, List, Optional

from path_planning_orchestrator import (
    PathPlanningOrchestrator,
    StudentPlanningRequest,
    InterpretedStudentPosition,
    InstitutionalPolicySummary,
    OrchestratedPlanningResult,
    path_planning_orchestrator
)
from institutional_policy_registry import RouteType, RouteAvailabilityStatus
from student_progress_model import ActivityStatus
from student_progress_service import student_progress_service
from adaptive_replanning_engine import adaptive_replanning_engine, ReplanTriggerType
from observer_agent import observer_agent


def run_coro(coro):
    """Deterministic coroutine runner for synchronous test harnesses."""
    try:
        gen = coro.__await__()
        return next(gen)
    except StopIteration as si:
        return si.value


class TestPhase3IntelligentPlanningEngine(unittest.TestCase):
    """15 Comprehensive acceptance tests for Master Phase 3 Intelligent Planning Engine."""

    def setUp(self):
        self.orchestrator = path_planning_orchestrator

    # ─── TEST 01: CORRECT GOAL INTERPRETATION ────────────────────────────────
    def test_01_correct_goal_interpretation(self):
        """Verifies interpretation of student grade, board, stream, university, and major."""
        test_cases = [
            ("Grade 9 CBSE Science student", "B.S. in Computer Science at UC Irvine", 9, "University of California, Irvine (UC Irvine)", 48),
            ("Class 10 CBSE PCM + Computer Science", "Bachelor in CS at UC Berkeley", 10, "University of California, Berkeley", 36),
            ("Grade 11 CBSE Science", "B.S. Computer Science at Purdue University", 11, "Purdue University", 24),
            ("Class 12 CBSE PCM", "Undergraduate CS at Arizona State University", 12, "Arizona State University", 12),
        ]

        for curr, goal, expected_grade, expected_inst, expected_months in test_cases:
            req = StudentPlanningRequest(current_position=curr, target_goal=goal)
            interpreted = self.orchestrator.interpret_and_normalize_student_goal(req)

            self.assertEqual(interpreted.starting_grade, expected_grade)
            self.assertEqual(interpreted.education_board, "CBSE")
            self.assertEqual(interpreted.stream, "Science (PCM + Computer Science)")
            self.assertEqual(interpreted.target_major, "Computer Science")
            self.assertEqual(interpreted.target_degree_level, "Bachelor of Science")
            self.assertEqual(interpreted.target_country, "USA")
            self.assertEqual(interpreted.authoritative_timeline_months, expected_months)
            self.assertIn(str(expected_months), interpreted.authoritative_timeline_display)

    # ─── TEST 02: STUDENT PROFILE-BASED ROUTE GENERATION ────────────────────
    def test_02_student_profile_based_route_generation(self):
        """Verifies route synthesis is personalized to the student's profile."""
        req = StudentPlanningRequest(
            current_position="Grade 11 CBSE Science PCM + CS",
            target_goal="B.S. in Computer Science at UC Irvine",
            current_grade=11,
            available_study_hours=20.0,
            available_budget_usd=70000.0
        )
        plan: OrchestratedPlanningResult = run_coro(self.orchestrator.plan_academic_journey(req))

        self.assertIsNotNone(plan.planning_id)
        self.assertGreaterEqual(len(plan.available_routes), 2)
        self.assertIn("standard_balanced", plan.available_routes)
        self.assertEqual(plan.student_position.starting_grade, 11)
        self.assertEqual(plan.student_position.authoritative_timeline_months, 24)

    # ─── TEST 03: MISSING PROFILE INFORMATION ────────────────────────────────
    def test_03_missing_profile_information(self):
        """Verifies missing fields are documented transparently without fabricating data."""
        # Intentionally omit budget, study hours, and subject performance
        req = StudentPlanningRequest(
            current_position="Grade 10 CBSE Science",
            target_goal="B.S. in Computer Science at Purdue University"
        )
        interpreted = self.orchestrator.interpret_and_normalize_student_goal(req)

        self.assertFalse(interpreted.is_budget_provided)
        self.assertFalse(interpreted.is_hours_provided)
        self.assertFalse(interpreted.is_subject_scores_provided)

        # Assumptions made must be explicit
        self.assertGreaterEqual(len(interpreted.assumptions_made), 2)
        self.assertIn("available_budget_usd", interpreted.missing_critical_fields)
        self.assertIn("available_study_hours", interpreted.missing_critical_fields)
        self.assertIn("subject_performance", interpreted.missing_critical_fields)

        # User-facing information requests must be formulated
        self.assertGreaterEqual(len(interpreted.information_requests), 2)
        budget_req = any("budget" in r.lower() for r in interpreted.information_requests)
        self.assertTrue(budget_req, "Should prompt for budget ceiling without inventing capacity.")

    # ─── TEST 04: ACADEMIC ELIGIBILITY VALIDATION ────────────────────────────
    def test_04_academic_eligibility_validation(self):
        """Verifies institutional eligibility and testing rules are accurately loaded."""
        # 1. UC Irvine: Strictly Test-Free
        policy_uci = self.orchestrator.load_institutional_policy_evidence("UC Irvine")
        self.assertEqual(policy_uci.testing_policy_type, "TEST_FREE")
        self.assertEqual(policy_uci.deadline_type, "STRICT_WINDOW")
        self.assertIn("Test-Free", policy_uci.testing_summary)

        # 2. Purdue: Mandatory SAT/ACT
        policy_purdue = self.orchestrator.load_institutional_policy_evidence("Purdue University")
        self.assertEqual(policy_purdue.testing_policy_type, "TEST_REQUIRED")
        self.assertEqual(policy_purdue.deadline_type, "EARLY_ACTION_PRIORITY")
        self.assertIn("Mandatory", policy_purdue.testing_summary)

        # 3. Arizona State: Test-Flexible
        policy_asu = self.orchestrator.load_institutional_policy_evidence("Arizona State University")
        self.assertEqual(policy_asu.testing_policy_type, "TEST_FLEXIBLE")
        self.assertEqual(policy_asu.deadline_type, "ROLLING")

    # ─── TEST 05: PREREQUISITE VALIDATION ────────────────────────────────────
    def test_05_prerequisite_validation(self):
        """Verifies topological order, acyclic dependencies, and prerequisite validity."""
        req = StudentPlanningRequest(
            current_position="Grade 11 CBSE Science PCM + CS",
            target_goal="B.S. in Computer Science at UC Irvine"
        )
        plan: OrchestratedPlanningResult = run_coro(self.orchestrator.plan_academic_journey(req))

        roadmap = plan.active_roadmap
        self.assertIsNotNone(roadmap)
        steps = roadmap.get("steps") or []
        self.assertGreaterEqual(len(steps), 50)

        step_id_to_index = {}
        for idx, s in enumerate(steps):
            s_id = s.get("id") or s.get("step_id")
            step_id_to_index[s_id] = idx

        # Every prerequisite must strictly precede the dependent step in index order
        prereq_checks = 0
        for idx, s in enumerate(steps):
            prereqs = s.get("prerequisites") or []
            for p in prereqs:
                if p in step_id_to_index:
                    p_idx = step_id_to_index[p]
                    self.assertLess(p_idx, idx, f"Prerequisite step {p} (idx {p_idx}) must precede step {s.get('id')} (idx {idx})")
                    prereq_checks += 1
        self.assertGreater(prereq_checks, 0)

    # ─── TEST 06: BUDGET-BASED ROUTE DECISIONS ───────────────────────────────
    def test_06_budget_based_route_decisions(self):
        """Verifies route ranking prioritizes budget-optimized routes when budget is constrained."""
        # Low-budget student
        req = StudentPlanningRequest(
            current_position="Grade 11 CBSE Science",
            target_goal="B.S. in Computer Science at Arizona State University",
            available_budget_usd=25000.0,
            financial_constraint_tier="low_cost"
        )
        plan: OrchestratedPlanningResult = run_coro(self.orchestrator.plan_academic_journey(req))

        # Budget-optimized track should be recommended or in top 2
        top_route_key = plan.recommended_route_type
        self.assertIn(top_route_key, ["budget_optimized", "standard_balanced"])
        budget_route = plan.available_routes.get("budget_optimized")
        self.assertIsNotNone(budget_route)
        combined_text = (budget_route.pedagogical_strategy + " " + budget_route.route_tagline + " " + budget_route.trade_offs_summary).lower()
        self.assertTrue(any(k in combined_text for k in ["budget", "cost", "scholarship", "transfer", "articulation", "low-cost", "partner", "fee"]))

    # ─── TEST 07: TIMELINE-BASED ROUTE DECISIONS ─────────────────────────────
    def test_07_timeline_based_route_decisions(self):
        """Verifies timeline constraints and unavailable route handling for Grade 12."""
        # Grade 12 student: speed-optimized route must be marked UNAVAILABLE
        req = StudentPlanningRequest(
            current_position="Grade 12 CBSE Science",
            target_goal="B.S. in Computer Science at UC Irvine",
            current_grade=12,
            available_study_hours=15.0
        )
        plan: OrchestratedPlanningResult = run_coro(self.orchestrator.plan_academic_journey(req))

        self.assertEqual(plan.student_position.authoritative_timeline_months, 12)
        # Speed-optimized should be unavailable because Grade 12 is already a compressed sprint
        self.assertIn("speed_optimized", plan.unavailable_routes)
        unavail = plan.unavailable_routes["speed_optimized"]
        self.assertEqual(unavail.availability_status, "UNAVAILABLE")
        self.assertIsNotNone(unavail.infeasibility_rationale)
        self.assertTrue("Board" in unavail.infeasibility_rationale or "12" in unavail.infeasibility_rationale)

    # ─── TEST 08: MULTIPLE ROUTE DIFFERENTIATION ─────────────────────────────
    def test_08_multiple_route_differentiation(self):
        """Verifies generated routes exhibit authentic pedagogical and structural differentiation."""
        req = StudentPlanningRequest(
            current_position="Grade 10 CBSE Science",
            target_goal="B.S. in Computer Science at UC Berkeley",
            available_study_hours=22.0
        )
        plan: OrchestratedPlanningResult = run_coro(self.orchestrator.plan_academic_journey(req))

        avail = plan.available_routes
        self.assertGreaterEqual(len(avail), 2)

        # Compare titles, pedagogical strategies, and trade-offs
        route_strategies = set(r.pedagogical_strategy for r in avail.values())
        self.assertEqual(len(route_strategies), len(avail), "Each route must have a distinct pedagogical strategy.")

    # ─── TEST 09: ROUTE RANKING ──────────────────────────────────────────────
    def test_09_route_ranking(self):
        """Verifies Pareto dominance and Multi-Attribute Utility ranking."""
        req = StudentPlanningRequest(
            current_position="Grade 11 CBSE Science",
            target_goal="B.S. in Computer Science at UC Irvine",
            available_study_hours=24.0, # High availability favoring Depth & Honors
            available_budget_usd=80000.0
        )
        plan: OrchestratedPlanningResult = run_coro(self.orchestrator.plan_academic_journey(req))

        # Check ranking order
        self.assertGreater(len(plan.ranking_order), 0)
        # Utility scores must be sorted in descending order
        scores = [score for _, score in plan.ranking_order]
        self.assertEqual(scores, sorted(scores, reverse=True))

        # Recommended route must be the #1 ranked route
        top_ranked = plan.ranking_order[0][0]
        self.assertEqual(plan.recommended_route_type, top_ranked)

    # ─── TEST 10: ROUTE EXPLANATIONS ─────────────────────────────────────────
    def test_10_route_explanations(self):
        """Verifies route explanations distinguish verified requirements from recommendations."""
        req = StudentPlanningRequest(
            current_position="Grade 11 CBSE Science",
            target_goal="B.S. in Computer Science at UC Irvine"
        )
        plan: OrchestratedPlanningResult = run_coro(self.orchestrator.plan_academic_journey(req))

        for r_key, r_exp in plan.available_routes.items():
            # Verified requirements must exist
            self.assertGreaterEqual(len(r_exp.verified_university_requirements), 3)
            has_testing_req = any("test" in r.lower() for r in r_exp.verified_university_requirements)
            self.assertTrue(has_testing_req)

            # Estimates and recommendations must exist
            self.assertGreaterEqual(len(r_exp.estimates_and_recommendations), 2)
            has_tuition_est = any("tuition" in r.lower() or "cost" in r.lower() for r in r_exp.estimates_and_recommendations)
            self.assertTrue(has_tuition_est)

            # Cost assumptions must be explicitly detailed
            self.assertGreaterEqual(len(r_exp.cost_assumptions), 2)

            # Major milestones must span from Diagnostic to Pre-Departure
            self.assertGreaterEqual(len(r_exp.major_milestones), 5)

    # ─── TEST 11: ROUTE SWITCHING ────────────────────────────────────────────
    def test_11_route_switching(self):
        """Verifies orchestrator route switching integration and diff calculation."""
        # 1. Generate initial plan
        req = StudentPlanningRequest(
            current_position="Grade 11 CBSE Science",
            target_goal="B.S. in Computer Science at UC Irvine",
            available_study_hours=20.0
        )
        plan: OrchestratedPlanningResult = run_coro(self.orchestrator.plan_academic_journey(req))
        path_id = plan.persisted_path_id or "test_path_switch_11"

        # 2. Switch route from standard_balanced to budget_optimized
        switch_res = run_coro(self.orchestrator.switch_route(
            path_id=path_id,
            target_route_type="budget_optimized",
            student_reason="Family decided to prioritize scholarship and budget-optimized pathways",
            roadmap_data=plan.active_roadmap
        ))

        self.assertTrue(switch_res.get("success"), f"Route switch failed: {switch_res}")
        self.assertEqual(switch_res.get("new_active_route"), "budget_optimized")
        self.assertIn("activity_diff", switch_res)
        self.assertIn("retained_completed_activities_count", switch_res)

    # ─── TEST 12: COMPLETED ACTIVITY PRESERVATION ────────────────────────────
    def test_12_completed_activity_preservation(self):
        """Verifies that completed steps are strictly immutable anchors during a route switch."""
        path_id = "test_path_immutability_12"

        # Initialize progress with base roadmap
        base_rm = self.orchestrator.pre_admission_engine.generate_full_pathway(11, "UC Irvine", "Computer Science")
        doc = run_coro(student_progress_service.get_or_initialize_progress(path_id, base_rm))

        # Mark first 4 activities as completed
        steps = base_rm.get("steps") or []
        completed_ids = []
        for s in steps[:4]:
            s_id = str(s.get("id"))
            completed_ids.append(s_id)
            run_coro(student_progress_service.update_activity_progress(
                path_id=path_id,
                activity_id=s_id,
                status=ActivityStatus.COMPLETED,
                roadmap_data=base_rm
            ))

        # Now perform route switch to depth_honors
        switch_res = run_coro(self.orchestrator.switch_route(
            path_id=path_id,
            target_route_type="depth_honors",
            student_reason="Student decided to pursue competitive honors research track",
            roadmap_data=base_rm
        ))

        self.assertTrue(switch_res.get("success"))
        # All 4 completed activities must be retained
        retained = switch_res.get("activity_diff", {}).get("retained_step_ids", [])
        for cid in completed_ids:
            self.assertIn(cid, retained, f"Completed step {cid} was not preserved during route switch!")

    # ─── TEST 13: OBSERVER VALIDATION ────────────────────────────────────────
    def test_13_observer_validation(self):
        """Verifies that all available routes pass Observer audit without critical issues."""
        req = StudentPlanningRequest(
            current_position="Grade 11 CBSE Science",
            target_goal="B.S. in Computer Science at UC Irvine"
        )
        plan: OrchestratedPlanningResult = run_coro(self.orchestrator.plan_academic_journey(req))

        for r_key, r_exp in plan.available_routes.items():
            self.assertGreaterEqual(r_exp.observer_score, 80.0, f"Route {r_key} scored below acceptable threshold: {r_exp.observer_score}")

    # ─── TEST 14: INVALID ROUTE REJECTION ────────────────────────────────────
    def test_14_invalid_route_rejection(self):
        """Verifies that candidate routes with critical flaws are rejected and never recommended."""
        # Intentionally create an invalid candidate route with impossible workload and cyclic dependency
        fake_route = copy.deepcopy(self.orchestrator.route_engine.generate_multi_routes(
            "Grade 11 CBSE Science", "B.S. CS at UC Irvine"
        ).available_routes["standard_balanced"])

        # Inject severe flaws into this route
        fake_route.route_title = "Corrupted Defective Track"
        fake_route.observer_score = 45.0  # Failing score
        fake_route.key_risks = ["Contains college degree coursework", "Cyclic prerequisite cycle detected"]

        # Run validation and observer gate
        mock_routes = {"defective_route": fake_route}
        student_pos = self.orchestrator.interpret_and_normalize_student_goal(
            StudentPlanningRequest(current_position="Grade 11 CBSE Science", target_goal="UC Irvine")
        )
        policy_sum = self.orchestrator.load_institutional_policy_evidence("UC Irvine")

        # Mock observer returning a failing audit
        orig_observe = observer_agent.observe_multi_routes
        observer_agent.observe_multi_routes = lambda *args, **kwargs: {
            "defective_route": {"overall_quality_score": 45.0, "critical_issues": ["Severe prerequisite cycle detected"]}
        }
        try:
            _, _, valid_avail, rejected = self.orchestrator.run_validation_and_observer_gates(
                available_routes=mock_routes,
                student=student_pos,
                policy=policy_sum
            )
            # Defective route must be rejected
            self.assertNotIn("defective_route", valid_avail)
            self.assertIn("defective_route", rejected)
            self.assertEqual(rejected["defective_route"].availability_status, RouteAvailabilityStatus.UNAVAILABLE_INSTITUTIONAL_POLICY)
            self.assertIn("Observer Quality Reject", rejected["defective_route"].infeasibility_rationale)
        finally:
            observer_agent.observe_multi_routes = orig_observe

    # ─── TEST 15: END-TO-END ORCHESTRATOR EXECUTION ──────────────────────────
    def test_15_end_to_end_orchestrator_execution(self):
        """Verifies end-to-end execution from raw user input to pre-departure terminus."""
        req = StudentPlanningRequest(
            current_position="Grade 11 CBSE Science (PCM + Computer Science)",
            target_goal="B.S. in Computer Science at University of California, Irvine (UC Irvine)",
            student_email="aditya.sharma@gmail.com",
            available_study_hours=20.0,
            available_budget_usd=70000.0,
            subject_performance={"Mathematics": 92.0, "Physics": 88.0, "Chemistry": 85.0, "Computer Science": 96.0}
        )

        t0 = time.perf_counter()
        plan: OrchestratedPlanningResult = run_coro(self.orchestrator.plan_academic_journey(req))
        elapsed_ms = (time.perf_counter() - t0) * 1000

        # Assertions
        self.assertIsNotNone(plan.planning_id)
        self.assertEqual(plan.student_position.starting_grade, 11)
        self.assertEqual(plan.student_position.authoritative_timeline_months, 24)
        self.assertEqual(plan.institutional_policy.testing_policy_type, "TEST_FREE")

        # Active roadmap verification
        rm = plan.active_roadmap
        self.assertIsNotNone(rm)
        steps = rm.get("steps") or []
        self.assertGreaterEqual(len(steps), 200)

        # Initial step: Diagnostic CBSE marksheet evaluation
        first_step = steps[0].get("title", "").lower()
        self.assertTrue(any(k in first_step for k in ["review", "transcript", "diagnostic", "marks", "profile"]))

        # Terminus step: Pre-departure forex card, health insurance, packing
        last_step = steps[-1].get("title", "").lower()
        self.assertTrue(any(k in last_step for k in ["forex", "packing", "insurance", "pre-departure", "checklist"]))

        # Zero college coursework leakage
        all_titles = " ".join([s.get("title", "") for s in steps]).lower()
        self.assertNotIn("cs 101", all_titles)
        self.assertNotIn("data structures and algorithms (undergraduate course)", all_titles)
        self.assertNotIn("master's thesis", all_titles)

        print(f"\n[Test 15 Execution] Planned {len(steps)} activities across {len(plan.available_routes)} routes in {elapsed_ms:.2f} ms.")


if __name__ == "__main__":
    unittest.main(verbosity=2)
