"""
=============================================================================
NAAVI MULTI-ROUTE ALTERNATIVE ENGINE TEST SUITE
=============================================================================
Tests dynamic availability, evidence-based substitutions, multidimensional
workload scheduling, Pareto analysis, goal-dependent ranking, and persistence.
=============================================================================
"""

import unittest
from institutional_policy_registry import (
    InstitutionalPolicyRegistry,
    RouteAvailabilityStatus,
    RouteType,
    institutional_policy_registry
)
from multi_route_engine import MultiRouteAlternativeEngine, multi_route_engine
from route_ranking_engine import RouteRankingEngine, route_ranking_engine


class TestMultiRouteAlternativeEngine(unittest.TestCase):

    def setUp(self):
        self.registry = institutional_policy_registry
        self.engine = multi_route_engine
        self.ranking = route_ranking_engine

    def test_01_institutional_policy_resolution(self):
        """Verifies policy resolution for UK Russell Group, US Public R1, and Global."""
        p_uom = self.registry.resolve_institution_policy("University of Manchester")
        self.assertEqual(p_uom.country, "UK")
        self.assertFalse(p_uom.accepts_clep)
        self.assertFalse(p_uom.formal_2plus2_articulation)

        p_cal = self.registry.resolve_institution_policy("UC Berkeley")
        self.assertEqual(p_cal.country, "USA")
        self.assertTrue(p_cal.accepts_ap)
        self.assertTrue(p_cal.formal_2plus2_articulation)

        p_gen = self.registry.resolve_institution_policy("Unknown University")
        self.assertEqual(p_gen.institution_id, "inst_general_accredited")

    def test_02_dynamic_availability_uk_selective_institution(self):
        """
        UK Russell Group (University of Manchester) disallows CLEP & 2+2 transfer.
        Engine must return 2 feasible routes (Standard, Honors) and 2 unavailable
        routes with explicit evidence rationales. Zero fabrication.
        """
        resp = self.engine.generate_multi_routes(
            current_position="Grade 11 CBSE, Hyderabad",
            target_goal="Bachelor's in Computer Science at University of Manchester",
            profile={"weeklyAvailableHours": 25.0}
        )

        self.assertEqual(resp.target_institution, "University of Manchester")
        self.assertEqual(resp.total_routes_evaluated, 4)
        self.assertEqual(resp.feasible_routes_count, 2)

        # Standard and Honors must be available
        self.assertIn("standard_balanced", resp.available_routes)
        self.assertIn("depth_honors", resp.available_routes)

        # Speed and Budget must be unavailable with institutional policy rationale
        self.assertIn("speed_optimized", resp.unavailable_routes)
        self.assertEqual(
            resp.unavailable_routes["speed_optimized"].availability_status,
            RouteAvailabilityStatus.UNAVAILABLE_INSTITUTIONAL_POLICY
        )
        self.assertIn("CLEP", resp.unavailable_routes["speed_optimized"].infeasibility_rationale)

        self.assertIn("budget_optimized", resp.unavailable_routes)
        self.assertEqual(
            resp.unavailable_routes["budget_optimized"].availability_status,
            RouteAvailabilityStatus.UNAVAILABLE_INSTITUTIONAL_POLICY
        )
        self.assertIn("residency", resp.unavailable_routes["budget_optimized"].infeasibility_rationale.lower())

    def test_03_dynamic_availability_us_public_institution(self):
        """
        US Public (UC Berkeley) permits AP credit-by-exam and 2+2 transfer articulation.
        Engine must return all 4 feasible routes when student has sufficient availability.
        """
        resp = self.engine.generate_multi_routes(
            current_position="High School Diploma, San Jose",
            target_goal="B.S. Computer Science at UC Berkeley",
            profile={"weeklyAvailableHours": 30.0}
        )

        self.assertEqual(resp.feasible_routes_count, 4)
        self.assertEqual(len(resp.available_routes), 4)
        self.assertIn("speed_optimized", resp.available_routes)
        self.assertIn("budget_optimized", resp.available_routes)
        self.assertIn("standard_balanced", resp.available_routes)
        self.assertIn("depth_honors", resp.available_routes)

    def test_04_workload_capping_causes_speed_route_infeasibility(self):
        """
        Working adult student with only 10 hours/week study availability.
        Speed-Optimized route requires high intensity; engine must mark it
        unavailable due to workload constraint rather than silently truncating steps.
        """
        resp = self.engine.generate_multi_routes(
            current_position="Working Associate",
            target_goal="Bachelor's in Computer Science at General Accredited University",
            profile={"weeklyAvailableHours": 10.0} # Low availability
        )

        # Speed route must be rejected under workload constraints
        self.assertIn("speed_optimized", resp.unavailable_routes)
        self.assertEqual(
            resp.unavailable_routes["speed_optimized"].availability_status,
            RouteAvailabilityStatus.UNAVAILABLE_WORKLOAD_CONSTRAINT
        )
        self.assertIn("availability", resp.unavailable_routes["speed_optimized"].infeasibility_rationale.lower())

    def test_05_mandatory_core_preservation(self):
        """
        Verifies that senior degree capstone and mandatory anchor courses are
        preserved across all synthesized routes.
        """
        resp = self.engine.generate_multi_routes(
            current_position="High School",
            target_goal="B.S. in Computer Science at UC Berkeley",
            profile={"weeklyAvailableHours": 30.0}
        )

        for r_key, r_opt in resp.available_routes.items():
            graph_data = r_opt.graph_data or {}
            nodes = graph_data.get("nodes") or {}
            # Verify capstone presence
            has_capstone = any(
                "capstone" in str(n.get("title", "")).lower() or
                "thesis" in str(n.get("title", "")).lower() or
                "dissertation" in str(n.get("title", "")).lower()
                for n in nodes.values()
            )
            self.assertTrue(has_capstone, f"Route {r_key} dropped mandatory graduation capstone!")

    def test_06_structural_divergence_diagnostic(self):
        """
        Verifies that Jaccard structural divergence correctly detects meaningful
        curriculum variations between alternative routes.
        """
        base = [
            {"title": "Calculus I"},
            {"title": "Data Structures"},
            {"title": "Computer Systems"},
            {"title": "Senior Capstone"}
        ]
        alt = [
            {"title": "AP Calculus BC Credit-by-Exam"}, # Substituted
            {"title": "Data Structures"},
            {"title": "Computer Systems"},
            {"title": "Senior Capstone"}
        ]
        divergence = self.ranking.compute_structural_divergence(base, alt)
        self.assertGreater(divergence, 0.15)
        self.assertLessEqual(divergence, 1.0)

    def test_07_pareto_dominance_analysis(self):
        """
        Verifies that strictly inferior routes are flagged as non-Pareto-optimal.
        """
        routes = {
            "route_superior": {
                "duration_months": 24.0,
                "financial_cost_expected": 5000.0,
                "total_effort_hours": 1000.0,
                "academic_risk_score": 0.2,
                "prestige_score": 8.0
            },
            "route_inferior": {
                "duration_months": 36.0, # Slower
                "financial_cost_expected": 15000.0, # More expensive
                "total_effort_hours": 1800.0, # More effort
                "academic_risk_score": 0.5, # Higher risk
                "prestige_score": 6.0 # Lower prestige
            }
        }
        pareto_keys = self.ranking.apply_stage2_pareto_analysis(routes)
        self.assertIn("route_superior", pareto_keys)
        self.assertNotIn("route_inferior", pareto_keys)

    def test_08_goal_dependent_utility_ranking(self):
        """
        Verifies that research/PhD goals prioritize Honors tracks,
        while budget-constrained goals prioritize 2+2 transfer tracks.
        """
        routes = {
            "depth_honors": {
                "duration_months": 36.0,
                "financial_cost_expected": 12000.0,
                "total_effort_hours": 1800.0,
                "academic_risk_score": 0.35,
                "prestige_score": 9.5,
                "average_difficulty": 8.5
            },
            "budget_optimized": {
                "duration_months": 36.0,
                "financial_cost_expected": 3000.0,
                "total_effort_hours": 1200.0,
                "academic_risk_score": 0.25,
                "prestige_score": 6.5,
                "average_difficulty": 6.0
            }
        }

        # Case A: Research / PhD Goal
        ranked_research = self.ranking.apply_stage3_goal_dependent_ranking(
            feasible_routes=routes,
            student_profile={"financialSituation": "Moderate"},
            target_goal="PhD / Research Fellowship Track in Computer Science"
        )
        self.assertEqual(ranked_research[0][0], "depth_honors")

        # Case B: Budget-Constrained Student
        ranked_budget = self.ranking.apply_stage3_goal_dependent_ranking(
            feasible_routes=routes,
            student_profile={"financialSituation": "Low / Need-Based Scholarship"},
            target_goal="Bachelor's in Computer Science"
        )
        self.assertEqual(ranked_budget[0][0], "budget_optimized")

    def test_09_unknown_financial_cost_transparency(self):
        """
        Verifies that unpriced activities preserve is_financial_cost_known = False
        and render an explicit uncertainty range without collapsing to $0.
        """
        resp = self.engine.generate_multi_routes(
            current_position="High School",
            target_goal="Bachelor's in General Studies",
            profile={}
        )
        std_route = resp.available_routes["standard_balanced"]
        self.assertIsNotNone(std_route.financial_cost_display)
        self.assertIn("–", std_route.financial_cost_display)
        self.assertGreater(std_route.total_financial_cost_max, std_route.total_financial_cost_min)

    def test_10_multi_route_endpoint_models_and_payload_contracts(self):
        """
        Tests multi-route API request/response schemas and contract serialization
        without triggering external database socket timeouts.
        """
        from multi_route_engine import MultiRouteGenerationResponse, AcademicRouteOption

        # 1. MultiRouteGenerateRequest contract
        from pydantic import BaseModel
        class MultiRouteGenerateRequestContract(BaseModel):
            current_position: str
            target_goal: str
            profile: dict | None = None
            workload_constraints: dict | None = None
            roadmap_data: dict | None = None

        gen_req = MultiRouteGenerateRequestContract(
            current_position="Grade 11 CBSE, Hyderabad",
            target_goal="Bachelor's Computer Science at University of Manchester",
            profile={"weeklyAvailableHours": 25.0}
        )
        self.assertEqual(gen_req.current_position, "Grade 11 CBSE, Hyderabad")

        # 2. Engine Generation response contract
        resp = self.engine.generate_multi_routes(
            current_position=gen_req.current_position,
            target_goal=gen_req.target_goal,
            profile=gen_req.profile
        )
        self.assertIsInstance(resp, MultiRouteGenerationResponse)
        self.assertIn("standard_balanced", resp.available_routes)
        self.assertIn("speed_optimized", resp.unavailable_routes)

        # 3. MultiRouteSelectRequest contract
        class MultiRouteSelectRequestContract(BaseModel):
            path_id: str | None = None
            selected_route_type: str
            route_option: dict
            all_routes: dict | None = None
            student_email: str | None = None

        selected_opt = resp.available_routes["standard_balanced"]
        sel_req = MultiRouteSelectRequestContract(
            selected_route_type="standard_balanced",
            route_option=selected_opt.model_dump(),
            all_routes={k: v.model_dump() for k, v in resp.available_routes.items()},
            student_email="student@naavi.com"
        )
        self.assertEqual(sel_req.selected_route_type, "standard_balanced")
        self.assertEqual(sel_req.student_email, "student@naavi.com")
        self.assertIn("graph_data", sel_req.route_option)

        # 4. MultiRoute comparison matrix computation
        comparison_matrix = {}
        for r_type, r_data in resp.available_routes.items():
            r_dump = r_data.model_dump()
            comparison_matrix[r_type] = {
                "route_type": r_type,
                "duration_display": r_dump.get("duration_display"),
                "cost_display": r_dump.get("financial_cost_display"),
                "is_cost_known": r_dump.get("is_financial_cost_known", False),
                "is_pareto_optimal": r_dump.get("is_pareto_optimal", False)
            }
        self.assertEqual(len(comparison_matrix), len(resp.available_routes))
        self.assertIn("standard_balanced", comparison_matrix)


if __name__ == "__main__":
    unittest.main()
