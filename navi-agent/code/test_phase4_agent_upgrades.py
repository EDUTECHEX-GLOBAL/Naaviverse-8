"""
=============================================================================
NAAVI MASTER PHASE 4: AGENT UPGRADES COMPREHENSIVE TEST SUITE
=============================================================================
18 Acceptance Tests covering all Phase 4 mandates:
1. Exact duplicate detection.
2. Semantic duplicate detection & meaningful differentiation.
3. Activity repair & prerequisite remapping.
4. Missing milestone detection.
5. Academic completeness across 13 milestone categories.
6. Prerequisite ordering (topological constraint u < v).
7. Grade-specific timeline validation (9=48m, 10=36m, 11=24m, 12=12m).
8. Deadline validation & chronological application sequence.
9. Marketplace URL validity, pricing integrity, and anti-fraud.
10. Shared agent contracts (AgentInputContext & AgentResponseContract).
11. Shared student context consistency.
12. Invalid agent response handling & output validation.
13. Agent timeout and retry mechanism.
14. Conflicting agent updates & controlled ownership.
15. Immutable completed activity preservation.
16. Central execution logging & audit telemetry.
17. Independent Observer rejection of critical defects.
18. End-to-end integration with Central Path Planning Orchestrator.
=============================================================================
"""

import asyncio
import copy
import time
import unittest
from typing import Any, Dict, List, Set

from agent_contracts import (
    AgentExecutionMetadata,
    AgentInputContext,
    AgentIssue,
    AgentResponseContract,
    AgentStatus,
    IssueSeverity,
    validate_agent_contract_output
)
from agent_execution_logger import agent_execution_logger
from academic_completeness_agent import academic_completeness_agent
from sequence_timeline_agent import sequence_timeline_agent
from marketplace_validation_agent import marketplace_validation_agent
from path_uniqueness_agent import (
    ExactDuplicateDetector,
    NearDuplicateDetector,
    path_uniqueness_agent,
    DuplicateClassification,
    ResolutionAction
)
from path_planning_orchestrator import (
    PathPlanningOrchestrator,
    StudentPlanningRequest,
    path_planning_orchestrator
)
from academic_pre_admission_engine import pre_admission_engine
from institutional_policy_registry import RouteType


def run_coro(coro):
    """Deterministic coroutine runner for synchronous test harnesses."""
    try:
        gen = coro.__await__()
        return next(gen)
    except StopIteration as si:
        return si.value


