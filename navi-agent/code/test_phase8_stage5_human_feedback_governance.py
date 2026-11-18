"""
=============================================================================
NAAVI MASTER PHASE 8: STAGE 5 – HUMAN FEEDBACK GOVERNANCE & VERIFICATION TESTS
=============================================================================
Comprehensive unit and integration test suite covering:
  1. Feedback submission.
  2. Feedback category and severity validation.
  3. Whole-pathway feedback.
  4. Individual-step feedback.
  5. Reviewer authorization.
  6. Admin assignment.
  7. Approval workflow.
  8. Rejection workflow.
  9. Revision workflow.
  10. Immutable original generation records.
  11. Review history and lineage.
  12. Human vs Observer comparison (no averaging, false positive & missed defect detection).
  13. Evidence verification statuses.
  14. Duplicate feedback prevention.
  15. PII sanitization.
  16. Dataset partition isolation (TRAIN_DEV, HOLDOUT_EVAL, BENCHMARK_CANONICAL).
  17. Invalid scope feedback handling.
  18. API authentication and authorization.
  19. Concurrent review safety.
  20. No automatic production changes.
=============================================================================
"""

import os
import sys
import unittest
import uuid
import threading
from typing import Dict, Any

# Ensure navi-agent/code is on sys.path
_code_dir = os.path.abspath(os.path.dirname(__file__))
if _code_dir not in sys.path:
    sys.path.insert(0, _code_dir)

os.environ["SKIP_DB_INIT"] = "true"

from human_feedback_governance import (
    human_feedback_governance_service,
    HumanFeedbackGovernanceService,
    FeedbackLevel,
    FeedbackCategory,
    FeedbackSeverity,
    ReviewStatus,
    ReviewerRole,
    EvidenceVerificationStatus,
    EvidenceSourceType,
    DatasetSplit
)
from research_continuous_improvement_service import (
    research_continuous_improvement_service,
    LifecycleStage
)
from canonical_benchmarks import BENCHMARK_EVALUATION_DIMENSIONS, BENCHMARK_WEIGHTS_VERSION


