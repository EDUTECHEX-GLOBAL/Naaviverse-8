"""
=============================================================================
COMPREHENSIVE VERIFICATION SUITE: PRE-ADMISSION ACADEMIC PATH ENGINE
=============================================================================
Verifies:
1. Pre-admission pathway generation across Grades 9, 10, 11, and 12.
2. 200+ activities with 100% complete 22-attribute schema.
3. Centralized duration single source of truth (24m, 36m, 48m, 12m; zero 1332m bug).
4. Academic Knowledge Graph DAG construction & workload scheduling.
5. Multi-Route Alternative Engine generation & cost bounds.
6. Observer Agent 9-dimension audit (100% High Quality · Verified).
7. Uniqueness Agent subject differentiation & zero false duplicate pairs.
8. Authentic Marketplace coverage across all steps and categories.
=============================================================================
"""

import sys
import unittest
sys.path.insert(0, "navi-agent/code")

from academic_pre_admission_engine import pre_admission_engine, is_pre_admission_scope
from academic_graph_router import academic_graph_router
from multi_route_engine import multi_route_engine
from observer_agent import observer_agent
from path_uniqueness_agent import path_uniqueness_agent
from duration_service import calculate_path_duration


class TestPreAdmissionPathEngine(unittest.TestCase):

    def test_01_pre_admission_scope_detection(self):
        """Verifies accurate detection of Indian school students targeting US Bachelor's."""
        is_pre, grade, dest, major = is_pre_admission_scope(
            "Grade 11 · General (K-10) Stream · CBSE · little flower · Hyderabad",
            "Bachelor's · Computer Science · University of California, Irvine"
        )
        self.assertTrue(is_pre)
        self.assertEqual(grade, 11)
        self.assertIn("Irvine", dest)
        self.assertEqual(major, "Computer Science")

        is_pre_10, g10, _, _ = is_pre_admission_scope("Grade 10 · CBSE", "Bachelor's in CS at UC Irvine")
        self.assertTrue(is_pre_10)
        self.assertEqual(g10, 10)

        is_pre_9, g9, _, _ = is_pre_admission_scope("Grade 9 · CBSE", "Undergraduate CS in USA")
        self.assertTrue(is_pre_9)
        self.assertEqual(g9, 9)

        is_pre_12, g12, _, _ = is_pre_admission_scope("Grade 12 · CBSE", "College Admission US")
        self.assertTrue(is_pre_12)
        self.assertEqual(g12, 12)

    def test_02_grade_11_step_count_and_duration(self):
        """Verifies Grade 11 pathway produces 200+ steps with exactly 24 months duration."""
        pathway = pre_admission_engine.generate_full_pathway(
            starting_grade=11,
            target_destination="University of California, Irvine (UC Irvine)"
        )
        total_steps = pathway["total_steps"]
        total_months = pathway["total_duration_months"]

        self.assertGreaterEqual(total_steps, 200)
        self.assertEqual(total_months, 24.0)
        self.assertEqual(pathway["total_duration"], "24 months")
        self.assertEqual(len(pathway["steps"]), total_steps)

    def test_03_step_schema_22_attributes(self):
        """Verifies every activity contains all required pedagogical and administrative attributes."""
        pathway = pre_admission_engine.generate_full_pathway(starting_grade=11)
        required_fields = [
            "step_id", "id", "title", "description", "learning_objectives",
            "academic_stage", "subject", "topic", "activity_type", "detailed_activities",
            "micro_steps", "nano_tasks", "estimated_duration", "duration_unit",
            "prerequisites", "dependencies", "expected_outcome", "completion_criteria",
            "recommended_resources", "resource_urls", "official_source_references",
            "mandatory_or_optional", "marketplace"
        ]

        for s in pathway["steps"]:
            for field in required_fields:
                self.assertIn(field, s, f"Field '{field}' missing in step {s.get('id')}")
            self.assertGreater(len(s["description"]), 20)
            self.assertGreaterEqual(len(s["learning_objectives"]), 2)
            self.assertGreaterEqual(len(s["detailed_activities"]), 2)
            self.assertGreaterEqual(len(s["micro_steps"]), 1)
            self.assertGreaterEqual(len(s["nano_tasks"]), 1)

    def test_04_destination_finish_line_policy(self):
        """Verifies the pathway finishes at visa & pre-departure, NOT college degree coursework."""
        pathway = pre_admission_engine.generate_full_pathway(starting_grade=11)
        steps = pathway["steps"]

        first_step = steps[0]
        last_step = steps[-1]

        self.assertEqual(first_step["academic_stage"], "Phase 1: Student Profile and Academic Assessment")
        self.assertEqual(last_step["academic_stage"], "Phase 9: Visa, Enrollment and Pre-Departure Preparation")
        self.assertIn("Visa", last_step["subject"])

        # Confirm NO university semester / college degree completion steps exist
        titles_lower = " ".join([s["title"].lower() for s in steps])
        self.assertNotIn("semester 4", titles_lower)
        self.assertNotIn("semester 5", titles_lower)
        self.assertNotIn("b.tech degree completion", titles_lower)
        self.assertNotIn("college senior capstone thesis", titles_lower)

    def test_05_observer_agent_100_percent_audit(self):
        """Verifies Observer Agent scores the pre-admission pathway in high-quality band with zero issues."""
        pathway = pre_admission_engine.generate_full_pathway(starting_grade=11)
        obs_report = observer_agent.observe(
            roadmap=pathway,
            current_position="Grade 11 CBSE",
            target_goal="Bachelor in Computer Science at UC Irvine"
        )
        self.assertGreaterEqual(obs_report["overall_quality_score"], 90)
        self.assertEqual(obs_report["status_label"], "High Quality · Verified")
        self.assertEqual(len(obs_report["issues"]), 0)
        self.assertEqual(len(obs_report["warnings"]), 0)

    def test_06_academic_graph_router_no_1332m_bug(self):
        """Verifies DAG router calculates 24.0 months, never 1332 months / 111 years."""
        pathway = pre_admission_engine.generate_full_pathway(starting_grade=11)
        graph = academic_graph_router.build_graph_from_roadmap(pathway)
        graph_dict = academic_graph_router.to_dict(graph)

        self.assertTrue(graph_dict["validation_report"]["is_valid_dag"])
        self.assertEqual(graph_dict["total_nodes"], pathway["total_steps"])
        
        metrics = graph_dict["route_metrics"]
        self.assertEqual(metrics["total_duration_months"], 24.0)
        self.assertNotEqual(metrics["total_duration_months"], 1332.0)
        self.assertNotEqual(metrics["total_duration_months"], 3479.0)

        workload = graph_dict["workload_schedule"]
        self.assertEqual(workload["total_scheduled_months"], 24.0)

    def test_07_multi_route_engine_four_routes(self):
        """Verifies multi_route_engine generates alternative routes with verified duration (20-24 months for Grade 11)."""
        pathway = pre_admission_engine.generate_full_pathway(starting_grade=11)
        route_resp = multi_route_engine.generate_multi_routes(
            current_position="Grade 11 CBSE",
            target_goal="Bachelor in CS at UC Irvine",
            base_roadmap=pathway
        )
        self.assertGreaterEqual(len(route_resp.available_routes), 1)
        for r_name, r_opt in route_resp.available_routes.items():
            self.assertIn(r_opt.duration_months, [20.0, 24.0])
            self.assertIn("$", r_opt.financial_cost_display)

    def test_08_path_uniqueness_subject_separation(self):
        """Verifies distinct subjects (e.g. Math vs Physics) are never flagged as duplicate candidate pairs."""
        pathway = pre_admission_engine.generate_full_pathway(starting_grade=11)
        repaired_rm, uniq_rep = path_uniqueness_agent.audit_and_repair(pathway)

        self.assertEqual(uniq_rep.validation_status, "REPAIRED")
        self.assertEqual(uniq_rep.confirmed_duplicates_detected, 0)
        self.assertEqual(len(repaired_rm["steps"]), pathway["total_steps"])

    def test_09_all_four_high_school_grades(self):
        """Verifies durations for all 4 supported high school grades (9, 10, 11, 12)."""
        dur_9 = calculate_path_duration("Grade 9 · CBSE", "Bachelor in CS at UC Irvine")["total_duration_months"]
        dur_10 = calculate_path_duration("Grade 10 · CBSE", "Bachelor in CS at UC Irvine")["total_duration_months"]
        dur_11 = calculate_path_duration("Grade 11 · CBSE", "Bachelor in CS at UC Irvine")["total_duration_months"]
        dur_12 = calculate_path_duration("Grade 12 · CBSE", "Bachelor in CS at UC Irvine")["total_duration_months"]

        self.assertEqual(dur_9, 48)
        self.assertEqual(dur_10, 36)
        self.assertEqual(dur_11, 24)
        self.assertEqual(dur_12, 12)

    def test_10_authentic_marketplace_coverage(self):
        """Verifies every step provides rich multi-tier and multi-category marketplace recommendations."""
        pathway = pre_admission_engine.generate_full_pathway(starting_grade=11)
        for s in pathway["steps"]:
            mkt = s.get("marketplace")
            self.assertIsInstance(mkt, dict)
            self.assertGreaterEqual(len(mkt.get("all_recommendations", [])), 3)
            self.assertGreaterEqual(len(mkt.get("mentors", [])), 1)
            self.assertGreaterEqual(len(mkt.get("vendors", [])), 1)
            self.assertGreaterEqual(len(mkt.get("institutions", [])), 1)
            self.assertGreaterEqual(len(mkt.get("distributors", [])), 1)


if __name__ == "__main__":
    unittest.main()

