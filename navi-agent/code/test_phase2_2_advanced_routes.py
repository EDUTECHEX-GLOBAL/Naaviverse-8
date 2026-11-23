"""
=============================================================================
NAAVI PHASE 2.2 ADVANCED ACADEMIC ROUTE ENGINE TEST SUITE
=============================================================================
Exhaustive verification of Phase 2.2 deliverables:
1. Normalized Student Profile parser & data contracts
2. Verified Institutional Policies (UC Irvine, Purdue, ASU) & Articulations
3. Dynamic Route Feasibility (1-4 routes, zero fabrication on workload constraint)
4. Synthesis across all 4 school grades (9, 10, 11, 12) ending at US admission
5. Personalized 3-stage ranking (Budget -> Budget #1, Early Action -> Speed #1, STEM -> Honors #1)
6. Independent Observer evaluation per candidate route
7. DAG topology validation, acyclicity, and workload constraints
8. Route comparison matrix contract
=============================================================================
"""

import unittest
from institutional_policy_registry import (
    InstitutionalPolicyRegistry,
    RouteAvailabilityStatus,
    RouteType,
    institutional_policy_registry
)
from student_profile_model import (
    NormalizedStudentProfile,
    normalize_student_profile
)
from multi_route_engine import MultiRouteAlternativeEngine, multi_route_engine
from route_ranking_engine import route_ranking_engine
from academic_graph_router import academic_graph_router
from academic_pre_admission_engine import pre_admission_engine, is_pre_admission_scope
from observer_agent import observer_agent


