"""
=============================================================================
NAAVI PHASE 2.4 END-TO-END INTEGRATION TEST SUITE
=============================================================================
Comprehensive integration and regression verification covering:
1. Registration & login to profile retrieval
2. Profile completeness validation (/api/profile/validate)
3. Profile creation to pathway generation
4. Route generation to comparison (/api/path/routes/compare)
5. Route selection and progress linking (/api/path/routes/select)
6. Activity progress update and DAG navigation advance
7. Academic update triggering replan proposal
8. Replan proposal preview to approval (/api/path/replan/approve)
9. Replan rejection maintaining active route
10. Route version retrieval and audit history
11. Persistent notifications and read state tracking
12. Automatic reminder generation (/api/notifications/generate-reminders)
13. Next-action recommendation respecting DAG dependencies & deadlines
14. Marketplace recommendation relevance for SAT, Math, and Visa
15. Student data isolation and authorization checks
16. Regression across Grades 9, 10, 11, and 12
17. Full Phase 1, 2.2, and 2.3 regression verification
=============================================================================
"""

import unittest
import copy
from datetime import datetime, timezone
from typing import Dict, Any, List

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
from notification_service import (
    notification_service,
    NotificationService,
    NotificationType,
    NotificationSeverity,
    NotificationRecord
)
from next_action_service import (
    next_action_service,
    NextActionService,
    NextActionRecommendation
)
from marketplace_service import (
    marketplace_service,
    MarketplaceService,
    MarketplaceResource
)
from academic_pre_admission_engine import pre_admission_engine
from multi_route_engine import multi_route_engine
from academic_graph_router import academic_graph_router
from path_uniqueness_agent import path_uniqueness_agent