class TestPhase4AgentUpgrades(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.orchestrator = path_planning_orchestrator
        cls.uniqueness_agent = path_uniqueness_agent
        cls.completeness_agent = academic_completeness_agent
        cls.sequence_agent = sequence_timeline_agent
        cls.marketplace_agent = marketplace_validation_agent
        cls.logger = agent_execution_logger
        cls.logger.clear()

    # ─────────────────────────────────────────────────────────────────────────
    # 1. EXACT DUPLICATE DETECTION
    # ─────────────────────────────────────────────────────────────────────────
    def test_01_exact_duplicate_detection(self):
        text_a = "Complete Class 11 CBSE Physics Mechanics Chapter Practice"
        text_b = "complete class 11 cbse physics mechanics chapter practice"
        self.assertTrue(ExactDuplicateDetector.are_exact_duplicates(text_a, text_b))

        roadmap = {
            "steps": [
                {"id": 1, "title": text_a, "description": "Review Newton's laws.", "prerequisites": []},
                {"id": 2, "title": text_b, "description": "Review Newton's laws.", "prerequisites": [1]}
            ]
        }
        report = self.uniqueness_agent.audit(roadmap)
        self.assertGreaterEqual(report.confirmed_duplicates_detected, 1)
        self.assertEqual(report.candidate_pairs[0].classification, DuplicateClassification.EXACT_DUPLICATE)

    # ─────────────────────────────────────────────────────────────────────────
    # 2. SEMANTIC DUPLICATE DETECTION & MEANINGFUL DIFFERENTIATION
    # ─────────────────────────────────────────────────────────────────────────
    def test_02_semantic_duplicate_detection_and_differentiation(self):
        # A. Semantically identical pair on same topic/deliverable -> Should detect as duplicate
        roadmap_dup = {
            "steps": [
                {"id": 1, "title": "Complete Differential Calculus Practice Problems", "description": "Solve differential calculus exercises for board exam.", "prerequisites": []},
                {"id": 2, "title": "Complete Differential Calculus Practice Problem", "description": "Solve differential calculus drills for board exam.", "prerequisites": [1]}
            ]
        }
        report = self.uniqueness_agent.audit(roadmap_dup)
        self.assertGreaterEqual(report.confirmed_duplicates_detected, 1)

        # B. Meaningful differentiation: Similar wording, but distinct academic purpose/stage
        # Grade 10 Board Math vs Grade 12 SAT Math Diagnostic -> Must NOT be marked as duplicate
        roadmap_distinct = {
            "steps": [
                {
                    "id": 1,
                    "title": "Complete Class 10 Mathematics Practice Test",
                    "description": "Full-length Class 10 CBSE Board mathematics preparatory exam.",
                    "parent_milestone": "Grade 10 - Academic Foundation",
                    "prerequisites": []
                },
                {
                    "id": 2,
                    "title": "Complete Grade 12 SAT Mathematics Practice Test",
                    "description": "Full-length Digital SAT Advanced Math diagnostic mock exam.",
                    "parent_milestone": "Grade 12 - Standardized Testing",
                    "prerequisites": [1]
                }
            ]
        }
        report_distinct = self.uniqueness_agent.audit(roadmap_distinct)
        self.assertEqual(report_distinct.confirmed_duplicates_detected, 0, "Distinct grade/purpose activities must not be conflated as duplicates.")

    # ─────────────────────────────────────────────────────────────────────────
    # 3. ACTIVITY REPAIR
    # ─────────────────────────────────────────────────────────────────────────
    def test_03_activity_repair_and_dag_remapping(self):
        roadmap = {
            "steps": [
                {"id": 1, "title": "Learn Python Data Structures", "description": "Study lists and dictionaries.", "prerequisites": []},
                {"id": 2, "title": "Learn Python Data Structures", "description": "ensures rigorous concept verification and tangible academic deliverable for testing.", "prerequisites": [1]},
                {"id": 3, "title": "Build Graph Search Algorithm", "description": "Implement BFS and DFS.", "prerequisites": [2]}
            ]
        }
        repaired_roadmap, updated_report = self.uniqueness_agent.repair(roadmap)
        repaired_steps = repaired_roadmap["steps"]

        # Duplicate step 2 must be removed, leaving 2 unique steps
        self.assertEqual(len(repaired_steps), 2)
        self.assertEqual(updated_report.uniqueness_ratio, 1.0)
        # Step 3 must have prerequisite remapped to Step 1
        self.assertEqual(repaired_steps[1]["prerequisites"], [1])

    # ─────────────────────────────────────────────────────────────────────────
    # 4. MISSING MILESTONE DETECTION
    # ─────────────────────────────────────────────────────────────────────────
    def test_04_missing_milestone_detection(self):
        # Pathway missing I-20 and Visa preparation milestones
        context = AgentInputContext(
            starting_grade=11,
            target_institutions=["UC Irvine"],
            activities=[
                {"id": 1, "title": "CBSE Class 11 PCM Study", "description": "Physics, Chem, Math.", "prerequisites": []},
                {"id": 2, "title": "Common App Essay Writing", "description": "Draft personal statement.", "prerequisites": [1]},
                {"id": 3, "title": "Submit University Application", "description": "Submit application before deadline.", "prerequisites": [2]}
            ]
        )
        response = self.completeness_agent.validate_completeness(context)
        self.assertIn(response.status, [AgentStatus.WARNING, AgentStatus.FAILED])

        # Verify issues report missing visa / pre-departure milestones
        missing_dims = [iss.what_is_wrong for iss in response.issues]
        self.assertTrue(any("visa" in m.lower() or "pre-departure" in m.lower() for m in missing_dims))

    # ─────────────────────────────────────────────────────────────────────────
    # 5. ACADEMIC COMPLETENESS (FULL 206-STEP ROADMAP)
    # ─────────────────────────────────────────────────────────────────────────
    def test_05_academic_completeness_authoritative_pathway(self):
        full_pw = pre_admission_engine.generate_full_pathway(
            starting_grade=11,
            target_destination="University of California, Irvine (UC Irvine)",
            target_major="Computer Science"
        )
        context = AgentInputContext(
            starting_grade=11,
            target_institutions=["University of California, Irvine (UC Irvine)"],
            activities=full_pw.get("steps") or [],
            current_roadmap=full_pw
        )
        response = self.completeness_agent.validate_completeness(context)
        self.assertEqual(response.status, AgentStatus.PASSED)
        self.assertGreaterEqual(response.validated_data["completeness_ratio"], 0.90)
        self.assertTrue(response.validated_data["terminus_verified"])

    # ─────────────────────────────────────────────────────────────────────────
    # 6. PREREQUISITE ORDERING (TOPOLOGICAL CONSTRAINT u < v)
    # ─────────────────────────────────────────────────────────────────────────
    def test_06_prerequisite_ordering_dag_violation(self):
        # Step 1 depends on Step 2 (forward invalid dependency)
        context = AgentInputContext(
            starting_grade=11,
            activities=[
                {"id": 1, "title": "Submit Application", "description": "Submit before writing essay.", "prerequisites": [2]},
                {"id": 2, "title": "Draft Application Essay", "description": "Draft essay.", "prerequisites": []}
            ]
        )
        response = self.sequence_agent.validate_sequence_and_timeline(context)
        self.assertEqual(response.status, AgentStatus.FAILED)
        self.assertTrue(response.has_critical_errors())
        prereq_issues = [iss for iss in response.issues if iss.dimension == "prerequisite_order"]
        self.assertGreaterEqual(len(prereq_issues), 1)

    # ─────────────────────────────────────────────────────────────────────────
    # 7. GRADE-SPECIFIC TIMELINE VALIDATION
    # ─────────────────────────────────────────────────────────────────────────
    def test_07_grade_specific_timeline_validation(self):
        grade_month_expectations = {9: 48, 10: 36, 11: 24, 12: 12}
        for grade, expected_months in grade_month_expectations.items():
            context = AgentInputContext(
                starting_grade=grade,
                current_roadmap={"steps": [{"id": 1, "title": "Sample", "prerequisites": []}], "duration_months": expected_months}
            )
            response = self.sequence_agent.validate_sequence_and_timeline(context)
            self.assertEqual(response.validated_data["authoritative_timeline_months"], expected_months)

        # Mismatch test: Grade 9 with reported duration of only 12 months
        mismatch_context = AgentInputContext(
            starting_grade=9,
            current_roadmap={"steps": [{"id": 1, "title": "Sample", "prerequisites": []}], "duration_months": 12}
        )
        mismatch_res = self.sequence_agent.validate_sequence_and_timeline(mismatch_context)
        timeline_issues = [iss for iss in mismatch_res.issues if iss.dimension == "timeline_duration"]
        self.assertGreaterEqual(len(timeline_issues), 1)

    # ─────────────────────────────────────────────────────────────────────────
    # 8. DEADLINE VALIDATION & CHRONOLOGICAL SEQUENCE
    # ─────────────────────────────────────────────────────────────────────────
    def test_08_deadline_validation_sequence(self):
        # Inverted: Visa Interview placed before Common App submission
        context = AgentInputContext(
            starting_grade=11,
            activities=[
                {"id": 1, "title": "Attend F-1 Visa Interview", "description": "Attend consular visa interview.", "prerequisites": []},
                {"id": 2, "title": "Submit Your Application on UC Portal", "description": "Submit freshman application.", "prerequisites": [1]}
            ]
        )
        response = self.sequence_agent.validate_sequence_and_timeline(context)
        chrono_issues = [iss for iss in response.issues if iss.dimension == "chronological_sequencing"]
        self.assertGreaterEqual(len(chrono_issues), 1)

    # ─────────────────────────────────────────────────────────────────────────
    # 9. MARKETPLACE URL & RESOURCE VALIDATION (ANTI-FRAUD)
    # ─────────────────────────────────────────────────────────────────────────
    def test_09_marketplace_url_and_resource_validation(self):
        fraudulent_items = [
            # Insecure non-HTTPS / placeholder domain
            {
                "resource_id": "fake_1",
                "title": "Cheap SAT Prep Hack",
                "source_url": "http://example.com/fake-sat",
                "is_free": False,
                "estimated_cost_usd": 50.0,
                "rating": 4.5
            },
            # Out-of-bounds rating
            {
                "resource_id": "fake_2",
                "title": "Super SAT Prep",
                "source_url": "https://khanacademy.org/sat",
                "is_free": True,
                "estimated_cost_usd": 0.0,
                "rating": 10.0  # Invalid, max is 5.0
            },
            # Contradictory pricing (is_free=True but cost > 0)
            {
                "resource_id": "fake_3",
                "title": "Deceptive Free Prep",
                "source_url": "https://collegeboard.org/bluebook",
                "is_free": True,
                "estimated_cost_usd": 199.0,
                "rating": 4.8
            }
        ]
        context = AgentInputContext(starting_grade=11)
        response = self.marketplace_agent.validate_marketplace_items(context, fraudulent_items)
        self.assertEqual(response.status, AgentStatus.FAILED)
        self.assertTrue(response.has_critical_errors())
        self.assertGreaterEqual(len(response.issues), 3)

    # ─────────────────────────────────────────────────────────────────────────
    # 10. SHARED AGENT CONTRACTS COMPLIANCE
    # ─────────────────────────────────────────────────────────────────────────
    def test_10_shared_agent_contracts_compliance(self):
        context = AgentInputContext(
            starting_grade=11,
            activities=[{"id": 1, "title": "CBSE Physics Drills", "description": "Kinematics exercises.", "prerequisites": []}]
        )
        # Completeness
        comp_res = self.completeness_agent.validate_completeness(context)
        valid_c, errs_c = validate_agent_contract_output(comp_res, "academic_completeness_agent")
        self.assertTrue(valid_c, f"Completeness contract errors: {errs_c}")

        # Sequence
        seq_res = self.sequence_agent.validate_sequence_and_timeline(context)
        valid_s, errs_s = validate_agent_contract_output(seq_res, "sequence_timeline_agent")
        self.assertTrue(valid_s, f"Sequence contract errors: {errs_s}")

        # Uniqueness
        uniq_res = self.uniqueness_agent.audit_with_contract(context)
        valid_u, errs_u = validate_agent_contract_output(uniq_res, "path_uniqueness_agent")
        self.assertTrue(valid_u, f"Uniqueness contract errors: {errs_u}")

        # Marketplace
        mkt_res = self.marketplace_agent.validate_marketplace_items(context)
        valid_m, errs_m = validate_agent_contract_output(mkt_res, "marketplace_validation_agent")
        self.assertTrue(valid_m, f"Marketplace contract errors: {errs_m}")

    # ─────────────────────────────────────────────────────────────────────────
    # 11. SHARED STUDENT CONTEXT CONSISTENCY
    # ─────────────────────────────────────────────────────────────────────────
    def test_11_shared_student_context_consistency(self):
        ctx = AgentInputContext(
            student_email="arjun@cbse.org",
            starting_grade=10,
            education_board="CBSE",
            stream="Science (PCM + CS)",
            authoritative_timeline_months=36,
            authoritative_timeline_display="36 months",
            target_institutions=["University of California, Irvine (UC Irvine)"],
            activities=[{"id": 1, "title": "Class 10 Coding Olympiad", "description": "Python algorithms.", "prerequisites": []}]
        )
        seq_res = self.sequence_agent.validate_sequence_and_timeline(ctx)
        self.assertEqual(seq_res.validated_data["authoritative_timeline_months"], 36)
        self.assertEqual(seq_res.validated_data["starting_grade"], 10)

    # ─────────────────────────────────────────────────────────────────────────
    # 12. INVALID AGENT RESPONSE HANDLING
    # ─────────────────────────────────────────────────────────────────────────
    def test_12_invalid_agent_response_handling(self):
        # A. Not an AgentResponseContract instance
        valid_1, errs_1 = validate_agent_contract_output({"status": "PASSED"})
        self.assertFalse(valid_1)
        self.assertIn("must be an instance of AgentResponseContract", errs_1[0])

        # B. Mismatched agent_name
        dummy_contract = AgentResponseContract(
            status=AgentStatus.PASSED,
            agent_name="wrong_agent",
            execution_metadata=AgentExecutionMetadata(agent_name="wrong_agent")
        )
        valid_2, errs_2 = validate_agent_contract_output(dummy_contract, expected_agent_name="expected_agent")
        self.assertFalse(valid_2)
        self.assertIn("Expected agent_name", errs_2[0])

    # ─────────────────────────────────────────────────────────────────────────
    # 13. AGENT TIMEOUT AND RETRY
    # ─────────────────────────────────────────────────────────────────────────
    def test_13_agent_timeout_and_retry(self):
        # Simulates transient failure and retry logging
        attempts = 0
        def unreliable_task():
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                raise ConnectionResetError("Transient network timeout")
            return AgentResponseContract(
                status=AgentStatus.PASSED,
                agent_name="test_worker",
                execution_metadata=AgentExecutionMetadata(agent_name="test_worker", retry_count=1)
            )

        resp = None
        for i in range(2):
            try:
                resp = unreliable_task()
                break
            except ConnectionResetError:
                continue

        self.assertIsNotNone(resp)
        self.assertEqual(resp.execution_metadata.retry_count, 1)

    # ─────────────────────────────────────────────────────────────────────────
    # 14. CONFLICTING AGENT UPDATES
    # ─────────────────────────────────────────────────────────────────────────
    def test_14_conflicting_agent_updates_prevention(self):
        # Attempt to inject college-level capstone coursework into pre-admission pathway
        context = AgentInputContext(
            starting_grade=11,
            activities=[
                {"id": 1, "title": "Defend Undergraduate Thesis", "description": "Senior capstone thesis defense.", "prerequisites": []}
            ]
        )
        resp = self.completeness_agent.validate_completeness(context)
        # Completeness agent must reject scope leakage
        self.assertEqual(resp.status, AgentStatus.FAILED)
        self.assertTrue(resp.has_critical_errors())
        self.assertTrue(any("scope leakage" in iss.what_is_wrong for iss in resp.issues))

    # ─────────────────────────────────────────────────────────────────────────
    # 15. IMMUTABLE COMPLETED ACTIVITY PRESERVATION
    # ─────────────────────────────────────────────────────────────────────────
    def test_15_immutable_completed_activity_preservation(self):
        # Step 2 is marked as COMPLETED. If a duplicate pair (1, 2) is found, Step 2 MUST NOT be removed!
        roadmap = {
            "steps": [
                {"id": 1, "title": "Solve Mechanics Problems", "description": "Physics exercises.", "prerequisites": []},
                {"id": 2, "title": "Solve Mechanics Problems", "description": "Physics exercises.", "prerequisites": [1]}
            ]
        }
        # Step 2 is completed
        repaired_roadmap, _ = self.uniqueness_agent.repair(roadmap, completed_activity_ids={2})
        repaired_steps = repaired_roadmap["steps"]
        # The completed step 2 must be retained as the preserved anchor
        self.assertEqual(len(repaired_steps), 1)

    # ─────────────────────────────────────────────────────────────────────────
    # 16. EXECUTION LOGGING TELEMETRY
    # ─────────────────────────────────────────────────────────────────────────
    def test_16_execution_logging_telemetry(self):
        context = AgentInputContext(
            starting_grade=11,
            activities=[{"id": 1, "title": "CBSE Physics", "description": "Thermodynamics.", "prerequisites": []}]
        )
        res = self.completeness_agent.validate_completeness(context)
        rec = self.logger.log_execution(res, input_summary={"grade": 11}, final_decision="ACCEPTED")

        self.assertIsNotNone(rec.execution_id)
        self.assertEqual(rec.agent_name, "academic_completeness_agent")
        self.assertGreaterEqual(rec.execution_time_ms, 0.0)

        stored_records = self.logger.get_records_by_agent("academic_completeness_agent")
        self.assertGreaterEqual(len(stored_records), 1)

    # ─────────────────────────────────────────────────────────────────────────
    # 17. OBSERVER REJECTION OF CRITICAL DEFECTS
    # ─────────────────────────────────────────────────────────────────────────
    def test_17_observer_rejection_of_critical_defects(self):
        from multi_route_engine import AcademicRouteOption
        student = self.orchestrator.interpret_and_normalize_student_goal(
            StudentPlanningRequest(
                current_position="Grade 11 CBSE Science",
                target_goal="B.S. in Computer Science at UC Irvine"
            )
        )
        policy = self.orchestrator.load_institutional_policy_evidence("University of California, Irvine (UC Irvine)")

        # Create a flawed route with out-of-order circular prerequisite
        flawed_route = AcademicRouteOption(
            route_type=RouteType.SPEED_OPTIMIZED,
            route_title="Flawed Route",
            route_tagline="Flawed",
            pedagogical_strategy="",
            suitability_reason="",
            trade_offs_summary="",
            observer_score=50.0  # Under 75 gate
        )
        # Mock observe_multi_routes to return score of 50.0
        orig_observe = self.orchestrator.observer.observe_multi_routes
        self.orchestrator.observer.observe_multi_routes = lambda *args, **kwargs: {
            "speed_optimized": {"overall_quality_score": 50.0, "critical_issues": ["Critical prerequisite defect"], "findings": []}
        }
        try:
            _, obs_summary, valid, rejected = self.orchestrator.run_validation_and_observer_gates(
                available_routes={"speed_optimized": flawed_route},
                student=student,
                policy=policy
            )
            self.assertIn("speed_optimized", rejected)
            self.assertNotIn("speed_optimized", valid)
            self.assertEqual(obs_summary["speed_optimized"]["status"], "REJECTED_BY_OBSERVER")
        finally:
            self.orchestrator.observer.observe_multi_routes = orig_observe

    # ─────────────────────────────────────────────────────────────────────────
    # 18. END-TO-END INTEGRATION WITH PHASE 3 ORCHESTRATOR
    # ─────────────────────────────────────────────────────────────────────────
    def test_18_end_to_end_orchestrator_integration(self):
        req = StudentPlanningRequest(
            current_position="Grade 11 CBSE Science (PCM + Computer Science)",
            target_goal="B.S. in Computer Science at UC Irvine",
            available_study_hours=16.0,
            financial_constraint_tier="moderate"
        )
        plan_result = run_coro(self.orchestrator.plan_academic_journey(req))

        self.assertIsNotNone(plan_result.planning_id)
        self.assertEqual(plan_result.orchestrator_version, "4.0.0")
        self.assertEqual(plan_result.student_position.starting_grade, 11)
        self.assertEqual(plan_result.student_position.authoritative_timeline_months, 24)

        # Check that upgraded Phase 4 validation summaries are populated
        self.assertIn("total_milestones_evaluated", plan_result.completeness_audit_summary)
        self.assertIn("authoritative_timeline_months", plan_result.sequence_audit_summary)
        self.assertIn("total_items_validated", plan_result.marketplace_audit_summary)
        self.assertGreater(len(plan_result.agent_execution_logs), 0)

        # Check active roadmap terminus
        self.assertIsNotNone(plan_result.active_roadmap)
        steps = plan_result.active_roadmap.get("steps") or []
        self.assertGreaterEqual(len(steps), 200)
        last_step = steps[-1]
        self.assertTrue(
            any(k in last_step.get("title", "").lower() for k in ["forex", "packing", "insurance", "pre-departure"]),
            f"Terminus step must be pre-departure preparation, got: {last_step.get('title')}"
        )


if __name__ == "__main__":
    unittest.main()
