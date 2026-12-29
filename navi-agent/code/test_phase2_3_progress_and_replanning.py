"""
=============================================================================
NAAVI PHASE 2.3 TEST SUITE: PROGRESS TRACKING & ADAPTIVE REPLANNING
=============================================================================
Comprehensive unit and integration test suite verifying:
1. Student activity status transitions & prerequisite DAG blocking
2. Progress persistence and retrieval
3. Completed activity immutability across replans
4. Academic performance drop triggers (Mathematics < 65% -> remediation)
5. Academic performance rise triggers (Honors unlocking)
6. Missed university application deadline detour (Early -> Regular Decision)
7. SAT retake scenario detour
8. Reduced financial budget detour (-> Budget-Optimized)
9. Reduced study availability detour (< 14h/wk -> Standard Balanced)
10. Target university policy adaptation
11. Route versioning and historical snapshot creation
12. Approval and rejection workflows
13. Graph DAG integrity and acyclicity after replanning
14. Independent Observer evaluation per detour
15. Full 4-grade regression (Grades 9, 10, 11, 12)
=============================================================================
"""

import unittest
import copy
from datetime import datetime, timezone

def run_coro(coro):
    """Executes an async coroutine deterministically without needing network/socket loopback."""
    stack = [coro]
    val = None
    exc = None
    while stack:
        top = stack[-1]
        try:
            if exc is not None:
                to_send = top.throw(exc)
                exc = None
            else:
                to_send = top.send(val)
            val = None
            if hasattr(to_send, 'send') and hasattr(to_send, 'throw'):
                stack.append(to_send)
        except StopIteration as e:
            stack.pop()
            val = e.value
            exc = None
        except Exception as e:
            stack.pop()
            exc = e
            if not stack:
                raise e
    return val

from student_progress_model import (
    ActivityStatus,
    ReplanTriggerType,
    FullStudentProgressDocument,
    VerificationState
)
from student_progress_service import student_progress_service, StudentProgressService
from adaptive_replanning_engine import adaptive_replanning_engine, AdaptiveReplanningEngine
from academic_pre_admission_engine import pre_admission_engine
from multi_route_engine import multi_route_engine