class TestPhase8Stage5HumanFeedbackGovernance(unittest.TestCase):

    def setUp(self):
        # Create a clean isolated test service instance with temporary directory
        self.test_dir = os.path.join(_code_dir, f"test_fb_storage_{uuid.uuid4().hex[:6]}")
        os.makedirs(self.test_dir, exist_ok=True)
        self.service = HumanFeedbackGovernanceService(storage_dir=self.test_dir)

        # Baseline generation ID and sample valid Grade 11 pathway snapshot
        self.gen_id = f"gen_test_{uuid.uuid4().hex[:8]}"
        self.valid_grade11_pathway = {
            "pathway_id": f"path_{uuid.uuid4().hex[:6]}",
            "authoritative_duration_months": 24,
            "total_duration_months": 24,
            "steps": [
                {
                    "step_id": 1,
                    "title": "Grade 11 CBSE PCM Diagnostic and Target Planning",
                    "description": "Establish CBSE Physics, Chemistry, Mathematics, and CS milestones.",
                    "category": "Academic"
                },
                {
                    "step_id": 100,
                    "title": "Class 12 CBSE Board Examination Blackout and Preparation",
                    "description": "Full academic focus on CBSE Class 12 board theory and practical examinations.",
                    "category": "Board Exam"
                },
                {
                    "step_id": 206,
                    "title": "Step 206: Pre-departure Readiness & F-1 Visa Clearance",
                    "description": "SIR deposit, Form I-20 issuance, SEVIS I-901 fee payment, DS-160 visa interview, medical insurance, pre-departure packing.",
                    "category": "Pre-departure"
                }
            ]
        }

    def tearDown(self):
        # Clean up temporary test files
        import shutil
        if os.path.exists(self.test_dir):
            try:
                shutil.rmtree(self.test_dir)
            except Exception:
                pass

    # 1. Feedback Submission
    def test_01_feedback_submission(self):
        fb = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_expert_01",
            reviewer_role=ReviewerRole.REVIEWER.value,
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MAJOR,
            description="Verified CBSE PCM sequencing conforms with US CS admissions roadmap.",
            suggested_correction="No major correction needed.",
            starting_grade=11,
            pathway_snapshot=self.valid_grade11_pathway
        )
        self.assertIsNotNone(fb.feedback_id)
        self.assertEqual(fb.generation_record_id, self.gen_id)
        self.assertEqual(fb.reviewer_id, "rev_expert_01")
        self.assertEqual(fb.review_status, ReviewStatus.PENDING_REVIEW)
        self.assertTrue(len(fb.content_hash) == 64)

    # 2. Feedback Category and Severity Validation
    def test_02_category_and_severity_validation(self):
        # Valid categories
        for cat in [FeedbackCategory.BOARD_EXAM_BLACKOUT, FeedbackCategory.STEP_206_PREDEPARTURE, FeedbackCategory.COLLEGE_COURSEWORK_LEAKAGE]:
            fb = self.service.submit_feedback(
                generation_record_id=f"gen_{uuid.uuid4().hex[:6]}",
                reviewer_id="rev_01",
                reviewer_role=ReviewerRole.REVIEWER.value,
                feedback_category=cat,
                severity=FeedbackSeverity.CRITICAL,
                description=f"Critical feedback for {cat.value}"
            )
            self.assertEqual(fb.feedback_category, cat)
            self.assertEqual(fb.severity, FeedbackSeverity.CRITICAL)

        # Invalid category throws ValueError
        with self.assertRaises(ValueError):
            self.service.submit_feedback(
                generation_record_id=self.gen_id,
                reviewer_id="rev_01",
                reviewer_role="REVIEWER",
                feedback_category="INVALID_CATEGORY_XYZ",
                severity="Critical",
                description="Test invalid category"
            )

    # 3. Whole-Pathway Feedback
    def test_03_whole_pathway_feedback(self):
        fb = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_lead",
            reviewer_role=ReviewerRole.SENIOR_REVIEWER.value,
            feedback_level=FeedbackLevel.PATHWAY,
            feedback_category=FeedbackCategory.TIMELINE_INTEGRITY,
            severity=FeedbackSeverity.MAJOR,
            description="Overall 24-month timeline pacing for Grade 11 is well distributed."
        )
        self.assertEqual(fb.feedback_level, FeedbackLevel.PATHWAY)
        self.assertIsNone(fb.step_id)

    # 4. Individual-Step Feedback
    def test_04_individual_step_feedback(self):
        fb = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_step_checker",
            reviewer_role=ReviewerRole.REVIEWER.value,
            feedback_level=FeedbackLevel.STEP,
            step_id=206,
            feedback_category=FeedbackCategory.STEP_206_PREDEPARTURE,
            severity=FeedbackSeverity.CRITICAL,
            description="Step 206 contains comprehensive I-20 and SEVIS fee items.",
            suggested_correction="Include health immunization record checklist."
        )
        self.assertEqual(fb.feedback_level, FeedbackLevel.STEP)
        self.assertEqual(fb.step_id, 206)

    # 5. Reviewer Authorization
    def test_05_reviewer_authorization(self):
        fb = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_01",
            reviewer_role=ReviewerRole.REVIEWER.value,
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MINOR,
            description="Checking authorization on decision recording."
        )

        # Unauthorized role throws PermissionError
        with self.assertRaises(PermissionError):
            self.service.record_decision(
                feedback_id=fb.feedback_id,
                reviewer_id="user_unauthorized",
                reviewer_role="GUEST_USER",
                new_status=ReviewStatus.APPROVED,
                decision_reason="Should be blocked"
            )

    # 6. Admin Assignment
    def test_06_admin_assignment(self):
        # Admin assigns reviewer
        asgn = self.service.assign_reviewer(
            generation_record_id=self.gen_id,
            assigned_reviewer_id="reviewer_expert_99",
            assigned_by="admin_sarah",
            assigned_by_role=ReviewerRole.ACADEMIC_ADMIN.value
        )
        self.assertEqual(asgn.assigned_reviewer_id, "reviewer_expert_99")
        self.assertEqual(asgn.status, ReviewStatus.IN_REVIEW)
        self.assertEqual(asgn.current_version, 1)

        # Non-admin cannot assign
        with self.assertRaises(PermissionError):
            self.service.assign_reviewer(
                generation_record_id=self.gen_id,
                assigned_reviewer_id="reviewer_expert_99",
                assigned_by="student_jim",
                assigned_by_role="STUDENT"
            )

    # 7. Approval Workflow
    def test_07_approval_workflow(self):
        fb = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_01",
            reviewer_role=ReviewerRole.REVIEWER.value,
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.SUGGESTION,
            description="Roadmap is excellent and completely aligned with CBSE Science standards."
        )
        updated = self.service.record_decision(
            feedback_id=fb.feedback_id,
            reviewer_id="rev_02",
            reviewer_role=ReviewerRole.REVIEWER.value,
            new_status=ReviewStatus.APPROVED,
            decision_reason="Concurs with recommendation. Pathway verified.",
            creator_id="creator_different_id"
        )
        self.assertEqual(updated.review_status, ReviewStatus.APPROVED)
        self.assertEqual(updated.reviewer_decision, ReviewStatus.APPROVED)

        # Separation of duty test: Creator cannot self-approve
        with self.assertRaises(PermissionError):
            self.service.record_decision(
                feedback_id=fb.feedback_id,
                reviewer_id="creator_same_id",
                reviewer_role=ReviewerRole.REVIEWER.value,
                new_status=ReviewStatus.APPROVED,
                decision_reason="Attempted self-approval",
                creator_id="creator_same_id"
            )

    # 8. Rejection Workflow
    def test_08_rejection_workflow(self):
        fb = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_01",
            reviewer_role=ReviewerRole.REVIEWER.value,
            feedback_category=FeedbackCategory.COLLEGE_COURSEWORK_LEAKAGE,
            severity=FeedbackSeverity.CRITICAL,
            description="Detected college freshman physics coursework leak."
        )

        # Rejection requires justification reason
        with self.assertRaises(ValueError):
            self.service.record_decision(
                feedback_id=fb.feedback_id,
                reviewer_id="rev_senior",
                reviewer_role=ReviewerRole.SENIOR_REVIEWER.value,
                new_status=ReviewStatus.REJECTED,
                decision_reason=""  # Empty reason rejected
            )

        rejected = self.service.record_decision(
            feedback_id=fb.feedback_id,
            reviewer_id="rev_senior",
            reviewer_role=ReviewerRole.SENIOR_REVIEWER.value,
            new_status=ReviewStatus.REJECTED,
            decision_reason="Definite college coursework leak violates strict CBSE high school scope."
        )
        self.assertEqual(rejected.review_status, ReviewStatus.REJECTED)

    # 9. Revision Workflow
    def test_09_revision_workflow(self):
        # 1. Assignment
        self.service.assign_reviewer(
            generation_record_id=self.gen_id,
            assigned_reviewer_id="rev_01",
            assigned_by="admin_01",
            assigned_by_role="ADMIN"
        )
        # 2. Reviewer flags NEEDS_REVISION
        fb = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_01",
            reviewer_role=ReviewerRole.REVIEWER.value,
            feedback_category=FeedbackCategory.BOARD_EXAM_BLACKOUT,
            severity=FeedbackSeverity.MAJOR,
            description="February-March blackout period missing from Class 12 timeline.",
            reviewer_decision=ReviewStatus.NEEDS_REVISION,
            decision_reason="Add protected CBSE board exam block."
        )
        self.assertEqual(fb.review_status, ReviewStatus.NEEDS_REVISION)

        # 3. Create revised version
        repaired_pathway = dict(self.valid_grade11_pathway)
        repaired_pathway["steps"].insert(1, {
            "step_id": 105,
            "title": "Class 12 CBSE Board Examination Blackout Window",
            "description": "Intensive board examination focus with zero extracurricular distraction."
        })
        new_version_id = self.service.create_revised_version(
            generation_record_id=self.gen_id,
            parent_record_id=self.gen_id,
            revised_pathway=repaired_pathway,
            revision_notes="Inserted dedicated Class 12 board exam blackout window.",
            revised_by="agent_auto_repair"
        )
        self.assertTrue(new_version_id.startswith("rev_"))

        # Verify assignment updated to RESUBMITTED with version incremented to 2
        asgn = self.service._assignments_by_gen[self.gen_id]
        self.assertEqual(asgn.status, ReviewStatus.RESUBMITTED)
        self.assertEqual(asgn.current_version, 2)

    # 10. Immutable Original Generation Records
    def test_10_immutable_original_generation_records(self):
        # Record raw generation in research dataset service
        raw_entry = research_continuous_improvement_service.record_raw_generation(
            generation_record_id=self.gen_id,
            starting_grade=11,
            student_profile={"board": "CBSE", "stream": "Science"},
            raw_pathway=self.valid_grade11_pathway
        )
        original_hash = raw_entry.content_hash

        # Submit multiple feedback items and decision transitions
        self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_01",
            reviewer_role=ReviewerRole.REVIEWER.value,
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MINOR,
            description="Checking feedback addition."
        )

        # Verify original raw entry in research dataset service remains unchanged
        chain = research_continuous_improvement_service.get_lifecycle_chain(self.gen_id)
        raw_after = [c for c in chain if c.lifecycle_stage == LifecycleStage.RAW_GENERATION][0]
        self.assertEqual(raw_after.content_hash, original_hash)
        self.assertEqual(raw_after.pathway_snapshot, self.valid_grade11_pathway)

    # 11. Review History and Lineage
    def test_11_review_history_and_lineage(self):
        fb1 = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_01",
            reviewer_role=ReviewerRole.REVIEWER.value,
            feedback_category=FeedbackCategory.TIMELINE_INTEGRITY,
            severity=FeedbackSeverity.MINOR,
            description="Timeline check step 1"
        )
        fb2 = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_02",
            reviewer_role=ReviewerRole.SENIOR_REVIEWER.value,
            feedback_category=FeedbackCategory.STEP_206_PREDEPARTURE,
            severity=FeedbackSeverity.SUGGESTION,
            description="Timeline check step 2"
        )
        history = self.service.get_review_history(self.gen_id)
        self.assertEqual(len(history), 2)
        self.assertEqual(history[0].feedback_id, fb1.feedback_id)
        self.assertEqual(history[1].feedback_id, fb2.feedback_id)

    # 12. Human vs Observer Comparison (No Averaging, Disagreement Tracking)
    def test_12_human_vs_observer_comparison(self):
        observer_scores = {
            "academic_correctness": 95.0,
            "academic_completeness": 90.0,
            "semantic_uniqueness": 98.0,
            "prerequisite_integrity": 95.0,
            "timeline_fidelity": 65.0,  # Observer flagged low score (defect)
            "policy_evidence_support": 92.0,
            "student_profile_alignment": 90.0,
            "financial_feasibility": 88.0,
            "route_diversity": 85.0,
            "step_206_boundary_compliance": 98.0
        }
        human_scores = {
            "academic_correctness": 95.0,
            "academic_completeness": 90.0,
            "semantic_uniqueness": 98.0,
            "prerequisite_integrity": 95.0,
            "timeline_fidelity": 92.0,  # Human confirmed 24m Grade 11 pacing is compliant
            "policy_evidence_support": 92.0,
            "student_profile_alignment": 90.0,
            "financial_feasibility": 88.0,
            "route_diversity": 85.0,
            "step_206_boundary_compliance": 98.0
        }

        comparison = self.service.compare_evaluations(
            generation_record_id=self.gen_id,
            observer_scores=observer_scores,
            human_scores=human_scores,
            notes="Evaluated Observer timeline flag against official CBSE calendar."
        )

        # Invariant: Scores must NOT be averaged
        self.assertNotIn("average_score", comparison.model_dump())
        self.assertEqual(comparison.observer_scores["timeline_fidelity"], 65.0)
        self.assertEqual(comparison.human_scores["timeline_fidelity"], 92.0)

        # Disagreements must be identified
        self.assertEqual(len(comparison.disagreements), 1)
        disagreement = comparison.disagreements[0]
        self.assertEqual(disagreement.dimension, "timeline_fidelity")
        self.assertEqual(disagreement.disagreement_type, "OBSERVER_FALSE_POSITIVE")

    # 13. Evidence Verification Statuses
    def test_13_evidence_verification_statuses(self):
        # Verify valid evidence submission
        ev = self.service.verify_evidence(
            evidence_url="https://cbse.gov.in/cbsenew/academic.html",
            source_title="CBSE Senior Secondary Curriculum 2024-2025",
            source_type=EvidenceSourceType.CBSE_OFFICIAL_PORTAL,
            relevant_claim="Class 12 board examinations commence mid-February and conclude late March.",
            verification_status=EvidenceVerificationStatus.VERIFIED,
            reviewer_notes="Confirmed officially against latest CBSE academic circular.",
            verified_by="expert_reviewer_cbse",
            reviewer_role=ReviewerRole.ACADEMIC_ADMIN.value
        )
        self.assertEqual(ev.verification_status, EvidenceVerificationStatus.VERIFIED)
        self.assertEqual(ev.source_type, EvidenceSourceType.CBSE_OFFICIAL_PORTAL)

        # Test OUTDATED and INVALID statuses
        for st in [EvidenceVerificationStatus.OUTDATED, EvidenceVerificationStatus.INVALID, EvidenceVerificationStatus.INSUFFICIENT_EVIDENCE]:
            ev_sub = self.service.verify_evidence(
                evidence_url="https://example-test-portal.org/claim",
                source_title="Test Claim",
                source_type=EvidenceSourceType.OTHER,
                relevant_claim="Test Claim",
                verification_status=st,
                reviewer_notes=f"Marked as {st.value}",
                verified_by="reviewer_01",
                reviewer_role=ReviewerRole.REVIEWER.value
            )
            self.assertEqual(ev_sub.verification_status, st)

    # 14. Duplicate Feedback Prevention
    def test_14_duplicate_feedback_prevention(self):
        fb1 = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_01",
            reviewer_role=ReviewerRole.REVIEWER.value,
            step_id=10,
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MAJOR,
            description="Identical description regarding AP Computer Science A pacing."
        )
        self.assertFalse(fb1.is_duplicate)

        # Submit identical second feedback
        fb2 = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_02",
            reviewer_role=ReviewerRole.REVIEWER.value,
            step_id=10,
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MAJOR,
            description="Identical description regarding AP Computer Science A pacing."
        )
        self.assertTrue(fb2.is_duplicate)

    # 15. PII Sanitization
    def test_15_pii_sanitization(self):
        fb = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_01",
            reviewer_role=ReviewerRole.REVIEWER.value,
            feedback_category=FeedbackCategory.OTHER,
            severity=FeedbackSeverity.MINOR,
            description="Contact student Priya Sharma at priya.sharma@gmail.com or +91 98765 43210 regarding CBSE roll #12345.",
            suggested_correction="Call +91 91234 56789 or email test.parent@school.org."
        )
        # Verify emails and phones are masked
        self.assertNotIn("priya.sharma@gmail.com", fb.description)
        self.assertNotIn("+91 98765 43210", fb.description)
        self.assertNotIn("test.parent@school.org", fb.suggested_correction)
        self.assertIn("[EMAIL_MASKED]", fb.description)

    # 16. Dataset Partition Isolation
    def test_16_dataset_partition_isolation(self):
        # 1. TRAIN_DEV feedback
        fb_train = self.service.submit_feedback(
            generation_record_id=f"gen_{uuid.uuid4().hex[:6]}",
            reviewer_id="rev_01",
            reviewer_role="REVIEWER",
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MINOR,
            description="Dev partition feedback",
            dataset_split=DatasetSplit.TRAIN_DEV
        )
        self.assertEqual(fb_train.dataset_split, DatasetSplit.TRAIN_DEV)

        # 2. HOLDOUT_EVAL feedback
        fb_holdout = self.service.submit_feedback(
            generation_record_id=f"gen_{uuid.uuid4().hex[:6]}",
            reviewer_id="rev_01",
            reviewer_role="REVIEWER",
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MINOR,
            description="Holdout partition feedback",
            dataset_split=DatasetSplit.HOLDOUT_EVAL
        )
        self.assertEqual(fb_holdout.dataset_split, DatasetSplit.HOLDOUT_EVAL)

        # 3. CANONICAL BENCHMARK feedback
        fb_bench = self.service.submit_feedback(
            generation_record_id=f"gen_{uuid.uuid4().hex[:6]}",
            reviewer_id="rev_01",
            reviewer_role="REVIEWER",
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MINOR,
            description="Canonical benchmark feedback",
            dataset_split=DatasetSplit.BENCHMARK_CANONICAL
        )
        self.assertEqual(fb_bench.dataset_split, DatasetSplit.BENCHMARK_CANONICAL)

        # Holdout and canonical records must maintain their split and never be relabeled as TRAIN_DEV
        self.assertNotEqual(fb_holdout.dataset_split, DatasetSplit.TRAIN_DEV)
        self.assertNotEqual(fb_bench.dataset_split, DatasetSplit.TRAIN_DEV)

    # 17. Invalid Scope Feedback Handling
    def test_17_invalid_scope_feedback_handling(self):
        # Grade 8 is out of scope (only 9, 10, 11, 12)
        with self.assertRaises(ValueError):
            self.service.submit_feedback(
                generation_record_id=self.gen_id,
                reviewer_id="rev_01",
                reviewer_role="REVIEWER",
                feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
                severity=FeedbackSeverity.MAJOR,
                description="Testing out-of-scope starting grade",
                starting_grade=8
            )

        # College coursework leakage in pathway snapshot is rejected
        leaked_pathway = {
            "pathway_id": "path_leaked",
            "authoritative_duration_months": 24,
            "total_duration_months": 24,
            "steps": [
                {
                    "step_id": 1,
                    "title": "CS 189: Upper Division Introduction to Machine Learning Coursework",
                    "description": "Enroll in undergraduate college freshman coursework."
                },
                {
                    "step_id": 206,
                    "title": "Pre-departure readiness",
                    "description": "Visa"
                }
            ]
        }
        with self.assertRaises(ValueError):
            self.service.submit_feedback(
                generation_record_id=self.gen_id,
                reviewer_id="rev_01",
                reviewer_role="REVIEWER",
                feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
                severity=FeedbackSeverity.CRITICAL,
                description="Testing college coursework rejection",
                starting_grade=11,
                pathway_snapshot=leaked_pathway
            )

    # 18. API Authentication and Authorization Gating
    def test_18_api_authentication_and_authorization(self):
        # Verify service enforcement of role permissions
        with self.assertRaises(PermissionError):
            self.service.assign_reviewer(
                generation_record_id=self.gen_id,
                assigned_reviewer_id="rev_01",
                assigned_by="unauthorized_caller",
                assigned_by_role="GUEST"
            )

        with self.assertRaises(PermissionError):
            self.service.verify_evidence(
                evidence_url="https://test.com",
                source_title="Title",
                source_type="OTHER",
                relevant_claim="Claim",
                verification_status="VERIFIED",
                reviewer_notes="Notes",
                verified_by="user_anonymous",
                reviewer_role="ANONYMOUS"
            )

    # 19. Concurrent Review Safety (Thread Safety)
    def test_19_concurrent_review_safety(self):
        def worker(idx):
            self.service.submit_feedback(
                generation_record_id=self.gen_id,
                reviewer_id=f"rev_thread_{idx}",
                reviewer_role="REVIEWER",
                step_id=idx,
                feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
                severity=FeedbackSeverity.MINOR,
                description=f"Thread safe concurrent feedback trial {idx}"
            )

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(10)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        history = self.service.get_review_history(self.gen_id)
        self.assertEqual(len(history), 10)

    # 20. No Automatic Production Changes
    def test_20_no_automatic_production_changes(self):
        # Submitting an approved review MUST NOT automatically modify prompt catalog or production model
        from model_prompt_comparison import model_prompt_comparison_service

        initial_recs = model_prompt_comparison_service.list_recommendations()
        initial_prompts = model_prompt_comparison_service.get_prompt_versions()

        # Submit an approved review
        fb = self.service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_admin",
            reviewer_role=ReviewerRole.ACADEMIC_ADMIN.value,
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.SUGGESTION,
            description="Approve pathway. Production prompts must remain untouched.",
            reviewer_decision=ReviewStatus.APPROVED,
            decision_reason="Fully verified roadmap."
        )

        after_recs = model_prompt_comparison_service.list_recommendations()
        after_prompts = model_prompt_comparison_service.get_prompt_versions()

        # Assert no recommendations automatically deployed or prompt mutated
        self.assertEqual(len(initial_recs), len(after_recs))
        self.assertEqual(len(initial_prompts["prompts"]), len(after_prompts["prompts"]))
        for r in after_recs:
            self.assertEqual(r.approval_status, "PENDING_REVIEW")
            self.assertTrue(r.requires_admin_approval)


if __name__ == "__main__":
    unittest.main()

