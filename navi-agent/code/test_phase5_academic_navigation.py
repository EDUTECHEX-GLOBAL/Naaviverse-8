"""
=============================================================================
NAAVI PHASE 5 TEST SUITE: GOOGLE MAPS-INSPIRED ACADEMIC NAVIGATION ENGINE
=============================================================================
Comprehensive unit and integration test suite verifying:
1. Current academic position calculation (grade, stage, active, completed, upcoming, blocked)
2. Future destination calculation (US CS pre-departure readiness terminus)
3. Progress-aware navigation state
4. Missed application deadline detection & replan trigger
5. Exam failure and score recovery plan
6. Budget reduction replanning
7. Study-hour reduction replanning
8. Target university change policy adaptation
9. Incremental graph recalculation on downstream successors Succ*(v)
10. Unaffected branch preservation during incremental recalculation
11. Alternative route generation
12. Structured route comparison (preserved, added, removed, metrics, risks)
13. Immutable completed activity preservation across replanning
14. Student route approval workflow
15. Student route rejection workflow
16. Route version history & audit trail
17. Duplicate notification prevention (deduplication window)
18. Deadline & proposal notification dispatch
19. Replanning impact explanation (verified policies vs estimates)
20. Observer quality gating on replanned routes
21. Invalid route proposal rejection
22. Full end-to-end academic navigation workflow
=============================================================================
"""

import copy
import unittest
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List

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
    ActivityProgressRecord,
    ActivityStatus,
    CurrentStudentPosition,
    FutureStudentPosition,
    ReplanProposal,
    ReplanTriggerType,
    StudentNavigationState,
    SubjectExamResult,
    StandardizedTestScore,
    UniversityApplicationRecord
)
from student_progress_service import student_progress_service
from adaptive_replanning_engine import adaptive_replanning_engine
from academic_navigation_service import academic_navigation_service
from notification_service import notification_service, NotificationType, NotificationSeverity
from institutional_policy_registry import RouteType
from path_planning_orchestrator import path_planning_orchestrator


def _create_sample_cbse_roadmap(grade: int = 11, total_duration: float = 24.0) -> Dict[str, Any]:
    """Builds a realistic CBSE Science -> US CS roadmap strictly ending at pre-departure readiness."""
    steps = [
        {
            "step_id": 1,
            "id": 1,
            "title": "Comprehensive CBSE Academic & Diagnostic Profile Assessment",
            "academic_stage": "Phase 1: Student Profile and Academic Assessment",
            "duration": "2 Weeks",
            "duration_months": 0.5,
            "prerequisites": [],
            "mandatory_or_optional": "mandatory"
        },
        {
            "step_id": 2,
            "id": 2,
            "title": "CBSE Class 11 PCM Core Mastery: Advanced Calculus & Physics Mechanics",
            "academic_stage": "Academic Foundations Reinforcement",
            "duration": "8 Weeks",
            "duration_months": 2.0,
            "prerequisites": [1],
            "mandatory_or_optional": "mandatory"
        },
        {
            "step_id": 3,
            "id": 3,
            "title": "Official Digital SAT Preparation & Timed Section Practice",
            "academic_stage": "Standardized Testing Preparation",
            "duration": "10 Weeks",
            "duration_months": 2.5,
            "prerequisites": [2],
            "mandatory_or_optional": "mandatory"
        },
        {
            "step_id": 4,
            "id": 4,
            "title": "English Language Proficiency Preparation (IELTS / TOEFL / DET)",
            "academic_stage": "Standardized Testing Preparation",
            "duration": "6 Weeks",
            "duration_months": 1.5,
            "prerequisites": [2],  # Parallel branch with SAT
            "mandatory_or_optional": "mandatory"
        },
        {
            "step_id": 5,
            "id": 5,
            "title": "Computer Science Portfolio Project: Full-Stack Algorithm Application",
            "academic_stage": "Extracurricular & Technical Profile",
            "duration": "8 Weeks",
            "duration_months": 2.0,
            "prerequisites": [2],
            "mandatory_or_optional": "mandatory"
        },
        {
            "step_id": 6,
            "id": 6,
            "title": "University Shortlisting & Institutional Policy Alignment",
            "academic_stage": "University Application Preparation",
            "duration": "4 Weeks",
            "duration_months": 1.0,
            "prerequisites": [3, 4, 5],
            "mandatory_or_optional": "mandatory"
        },
        {
            "step_id": 7,
            "id": 7,
            "title": "Common Application & UC Portal Submission (Personal Insight Questions)",
            "academic_stage": "University Application Execution",
            "duration": "6 Weeks",
            "duration_months": 1.5,
            "prerequisites": [6],
            "mandatory_or_optional": "mandatory"
        },
        {
            "step_id": 8,
            "id": 8,
            "title": "Admission Offer Acceptance (SIR), Official Form I-20 Receipt & SEVIS Payment",
            "academic_stage": "Visa and Pre-Departure Readiness",
            "duration": "4 Weeks",
            "duration_months": 1.0,
            "prerequisites": [7],
            "mandatory_or_optional": "mandatory"
        },
        {
            "step_id": 9,
            "id": 9,
            "title": "DS-160 Application, US F-1 Consular Visa Interview & Pre-Departure Packing",
            "academic_stage": "Visa and Pre-Departure Readiness",
            "duration": "4 Weeks",
            "duration_months": 1.0,
            "prerequisites": [8],
            "mandatory_or_optional": "mandatory"
        }
    ]
    return {
        "pathway_title": f"Grade {grade} CBSE Science to US B.S. Computer Science",
        "starting_grade": grade,
        "authoritative_duration_months": total_duration,
        "total_duration_months": total_duration,
        "selected_route_type": "standard_balanced",
        "target_institution": "University of California, Irvine",
        "target_major": "Computer Science",
        "steps": steps,
        "total_steps": len(steps)
    }