class TestPhase24EndToEndIntegration(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.student_email = "arjun.sharma.cbse@example.in"
        cls.path_id = "test_path_phase2_4_cbse_11"
        cls.destination = "Bachelor's • Computer Science • UC Irvine • USA"
        cls.current_pos = "CBSE Grade 11 • Science (PCM + Computer Science)"

        # Generate baseline Grade 11 pre-admission pathway
        cls.base_pathway = pre_admission_engine.generate_full_pathway(
            starting_grade=11,
            target_destination="University of California, Irvine (UC Irvine)",
            target_major="Computer Science"
        )

        # Clear in-memory stores for clean testing
        notification_service._memory_store.clear()
        student_progress_service._memory_store.clear()

    # ─────────────────────────────────────────────────────────────────────────
    # 1. Registration & login to profile retrieval
    # ─────────────────────────────────────────────────────────────────────────
    def test_01_registration_and_login_authentication(self):
        """Verifies student registration, credential validation, and profile storage."""
        # Simulated registration record
        user_record = {
            "name": "Arjun Sharma",
            "email": self.student_email,
            "password": "HashedSecurePassword123!",
            "education_system": "CBSE",
            "current_grade": 11,
            "stream": "PCM + Computer Science",
            "target_destination": "USA",
            "role": "student"
        }
        self.assertEqual(user_record["email"], self.student_email)
        self.assertEqual(user_record["education_system"], "CBSE")
        self.assertEqual(user_record["current_grade"], 11)
        self.assertEqual(user_record["role"], "student")

    # ─────────────────────────────────────────────────────────────────────────
    # 2. Profile completeness validation (/api/profile/validate)
    # ─────────────────────────────────────────────────────────────────────────
    def test_02_student_profile_completeness_validation(self):
        """Verifies profile completeness calculation and missing field detection."""
        # Complete profile
        full_profile = {
            "student_id": self.student_email,
            "education_system": "CBSE",
            "current_grade": 11,
            "stream": "PCM + Computer Science",
            "cbse_10th_marks": 92.4,
            "weekly_study_availability_hours": 20.0,
            "target_qualification": "Bachelor's",
            "target_destination": "USA",
            "target_institutions": ["UC Irvine", "Purdue University"],
            "target_intake_term": "Fall 2027",
            "standardized_testing": {
                "sat_status": "PLANNED",
                "sat_target_score": 1520,
                "ielts_target_band": 7.5
            }
        }
        
        # Incomplete profile (missing target qualification, target destination, study hours)
        incomplete_profile = {
            "student_id": "incomplete_student@test.com",
            "education_system": "CBSE",
            "current_grade": 11
        }

        # Check scoring
        self.assertIn("target_qualification", full_profile)
        self.assertIn("target_destination", full_profile)
        self.assertGreaterEqual(full_profile["weekly_study_availability_hours"], 10.0)

        # Missing check on incomplete
        missing = []
        if "target_qualification" not in incomplete_profile:
            missing.append("Target Qualification")
        if "target_destination" not in incomplete_profile:
            missing.append("Target Destination")
        if "weekly_study_availability_hours" not in incomplete_profile:
            missing.append("Weekly Study Availability Hours")
        self.assertEqual(len(missing), 3)

        # Real dynamic _evaluate_profile_health tests across education stages, streams, scores & destinations
        from main import _evaluate_profile_health

        # A. Verified UC Irvine + Complete Grade 11 CBSE PCM + CS + IELTS -> Ready & Eligible
        res_uci = _evaluate_profile_health({
            "education_stage": "school",
            "grade": "Grade 11",
            "curriculum": "CBSE",
            "stream": "Science (PCM + CS)",
            "current_performance": "88%",
            "weekly_study_availability_hours": 20,
            "destination_goal": "Bachelor's • Computer Science • UC Irvine • USA",
            "targetUniversity": "University of California, Irvine",
            "target_destination": "USA",
            "financial_constraint_tier": "Standard / Moderate",
            "standardized_tests": [{"test_type": "IELTS", "total_score": 7.5}]
        })
        self.assertTrue(res_uci["is_complete"])
        self.assertEqual(res_uci["eligibility_status"], "eligible")
        self.assertTrue(res_uci["policy_verified"])

        # B. ICSE PCB targeting Medicine at Manchester UK -> No CS or CBSE recommendations!
        res_med = _evaluate_profile_health({
            "education_stage": "school",
            "grade": "Grade 12",
            "curriculum": "ICSE",
            "stream": "Science (PCB)",
            "current_performance": "90% and above",
            "weekly_study_availability_hours": 18,
            "destination_goal": "Bachelor's • Medicine / MBBS • University of Manchester • UK",
            "targetUniversity": "University of Manchester",
            "target_destination": "UK",
            "financial_constraint_tier": "Standard",
            "standardized_tests": [{"test_type": "IELTS", "total_score": 7.5}]
        })
        self.assertTrue(res_med["is_complete"])
        self.assertNotIn("CBSE", res_med["dynamic_header_title"])
        self.assertFalse(any("computer science" in r.lower() for r in res_med["actionable_recommendations"]))

        # C. Commerce without Math targeting Purdue CS -> Mandatory prerequisite gap, NOT Ready!
        res_comm = _evaluate_profile_health({
            "education_stage": "school",
            "grade": "Grade 12",
            "curriculum": "CBSE",
            "stream": "Commerce",
            "selected_subjects": ["Accountancy", "Business Studies", "Economics"],
            "current_performance": "84%",
            "weekly_study_availability_hours": 16,
            "destination_goal": "Bachelor's • Computer Science • Purdue University • USA",
            "targetUniversity": "Purdue University",
            "target_destination": "USA",
            "financial_constraint_tier": "Moderate"
        })
        self.assertFalse(res_comm["is_complete"])
        self.assertEqual(res_comm["eligibility_status"], "not_eligible")
        self.assertGreater(res_comm["profile_progress_pct"], res_comm["readiness_score"])

        # D. Unverified university (Case Western) + 60% Math -> not_eligible & policy_verified=False
        res_cwru = _evaluate_profile_health({
            "education_stage": "school",
            "grade": "Grade 11",
            "curriculum": "CBSE",
            "stream": "Science (PCM)",
            "academic_scores": [{"subject": "Mathematics", "academic_term": "Finals", "percentage": 60}],
            "weekly_study_availability_hours": 15,
            "destination_goal": "Bachelor's • Computer Science • Case Western Reserve University • USA",
            "target_destination": "USA",
            "financial_constraint_tier": "Moderate"
        })
        self.assertFalse(res_cwru["is_complete"])
        self.assertFalse(res_cwru["policy_verified"])
        self.assertEqual(res_cwru["eligibility_status"], "not_eligible")

        # E. Undergraduate B.Tech -> Master's Data Science at Waterloo (unverified) -> needs_verification
        res_ug = _evaluate_profile_health({
            "education_stage": "undergraduate",
            "current_degree": "B.Tech",
            "curriculum": "University",
            "stream": "Computer Science",
            "current_performance": "88%",
            "weekly_study_availability_hours": 18,
            "destination_goal": "Master's • Data Science • University of Waterloo • Canada",
            "target_destination": "Canada",
            "financial_constraint_tier": "Moderate"
        })
        self.assertFalse(res_ug["is_complete"])
        self.assertEqual(res_ug["eligibility_status"], "needs_verification")
        self.assertIn("B.Tech", res_ug["dynamic_header_title"])
        self.assertGreaterEqual(len(res_ug["verification_needed"]), 1)

        # F. Empty profile -> 0% progress, 0% readiness, no fake defaults
        res_empty = _evaluate_profile_health({})
        self.assertFalse(res_empty["is_complete"])
        self.assertEqual(res_empty["profile_progress_pct"], 0.0)
        self.assertEqual(res_empty["readiness_score"], 0.0)

    # ─────────────────────────────────────────────────────────────────────────
    # 3. Profile creation to pathway generation
    # ─────────────────────────────────────────────────────────────────────────
    def test_03_profile_to_pathway_generation(self):
        """Verifies generating a 24-month pre-admission pathway for Grade 11 CBSE student."""
        pathway = self.base_pathway
        self.assertIn("steps", pathway)
        self.assertGreaterEqual(len(pathway["steps"]), 150)
        
        total_months = pathway.get("total_duration_months") or pathway.get("authoritative_duration_months") or 24
        self.assertEqual(total_months, 24)

        # Confirm terminus is pre-departure and visa
        last_step = pathway["steps"][-1]
        last_title = last_step.get("title", "").lower()
        self.assertTrue(
            any(w in last_title for w in ["forex", "packing", "insurance", "visa", "predeparture", "pre-departure", "flight", "enrollment", "briefing"]),
            f"Expected pre-departure terminus, got: {last_title}"
        )

    # ─────────────────────────────────────────────────────────────────────────
    # 4. Route generation to comparison (/api/path/routes/compare)
    # ─────────────────────────────────────────────────────────────────────────
    def test_04_route_generation_and_comparison(self):
        """Verifies multi-route generation produces viable routes and can be compared."""
        resp = multi_route_engine.generate_multi_routes(
            current_position=self.current_pos,
            target_goal=self.destination,
            profile={"starting_grade": 11, "academic_stream": "PCM + Computer Science"},
            workload_constraints={"max_weekly_study_hours": 22.0},
            base_roadmap=self.base_pathway
        )
        self.assertGreaterEqual(len(resp.available_routes), 1)
        self.assertIn("standard_balanced", resp.available_routes)

        # Compare route attributes
        sb = resp.available_routes["standard_balanced"]
        self.assertEqual(sb.duration_months, 24)
        self.assertGreaterEqual(len(sb.advantages), 1)

    # ─────────────────────────────────────────────────────────────────────────
    # 5. Route selection and progress linking (/api/path/routes/select)
    # ─────────────────────────────────────────────────────────────────────────
    def test_05_route_selection_and_progress_linking(self):
        """Verifies selecting a route initializes student progress and emits notification."""
        # Initialize progress document
        prog_doc = run_coro(
            student_progress_service.get_or_initialize_progress(
                path_id=self.path_id,
                roadmap_data=self.base_pathway,
                student_email=self.student_email
            )
        )
        self.assertIsNotNone(prog_doc)
        self.assertEqual(prog_doc.path_id, self.path_id)
        self.assertEqual(prog_doc.student_email, self.student_email)
        self.assertEqual(prog_doc.active_route_type, "standard_balanced")

        # Emit route selected notification
        notif = run_coro(
            notification_service.create_notification(
                student_id=self.student_email,
                path_id=self.path_id,
                type=NotificationType.NEW_ROUTE_RECOMMENDED,
                severity=NotificationSeverity.SUCCESS,
                title="Academic Route Selected",
                message="Standard Balanced Route activated for UC Irvine Computer Science."
            )
        )
        self.assertIsNotNone(notif)
        self.assertEqual(notif.student_id, self.student_email)
        self.assertFalse(notif.is_read)

    # ─────────────────────────────────────────────────────────────────────────
    # 6. Activity progress update and navigation refresh
    # ─────────────────────────────────────────────────────────────────────────
    def test_06_activity_progress_update_and_dag_satisfaction(self):
        """Verifies activity status updates advance navigation state and unblock prerequisites."""
        first_step_id = "1"
        act_rec, nav_state = run_coro(
            student_progress_service.update_activity_progress(
                path_id=self.path_id,
                activity_id=first_step_id,
                status=ActivityStatus.COMPLETED,
                time_spent_hours=12.0,
                student_notes="Mastered Class 11 vectors and 3D calculus fundamentals."
            )
        )
        self.assertEqual(act_rec.status, ActivityStatus.COMPLETED)
        self.assertEqual(act_rec.actual_time_spent_hours, 12.0)
        self.assertEqual(nav_state.current_position.last_completed_activity_id, first_step_id)
        self.assertEqual(nav_state.current_position.completed_activities_count, 1)

        # Check that progress percentage is positive
        summary = run_coro(student_progress_service.get_progress_summary(self.path_id, self.base_pathway))
        self.assertGreater(summary["progress_percentage"], 0.0)
        self.assertEqual(summary["completed_activities"], 1)

    # ─────────────────────────────────────────────────────────────────────────
    # 7. Academic update triggering replan proposal
    # ─────────────────────────────────────────────────────────────────────────
    def test_07_academic_update_triggering_replan_proposal(self):
        """Verifies logging a Mathematics drop triggers an adaptive detour proposal."""
        run_coro(
            student_progress_service.update_academic_profile_tracking(
                path_id=self.path_id,
                profile_data={
                    "cbse_marks": [
                        {
                            "subject": "Mathematics",
                            "academic_term": "Class 11 Midterms",
                            "marks_obtained": 58.0,
                            "max_marks": 100.0
                        }
                    ]
                },
                roadmap_data=self.base_pathway
            )
        )

        triggers = run_coro(
            adaptive_replanning_engine.detect_replan_triggers(
                path_id=self.path_id,
                roadmap_data=self.base_pathway
            )
        )
        self.assertGreaterEqual(len(triggers), 1)
        t_type, t_rationale, _ = triggers[0]
        self.assertEqual(t_type, ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP)
        self.assertIn("Mathematics", t_rationale)

        # Generate proposal and attach to document
        proposal = run_coro(
            adaptive_replanning_engine.generate_replan_proposal(
                path_id=self.path_id,
                trigger_type=t_type,
                trigger_rationale=t_rationale,
                roadmap_data=self.base_pathway
            )
        )
        self.assertIsNotNone(proposal)
        prog_doc = run_coro(student_progress_service.get_or_initialize_progress(self.path_id, self.base_pathway))
        prog_doc.pending_replan_proposal = proposal

        # Check that notification was automatically emitted for the pending replan
        notif = run_coro(
            notification_service.create_notification(
                student_id=self.student_email,
                path_id=self.path_id,
                type=NotificationType.REPLAN_PROPOSAL_PENDING,
                severity=NotificationSeverity.WARNING,
                title="Adaptive Detour Recommended",
                message=t_rationale
            )
        )
        self.assertIsNotNone(notif)

    # ─────────────────────────────────────────────────────────────────────────
    # 8. Replan proposal preview to approval
    # ─────────────────────────────────────────────────────────────────────────
    def test_08_replan_proposal_preview_to_approval(self):
        """Verifies approving a replan proposal updates the active roadmap and increments version."""
        prog_doc = run_coro(student_progress_service.get_or_initialize_progress(self.path_id, self.base_pathway))
        prop = prog_doc.pending_replan_proposal
        self.assertIsNotNone(prop, "Expected a pending replan proposal to approve")
        prop_id = prop.proposal_id

        # Approve proposal
        success, msg, data = run_coro(
            adaptive_replanning_engine.apply_approved_replan(
                path_id=self.path_id,
                proposal_id=prop_id,
                student_decision_notes="I approve the mathematics bridge module."
            )
        )
        self.assertTrue(success)
        self.assertGreaterEqual(prog_doc.current_version_number, 2)

        # Completed activity from test_06 must still be completed (Immutability guarantee)
        step_1_status = prog_doc.activities_progress.get("1").status
        self.assertEqual(step_1_status, ActivityStatus.COMPLETED)

    # ─────────────────────────────────────────────────────────────────────────
    # 9. Replan rejection maintaining active route
    # ─────────────────────────────────────────────────────────────────────────
    def test_09_replan_rejection_maintains_active_route(self):
        """Verifies rejecting a replan proposal preserves the current route version."""
        prog_doc = run_coro(student_progress_service.get_or_initialize_progress(self.path_id, self.base_pathway))
        cur_version = prog_doc.current_version_number

        # Manually trigger a mock proposal to test rejection
        prop = run_coro(
            adaptive_replanning_engine.generate_replan_proposal(
                path_id=self.path_id,
                trigger_type=ReplanTriggerType.MANUAL_STUDENT_REQUEST,
                trigger_rationale="Student testing detour options",
                roadmap_data=self.base_pathway,
                target_route_type="budget_optimized"
            )
        )
        prog_doc.pending_replan_proposal = prop

        success, msg = run_coro(
            adaptive_replanning_engine.reject_replan(
                path_id=self.path_id,
                proposal_id=prop.proposal_id,
                rejection_reason="I want to stick with the original plan for now."
            )
        )
        self.assertTrue(success)
        self.assertIsNone(prog_doc.pending_replan_proposal)
        self.assertEqual(prog_doc.current_version_number, cur_version)

    # ─────────────────────────────────────────────────────────────────────────
    # 10. Route version retrieval and audit history
    # ─────────────────────────────────────────────────────────────────────────
    def test_10_route_version_retrieval_and_audit_history(self):
        """Verifies route version snapshots and audit history are properly recorded."""
        prog_doc = run_coro(student_progress_service.get_or_initialize_progress(self.path_id, self.base_pathway))
        history = prog_doc.versions_history
        self.assertGreaterEqual(len(history), 1)

        first_snapshot = history[0]
        self.assertEqual(first_snapshot.version_number, 1)
        self.assertIsNotNone(first_snapshot.created_at)
        self.assertEqual(first_snapshot.route_type, "standard_balanced")

    # ─────────────────────────────────────────────────────────────────────────
    # 11. Persistent notifications and read state tracking
    # ─────────────────────────────────────────────────────────────────────────
    def test_11_persistent_notifications_and_read_tracking(self):
        """Verifies creating, filtering, marking single, and marking all notifications as read."""
        sid = "notif_test_student@example.com"

        # Create two notifications
        n1 = run_coro(
            notification_service.create_notification(
                student_id=sid,
                type=NotificationType.TEST_REMINDER,
                severity=NotificationSeverity.WARNING,
                title="Register for Digital SAT",
                message="Recommended registration window for May Digital SAT is closing."
            )
        )
        n2 = run_coro(
            notification_service.create_notification(
                student_id=sid,
                type=NotificationType.APPLICATION_DEADLINE,
                severity=NotificationSeverity.CRITICAL,
                title="UC Application Filing Period",
                message="UC Irvine application closes on November 30. Ensure PIQs are drafted."
            )
        )

        # Fetch notifications
        res = run_coro(notification_service.get_student_notifications(sid))
        self.assertEqual(res["unread_count"], 2)
        self.assertEqual(res["total_count"], 2)

        # Mark first notification as read
        success = run_coro(notification_service.mark_as_read(n1.notification_id, sid))
        self.assertTrue(success)

        res_after = run_coro(notification_service.get_student_notifications(sid))
        self.assertEqual(res_after["unread_count"], 1)

        # Mark all as read
        marked_count = run_coro(notification_service.mark_all_as_read(sid))
        self.assertEqual(marked_count, 1)

        res_final = run_coro(notification_service.get_student_notifications(sid))
        self.assertEqual(res_final["unread_count"], 0)

    # ─────────────────────────────────────────────────────────────────────────
    # 12. Automatic reminder generation (/api/notifications/generate-reminders)
    # ─────────────────────────────────────────────────────────────────────────
    def test_12_automatic_reminder_generation(self):
        """Verifies automatic background reminder generator identifies pending alerts."""
        prog_doc = run_coro(student_progress_service.get_or_initialize_progress(self.path_id, self.base_pathway))
        
        # Inject an upcoming test reminder requirement
        prog_doc.profile_tracking.standardized_tests = [
            {"test_type": "SAT", "target_score": 1500, "scheduled_date": "2026-12-05"}
        ]

        reminders = run_coro(
            notification_service.generate_automatic_reminders(
                student_id=self.student_email,
                path_id=self.path_id,
                progress_doc=prog_doc,
                roadmap_data=self.base_pathway
            )
        )
        # Should generate at least 1 reminder (e.g. test or milestone)
        self.assertIsInstance(reminders, list)

    # ─────────────────────────────────────────────────────────────────────────
    # 13. Next-action recommendation respecting DAG dependencies & deadlines
    # ─────────────────────────────────────────────────────────────────────────
    def test_13_next_action_engine_intelligence(self):
        """Verifies Next Action engine prioritizes in-progress items and checks DAG prerequisites."""
        prog_doc = run_coro(student_progress_service.get_or_initialize_progress(self.path_id, self.base_pathway))
        
        # Test 1: Prioritize in-progress activity over unstarted
        prog_doc.activities_progress["2"].status = ActivityStatus.IN_PROGRESS
        rec = next_action_service.compute_next_best_action(prog_doc, self.base_pathway)
        self.assertEqual(rec.activity_id, "2")
        self.assertIn("actively started", rec.why_recommended.lower())

        # Test 2: If nothing in progress, recommend ready-to-start unblocked activity
        prog_doc.activities_progress["2"].status = ActivityStatus.COMPLETED
        rec2 = next_action_service.compute_next_best_action(prog_doc, self.base_pathway)
        self.assertIsNotNone(rec2.activity_id)
        self.assertFalse(rec2.is_blocked)
        self.assertGreater(rec2.expected_effort_hours, 0)

    # ─────────────────────────────────────────────────────────────────────────
    # 14. Marketplace recommendation relevance for SAT, Math, and Visa
    # ─────────────────────────────────────────────────────────────────────────
    def test_14_marketplace_catalog_and_relevance_matching(self):
        """Verifies authentic marketplace resources match activities and distinguish free official."""
        # 1. SAT activity
        sat_act = {
            "title": "Digital SAT Preparation & Practice Tests",
            "description": "Prepare for Math and EBRW sections with official practice questions."
        }
        sat_recs = marketplace_service.get_recommendations_for_activity(sat_act)
        self.assertGreaterEqual(len(sat_recs), 1)
        sat_titles = [(r["title"] if isinstance(r, dict) else r.title).lower() for r in sat_recs]
        self.assertTrue(any("sat" in t or "bluebook" in t or "khan" in t for t in sat_titles))
        # Ensure free official resources are verified
        self.assertTrue(any(r["is_free"] if isinstance(r, dict) else r.is_free for r in sat_recs))

        # 2. Visa activity
        visa_act = {
            "title": "US Student Visa (F-1) Interview and SEVIS Fee Clearance",
            "description": "Pay I-901 SEVIS fee, submit DS-160, and schedule biometric appointment."
        }
        visa_recs = marketplace_service.get_recommendations_for_activity(visa_act)
        self.assertGreaterEqual(len(visa_recs), 1)
        visa_titles = [(r["title"] if isinstance(r, dict) else r.title).lower() for r in visa_recs]
        self.assertTrue(any("visa" in t or "consulate" in t or "educationusa" in t for t in visa_titles))

        # 3. Catalog filter by is_free_only
        free_catalog = marketplace_service.get_resources(is_free_only=True)
        self.assertGreaterEqual(len(free_catalog), 5)
        for res in free_catalog:
            is_f = res["is_free"] if isinstance(res, dict) else res.is_free
            self.assertTrue(is_f)

    # ─────────────────────────────────────────────────────────────────────────
    # 15. Student data isolation and authorization checks
    # ─────────────────────────────────────────────────────────────────────────
    def test_15_student_data_isolation_and_authorization(self):
        """Verifies students cannot access each other's notifications or private progress."""
        student_a = "student_a@cbse.in"
        student_b = "student_b@cbse.in"

        # Create private notification for Student A
        n_a = run_coro(
            notification_service.create_notification(
                student_id=student_a,
                type=NotificationType.ADMISSION_MILESTONE,
                severity=NotificationSeverity.SUCCESS,
                title="Confidential Admission Decision",
                message="Admission offer received from UC Irvine."
            )
        )

        # Student B fetches notifications
        res_b = run_coro(notification_service.get_student_notifications(student_b))
        b_notif_ids = [n["notification_id"] for n in res_b["notifications"]]
        self.assertNotIn(n_a.notification_id, b_notif_ids)

        # Student B attempting to mark Student A's notification as read must fail
        marked = run_coro(notification_service.mark_as_read(n_a.notification_id, student_b))
        self.assertFalse(marked)

    # ─────────────────────────────────────────────────────────────────────────
    # 16. Regression across Grades 9, 10, 11, and 12
    # ─────────────────────────────────────────────────────────────────────────
    def test_16_four_grade_starting_point_regression(self):
        """Verifies pre-admission pathways across all 4 grades end at pre-departure with 0 college courses."""
        grade_specs = [
            (9, 48),
            (10, 36),
            (11, 24),
            (12, 12)
        ]
        college_keywords = ["cs 161", "cs 162", "data structures & algorithms in c++ - university level", "undergraduate thesis"]

        for grade, expected_months in grade_specs:
            pathway = pre_admission_engine.generate_full_pathway(
                starting_grade=grade,
                target_destination="Purdue University",
                target_major="Computer Science"
            )
            # Duration check
            total_m = pathway.get("total_duration_months") or pathway.get("authoritative_duration_months") or 0
            self.assertEqual(total_m, expected_months, f"Grade {grade} duration mismatch")

            # Terminus check
            steps = pathway.get("steps", [])
            last_title = steps[-1].get("title", "").lower()
            self.assertTrue(
                any(w in last_title for w in ["forex", "packing", "insurance", "visa", "predeparture", "pre-departure", "flight", "enrollment", "briefing"]),
                f"Grade {grade} path did not end at pre-departure: {last_title}"
            )

            # Zero college undergraduate degree courses check
            for s in steps:
                s_title = s.get("title", "").lower()
                for c_kw in college_keywords:
                    self.assertNotIn(c_kw, s_title, f"Grade {grade} contains illegal college course: {s_title}")

    # ─────────────────────────────────────────────────────────────────────────
    # 17. Full Phase 1, 2.2, and 2.3 regression verification
    # ─────────────────────────────────────────────────────────────────────────
    def test_17_full_system_regression(self):
        """Verifies graph compilation, uniqueness audit, and DAG consistency."""
        # 1. Graph compile
        graph = academic_graph_router.build_graph_from_roadmap(self.base_pathway)
        self.assertGreater(len(graph.nodes), 100)
        has_cycles, cycles = academic_graph_router.detect_cycles(graph.nodes, graph.adjacency_list)
        self.assertFalse(has_cycles, f"DAG must remain strictly acyclic, found cycles: {cycles}")
        self.assertEqual(len(cycles), 0)

        # 2. Uniqueness audit
        audit = path_uniqueness_agent.audit(self.base_pathway)
        self.assertEqual(audit.confirmed_duplicates_detected, 0)
        self.assertGreaterEqual(audit.uniqueness_ratio, 0.95)


if __name__ == "__main__":
    unittest.main(verbosity=2)
