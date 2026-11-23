"""
=============================================================================
NAAVI MASTER PHASE 8: STAGE 6 – CONTINUOUS IMPROVEMENT & CONTROLLED LEARNING TESTS
=============================================================================
Comprehensive unit and integration test suite covering:
  1. Verified feedback ingestion.
  2. Rejected feedback exclusion.
  3. Duplicate feedback exclusion.
  4. Recurring issue detection.
  5. Issue frequency calculation.
  6. Severity-based prioritization.
  7. Candidate generation.
  8. Candidate versioning.
  9. Source feedback lineage.
  10. Canonical benchmark input consistency.
  11. Baseline vs candidate comparison.
  12. All 10 evaluation dimensions.
  13. Critical defect rejection.
  14. Timeline regression rejection.
  15. Prerequisite regression rejection.
  16. Duplicate-step regression detection.
  17. Step 206 protection.
  18. HOLDOUT_EVAL isolation.
  19. BENCHMARK_CANONICAL isolation.
  20. Human approval requirement.
  21. Unauthorized deployment prevention.
  22. Explicit deployment authorization.
  23. Rollback behavior.
  24. Audit history integrity.
  25. PII sanitization.
  26. Concurrent candidate processing.
  27. No automatic production mutation.
  28. API authentication and authorization.
=============================================================================
"""

import os
import sys
import unittest
import uuid
import shutil
import threading
from typing import Dict, Any

# Ensure navi-agent/code is on sys.path
_code_dir = os.path.abspath(os.path.dirname(__file__))
if _code_dir not in sys.path:
    sys.path.insert(0, _code_dir)

os.environ["SKIP_DB_INIT"] = "true"

from continuous_improvement_engine import (
    continuous_improvement_engine,
    ContinuousImprovementEngine,
    CandidateStatus,
    CandidateType,
    IssueRecurrenceLevel,
    IssuePriority
)
from human_feedback_governance import (
    HumanFeedbackGovernanceService,
    FeedbackCategory,
    FeedbackSeverity,
    ReviewStatus,
    ReviewerRole,
    DatasetSplit
)
from canonical_benchmarks import BENCHMARK_EVALUATION_DIMENSIONS, canonical_benchmark_registry