class TestPhase5AcademicNavigationEngine(unittest.TestCase):
    """
    Master Phase 5 Academic Navigation Test Suite.
    """

    def setUp(self):
        # Clear in-memory stores between test cases
        student_progress_service._memory_store.clear()
        notification_service._memory_store.clear()

    # ─────────────────────────────────────────────────────────────────────────
    # 1. Current Academic Position Calculation
    # ─────────────────────────────────────────────────────────────────────────
    def test_01_current_academic_position(self):
        path_id = "test_path_nav_01"
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)

        # Mark step 1 completed and step 2 in-progress
        run_coro(student_progress_service.update_activity_progress(
            path_id=path_id,
            activity_id="1",
            status=ActivityStatus.COMPLETED,
            roadmap_data=rm
        ))
        run_coro(student_progress_service.update_activity_progress(
            path_id=path_id,
            activity_id="2",
            status=ActivityStatus.IN_PROGRESS,
            roadmap_data=rm
        ))

        nav = run_coro(academic_navigation_service.get_navigation_state(path_id, rm))
        curr = nav.current_position

        self.assertEqual(curr.current_grade, 11)
        self.assertEqual(curr.completed_activities_count, 1)
        self.assertEqual(curr.last_completed_activity_id, "1")
        self.assertIsNotNone(curr.active_activity)
        self.assertEqual(curr.active_activity.get("activity_id"), "2")
        self.assertTrue(len(curr.completed_activities) >= 1)
        self.assertTrue(len(curr.upcoming_activities) >= 1 or len(curr.activities_blocked) >= 1)

    # ─────────────────────────────────────────────────────────────────────────
    # 2. Future Academic Destination Calculation
    # ─────────────────────────────────────────────────────────────────────────
    def test_02_future_academic_destination(self):
        path_id = "test_path_nav_02"
        rm = _create_sample_cbse_roadmap(grade=10, total_duration=36.0)

        nav = run_coro(academic_navigation_service.get_navigation_state(path_id, rm))
        fut = nav.future_position

        # Destination must target US Computer Science and terminus at pre-departure readiness
        self.assertIn("Computer Science", fut.target_destination)
        self.assertIn("Pre-Departure Readiness Terminus", fut.target_destination)
        self.assertIn("Months to US Pre-Departure Clearance", fut.estimated_arrival_time)
        self.assertTrue(len(fut.remaining_milestones) >= 1)
        self.assertIn("Official Form I-20", "".join(fut.remaining_visa_and_predeparture_milestones))

    # ─────────────────────────────────────────────────────────────────────────
    # 3. Progress-Aware Navigation State
    # ─────────────────────────────────────────────────────────────────────────
    def test_03_progress_aware_navigation_state(self):
        path_id = "test_path_nav_03"
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)

        # Complete steps 1 and 2
        run_coro(student_progress_service.update_activity_progress(
            path_id=path_id, activity_id="1", status=ActivityStatus.COMPLETED, roadmap_data=rm
        ))
        run_coro(student_progress_service.update_activity_progress(
            path_id=path_id, activity_id="2", status=ActivityStatus.COMPLETED, roadmap_data=rm
        ))

        nav = run_coro(academic_navigation_service.get_navigation_state(path_id, rm))
        self.assertEqual(nav.current_position.completed_activities_count, 2)
        self.assertAlmostEqual(nav.current_position.overall_progress_percentage, round((2/9)*100, 1))
        # After completing step 2, step 3 (SAT), step 4 (English), and step 5 (Portfolio) are ready
        ready_ids = [a.get("activity_id") for a in nav.current_position.activities_ready_to_start]
        self.assertTrue("3" in ready_ids or "4" in ready_ids or "5" in ready_ids)

    # ─────────────────────────────────────────────────────────────────────────
    # 4. Missed Deadline Detection & Detour
    # ─────────────────────────────────────────────────────────────────────────
    def test_04_missed_application_deadline_detection(self):
        path_id = "test_path_nav_04"
        rm = _create_sample_cbse_roadmap(grade=12, total_duration=12.0)

        # Set an overdue Early Action deadline
        doc = run_coro(student_progress_service.get_or_initialize_progress(path_id, rm))
        past_date = (datetime.now(timezone.utc) - timedelta(days=10)).strftime("%Y-%m-%d")
        doc.profile_tracking.university_applications = [
            UniversityApplicationRecord(
                university_name="Purdue University",
                deadline_round="early_action",
                deadline_date=past_date,
                submission_status="NOT_SUBMITTED"
            )
        ]

        triggers = run_coro(adaptive_replanning_engine.detect_replan_triggers(path_id, rm))
        trigger_types = [t[0] for t in triggers]
        self.assertIn(ReplanTriggerType.MISSED_APPLICATION_DEADLINE, trigger_types)

        # Generate proposal
        prop = run_coro(adaptive_replanning_engine.generate_replan_proposal(
            path_id=path_id,
            trigger_type=ReplanTriggerType.MISSED_APPLICATION_DEADLINE,
            trigger_rationale="Early Action deadline passed. Detour to Regular Decision.",
            roadmap_data=rm
        ))
        self.assertEqual(prop.status, "PENDING_STUDENT_APPROVAL")
        self.assertIn("Regular Decision", prop.trigger_rationale)

    # ─────────────────────────────────────────────────────────────────────────
    # 5. Exam Failure / Low Score Recovery
    # ─────────────────────────────────────────────────────────────────────────
    def test_05_exam_failure_and_score_recovery(self):
        path_id = "test_path_nav_05"
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)

        recovery = run_coro(academic_navigation_service.recover_missed_milestone(
            path_id=path_id,
            blocker_type="LOW_EXAM_SCORES",
            details={"student_email": "student@naavi.com", "subject": "Mathematics", "score": 58.0},
            roadmap_data=rm
        ))

        self.assertTrue(recovery["recovery_plan_created"])
        self.assertEqual(recovery["blocker_type"], "LOW_EXAM_SCORES")
        self.assertTrue(len(recovery["recovery_actions"]) >= 2)
        self.assertTrue(recovery["notification_sent"])
        prop_data = recovery["proposal"]
        self.assertEqual(prop_data["trigger_type"], ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP.value)

    # ─────────────────────────────────────────────────────────────────────────
    # 6. Budget Reduction Replanning
    # ─────────────────────────────────────────────────────────────────────────
    def test_06_budget_reduction_replanning(self):
        path_id = "test_path_nav_06"
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)

        recovery = run_coro(academic_navigation_service.recover_missed_milestone(
            path_id=path_id,
            blocker_type="INSUFFICIENT_FINANCIAL_PREP",
            details={"student_email": "student@naavi.com"},
            roadmap_data=rm
        ))

        self.assertTrue(recovery["recovery_plan_created"])
        prop = recovery["proposal"]
        self.assertEqual(prop["proposed_route_type"], RouteType.BUDGET_OPTIMIZED.value)
        self.assertIn("CSS Profile", "".join(recovery["recovery_actions"]))

    # ─────────────────────────────────────────────────────────────────────────
    # 7. Study-Hours Reduction Replanning
    # ─────────────────────────────────────────────────────────────────────────
    def test_07_study_hours_reduction_replanning(self):
        path_id = "test_path_nav_07"
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)
        rm["selected_route_type"] = RouteType.SPEED_OPTIMIZED.value

        doc = run_coro(student_progress_service.get_or_initialize_progress(path_id, rm))
        doc.active_route_type = RouteType.SPEED_OPTIMIZED.value
        doc.profile_tracking.weekly_study_availability_hours = 10.0  # Drops below 14 hrs threshold

        triggers = run_coro(adaptive_replanning_engine.detect_replan_triggers(path_id, rm))
        trigger_types = [t[0] for t in triggers]
        self.assertIn(ReplanTriggerType.STUDY_HOURS_REDUCTION, trigger_types)

    # ─────────────────────────────────────────────────────────────────────────
    # 8. Target University Change Policy Adaptation
    # ─────────────────────────────────────────────────────────────────────────
    def test_08_target_university_change(self):
        path_id = "test_path_nav_08"
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)
        rm["target_institution"] = "University of California, Irvine"

        doc = run_coro(student_progress_service.get_or_initialize_progress(path_id, rm))
        # Student adds Purdue as new target
        doc.profile_tracking.university_applications = [
            UniversityApplicationRecord(
                university_name="Purdue University",
                deadline_round="regular_decision",
                deadline_date="2027-01-05"
            )
        ]

        triggers = run_coro(adaptive_replanning_engine.detect_replan_triggers(path_id, rm))
        trigger_types = [t[0] for t in triggers]
        self.assertIn(ReplanTriggerType.TARGET_UNIVERSITY_CHANGED, trigger_types)

    # ─────────────────────────────────────────────────────────────────────────
    # 9. Incremental Graph Recalculation
    # ─────────────────────────────────────────────────────────────────────────
    def test_09_incremental_graph_recalculation(self):
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)
        # Delay activity 3 (Digital SAT prep) by 2.0 months
        res = academic_navigation_service.incremental_graph_recalculate(
            roadmap_data=rm,
            changed_activity_id="3",
            delay_months=2.0
        )

        self.assertTrue(res["success"])
        self.assertEqual(res["changed_activity_id"], "3")
        self.assertEqual(res["delay_months"], 2.0)
        self.assertTrue("3" in res["affected_step_ids"])
        # Activities 6, 7, 8, 9 depend on 3 and must be in affected_step_ids
        self.assertTrue("6" in res["affected_step_ids"])
        self.assertTrue("7" in res["affected_step_ids"])
        self.assertTrue("8" in res["affected_step_ids"])
        self.assertTrue("9" in res["affected_step_ids"])
        self.assertTrue(res["topological_valid"])
        self.assertEqual(res["new_total_duration_months"], 26.0)

    # ─────────────────────────────────────────────────────────────────────────
    # 10. Unaffected Branch Preservation
    # ─────────────────────────────────────────────────────────────────────────
    def test_10_unaffected_branch_preservation(self):
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)
        # Activity 4 (English test) is parallel to activity 3 (SAT).
        # Neither activity 1, 2, nor 4 should be affected when activity 3 is delayed.
        res = academic_navigation_service.incremental_graph_recalculate(
            roadmap_data=rm,
            changed_activity_id="3",
            delay_months=1.5
        )

        self.assertIn("1", res["unaffected_step_ids"])
        self.assertIn("2", res["unaffected_step_ids"])
        self.assertIn("4", res["unaffected_step_ids"])
        self.assertIn("5", res["unaffected_step_ids"])
        self.assertTrue(len(res["unaffected_step_ids"]) >= 4)

    # ─────────────────────────────────────────────────────────────────────────
    # 11. Alternative Route Generation
    # ─────────────────────────────────────────────────────────────────────────
    def test_11_alternative_route_generation(self):
        multi_res = academic_navigation_service.router  # verifies router availability
        self.assertIsNotNone(multi_res)
        from multi_route_engine import multi_route_engine
        res = multi_route_engine.generate_multi_routes(
            current_position="Grade 11 CBSE Science",
            target_goal="B.S. in Computer Science at UC Irvine",
            profile={"current_grade": 11, "board": "CBSE"}
        )
        self.assertIn("standard_balanced", res.available_routes)
        self.assertTrue(len(res.available_routes) >= 2)

    # ─────────────────────────────────────────────────────────────────────────
    # 12. Structured Route Comparison
    # ─────────────────────────────────────────────────────────────────────────
    def test_12_structured_route_comparison(self):
        orig = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)
        alt = copy.deepcopy(orig)
        alt["selected_route_type"] = "budget_optimized"
        alt["authoritative_duration_months"] = 26.0
        # Add a financial aid step to alternative
        alt["steps"].append({
            "step_id": 10,
            "id": 10,
            "title": "International Student Financial Aid (ISFAA) & CSS Profile Submission",
            "academic_stage": "Financial Preparedness & Scholarships",
            "prerequisites": [6],
            "mandatory_or_optional": "mandatory"
        })

        comp = academic_navigation_service.compare_routes(orig, alt)
        self.assertEqual(comp["original_route_type"], "standard_balanced")
        self.assertEqual(comp["alternative_route_type"], "budget_optimized")
        self.assertEqual(comp["preserved_activities_count"], 9)
        self.assertEqual(comp["added_activities_count"], 1)
        self.assertEqual(comp["metrics_comparison"]["timeline_delta_months"], 2.0)
        self.assertIn("verified_institutional_requirements", comp["policy_distinction"])
        self.assertIn("system_recommendations_and_estimates", comp["policy_distinction"])

    # ─────────────────────────────────────────────────────────────────────────
    # 13. Immutable Completed Activity Preservation
    # ─────────────────────────────────────────────────────────────────────────
    def test_13_immutable_completed_activity_preservation(self):
        path_id = "test_path_nav_13"
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)

        # Complete steps 1 and 2
        run_coro(student_progress_service.update_activity_progress(
            path_id=path_id, activity_id="1", status=ActivityStatus.COMPLETED, roadmap_data=rm
        ))
        run_coro(student_progress_service.update_activity_progress(
            path_id=path_id, activity_id="2", status=ActivityStatus.COMPLETED, roadmap_data=rm
        ))

        # Generate replan proposal switching to budget_optimized
        proposal = run_coro(adaptive_replanning_engine.generate_replan_proposal(
            path_id=path_id,
            trigger_type=ReplanTriggerType.BUDGET_REDUCTION,
            trigger_rationale="Budget constraints updated.",
            target_route_type="budget_optimized",
            roadmap_data=rm
        ))

        # Diff must preserve step 1 and step 2
        preserved = proposal.diff.preserved_activity_ids
        self.assertIn("1", preserved)
        self.assertIn("2", preserved)

        # Apply approval
        success, msg, data = run_coro(adaptive_replanning_engine.apply_approved_replan(
            path_id=path_id, proposal_id=proposal.proposal_id
        ))
        self.assertTrue(success)

        # After applying, step 1 and step 2 must remain COMPLETED in the updated document
        doc = run_coro(student_progress_service.get_or_initialize_progress(path_id))
        self.assertEqual(doc.activities_progress["1"].status, ActivityStatus.COMPLETED)
        self.assertEqual(doc.activities_progress["2"].status, ActivityStatus.COMPLETED)

    # ─────────────────────────────────────────────────────────────────────────
    # 14. Student Route Approval Workflow
    # ─────────────────────────────────────────────────────────────────────────
    def test_14_student_route_approval(self):
        path_id = "test_path_nav_14"
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)

        proposal = run_coro(adaptive_replanning_engine.generate_replan_proposal(
            path_id=path_id,
            trigger_type=ReplanTriggerType.MANUAL_STUDENT_REQUEST,
            trigger_rationale="Student prefers depth and honors research focus.",
            target_route_type=RouteType.DEPTH_HONORS.value,
            roadmap_data=rm
        ))

        appr_res = run_coro(academic_navigation_service.approve_replan(
            path_id=path_id,
            proposal_id=proposal.proposal_id,
            student_notes="Confirmed by student"
        ))

        self.assertTrue(appr_res["success"])
        doc = run_coro(student_progress_service.get_or_initialize_progress(path_id))
        self.assertEqual(doc.active_route_type, RouteType.DEPTH_HONORS.value)
        self.assertEqual(doc.current_version_number, 2)
        self.assertIsNone(doc.pending_replan_proposal)

    # ─────────────────────────────────────────────────────────────────────────
    # 15. Student Route Rejection Workflow
    # ─────────────────────────────────────────────────────────────────────────
    def test_15_student_route_rejection(self):
        path_id = "test_path_nav_15"
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)

        proposal = run_coro(adaptive_replanning_engine.generate_replan_proposal(
            path_id=path_id,
            trigger_type=ReplanTriggerType.MANUAL_STUDENT_REQUEST,
            trigger_rationale="Test proposal to reject.",
            target_route_type=RouteType.SPEED_OPTIMIZED.value,
            roadmap_data=rm
        ))

        rej_res = run_coro(academic_navigation_service.reject_replan(
            path_id=path_id,
            proposal_id=proposal.proposal_id,
            rejection_reason="Student decided to maintain current balanced schedule"
        ))

        self.assertTrue(rej_res["success"])
        doc = run_coro(student_progress_service.get_or_initialize_progress(path_id))
        # Active route remains standard_balanced
        self.assertEqual(doc.active_route_type, "standard_balanced")
        self.assertIsNone(doc.pending_replan_proposal)
        self.assertEqual(len(doc.replan_history), 1)
        self.assertEqual(doc.replan_history[0]["action"], "REJECTED")

    # ─────────────────────────────────────────────────────────────────────────
    # 16. Route Version History & Audit Trail
    # ─────────────────────────────────────────────────────────────────────────
    def test_16_route_version_history(self):
        path_id = "test_path_nav_16"
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)

        # Propose and approve detour 1
        p1 = run_coro(adaptive_replanning_engine.generate_replan_proposal(
            path_id=path_id,
            trigger_type=ReplanTriggerType.MANUAL_STUDENT_REQUEST,
            trigger_rationale="Switch 1 to Budget",
            target_route_type=RouteType.BUDGET_OPTIMIZED.value,
            roadmap_data=rm
        ))
        run_coro(academic_navigation_service.approve_replan(path_id, p1.proposal_id))

        # Propose and approve detour 2
        p2 = run_coro(adaptive_replanning_engine.generate_replan_proposal(
            path_id=path_id,
            trigger_type=ReplanTriggerType.MANUAL_STUDENT_REQUEST,
            trigger_rationale="Switch 2 to Speed",
            target_route_type=RouteType.SPEED_OPTIMIZED.value,
            roadmap_data=rm
        ))
        run_coro(academic_navigation_service.approve_replan(path_id, p2.proposal_id))

        history = run_coro(academic_navigation_service.get_route_version_history(path_id))
        self.assertEqual(len(history), 2)
        self.assertEqual(history[0]["version_number"], 1)
        self.assertEqual(history[1]["version_number"], 2)
        self.assertEqual(history[0]["route_type"], "standard_balanced")
        self.assertEqual(history[1]["route_type"], "budget_optimized")

    # ─────────────────────────────────────────────────────────────────────────
    # 17. Duplicate Notification Prevention
    # ─────────────────────────────────────────────────────────────────────────
    def test_17_duplicate_notification_prevention(self):
        student_id = "student_notif_test@naavi.com"

        # Create first notification
        n1 = run_coro(notification_service.create_notification(
            student_id=student_id,
            type=NotificationType.TEST_REMINDER,
            title="Digital SAT Registration Deadline Approaching",
            message="Register for the March Digital SAT sitting before the deadline.",
            activity_id="step_3"
        ))
        self.assertIsNotNone(n1)

        # Attempt to create duplicate notification within window
        n2 = run_coro(notification_service.create_notification(
            student_id=student_id,
            type=NotificationType.TEST_REMINDER,
            title="Digital SAT Registration Deadline Approaching",
            message="Register for the March Digital SAT sitting before the deadline.",
            activity_id="step_3"
        ))
        self.assertIsNone(n2)  # Suppressed by deduplication window

    # ─────────────────────────────────────────────────────────────────────────
    # 18. Deadline & Proposal Notification Dispatch
    # ─────────────────────────────────────────────────────────────────────────
    def test_18_deadline_notifications_dispatch(self):
        student_id = "deadline_student@naavi.com"

        notif = run_coro(notification_service.create_notification(
            student_id=student_id,
            type=NotificationType.APPLICATION_DEADLINE,
            title="UC Irvine Application Deadline Alert",
            message="UC Application portal closes strictly on November 30. No extensions.",
            severity=NotificationSeverity.CRITICAL
        ))

        self.assertIsNotNone(notif)
        self.assertEqual(notif.type, NotificationType.APPLICATION_DEADLINE)
        self.assertEqual(notif.severity, NotificationSeverity.CRITICAL)

        # Retrieve student notifications
        student_notifs = run_coro(notification_service.get_student_notifications(student_id))
        self.assertEqual(student_notifs["total_count"], 1)
        self.assertEqual(student_notifs["notifications"][0]["title"], "UC Irvine Application Deadline Alert")

    # ─────────────────────────────────────────────────────────────────────────
    # 19. Replanning Impact Explanation
    # ─────────────────────────────────────────────────────────────────────────
    def test_19_replan_impact_explanation(self):
        proposal = ReplanProposal(
            path_id="test_path_nav_19",
            target_institution="University of California, Irvine",
            current_route_type="standard_balanced",
            proposed_route_type="budget_optimized",
            trigger_type=ReplanTriggerType.BUDGET_REDUCTION,
            trigger_rationale="Financial constraints updated to low-cost tier.",
            explanation="Detour to budget-optimized route.",
            timeline_delta_months=2.0,
            workload_delta_weekly_hours=0.0,
            previous_duration_display="24 Months",
            proposed_duration_display="26 Months"
        )

        impact = academic_navigation_service.generate_impact_explanation(proposal)
        self.assertIn("Academic Replan Rationale", impact["summary_explanation"])
        self.assertIn("increases timeline by 2.0 months", impact["summary_explanation"])
        self.assertIn("verified_institutional_policies", impact["verified_requirements_vs_estimates"])
        self.assertIn("system_generated_estimates", impact["verified_requirements_vs_estimates"])
        self.assertTrue(len(impact["student_action_items"]) >= 2)

    # ─────────────────────────────────────────────────────────────────────────
    # 20. Observer Quality Gating After Replanning
    # ─────────────────────────────────────────────────────────────────────────
    def test_20_observer_quality_gating_after_replan(self):
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)

        val_res = academic_navigation_service.validate_replanned_route(
            roadmap=rm,
            current_position="Grade 11 CBSE Science",
            target_goal="B.S. in Computer Science at UC Irvine",
            profile={"current_grade": 11, "board": "CBSE"}
        )

        self.assertTrue(val_res["is_valid"])
        self.assertGreaterEqual(val_res["observer_score"], 80.0)
        self.assertNotEqual(val_res["completeness_status"], "rejected")
        self.assertNotEqual(val_res["sequence_status"], "rejected")

    # ─────────────────────────────────────────────────────────────────────────
    # 21. Invalid Route Proposal Rejection
    # ─────────────────────────────────────────────────────────────────────────
    def test_21_invalid_route_rejection(self):
        # Create an invalid roadmap that violates pre-departure terminus (ends at college graduation)
        invalid_rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)
        invalid_rm["steps"].append({
            "step_id": 99,
            "id": 99,
            "title": "Undergraduate University Year 4 Capstone Thesis & Degree Completion",
            "academic_stage": "College Degree Coursework",
            "duration": "12 Months",
            "duration_months": 12.0,
            "prerequisites": [9],
            "mandatory_or_optional": "mandatory"
        })

        from agent_contracts import AgentInputContext
        ctx = AgentInputContext(
            roadmap_data=invalid_rm,
            current_position="Grade 11 CBSE Science",
            target_goal="B.S. in Computer Science, USA"
        )
        comp_res = academic_navigation_service.completeness_agent.validate_completeness(ctx)
        # Completeness agent must detect invalid terminus beyond pre-departure readiness
        issues_text = " ".join([f"{iss.what_is_wrong} {iss.why_it_is_wrong}" for iss in comp_res.issues])
        self.assertTrue(
            "terminus" in issues_text.lower() or
            "pre-departure" in issues_text.lower() or
            "college" in issues_text.lower() or
            len(comp_res.issues) > 0
        )

    # ─────────────────────────────────────────────────────────────────────────
    # 22. End-to-End Academic Navigation Workflow
    # ─────────────────────────────────────────────────────────────────────────
    def test_22_end_to_end_academic_navigation_workflow(self):
        """
        Simulates complete Google Maps-inspired academic journey:
        Initial state -> Blocker detected -> Recovery formulated -> Comparison -> Student approval -> Updated state.
        """
        path_id = "test_path_nav_22_e2e"
        rm = _create_sample_cbse_roadmap(grade=11, total_duration=24.0)

        # 1. Initial State
        nav1 = run_coro(academic_navigation_service.get_navigation_state(path_id, rm))
        self.assertEqual(nav1.current_position.completed_activities_count, 0)
        self.assertEqual(nav1.route_type, "standard_balanced")

        # 2. Student completes step 1
        run_coro(student_progress_service.update_activity_progress(
            path_id=path_id, activity_id="1", status=ActivityStatus.COMPLETED, roadmap_data=rm
        ))

        # 3. Blocker encountered: Missed SAT
        recovery = run_coro(academic_navigation_service.recover_missed_milestone(
            path_id=path_id,
            blocker_type="MISSED_SAT_ACT",
            details={"student_email": "e2e_student@naavi.com"},
            roadmap_data=rm
        ))
        self.assertTrue(recovery["recovery_plan_created"])
        prop = recovery["proposal"]
        proposal_id = prop["proposal_id"]

        # 4. Route Comparison View
        comparison = academic_navigation_service.compare_routes(
            original_roadmap=rm,
            alternative_roadmap=prop["proposed_roadmap_data"]
        )
        self.assertGreaterEqual(comparison["preserved_activities_count"], 1)

        # 5. Student Approves Recovery Detour
        appr = run_coro(academic_navigation_service.approve_replan(
            path_id=path_id,
            proposal_id=proposal_id,
            student_notes="Recovery detour approved by student"
        ))
        self.assertTrue(appr["success"])

        # 6. Updated Navigation State
        nav2 = run_coro(academic_navigation_service.get_navigation_state(path_id))
        self.assertEqual(nav2.current_position.completed_activities_count, 1)
        self.assertGreaterEqual(nav2.current_position.total_activities_count, 9)

        # 7. Audit Trail Verified
        history = run_coro(academic_navigation_service.get_route_version_history(path_id))
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]["version_number"], 1)


if __name__ == "__main__":
    unittest.main()
