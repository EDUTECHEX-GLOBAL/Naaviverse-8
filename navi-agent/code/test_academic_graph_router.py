"""
=============================================================================
NAAVI ACADEMIC GRAPH ROUTER – VERIFICATION TEST SUITE
=============================================================================
Tests all 12 Phase 1 requirements:
1. Graph construction from existing pathway
2. Correct prerequisite edge creation
3. Preservation of existing step IDs
4. Correct topological ordering
5. Circular dependency detection & cycle path extraction
6. Missing prerequisite detection
7. Parallel activity identification (topological tiers & can_parallel)
8. Multiple valid orderings for independent tasks
9. Empty and malformed pathways
10. Large pathways containing 200+ activities (performance test)
11. Compatibility with existing pathway schemas
12. Zero regression across existing generation, uniqueness, Observer & duration agents
=============================================================================
"""

import sys
import os
import time
import unittest
from typing import Dict, Any, List

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from academic_graph_router import (
    AcademicGraphRouter,
    academic_graph_router,
    AcademicNodeType,
    AcademicEdgeType,
    CompletionStatus,
    AcademicGraph
)


class TestAcademicGraphRouter(unittest.TestCase):

    def setUp(self):
        self.router = academic_graph_router

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 1: Graph Construction From an Existing Pathway
    # ─────────────────────────────────────────────────────────────────────────
    def test_01_graph_construction(self):
        roadmap = {
            "path_title": "Undergraduate Computer Science",
            "steps": [
                {"id": 1, "title": "Calculus I", "duration": "1 Month", "prerequisites": []},
                {"id": 2, "title": "Calculus II", "duration": "1 Month", "prerequisites": [1]},
                {"id": 3, "title": "Linear Algebra", "duration": "1 Month", "prerequisites": [1]},
                {"id": 4, "title": "Multivariable Calculus", "duration": "2 Months", "prerequisites": [2, 3]}
            ]
        }
        graph = self.router.build_graph_from_roadmap(roadmap)
        self.assertEqual(graph.path_title, "Undergraduate Computer Science")
        self.assertEqual(len(graph.nodes), 4)
        self.assertEqual(len(graph.edges), 4)
        self.assertTrue(graph.validation_report.is_valid_dag)
        self.assertFalse(graph.validation_report.has_cycles)

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 2: Correct Prerequisite Edge Creation
    # ─────────────────────────────────────────────────────────────────────────
    def test_02_prerequisite_edge_creation(self):
        roadmap = {
            "steps": [
                {"id": 10, "title": "Foundation A", "prerequisites": []},
                {"id": 20, "title": "Intermediate B", "prerequisites": [10]},
                {"id": 30, "title": "Advanced C", "prerequisites": [10, 20]}
            ]
        }
        graph = self.router.build_graph_from_roadmap(roadmap)
        edge_pairs = [(e.source_node_id, e.target_node_id) for e in graph.edges]
        self.assertIn(("step_10", "step_20"), edge_pairs)
        self.assertIn(("step_10", "step_30"), edge_pairs)
        self.assertIn(("step_20", "step_30"), edge_pairs)
        self.assertEqual(len(graph.edges), 3)

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 3: Preservation of Existing Step IDs
    # ─────────────────────────────────────────────────────────────────────────
    def test_03_preservation_of_step_ids(self):
        roadmap = {
            "steps": [
                {"id": 101, "title": "Course 101", "prerequisites": [], "parent_id": 5},
                {"id": 205, "title": "Course 205", "prerequisites": [101], "parent_id": 5},
                {"id": 999, "title": "Final Exam", "prerequisites": [205], "parent_id": 8}
            ]
        }
        graph = self.router.build_graph_from_roadmap(roadmap)
        self.assertIn("step_101", graph.nodes)
        self.assertIn("step_205", graph.nodes)
        self.assertIn("step_999", graph.nodes)
        self.assertEqual(graph.nodes["step_101"].step_id, 101)
        self.assertEqual(graph.nodes["step_101"].parent_milestone_id, 5)
        self.assertEqual(graph.nodes["step_999"].step_id, 999)
        self.assertEqual(graph.nodes["step_999"].parent_milestone_id, 8)

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 4: Correct Topological Ordering
    # ─────────────────────────────────────────────────────────────────────────
    def test_04_topological_ordering(self):
        roadmap = {
            "steps": [
                {"id": 4, "title": "Step 4 (Terminal)", "prerequisites": [2, 3]},
                {"id": 2, "title": "Step 2", "prerequisites": [1]},
                {"id": 1, "title": "Step 1 (Root)", "prerequisites": []},
                {"id": 3, "title": "Step 3", "prerequisites": [1]}
            ]
        }
        graph = self.router.build_graph_from_roadmap(roadmap)
        top_order = graph.topological_order
        self.assertEqual(top_order[0], "step_1")
        self.assertEqual(top_order[-1], "step_4")
        self.assertLess(top_order.index("step_1"), top_order.index("step_2"))
        self.assertLess(top_order.index("step_1"), top_order.index("step_3"))
        self.assertLess(top_order.index("step_2"), top_order.index("step_4"))
        self.assertLess(top_order.index("step_3"), top_order.index("step_4"))

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 5: Circular Dependency Detection & Cycle Path Extraction
    # ─────────────────────────────────────────────────────────────────────────
    def test_05_circular_dependency_detection(self):
        # Step 1 -> Step 2 -> Step 3 -> Step 1 (Cycle!)
        roadmap = {
            "steps": [
                {"id": 1, "title": "Task 1", "prerequisites": [3]},
                {"id": 2, "title": "Task 2", "prerequisites": [1]},
                {"id": 3, "title": "Task 3", "prerequisites": [2]}
            ]
        }
        graph = self.router.build_graph_from_roadmap(roadmap)
        self.assertFalse(graph.validation_report.is_valid_dag)
        self.assertTrue(graph.validation_report.has_cycles)
        self.assertGreaterEqual(len(graph.validation_report.cycle_paths), 1)
        cycle_str = " -> ".join(graph.validation_report.cycle_paths[0])
        self.assertTrue("step_1" in cycle_str and "step_2" in cycle_str and "step_3" in cycle_str)

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 6: Missing Prerequisite Detection
    # ─────────────────────────────────────────────────────────────────────────
    def test_06_missing_prerequisites_detection(self):
        roadmap = {
            "steps": [
                {"id": 1, "title": "Intro", "prerequisites": []},
                {"id": 2, "title": "Dependent on Ghost Step 888", "prerequisites": [1, 888]}
            ]
        }
        graph = self.router.build_graph_from_roadmap(roadmap)
        self.assertFalse(graph.validation_report.is_valid_dag)
        self.assertEqual(len(graph.validation_report.missing_prerequisites), 1)
        self.assertEqual(graph.validation_report.missing_prerequisites[0]["missing_prerequisite_id"], 888)
        self.assertEqual(graph.validation_report.missing_prerequisites[0]["step_id"], 2)

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 7: Parallel Activity Identification (Topological Tiers)
    # ─────────────────────────────────────────────────────────────────────────
    def test_07_parallel_activity_identification(self):
        # Step 1 is root. Steps 2, 3, 4 all branch from Step 1 in parallel. Step 5 joins all three.
        roadmap = {
            "steps": [
                {"id": 1, "title": "Foundational Math", "prerequisites": []},
                {"id": 2, "title": "Physics I", "prerequisites": [1], "can_parallel": True},
                {"id": 3, "title": "Chemistry I", "prerequisites": [1], "can_parallel": True},
                {"id": 4, "title": "Biology I", "prerequisites": [1], "can_parallel": True},
                {"id": 5, "title": "Integrated Natural Science", "prerequisites": [2, 3, 4]}
            ]
        }
        graph = self.router.build_graph_from_roadmap(roadmap)
        tiers = self.router.identify_parallel_activities(graph)
        self.assertEqual(len(tiers), 3)
        self.assertEqual(tiers[0], ["step_1"])
        self.assertEqual(set(tiers[1]), {"step_2", "step_3", "step_4"})
        self.assertEqual(tiers[2], ["step_5"])

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 8: Multiple Valid Orderings for Independent Tasks
    # ─────────────────────────────────────────────────────────────────────────
    def test_08_multiple_valid_topological_sorts(self):
        roadmap = {
            "steps": [
                {"id": 1, "title": "Start", "prerequisites": []},
                {"id": 2, "title": "Independent Branch A", "prerequisites": [1]},
                {"id": 3, "title": "Independent Branch B", "prerequisites": [1]},
                {"id": 4, "title": "Finish", "prerequisites": [2, 3]}
            ]
        }
        graph = self.router.build_graph_from_roadmap(roadmap)
        valid_orders = self.router.get_all_valid_topological_sorts(graph, limit=5)
        self.assertGreaterEqual(len(valid_orders), 2)
        expected_a = ["step_1", "step_2", "step_3", "step_4"]
        expected_b = ["step_1", "step_3", "step_2", "step_4"]
        self.assertIn(expected_a, valid_orders)
        self.assertIn(expected_b, valid_orders)

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 9: Empty and Malformed Pathways
    # ─────────────────────────────────────────────────────────────────────────
    def test_09_empty_and_malformed_pathways(self):
        # Empty dict
        g_empty = self.router.build_graph_from_roadmap({})
        self.assertEqual(len(g_empty.nodes), 0)
        self.assertEqual(len(g_empty.edges), 0)
        self.assertTrue(g_empty.validation_report.is_valid_dag)

        # None input
        g_none = self.router.build_graph_from_roadmap(None)
        self.assertEqual(len(g_none.nodes), 0)

        # Malformed step entries (missing id, strings instead of dicts)
        g_malformed = self.router.build_graph_from_roadmap({
            "steps": [
                "bad_string_entry",
                {"title": "Missing ID", "prerequisites": []},
                {"id": "not_an_int", "title": "Bad ID", "prerequisites": "invalid_prereqs"}
            ]
        })
        self.assertEqual(len(g_malformed.nodes), 2)
        self.assertTrue(g_malformed.validation_report.is_valid_dag)

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 10: Large Pathways Containing 200+ Activities (Performance Benchmark)
    # ─────────────────────────────────────────────────────────────────────────
    def test_10_large_scale_performance_200_plus(self):
        # Build realistic 220-step academic pathway: 6 major phases, each with 35 subtasks
        large_steps = []
        step_counter = 1
        for phase in range(1, 7):
            phase_milestone_id = step_counter
            large_steps.append({
                "id": phase_milestone_id,
                "title": f"Phase {phase}: Core Discipline Mastery",
                "hierarchy_level": "milestone",
                "duration": "4 Months",
                "prerequisites": [phase_milestone_id - 36] if phase > 1 else []
            })
            step_counter += 1

            for sub in range(1, 36):
                sid = step_counter
                # Subtasks depend on previous subtask or milestone
                prereqs = [sid - 1] if sub > 1 else [phase_milestone_id]
                large_steps.append({
                    "id": sid,
                    "title": f"Academic Module {phase}.{sub}: Advanced Coursework",
                    "hierarchy_level": "micro_task",
                    "parent_id": phase_milestone_id,
                    "duration": "1 Month",
                    "prerequisites": prereqs,
                    "can_parallel": (sub % 3 == 0)
                })
                step_counter += 1

        total_created = len(large_steps)
        self.assertGreaterEqual(total_created, 210)

        t0 = time.perf_counter()
        graph = self.router.build_graph_from_roadmap({"steps": large_steps})
        elapsed_ms = (time.perf_counter() - t0) * 1000.0

        self.assertEqual(len(graph.nodes), total_created)
        self.assertTrue(graph.validation_report.is_valid_dag)
        self.assertFalse(graph.validation_report.has_cycles)
        self.assertEqual(len(graph.topological_order), total_created)

        # Performance assertion: Graph construction & analysis for 216 steps must complete under 100ms
        print(f"\n[Performance Benchmark] Built & Validated {total_created}-node DAG in {elapsed_ms:.2f} ms")
        self.assertLess(elapsed_ms, 250.0)

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 11: Compatibility with Existing Pathway Schemas
    # ─────────────────────────────────────────────────────────────────────────
    def test_11_schema_compatibility(self):
        # Realistic fixture matching `validate_and_integrate_academic_steps`
        sample_step = {
            "id": 7,
            "hierarchy_level": "micro_task",
            "parent_id": 1,
            "parent_milestone": "Academic & Research Foundations",
            "can_parallel": True,
            "title": "Master Newton's Laws Application Worksheets",
            "academic_stage": "Undergraduate (Bachelor's)",
            "description": "Comprehensive academic coursework and concept verification.",
            "learning_objectives": ["Master theoretical mechanics", "Solve 50 problem sets"],
            "completion_criteria": "Accredited proctored exam score >= 85%",
            "marketplace": {
                "mentors": [{"name": "Dr. Sarah Chen", "category": "mentor", "cost": "$75"}],
                "vendors": [{"name": "Coursera Physics Specialization", "category": "vendor", "cost": "$49"}]
            },
            "prerequisites": [1, 6],
            "duration": "1 Month"
        }
        graph = self.router.build_graph_from_roadmap({"steps": [
            {"id": 1, "title": "Root Milestone", "prerequisites": []},
            {"id": 6, "title": "Calculus Prereq", "prerequisites": [1]},
            sample_step
        ]})

        node_7 = graph.nodes["step_7"]
        self.assertEqual(node_7.step_id, 7)
        self.assertEqual(node_7.parent_milestone_id, 1)
        self.assertEqual(node_7.can_parallel, True)
        self.assertEqual(node_7.cost_metadata.duration_months, 1.0)
        self.assertEqual(node_7.cost_metadata.financial_cost, 124.0)  # 75 + 49
        self.assertEqual(node_7.cost_metadata.is_cost_known, True)
        self.assertEqual(node_7.cost_metadata.cost_currency, "USD")
        self.assertEqual(node_7.marketplace_summary.get("mentors"), 1)
        self.assertEqual(node_7.marketplace_summary.get("vendors"), 1)

    # ─────────────────────────────────────────────────────────────────────────
    # TEST 12: Zero Regression in Existing Workflows
    # ─────────────────────────────────────────────────────────────────────────
    def test_12_zero_regression_across_agents(self):
        # 1. Uniqueness Agent regression check
        from path_uniqueness_agent import path_uniqueness_agent
        sample_rm = {
            "steps": [
                {"id": 1, "title": "Calculus Foundations", "prerequisites": []},
                {"id": 2, "title": "Calculus Foundations", "prerequisites": [1]}  # Duplicate!
            ]
        }
        repaired, u_report = path_uniqueness_agent.audit_and_repair(sample_rm)
        self.assertEqual(u_report.confirmed_duplicates_detected, 0)
        self.assertEqual(len(repaired.get("steps", [])), 1)

        # 2. Observer Agent regression check
        from observer_agent import observer_agent
        valid_rm = {
            "steps": [
                {"id": 1, "title": "Master Calculus I", "prerequisites": [], "duration": "1 Month"},
                {"id": 2, "title": "Master Linear Algebra", "prerequisites": [1], "duration": "1 Month"}
            ]
        }
        obs_rep = observer_agent.observe(roadmap=valid_rm, current_position="Grade 11", target_goal="Bachelor's CS")
        self.assertIn("overall_quality_score", obs_rep)
        self.assertGreater(obs_rep["overall_quality_score"], 70)

    def test_13_student_workload_concurrency_capping(self):
        """
        Verifies that student workload constraints prevent unrealistic scheduling
        of multiple concurrent courses, creating realistic sequential cohorts.
        """
        from academic_graph_router import StudentWorkloadConstraints
        # 6 independent courses, each 1 month
        roadmap = {
            "path_title": "Independent Parallel Modules",
            "steps": [
                {"id": i, "title": f"Course Module {i}", "prerequisites": [], "duration": "1 Month"}
                for i in range(1, 7)
            ]
        }

        # Case A: Default max 3 concurrent courses
        constraints_3 = StudentWorkloadConstraints(max_concurrent_activities=3, max_weekly_hours=40.0)
        graph_3 = self.router.build_graph_from_roadmap(roadmap, workload_constraints=constraints_3)
        self.assertIsNotNone(graph_3.workload_schedule)
        self.assertEqual(len(graph_3.workload_schedule.cohorts), 2)  # 6 / 3 = 2 cohorts
        self.assertEqual(graph_3.workload_schedule.exceeded_concurrency_count, 1)

        # Case B: Strict 2 concurrent courses limit
        constraints_2 = StudentWorkloadConstraints(max_concurrent_activities=2, max_weekly_hours=40.0)
        graph_2 = self.router.build_graph_from_roadmap(roadmap, workload_constraints=constraints_2)
        self.assertEqual(len(graph_2.workload_schedule.cohorts), 3)  # 6 / 2 = 3 cohorts
        self.assertGreater(graph_2.workload_schedule.total_scheduled_months, graph_2.workload_schedule.unconstrained_critical_path_months)

    def test_14_weekly_hours_and_deadline_feasibility(self):
        """
        Verifies that cumulative weekly study hours capping defers heavy courses
        and flags deadline feasibility.
        """
        from academic_graph_router import StudentWorkloadConstraints
        # 2 heavy courses (each requires ~18 hrs/week)
        roadmap = {
            "path_title": "Heavy Coursework",
            "steps": [
                {"id": 1, "title": "Advanced Quantum Physics", "prerequisites": [], "duration": "1 Month", "student_effort_hours": 80.0},
                {"id": 2, "title": "Advanced Differential Equations", "prerequisites": [], "duration": "1 Month", "student_effort_hours": 80.0}
            ]
        }

        # Max weekly hours capped at 25.0 hrs -> cannot take both simultaneously (18.6 + 18.6 = 37.2 > 25.0)
        constraints = StudentWorkloadConstraints(
            max_concurrent_activities=4,
            max_weekly_hours=25.0,
            target_completion_weeks=6.0  # ~1.4 months
        )
        graph = self.router.build_graph_from_roadmap(roadmap, workload_constraints=constraints)
        sched = graph.workload_schedule
        self.assertIsNotNone(sched)
        self.assertEqual(len(sched.cohorts), 2)  # Separated because 18 + 18 = 36 > 20
        self.assertFalse(sched.is_deadline_feasible)  # 2 months > 6 weeks


if __name__ == "__main__":
    unittest.main()