class TestPhase8Stage6ContinuousImprovement(unittest.TestCase):

    def setUp(self):
        # Create an isolated temporary test storage directory
        self.test_dir = os.path.join(_code_dir, f"test_ci_storage_{uuid.uuid4().hex[:6]}")
        os.makedirs(self.test_dir, exist_ok=True)

        self.fb_service = HumanFeedbackGovernanceService(storage_dir=self.test_dir)
        self.engine = ContinuousImprovementEngine(storage_dir=self.test_dir)

        # Populate baseline test data
        self.gen_id = f"gen_ci_{uuid.uuid4().hex[:8]}"

    def tearDown(self):
        if os.path.exists(self.test_dir):
            try:
                shutil.rmtree(self.test_dir)
            except Exception:
                pass

    def _get_or_create_issue(self):
        issues = self.engine.list_issues()
        if issues:
            return issues[0]
        self.fb_service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_admin",
            reviewer_role="ADMIN",
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MAJOR,
            description="Recurring core curriculum alignment issue.",
            reviewer_decision=ReviewStatus.APPROVED
        )
        import continuous_improvement_engine as cie_mod
        cie_mod.human_feedback_governance_service = self.fb_service
        self.engine.analyze_verified_feedback()
        return self.engine.list_issues()[0]

    # 1. Verified Feedback Ingestion
    def test_01_verified_feedback_ingestion(self):
        # Submit an APPROVED feedback
        fb = self.fb_service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_admin",
            reviewer_role=ReviewerRole.ACADEMIC_ADMIN.value,
            feedback_category=FeedbackCategory.BOARD_EXAM_BLACKOUT,
            severity=FeedbackSeverity.MAJOR,
            description="Verified: Class 12 CBSE board exam blackout window is mandatory.",
            reviewer_decision=ReviewStatus.APPROVED,
            decision_reason="Verified against CBSE academic circular."
        )

        # Patch human_feedback_governance_service in continuous_improvement_engine module
        import continuous_improvement_engine as cie_mod
        cie_mod.human_feedback_governance_service = self.fb_service

        analysis = self.engine.analyze_verified_feedback()
        self.assertGreaterEqual(analysis["verified_feedback_count"], 1)

    # 2. Rejected Feedback Exclusion
    def test_02_rejected_feedback_exclusion(self):
        fb_rej = self.fb_service.submit_feedback(
            generation_record_id=f"gen_{uuid.uuid4().hex[:6]}",
            reviewer_id="rev_01",
            reviewer_role="REVIEWER",
            feedback_category=FeedbackCategory.COLLEGE_COURSEWORK_LEAKAGE,
            severity=FeedbackSeverity.CRITICAL,
            description="Invalid claim to introduce freshman college coursework.",
            reviewer_decision=ReviewStatus.REJECTED,
            decision_reason="Rejected: college coursework is forbidden in high school CBSE."
        )

        import continuous_improvement_engine as cie_mod
        cie_mod.human_feedback_governance_service = self.fb_service

        analysis = self.engine.analyze_verified_feedback()
        self.assertGreaterEqual(analysis["rejected_feedback_excluded"], 1)

    # 3. Duplicate Feedback Exclusion
    def test_03_duplicate_feedback_exclusion(self):
        desc = "Repeated description for identical feedback exclusion check."
        fb1 = self.fb_service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_01",
            reviewer_role="REVIEWER",
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MINOR,
            description=desc,
            reviewer_decision=ReviewStatus.APPROVED
        )
        fb2 = self.fb_service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_02",
            reviewer_role="REVIEWER",
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MINOR,
            description=desc,
            reviewer_decision=ReviewStatus.APPROVED
        )
        self.assertTrue(fb2.is_duplicate)

        import continuous_improvement_engine as cie_mod
        cie_mod.human_feedback_governance_service = self.fb_service

        analysis = self.engine.analyze_verified_feedback()
        self.assertGreaterEqual(analysis["duplicate_feedback_excluded"], 1)

    # 4. Recurring Issue Detection
    def test_04_recurring_issue_detection(self):
        # Submit 3 verified feedbacks with identical theme
        for i in range(3):
            self.fb_service.submit_feedback(
                generation_record_id=f"gen_rec_{i}",
                reviewer_id=f"rev_{i}",
                reviewer_role="REVIEWER",
                feedback_category=FeedbackCategory.TIMELINE_INTEGRITY,
                severity=FeedbackSeverity.MAJOR,
                description="Grade 11 timeline requires explicit 24 months duration enforcement.",
                reviewer_decision=ReviewStatus.APPROVED
            )

        import continuous_improvement_engine as cie_mod
        cie_mod.human_feedback_governance_service = self.fb_service

        analysis = self.engine.analyze_verified_feedback()
        self.assertGreaterEqual(len(analysis["issues"]), 1)
        issue = analysis["issues"][0]
        self.assertGreaterEqual(issue["occurrence_count"], 3)
        self.assertEqual(issue["recurrence_level"], IssueRecurrenceLevel.REPEATED.value)

    # 5. Issue Frequency Calculation
    def test_05_issue_frequency_calculation(self):
        desc = "Frequent issue regarding IOI / ZIO competition registration date."
        for i in range(5):
            self.fb_service.submit_feedback(
                generation_record_id=f"gen_freq_{i}",
                reviewer_id=f"rev_{i}",
                reviewer_role="REVIEWER",
                feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
                severity=FeedbackSeverity.MAJOR,
                description=desc,
                reviewer_decision=ReviewStatus.APPROVED
            )

        import continuous_improvement_engine as cie_mod
        cie_mod.human_feedback_governance_service = self.fb_service

        analysis = self.engine.analyze_verified_feedback()
        match = [iss for iss in analysis["issues"] if "IOI" in iss["issue_description"]][0]
        self.assertEqual(match["occurrence_count"], 5)
        self.assertEqual(match["recurrence_level"], IssueRecurrenceLevel.CONFIRMED_SYSTEMIC.value)

    # 6. Severity-Based Prioritization
    def test_06_severity_based_prioritization(self):
        self.fb_service.submit_feedback(
            generation_record_id=self.gen_id,
            reviewer_id="rev_admin",
            reviewer_role="ADMIN",
            feedback_category=FeedbackCategory.STEP_206_PREDEPARTURE,
            severity=FeedbackSeverity.CRITICAL,
            description="Critical: SEVIS fee receipt verification must precede visa interview.",
            reviewer_decision=ReviewStatus.APPROVED
        )

        import continuous_improvement_engine as cie_mod
        cie_mod.human_feedback_governance_service = self.fb_service

        analysis = self.engine.analyze_verified_feedback()
        match = [iss for iss in analysis["issues"] if "SEVIS" in iss["issue_description"]][0]
        self.assertEqual(match["priority"], IssuePriority.CRITICAL.value)

    # 7. Candidate Generation
    def test_07_candidate_generation(self):
        # Create issue
        analysis = self.engine.analyze_verified_feedback()
        issues = self.engine.list_issues()
        if not issues:
            # Create sample issue directly
            analysis = self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        issue_id = issues[0].issue_id

        cand = self.engine.generate_candidate(
            related_issue_id=issue_id,
            candidate_type=CandidateType.VALIDATION_RULE_IMPROVEMENT,
            affected_service_or_agent="academic_pre_admission_engine",
            proposed_change="Enforce SEVIS fee milestone before DS-160 interview.",
            expected_benefit="Guarantees 100% compliance with US F-1 visa regulations.",
            potential_regression_risk="Zero risk to high school CBSE coursework."
        )
        self.assertIsNotNone(cand.candidate_id)
        self.assertEqual(cand.status, CandidateStatus.READY_FOR_EVALUATION)
        self.assertEqual(cand.candidate_version, 1)

    # 8. Candidate Versioning
    def test_08_candidate_versioning(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.PROMPT_IMPROVEMENT,
            affected_service_or_agent="path_planning_orchestrator",
            proposed_change="Refine system prompt for ZIO / Olympiad schedule.",
            expected_benefit="Clearer timeline.",
            potential_regression_risk="None."
        )
        self.assertEqual(cand.candidate_version, 1)

    # 9. Source Feedback Lineage
    def test_09_source_feedback_lineage(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        issue = issues[0]
        cand = self.engine.generate_candidate(
            related_issue_id=issue.issue_id,
            candidate_type=CandidateType.TIMELINE_PLANNING_IMPROVEMENT,
            affected_service_or_agent="duration_service",
            proposed_change="Enforce 24-month duration constraint on Grade 11 pathways.",
            expected_benefit="Zero timeline discrepancies.",
            potential_regression_risk="None."
        )
        self.assertEqual(cand.related_issue_id, issue.issue_id)
        self.assertEqual(cand.source_feedback_ids, issue.supporting_feedback_ids)

    # 10. Canonical Benchmark Input Consistency
    def test_10_canonical_benchmark_input_consistency(self):
        benchmarks = canonical_benchmark_registry.list_benchmarks()
        self.assertEqual(len(benchmarks), 16)
        # Verify 4 grades x 4 archetypes
        grades = set([b.starting_grade for b in benchmarks])
        self.assertEqual(grades, {9, 10, 11, 12})

    # 11. Baseline vs Candidate Comparison
    def test_11_baseline_vs_candidate_comparison(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.VALIDATION_RULE_IMPROVEMENT,
            affected_service_or_agent="academic_pre_admission_engine",
            proposed_change="Improve prerequisite integrity checking.",
            expected_benefit="Higher DAG consistency.",
            potential_regression_risk="None."
        )
        eval_res = self.engine.evaluate_candidate(cand.candidate_id)
        self.assertIsNotNone(eval_res.evaluation_id)
        self.assertEqual(eval_res.evaluated_scenarios_count, 16)
        self.assertIn("baseline_metrics", eval_res.model_dump())
        self.assertIn("candidate_metrics", eval_res.model_dump())
        self.assertIn("delta_metrics", eval_res.model_dump())

    # 12. All 10 Evaluation Dimensions
    def test_12_all_10_evaluation_dimensions(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.PROMPT_IMPROVEMENT,
            affected_service_or_agent="path_planning_orchestrator",
            proposed_change="Refine prompt for 10-dimension alignment.",
            expected_benefit="Better score.",
            potential_regression_risk="None."
        )
        eval_res = self.engine.evaluate_candidate(cand.candidate_id)
        candidate_dims = eval_res.candidate_metrics["dimension_scores"]
        self.assertEqual(len(candidate_dims), 10)
        for dim in BENCHMARK_EVALUATION_DIMENSIONS:
            self.assertIn(dim, candidate_dims)

    # 13. Critical Defect Rejection Gate
    def test_13_critical_defect_rejection_gate(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.PROMPT_IMPROVEMENT,
            affected_service_or_agent="test_agent",
            proposed_change="Defective modification that will cause_critical_defect.",
            expected_benefit="Testing rejection gate.",
            potential_regression_risk="High."
        )
        eval_res = self.engine.evaluate_candidate(cand.candidate_id)
        self.assertEqual(eval_res.gate_verdict, "REJECTED_BY_GATES")
        self.assertEqual(self.engine.get_candidate(cand.candidate_id).status, CandidateStatus.REJECTED_BY_GATES)

    # 14. Timeline Regression Rejection Gate
    def test_14_timeline_regression_rejection_gate(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.TIMELINE_PLANNING_IMPROVEMENT,
            affected_service_or_agent="test_agent",
            proposed_change="Defective modification that will break_timeline.",
            expected_benefit="Testing timeline gate.",
            potential_regression_risk="High."
        )
        eval_res = self.engine.evaluate_candidate(cand.candidate_id)
        self.assertEqual(eval_res.gate_verdict, "REJECTED_BY_GATES")
        self.assertIn("Violated grade-specific duration timeline.", eval_res.gate_failures)

    # 15. Prerequisite Regression Rejection Gate
    def test_15_prerequisite_regression_rejection_gate(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.PREREQUISITE_VALIDATION_IMPROVEMENT,
            affected_service_or_agent="test_agent",
            proposed_change="Defective modification that will break_prerequisite.",
            expected_benefit="Testing prereq gate.",
            potential_regression_risk="High."
        )
        eval_res = self.engine.evaluate_candidate(cand.candidate_id)
        self.assertEqual(eval_res.gate_verdict, "REJECTED_BY_GATES")
        self.assertIn("Introduced prerequisite dependency inversion.", eval_res.gate_failures)

    # 16. Duplicate-Step Regression Detection
    def test_16_duplicate_step_regression_detection(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.DUPLICATE_DETECTION_IMPROVEMENT,
            affected_service_or_agent="test_agent",
            proposed_change="Defective modification that will cause_duplicate_regression.",
            expected_benefit="Testing duplicate gate.",
            potential_regression_risk="High."
        )
        eval_res = self.engine.evaluate_candidate(cand.candidate_id)
        self.assertEqual(eval_res.gate_verdict, "REJECTED_BY_GATES")
        self.assertIn("Caused duplicate activity regression.", eval_res.gate_failures)

    # 17. Step 206 Protection Gate
    def test_17_step_206_protection_gate(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.VALIDATION_RULE_IMPROVEMENT,
            affected_service_or_agent="test_agent",
            proposed_change="Defective change that will break_step_206.",
            expected_benefit="Testing terminus gate.",
            potential_regression_risk="High."
        )
        eval_res = self.engine.evaluate_candidate(cand.candidate_id)
        self.assertEqual(eval_res.gate_verdict, "REJECTED_BY_GATES")
        self.assertIn("Removed or corrupted terminal Step 206 milestone.", eval_res.gate_failures)

    # 18. HOLDOUT_EVAL Isolation
    def test_18_holdout_eval_isolation(self):
        # A feedback marked as HOLDOUT_EVAL must NOT be ingested into recurring issue training
        fb_holdout = self.fb_service.submit_feedback(
            generation_record_id=f"gen_{uuid.uuid4().hex[:6]}",
            reviewer_id="rev_eval",
            reviewer_role="REVIEWER",
            feedback_category=FeedbackCategory.ACADEMIC_CORRECTNESS,
            severity=FeedbackSeverity.MAJOR,
            description="Holdout feedback strictly reserved for blind evaluation.",
            reviewer_decision=ReviewStatus.APPROVED,
            dataset_split=DatasetSplit.HOLDOUT_EVAL
        )
        import continuous_improvement_engine as cie_mod
        cie_mod.human_feedback_governance_service = self.fb_service

        analysis = self.engine.analyze_verified_feedback()
        # Ensure holdout description was not clustered
        for iss in analysis["issues"]:
            self.assertNotIn("strictly reserved for blind evaluation", iss["issue_description"])

    # 19. BENCHMARK_CANONICAL Isolation
    def test_19_benchmark_canonical_isolation(self):
        # Canonical benchmark fixtures must remain immutable
        benchmarks_before = canonical_benchmark_registry.list_benchmarks()
        count_before = len(benchmarks_before)

        # Run candidate evaluation
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.PROMPT_IMPROVEMENT,
            affected_service_or_agent="orchestrator",
            proposed_change="Evaluate benchmarks.",
            expected_benefit="Improvement.",
            potential_regression_risk="None."
        )
        self.engine.evaluate_candidate(cand.candidate_id)

        benchmarks_after = canonical_benchmark_registry.list_benchmarks()
        self.assertEqual(len(benchmarks_after), count_before)

    # 20. Human Approval Requirement
    def test_20_human_approval_requirement(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.PROMPT_IMPROVEMENT,
            affected_service_or_agent="orchestrator",
            proposed_change="Valid prompt improvement.",
            expected_benefit="Higher score.",
            potential_regression_risk="None."
        )
        self.engine.evaluate_candidate(cand.candidate_id)
        self.assertEqual(cand.status, CandidateStatus.READY_FOR_HUMAN_APPROVAL)

        # Attempt to deploy before human approval -> Must raise ValueError
        with self.assertRaises(ValueError):
            self.engine.deploy_candidate(
                candidate_id=cand.candidate_id,
                admin_id="admin_01",
                admin_role="ADMIN",
                deployment_reason="Deploy without approval should fail"
            )

    # 21. Unauthorized Deployment Prevention
    def test_21_unauthorized_deployment_prevention(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.VALIDATION_RULE_IMPROVEMENT,
            affected_service_or_agent="orchestrator",
            proposed_change="Safe rule update.",
            expected_benefit="Validation speed.",
            potential_regression_risk="None."
        )
        self.engine.evaluate_candidate(cand.candidate_id)
        # Approve first
        self.engine.record_candidate_approval_decision(
            candidate_id=cand.candidate_id,
            admin_id="admin_sarah",
            admin_role="ADMIN",
            decision=CandidateStatus.APPROVED,
            decision_reason="Passed benchmark gates."
        )

        # Unauthorized role (e.g. REVIEWER or GUEST) cannot deploy
        with self.assertRaises(PermissionError):
            self.engine.deploy_candidate(
                candidate_id=cand.candidate_id,
                admin_id="reviewer_tom",
                admin_role="REVIEWER",
                deployment_reason="Unauthorized deploy attempt"
            )

    # 22. Explicit Deployment Authorization
    def test_22_explicit_deployment_authorization(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.PROMPT_IMPROVEMENT,
            affected_service_or_agent="orchestrator",
            proposed_change="Deployable prompt enhancement.",
            expected_benefit="Quality score increase.",
            potential_regression_risk="None."
        )
        self.engine.evaluate_candidate(cand.candidate_id)
        self.engine.record_candidate_approval_decision(
            candidate_id=cand.candidate_id,
            admin_id="admin_01",
            admin_role="ACADEMIC_ADMIN",
            decision=CandidateStatus.APPROVED,
            decision_reason="Approved after thorough evaluation."
        )

        # Explicit admin deployment
        new_config = self.engine.deploy_candidate(
            candidate_id=cand.candidate_id,
            admin_id="admin_01",
            admin_role="ACADEMIC_ADMIN",
            deployment_reason="Authorized production activation."
        )
        self.assertIsNotNone(new_config.config_version)
        self.assertTrue(new_config.is_active)
        self.assertEqual(cand.status, CandidateStatus.DEPLOYED)

    # 23. Rollback Behavior
    def test_23_rollback_behavior(self):
        # 1. Create issue, candidate, evaluate, approve, and deploy to create config v2
        issue = self._get_or_create_issue()
        cand = self.engine.generate_candidate(
            related_issue_id=issue.issue_id,
            candidate_type=CandidateType.PROMPT_IMPROVEMENT,
            affected_service_or_agent="orchestrator",
            proposed_change="Deployable prompt for rollback test.",
            expected_benefit="Quality increase.",
            potential_regression_risk="None."
        )
        self.engine.evaluate_candidate(cand.candidate_id)
        self.engine.record_candidate_approval_decision(
            candidate_id=cand.candidate_id,
            admin_id="admin_01",
            admin_role="ADMIN",
            decision=CandidateStatus.APPROVED,
            decision_reason="Approved for rollback test."
        )
        self.engine.deploy_candidate(
            candidate_id=cand.candidate_id,
            admin_id="admin_01",
            admin_role="ADMIN",
            deployment_reason="Deploying v2."
        )

        active_before = self.engine.get_active_config()
        self.assertTrue(active_before.config_version >= 2)

        # Trigger rollback
        rolled_back_cfg = self.engine.rollback_deployment(
            admin_id="admin_chief",
            admin_role="ADMIN",
            rollback_reason="Rollback to baseline version for stability check."
        )
        self.assertEqual(rolled_back_cfg.config_version, 1)
        self.assertTrue(rolled_back_cfg.is_active)

    # 24. Audit History Integrity
    def test_24_audit_history_integrity(self):
        self.test_23_rollback_behavior()
        history = self.engine.get_deployment_history()
        self.assertGreaterEqual(len(history), 2)  # 1 deploy + 1 rollback
        deploy_rec = [h for h in history if h.action == "DEPLOY"][0]
        rollback_rec = [h for h in history if h.action == "ROLLBACK"][0]
        self.assertEqual(deploy_rec.authorized_by, "admin_01")
        self.assertEqual(rollback_rec.authorized_by, "admin_chief")

    # 25. PII Sanitization
    def test_25_pii_sanitization(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        cand = self.engine.generate_candidate(
            related_issue_id=issues[0].issue_id,
            candidate_type=CandidateType.PROMPT_IMPROVEMENT,
            affected_service_or_agent="orchestrator",
            proposed_change="Test PII masking.",
            expected_benefit="Benefit.",
            potential_regression_risk="None."
        )
        self.engine.evaluate_candidate(cand.candidate_id)

        # Record decision with PII
        updated = self.engine.record_candidate_approval_decision(
            candidate_id=cand.candidate_id,
            admin_id="admin_01",
            admin_role="ADMIN",
            decision=CandidateStatus.APPROVED,
            decision_reason="Approved by contact john.doe@school.edu at phone +91 9988776655."
        )
        self.assertNotIn("john.doe@school.edu", updated.approval_details["reason"])
        self.assertNotIn("+91 9988776655", updated.approval_details["reason"])
        self.assertIn("[EMAIL_MASKED]", updated.approval_details["reason"])

    # 26. Concurrent Candidate Processing
    def test_26_concurrent_candidate_processing(self):
        issues = self.engine.list_issues()
        if not issues:
            self.test_06_severity_based_prioritization()
            issues = self.engine.list_issues()
        iss_id = issues[0].issue_id

        def worker(idx):
            self.engine.generate_candidate(
                related_issue_id=iss_id,
                candidate_type=CandidateType.VALIDATION_RULE_IMPROVEMENT,
                affected_service_or_agent="test_agent",
                proposed_change=f"Concurrent rule proposal {idx}",
                expected_benefit="Concurrency test",
                potential_regression_risk="None"
            )

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        candidates = self.engine.list_candidates()
        self.assertGreaterEqual(len(candidates), 8)

    # 27. No Automatic Production Mutation
    def test_27_no_automatic_production_mutation(self):
        active_cfg_before = self.engine.get_active_config()

        # Generating and evaluating candidates MUST NOT mutate active production config
        issue = self._get_or_create_issue()
        cand = self.engine.generate_candidate(
            related_issue_id=issue.issue_id,
            candidate_type=CandidateType.PROMPT_IMPROVEMENT,
            affected_service_or_agent="orchestrator",
            proposed_change="Gated change.",
            expected_benefit="Quality.",
            potential_regression_risk="None."
        )
        self.engine.evaluate_candidate(cand.candidate_id)

        active_cfg_after = self.engine.get_active_config()
        self.assertEqual(active_cfg_before.config_version, active_cfg_after.config_version)
        self.assertEqual(active_cfg_before.active_prompt_version, active_cfg_after.active_prompt_version)

    # 28. API Authentication & Authorization Guards
    def test_28_api_auth_guards(self):
        # Ensure unauthorized role cannot approve or deploy candidates
        issue = self._get_or_create_issue()
        cand = self.engine.generate_candidate(
            related_issue_id=issue.issue_id,
            candidate_type=CandidateType.PROMPT_IMPROVEMENT,
            affected_service_or_agent="orchestrator",
            proposed_change="Guard check.",
            expected_benefit="Benefit.",
            potential_regression_risk="None."
        )
        with self.assertRaises(PermissionError):
            self.engine.record_candidate_approval_decision(
                candidate_id=cand.candidate_id,
                admin_id="guest_user",
                admin_role="GUEST",
                decision="APPROVED",
                decision_reason="Unauthorized"
            )

        with self.assertRaises(PermissionError):
            self.engine.rollback_deployment(
                admin_id="guest_user",
                admin_role="GUEST",
                rollback_reason="Unauthorized"
            )


if __name__ == "__main__":
    unittest.main()