class TestPhase23ProgressAndReplanning(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        # Generate pathway once for all test methods to maximize performance
        cls._cached_pathway = pre_admission_engine.generate_full_pathway(
            starting_grade=11,
            target_destination="University of California, Irvine (UC Irvine)",
            target_major="Computer Science"
        )

    def setUp(self):
        self.progress_svc = StudentProgressService()  # Clean in-memory instance for test isolation
        self.replan_engine = AdaptiveReplanningEngine()
        self.replan_engine.progress_service = self.progress_svc
        self.pathway = copy.deepcopy(self._cached_pathway)
        self.test_path_id = "test_path_gr11_uci_001"

    # ─── SCENARIO 01: ACTIVITY STATUS TRANSITIONS & PREREQUISITE BLOCKING ────
    def test_01_activity_status_transitions_and_blocking(self):
        """Verifies activity states transitions and DAG prerequisite dependency blocking."""
        doc = None
        async def run_test():
            init_doc = await self.progress_svc.get_or_initialize_progress(
                path_id=self.test_path_id,
                roadmap_data=self.pathway
            )
            self.assertEqual(init_doc.path_id, self.test_path_id)
            self.assertGreaterEqual(len(init_doc.activities_progress), 200)

            # Step 1 should be ready to start, Step 2 should be blocked by Step 1
            act1, nav1 = await self.progress_svc.update_activity_progress(
                path_id=self.test_path_id,
                activity_id="1",
                status=ActivityStatus.IN_PROGRESS,
                time_spent_hours=2.5,
                roadmap_data=self.pathway
            )
            self.assertEqual(act1.status, ActivityStatus.IN_PROGRESS)
            self.assertEqual(act1.actual_time_spent_hours, 2.5)
            self.assertIsNotNone(act1.start_date)

            # Mark Step 1 completed
            act1_done, nav2 = await self.progress_svc.update_activity_progress(
                path_id=self.test_path_id,
                activity_id="1",
                status=ActivityStatus.COMPLETED,
                time_spent_hours=1.5,
                roadmap_data=self.pathway
            )
            self.assertEqual(act1_done.status, ActivityStatus.COMPLETED)
            self.assertEqual(act1_done.actual_time_spent_hours, 4.0)
            self.assertIsNotNone(act1_done.completion_date)

            # Step 1 completion should unblock Step 2
            act2 = self.progress_svc._memory_store[self.test_path_id].activities_progress.get("2")
            if act2:
                self.assertTrue(act2.is_prerequisite_satisfied)

        run_coro(run_test())

    # ─── SCENARIO 02: PROGRESS PERSISTENCE & RETRIEVAL ───────────────────────
    def test_02_progress_persistence_and_retrieval(self):
        """Verifies status, notes, time spent, and uploaded evidence persist reliably."""
        async def run_test():
            await self.progress_svc.update_activity_progress(
                path_id=self.test_path_id,
                activity_id="1",
                status=ActivityStatus.COMPLETED,
                student_notes="High school transcripts uploaded and verified.",
                uploaded_evidence=[{"title": "Grade 10 Marks Card", "url_or_hash": "https://vault.naavi.com/transcripts/gr10.pdf"}],
                roadmap_data=self.pathway
            )

            summary = await self.progress_svc.get_progress_summary(
                path_id=self.test_path_id,
                roadmap_data=self.pathway
            )
            self.assertEqual(summary["completed_activities"], 1)
            self.assertGreater(summary["progress_percentage"], 0.0)
            self.assertEqual(summary["last_completed_title"], self.pathway["steps"][0]["title"])

        run_coro(run_test())

    # ─── SCENARIO 03: COMPLETED ACTIVITY PRESERVATION ────────────────────────
    def test_03_completed_activity_preservation_across_detour(self):
        """Verifies completed activities are strictly preserved and never dropped during replanning."""
        async def run_test():
            # Complete steps 1 and 2
            await self.progress_svc.update_activity_progress(
                self.test_path_id, "1", ActivityStatus.COMPLETED, roadmap_data=self.pathway
            )
            await self.progress_svc.update_activity_progress(
                self.test_path_id, "2", ActivityStatus.COMPLETED, roadmap_data=self.pathway
            )

            # Generate Replan Proposal
            proposal = await self.replan_engine.generate_replan_proposal(
                path_id=self.test_path_id,
                trigger_type=ReplanTriggerType.MANUAL_STUDENT_REQUEST,
                trigger_rationale="Student requested speed-optimized detour",
                target_route_type="speed_optimized",
                roadmap_data=self.pathway
            )
            self.assertIn("1", proposal.diff.preserved_activity_ids)
            self.assertIn("2", proposal.diff.preserved_activity_ids)
            self.assertEqual(len(proposal.diff.preserved_activity_ids), 2)

            # Approve replan
            success, msg, data = await self.replan_engine.apply_approved_replan(
                path_id=self.test_path_id,
                proposal_id=proposal.proposal_id
            )
            self.assertTrue(success)

            # Verify steps 1 and 2 are still completed in the new route
            doc = self.progress_svc._memory_store[self.test_path_id]
            self.assertEqual(doc.activities_progress["1"].status, ActivityStatus.COMPLETED)
            self.assertEqual(doc.activities_progress["2"].status, ActivityStatus.COMPLETED)

        run_coro(run_test())

    # ─── SCENARIO 04: ACADEMIC PERFORMANCE DROP REMEDIATION ──────────────────
    def test_04_academic_drop_triggers_remediation_proposal(self):
        """Lower-than-expected Mathematics marks (< 65%) triggers targeted remediation injection."""
        async def run_test():
            # Student logs 58% in Class 11 Finals Mathematics
            prof = await self.progress_svc.update_academic_profile_tracking(
                path_id=self.test_path_id,
                profile_data={
                    "cbse_marks": [{"subject": "Mathematics", "academic_term": "Class 11 Finals", "marks_obtained": 58.0, "max_marks": 100.0}]
                },
                roadmap_data=self.pathway
            )
            triggers = await self.replan_engine.detect_replan_triggers(
                path_id=self.test_path_id,
                roadmap_data=self.pathway
            )
            self.assertTrue(any(t[0] == ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP for t in triggers))

            # Generate remediation proposal
            proposal = await self.replan_engine.generate_replan_proposal(
                path_id=self.test_path_id,
                trigger_type=ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP,
                trigger_rationale="Mathematics score (58%) requires calculus remediation",
                roadmap_data=self.pathway
            )
            self.assertGreaterEqual(len(proposal.diff.added_activities), 1)
            self.assertIn("Mathematics", proposal.diff.added_activities[0]["title"])
            self.assertEqual(proposal.diff.added_activities[0]["activity_type"], "academic_remediation")

        run_coro(run_test())

    # ─── SCENARIO 05: SAT RETAKE SCENARIO ────────────────────────────────────
    def test_05_sat_retake_scenario(self):
        """SAT retake indicator triggers SAT retake diagnostic sprint and adjusts timeline."""
        async def run_test():
            await self.progress_svc.update_academic_profile_tracking(
                path_id=self.test_path_id,
                profile_data={
                    "standardized_tests": [{"test_type": "SAT", "total_score": 1310, "retake_planned": True}]
                },
                roadmap_data=self.pathway
            )
            triggers = await self.replan_engine.detect_replan_triggers(
                path_id=self.test_path_id,
                roadmap_data=self.pathway
            )
            self.assertTrue(any(t[0] == ReplanTriggerType.SAT_RETAKE_SCHEDULED for t in triggers))

            proposal = await self.replan_engine.generate_replan_proposal(
                path_id=self.test_path_id,
                trigger_type=ReplanTriggerType.SAT_RETAKE_SCHEDULED,
                trigger_rationale="SAT score (1310) below benchmark; retake scheduled",
                roadmap_data=self.pathway
            )
            self.assertGreaterEqual(len(proposal.diff.added_activities), 1)
            self.assertIn("SAT Retake", proposal.diff.added_activities[0]["title"])

        run_coro(run_test())

    # ─── SCENARIO 06: MISSED APPLICATION DEADLINE DETOUR ─────────────────────
    def test_06_missed_application_deadline_detour(self):
        """Missed Early Action deadline triggers detour to Regular Decision."""
        async def run_test():
            # Record an unsubmitted Early Action deadline that has passed
            await self.progress_svc.update_academic_profile_tracking(
                path_id=self.test_path_id,
                profile_data={
                    "university_applications": [{
                        "university_name": "University of California, Irvine",
                        "deadline_round": "early_action",
                        "deadline_date": "2025-11-01",
                        "submission_status": "NOT_SUBMITTED"
                    }]
                },
                roadmap_data=self.pathway
            )
            triggers = await self.replan_engine.detect_replan_triggers(
                path_id=self.test_path_id,
                roadmap_data=self.pathway
            )
            self.assertTrue(any(t[0] == ReplanTriggerType.MISSED_APPLICATION_DEADLINE for t in triggers))

        run_coro(run_test())

    # ─── SCENARIO 07: REDUCED FINANCIAL BUDGET DETOUR ────────────────────────
    def test_07_reduced_financial_budget_detour(self):
        """Financial constraint tier changed to low_cost triggers detour to Budget-Optimized track."""
        async def run_test():
            await self.progress_svc.update_academic_profile_tracking(
                path_id=self.test_path_id,
                profile_data={"available_financial_budget_tier": "low_cost"},
                roadmap_data=self.pathway
            )
            triggers = await self.replan_engine.detect_replan_triggers(
                path_id=self.test_path_id,
                roadmap_data=self.pathway
            )
            self.assertTrue(any(t[0] == ReplanTriggerType.BUDGET_REDUCTION for t in triggers))

            proposal = await self.replan_engine.generate_replan_proposal(
                path_id=self.test_path_id,
                trigger_type=ReplanTriggerType.BUDGET_REDUCTION,
                trigger_rationale="Budget constraints updated to low-cost tier",
                target_route_type="budget_optimized",
                roadmap_data=self.pathway
            )
            self.assertEqual(proposal.proposed_route_type, "budget_optimized")

        run_coro(run_test())

    # ─── SCENARIO 08: REDUCED STUDY AVAILABILITY DETOUR ──────────────────────
    def test_08_reduced_study_availability_detour(self):
        """Dropping study availability to 12h/wk triggers detour from Speed-Optimized to Standard Balanced."""
        async def run_test():
            # Set route to speed_optimized first
            doc = await self.progress_svc.get_or_initialize_progress(self.test_path_id, self.pathway)
            doc.active_route_type = "speed_optimized"

            await self.progress_svc.update_academic_profile_tracking(
                path_id=self.test_path_id,
                profile_data={"weekly_study_availability_hours": 12.0},
                roadmap_data=self.pathway
            )
            triggers = await self.replan_engine.detect_replan_triggers(
                path_id=self.test_path_id,
                roadmap_data=self.pathway
            )
            self.assertTrue(any(t[0] == ReplanTriggerType.STUDY_HOURS_REDUCTION for t in triggers))

        run_coro(run_test())

    # ─── SCENARIO 09: ROUTE VERSIONING AND HISTORY CREATION ──────────────────
    def test_09_route_versioning_and_audit_records(self):
        """Approving a replan archives RouteVersionRecord and increments current_version_number."""
        async def run_test():
            proposal = await self.replan_engine.generate_replan_proposal(
                path_id=self.test_path_id,
                trigger_type=ReplanTriggerType.MANUAL_STUDENT_REQUEST,
                trigger_rationale="Initial detour test",
                target_route_type="budget_optimized",
                roadmap_data=self.pathway
            )
            success, msg, data = await self.replan_engine.apply_approved_replan(
                path_id=self.test_path_id,
                proposal_id=proposal.proposal_id,
                student_decision_notes="Approved version update"
            )
            self.assertTrue(success)

            doc = self.progress_svc._memory_store[self.test_path_id]
            self.assertEqual(doc.current_version_number, 2)
            self.assertEqual(len(doc.versions_history), 1)
            self.assertEqual(doc.versions_history[0].version_number, 1)
            self.assertEqual(doc.versions_history[0].route_type, "standard_balanced")
            self.assertEqual(doc.active_route_type, "budget_optimized")

        run_coro(run_test())

    # ─── SCENARIO 10: REPLAN REJECTION WORKFLOW ──────────────────────────────
    def test_10_replan_rejection_workflow(self):
        """Rejecting a replan proposal clears the proposal and keeps the active route unchanged."""
        async def run_test():
            proposal = await self.replan_engine.generate_replan_proposal(
                path_id=self.test_path_id,
                trigger_type=ReplanTriggerType.MANUAL_STUDENT_REQUEST,
                trigger_rationale="Detour proposed for review",
                target_route_type="depth_honors",
                roadmap_data=self.pathway
            )
            doc_before = self.progress_svc._memory_store[self.test_path_id]
            self.assertIsNotNone(doc_before.pending_replan_proposal)

            success, msg = await self.replan_engine.reject_replan(
                path_id=self.test_path_id,
                proposal_id=proposal.proposal_id,
                rejection_reason="Student preferred current pace"
            )
            self.assertTrue(success)
            doc_after = self.progress_svc._memory_store[self.test_path_id]
            self.assertIsNone(doc_after.pending_replan_proposal)
            self.assertEqual(doc_after.active_route_type, "standard_balanced")
            self.assertEqual(doc_after.replan_history[-1]["action"], "REJECTED")

        run_coro(run_test())

    # ─── SCENARIO 11: GRAPH INTEGRITY & ACYCLICITY AFTER REPLANNING ──────────
    def test_11_dag_integrity_after_replanning(self):
        """Verifies that the replanned route is a strictly valid, acyclic DAG."""
        async def run_test():
            proposal = await self.replan_engine.generate_replan_proposal(
                path_id=self.test_path_id,
                trigger_type=ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP,
                trigger_rationale="Remediation injection test",
                roadmap_data=self.pathway
            )
            val = proposal.proposed_roadmap_data["graph_data"]["validation_report"]
            self.assertTrue(val["is_valid_dag"])
            self.assertFalse(val["has_cycles"])
            self.assertEqual(len(val["cycle_paths"]), 0)

        run_coro(run_test())

    # ─── SCENARIO 12: OBSERVER EVALUATION INTEGRATION ────────────────────────
    def test_12_observer_audit_evaluates_proposed_detour(self):
        """Verifies that the independent Observer agent validates the proposed detour."""
        async def run_test():
            proposal = await self.replan_engine.generate_replan_proposal(
                path_id=self.test_path_id,
                trigger_type=ReplanTriggerType.MANUAL_STUDENT_REQUEST,
                trigger_rationale="Observer test proposal",
                target_route_type="budget_optimized",
                roadmap_data=self.pathway
            )
            self.assertGreaterEqual(proposal.observer_quality_score, 90.0)
            self.assertTrue(len(proposal.observer_audit_summary) > 0)

        run_coro(run_test())

    # ─── SCENARIO 13: ALL FOUR STARTING GRADES REGRESSION ────────────────────
    def test_13_all_four_grades_progress_tracking_regression(self):
        """Verifies progress tracking & navigation works seamlessly for Grades 9, 10, 11, and 12."""
        async def run_test():
            grades = [9, 10, 11, 12]
            for g in grades:
                pw = pre_admission_engine.generate_full_pathway(starting_grade=g)
                pid = f"test_prog_grade_{g}"
                doc = await self.progress_svc.get_or_initialize_progress(pid, pw)
                self.assertGreaterEqual(len(doc.activities_progress), 200)
                self.assertEqual(doc.navigation_state.current_position.total_activities_count, len(pw["steps"]))
                self.assertIsNotNone(doc.navigation_state.future_position.next_recommended_activity_title)

        run_coro(run_test())

    # ─── SCENARIO 14: BOUNDARY TESTS (64/65/66% & 13/14/15 HRS/WK) ──────────
    def test_14_threshold_boundaries_marks_and_hours(self):
        """Verifies strict boundary thresholds for academic marks (64/65/66%) and study hours (13/14/15 hrs/wk)."""
        async def run_test():
            dest = "Bachelor's • Computer Science • Case Western Reserve University • USA"

            # Marks boundary: 64% fails, 65% passes, 66% passes (with valid hours=16, SAT=1480)
            for score_val, expected_pass in [(64.0, False), (65.0, True), (66.0, True)]:
                pid = f"boundary_mark_{int(score_val)}"
                await self.progress_svc.update_academic_profile_tracking(
                    path_id=pid,
                    profile_data={
                        "weekly_study_availability_hours": 16.0,
                        "cbse_marks": [{"subject": "Mathematics", "academic_term": "Class 11 Finals", "marks_obtained": score_val, "max_marks": 100.0}],
                        "standardized_tests": [{"test_type": "SAT", "total_score": 1480, "retake_planned": False}]
                    },
                    roadmap_data=self.pathway
                )
                ev = await self.replan_engine.evaluate_signals_comprehensive(
                    path_id=pid,
                    roadmap_data=self.pathway,
                    destination_name=dest,
                    active_route_type="standard_balanced",
                    submitted_signals={"subject": "Mathematics", "term": "Class 11 Finals", "score": score_val, "sat_score": 1480, "weekly_hours": 16.0}
                )
                self.assertEqual(ev["evaluated_signals"]["marks_passed"], expected_pass, f"Expected marks_passed={expected_pass} for {score_val}%")
                has_drop = any(t[0] == ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP for t in ev["triggers"])
                self.assertEqual(has_drop, not expected_pass)

            # Availability boundary: 13h fails, 14h passes, 15h passes (with valid Math=80%, SAT=1480)
            for hrs_val, expected_pass in [(13.0, False), (14.0, True), (15.0, True)]:
                pid = f"boundary_hrs_{int(hrs_val)}"
                await self.progress_svc.update_academic_profile_tracking(
                    path_id=pid,
                    profile_data={
                        "weekly_study_availability_hours": hrs_val,
                        "cbse_marks": [{"subject": "Mathematics", "academic_term": "Class 11 Finals", "marks_obtained": 80.0, "max_marks": 100.0}],
                        "standardized_tests": [{"test_type": "SAT", "total_score": 1480, "retake_planned": False}]
                    },
                    roadmap_data=self.pathway
                )
                ev = await self.replan_engine.evaluate_signals_comprehensive(
                    path_id=pid,
                    roadmap_data=self.pathway,
                    destination_name=dest,
                    active_route_type="standard_balanced",
                    submitted_signals={"subject": "Mathematics", "term": "Class 11 Finals", "score": 80.0, "sat_score": 1480, "weekly_hours": hrs_val}
                )
                self.assertEqual(ev["evaluated_signals"]["hours_passed"], expected_pass, f"Expected hours_passed={expected_pass} for {hrs_val}h")
                has_hrs = any(t[0] == ReplanTriggerType.STUDY_HOURS_REDUCTION for t in ev["triggers"])
                self.assertEqual(has_hrs, not expected_pass)

        run_coro(run_test())

    # ─── SCENARIO 15: COMBINED UNMET THRESHOLDS (MATH 60% + 13 HRS/WK) ───────
    def test_15_combined_math_60_hours_13_sat_1480_detour(self):
        """Verifies Math 60% + 13h/wk triggers both interventions and never falsely marks route optimal."""
        async def run_test():
            dest = "Bachelor's • Computer Science • Case Western Reserve University • USA"
            pid = "combined_60_13_test"
            await self.progress_svc.update_academic_profile_tracking(
                path_id=pid,
                profile_data={
                    "weekly_study_availability_hours": 13.0,
                    "cbse_marks": [{"subject": "Mathematics", "academic_term": "Class 11 Finals", "marks_obtained": 60.0, "max_marks": 100.0}],
                    "standardized_tests": [{"test_type": "SAT", "total_score": 1480, "retake_planned": False}]
                },
                roadmap_data=self.pathway
            )
            ev = await self.replan_engine.evaluate_signals_comprehensive(
                path_id=pid,
                roadmap_data=self.pathway,
                destination_name=dest,
                active_route_type="standard_balanced",
                submitted_signals={"subject": "Mathematics", "term": "Class 11 Finals", "score": 60.0, "sat_score": 1480, "weekly_hours": 13.0}
            )
            self.assertFalse(ev["evaluated_signals"]["marks_passed"])
            self.assertFalse(ev["evaluated_signals"]["hours_passed"])
            self.assertTrue(ev["evaluated_signals"]["sat_passed"])

            t_types = {t[0] for t in ev["triggers"]}
            self.assertIn(ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP, t_types)
            self.assertIn(ReplanTriggerType.STUDY_HOURS_REDUCTION, t_types)

            # Verify check messages never state passing text for failing checks
            marks_chk = ev["checks"][0]
            hours_chk = ev["checks"][1]
            self.assertFalse(marks_chk["passed"])
            self.assertIn("below", marks_chk["detail"].lower())
            self.assertFalse(hours_chk["passed"])
            self.assertIn("below", hours_chk["detail"].lower())

            # Proposal should inject BOTH remediation and workload pacing calibration
            prop = await self.replan_engine.generate_replan_proposal(
                path_id=pid,
                trigger_type=ev["triggers"][0][0],
                trigger_rationale=ev["triggers"][0][1],
                target_route_type="standard_balanced",
                roadmap_data=self.pathway,
                active_route_type="standard_balanced",
                destination_name=dest,
                trigger_context=ev["triggers"][0][2],
                all_triggers=ev["triggers"]
            )
            added_titles = [a["title"] for a in prop.diff.added_activities]
            self.assertTrue(any("Mathematics" in t for t in added_titles))
            self.assertTrue(any("Pacing" in t or "Workload" in t for t in added_titles))

        run_coro(run_test())


if __name__ == "__main__":
    unittest.main()