class TestPhase2AdvancedRoutes(unittest.TestCase):

    def setUp(self):
        self.registry = institutional_policy_registry
        self.engine = multi_route_engine
        self.ranking = route_ranking_engine

    def test_01_normalized_student_profile_contract(self):
        """Verifies profile normalization without fabricating missing test scores."""
        raw = {
            "current_grade": 11,
            "board": "CBSE",
            "stream": "PCM + CS",
            "weeklyAvailableHours": 22,
            "financial_tier": "low_cost",
            "timing": "early_action",
            "targetUniversity": "University of California, Irvine"
        }
        norm = normalize_student_profile(
            raw,
            current_position="Grade 11 CBSE Science (PCM+CS)",
            target_goal="B.S. in Computer Science at University of California, Irvine"
        )
        self.assertEqual(norm.current_grade, 11)
        self.assertEqual(norm.education_board, "CBSE")
        self.assertEqual(norm.financial_constraint_tier, "low_cost")
        self.assertEqual(norm.weekly_study_availability_hours, 22.0)
        self.assertEqual(norm.application_timing, "early_action")
        self.assertIn("University of California, Irvine", norm.target_universities)
        self.assertIsNone(norm.subject_performance)

    def test_02_institutional_policies_uci_purdue_asu(self):
        """Verifies policy registry seeds for UC Irvine, Purdue, and ASU."""
        p_uci = self.registry.resolve_institution_policy("UC Irvine")
        self.assertEqual(p_uci.institution_id, "inst_uc_irvine_usa")
        self.assertEqual(p_uci.institution_name, "University of California, Irvine")
        self.assertFalse(p_uci.accepts_clep) # UC does not accept CLEP
        self.assertIn("A-G", p_uci.policy_notes)

        p_purdue = self.registry.resolve_institution_policy("Purdue")
        self.assertEqual(p_purdue.institution_id, "inst_purdue_usa")
        self.assertEqual(p_purdue.institution_name, "Purdue University")
        self.assertIn("Direct-admit", p_purdue.policy_notes)

        p_asu = self.registry.resolve_institution_policy("ASU")
        self.assertEqual(p_asu.institution_id, "inst_asu_usa")
        self.assertEqual(p_asu.institution_name, "Arizona State University")
        self.assertTrue(p_asu.accepts_clep)

    def test_03_evidence_backed_substitutions_lookup(self):
        """Verifies confirmed substitution rules for UCI."""
        sub_early = self.registry.get_substitution_by_id("sub_uci_early_action_readiness")
        self.assertIsNotNone(sub_early)
        self.assertEqual(sub_early.target_institution, "University of California, Irvine")
        self.assertEqual(sub_early.substitute_code, "UCI-PIQ-SUMMER-SPRINT")

        sub_budget = self.registry.get_substitution_by_id("sub_uci_budget_zero_cost")
        self.assertIsNotNone(sub_budget)
        self.assertIn("Free", sub_budget.substitute_title)

        sub_honors = self.registry.get_substitution_by_id("sub_uci_ics_honors_portfolio")
        self.assertIsNotNone(sub_honors)
        self.assertIn("USACO", sub_honors.minimum_grade_or_score)

    def test_04_dynamic_route_availability_workload_capping(self):
        """
        When student study availability is restricted to 12 hrs/week, Speed-Optimized
        and Depth & Honors must be marked UNAVAILABLE_WORKLOAD_CONSTRAINT with explicit
        rationales. Only Standard and Budget should be feasible.
        """
        resp = self.engine.generate_multi_routes(
            current_position="Grade 11 CBSE Science (PCM+CS)",
            target_goal="B.S. in Computer Science at University of California, Irvine",
            profile={"current_grade": 11, "weekly_study_availability_hours": 12.0}
        )
        self.assertEqual(resp.feasible_routes_count, 2)
        self.assertEqual(len(resp.available_routes), 2)
        self.assertIn("standard_balanced", resp.available_routes)
        self.assertIn("budget_optimized", resp.available_routes)

        self.assertIn("speed_optimized", resp.unavailable_routes)
        self.assertIn("depth_honors", resp.unavailable_routes)
        self.assertEqual(
            resp.unavailable_routes["speed_optimized"].availability_status,
            RouteAvailabilityStatus.UNAVAILABLE_WORKLOAD_CONSTRAINT
        )
        self.assertIn("15 study hours/week", resp.unavailable_routes["speed_optimized"].infeasibility_rationale)
        self.assertIn("18 study hours/week", resp.unavailable_routes["depth_honors"].infeasibility_rationale)

    def test_05_all_four_starting_grades_synthesis(self):
        """Verifies route synthesis across Grades 9, 10, 11, and 12 ending at US admission."""
        grade_expectations = {
            9: {"std_dur": 48.0, "spd_dur": 44.0, "steps_min": 240},
            10: {"std_dur": 36.0, "spd_dur": 32.0, "steps_min": 220},
            11: {"std_dur": 24.0, "spd_dur": 20.0, "steps_min": 200},
            12: {"std_dur": 12.0, "spd_dur": 10.0, "steps_min": 190}
        }
        for grade, exp in grade_expectations.items():
            resp = self.engine.generate_multi_routes(
                current_position=f"Grade {grade} CBSE Science (PCM+CS)",
                target_goal="B.S. in Computer Science at University of California, Irvine",
                profile={"current_grade": grade, "weekly_study_availability_hours": 20.0}
            )
            self.assertEqual(resp.feasible_routes_count, 4)
            std = resp.available_routes["standard_balanced"]
            spd = resp.available_routes["speed_optimized"]
            bgt = resp.available_routes["budget_optimized"]
            hnr = resp.available_routes["depth_honors"]

            self.assertEqual(std.duration_months, exp["std_dur"])
            self.assertEqual(spd.duration_months, exp["spd_dur"])
            self.assertEqual(bgt.duration_months, exp["std_dur"])
            self.assertEqual(hnr.duration_months, exp["std_dur"])

            self.assertGreaterEqual(std.activity_count, exp["steps_min"])
            # Verify finish line terminates at visa/pre-departure
            last_step = std.graph_data["nodes"][f"step_{std.activity_count}"]["title"]
            self.assertTrue(
                any(k in last_step.lower() for k in ["visa", "forex", "packing", "pre-departure", "i-20", "sevis"]),
                f"Grade {grade} path did not terminate at pre-departure! Last step: {last_step}"
            )

    def test_06_personalized_ranking_scenarios(self):
        """Verifies utility ranking produces distinct #1 recommendations matching student profiles."""
        # Scenario A: Budget-constrained student
        resp_a = self.engine.generate_multi_routes(
            current_position="Grade 11 CBSE Science (PCM+CS)",
            target_goal="B.S. in Computer Science at University of California, Irvine",
            profile={"current_grade": 11, "financial_constraint_tier": "low_cost", "weekly_study_availability_hours": 20.0}
        )
        self.assertEqual(resp_a.recommended_route_type, "budget_optimized")

        # Scenario B: Early Action applicant
        resp_b = self.engine.generate_multi_routes(
            current_position="Grade 11 CBSE Science (PCM+CS)",
            target_goal="B.S. in Computer Science at University of California, Irvine",
            profile={"current_grade": 11, "application_timing": "early_action", "weekly_study_availability_hours": 22.0}
        )
        self.assertEqual(resp_b.recommended_route_type, "speed_optimized")

        # Scenario C: STEM Honors student
        resp_c = self.engine.generate_multi_routes(
            current_position="Grade 11 CBSE Science (PCM+CS)",
            target_goal="B.S. in Computer Science at University of California, Irvine",
            profile={
                "current_grade": 11,
                "extracurricular_interests": ["competitive_programming", "usaco"],
                "weekly_study_availability_hours": 25.0
            }
        )
        self.assertEqual(resp_c.recommended_route_type, "depth_honors")

    def test_07_independent_observer_evaluation_per_route(self):
        """Verifies every candidate route has an independent Observer evaluation score and findings."""
        resp = self.engine.generate_multi_routes(
            current_position="Grade 11 CBSE Science (PCM+CS)",
            target_goal="B.S. in Computer Science at University of California, Irvine",
            profile={"current_grade": 11, "weekly_study_availability_hours": 20.0}
        )
        for r_key, r_opt in resp.available_routes.items():
            self.assertGreaterEqual(r_opt.observer_score, 90.0)
            self.assertIsInstance(r_opt.advantages, list)
            self.assertGreaterEqual(len(r_opt.advantages), 1)
            self.assertIsInstance(r_opt.disadvantages, list)
            self.assertGreaterEqual(len(r_opt.disadvantages), 1)

    def test_08_dag_acyclicity_and_topological_validity(self):
        """Verifies that all 4 generated route graphs are strictly acyclic DAGs."""
        resp = self.engine.generate_multi_routes(
            current_position="Grade 11 CBSE Science (PCM+CS)",
            target_goal="B.S. in Computer Science at University of California, Irvine",
            profile={"current_grade": 11, "weekly_study_availability_hours": 20.0}
        )
        for r_key, r_opt in resp.available_routes.items():
            g_data = r_opt.graph_data
            self.assertIsNotNone(g_data)
            val = g_data.get("validation_report") or {}
            self.assertTrue(val.get("is_valid_dag"))
            self.assertFalse(val.get("has_cycles"))
            self.assertEqual(len(val.get("cycle_paths", [])), 0)


if __name__ == "__main__":
    unittest.main()

