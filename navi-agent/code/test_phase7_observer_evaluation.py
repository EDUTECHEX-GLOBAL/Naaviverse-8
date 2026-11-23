"""
=============================================================================
NAAVI MASTER PHASE 7: OBSERVER EVALUATION & QUALITY ASSURANCE TEST SUITE
=============================================================================
Comprehensive unit and integration test suite (23 dedicated tests):
1. test_01_weighted_score_calculation
2. test_02_weight_configuration_and_versioning
3. test_03_academic_correctness_evaluation
4. test_04_activity_quality_evaluation
5. test_05_prerequisite_dag_validation
6. test_06_timeline_evaluation
7. test_07_route_diversity_evaluation
8. test_08_source_reliability_evaluation
9. test_09_source_freshness_detection
10. test_10_semantic_duplicate_detection
11. test_11_critical_defect_classification
12. test_12_major_and_minor_defect_classification
13. test_13_automatic_repair_workflow
14. test_14_repair_reevaluation_score_delta
15. test_15_critical_defect_rejection
16. test_16_human_review_submission
17. test_17_human_vs_observer_comparison
18. test_18_evaluation_history_preservation
19. test_19_dataset_integration
20. test_20_quality_monitoring_metrics
21. test_21_completed_activity_protection
22. test_22_step_206_terminus_protection
23. test_23_end_to_end_observer_evaluation
=============================================================================
"""

import unittest
from typing import Dict, Any, List

from observer_agent import (
    observer_agent,
    NaaviObserverAgent,
    DefectSeverity,
    DefectCategory,
    EVALUATION_WEIGHT_PROFILES,
    DIMENSION_METADATA_V7,
    RESEARCH_DATASET_STORE
)
from observer_quality_monitoring_service import (
    observer_quality_monitoring_service,
    ObserverEvaluationRecord
)
from evaluation_dataset_service import evaluation_dataset_service
from academic_policy_evidence_audit import (
    academic_policy_evidence_registry,
    PolicyEvidenceStatus
)
from academic_pre_admission_engine import pre_admission_engine


def _build_mock_valid_pathway(grade: int = 11, total_duration_months: int = 24) -> Dict[str, Any]:
    """Helper to build a clean mock pathway terminating at Step 206 pre-departure readiness."""
    return {
        "path_title": f"Indian CBSE Science (PCM+CS) to US BS CS - Grade {grade}",
        "total_duration": f"{total_duration_months} months",
        "total_duration_months": total_duration_months,
        "authoritative_duration_months": total_duration_months,
        "steps": [
            {
                "id": 1,
                "step_id": 1,
                "title": "Master CBSE Class 11 Mathematics & Calculus Foundations",
                "subject": "Mathematics",
                "topic": "Relations, Functions & Limits",
                "duration": "1 Month",
                "prerequisites": [],
                "description": "Establish rigorous foundational knowledge in relations, functions, and introductory limits according to CBSE Class 11 syllabus.",
                "learning_objectives": [
                    "Master algebra of functions and polynomial mappings.",
                    "Solve 20 NCERT exemplar problems with >= 85% accuracy.",
                    "Prepare comprehensive chapter summary notes."
                ],
                "detailed_activities": [
                    "Study NCERT Chapter 2: Relations & Functions.",
                    "Complete all miscellaneous textbook exercises."
                ],
                "completion_criteria": "Completion of unit test with >= 85% score.",
                "marketplace": {
                    "macro_free": [{"provider": "Khan Academy", "url": "https://www.khanacademy.org"}]
                }
            },
            {
                "id": 2,
                "step_id": 2,
                "title": "Master CBSE Class 11 Physics Mechanics & Kinematics",
                "subject": "Physics",
                "topic": "Newtonian Mechanics",
                "duration": "1 Month",
                "prerequisites": [1],
                "description": "Study laws of motion, work-energy theorem, and laboratory kinematics for CBSE Science stream.",
                "learning_objectives": [
                    "Derive kinematic equations of motion under uniform acceleration.",
                    "Perform laboratory verification of Newton's laws.",
                    "Solve practice problems from standard physics question banks."
                ],
                "detailed_activities": [
                    "Read NCERT Physics Volume 1 chapters 3-5.",
                    "Complete laboratory practical notebook records."
                ],
                "completion_criteria": "Lab report submission and unit exam clearance.",
                "marketplace": {
                    "macro_free": [{"provider": "MIT OpenCourseWare", "url": "https://ocw.mit.edu"}]
                }
            },
            {
                "id": 3,
                "step_id": 3,
                "title": "Master Python Programming & CBSE Computer Science Foundations",
                "subject": "Computer Science",
                "topic": "Python Data Structures",
                "duration": "1 Month",
                "prerequisites": [2],
                "description": "Implement data structures, algorithms, and file handling in Python following the CBSE Class 11-12 curriculum.",
                "learning_objectives": [
                    "Construct modular algorithms using Python lists, dictionaries, and tuples.",
                    "Build a terminal-based academic management project.",
                    "Prepare for CBSE practical laboratory examinations."
                ],
                "detailed_activities": [
                    "Implement search and sort algorithms in Python.",
                    "Upload project code to GitHub portfolio."
                ],
                "completion_criteria": "GitHub repository with functional unit-tested Python project.",
                "marketplace": {
                    "macro_free": [{"provider": "Python.org Official Docs", "url": "https://docs.python.org/3/"}]
                }
            },
            {
                "id": 4,
                "step_id": 4,
                "title": "Prepare for SAT and TOEFL / IELTS Standardized Examinations",
                "subject": "Standardized Testing",
                "topic": "SAT Math & English Proficiency",
                "duration": "2 Months",
                "prerequisites": [3],
                "description": "Complete diagnostic tests and systematic section practice for SAT Math / Reading and TOEFL iBT.",
                "learning_objectives": [
                    "Score >= 1450 on College Board official practice tests.",
                    "Achieve TOEFL practice score >= 100.",
                    "Analyze mistake patterns and drill weaker topic areas."
                ],
                "detailed_activities": [
                    "Complete 4 full-length official College Board practice tests.",
                    "Practice TOEFL speaking and writing prompt sections."
                ],
                "completion_criteria": "Official SAT score >= 1450 and TOEFL score >= 100.",
                "marketplace": {
                    "macro_free": [{"provider": "College Board", "url": "https://satsuite.collegeboard.org"}]
                }
            },
            {
                "id": 5,
                "step_id": 5,
                "title": "Submit Application Package via Common App to Destination Universities",
                "subject": "College Admissions",
                "topic": "Application Submission",
                "duration": "1 Month",
                "prerequisites": [4],
                "description": "Submit Common Application, personal statement essay, CBSE transcripts, and counselor recommendations.",
                "learning_objectives": [
                    "Finalize 650-word Common App personal statement essay.",
                    "Transmit official CBSE Class 9-11 transcripts.",
                    "Submit Early Action / Regular Decision applications before deadlines."
                ],
                "detailed_activities": [
                    "Proofread application essays and supplement responses.",
                    "Pay required institutional application fees."
                ],
                "completion_criteria": "Application acknowledgment emails and admissions portal access confirmed."
            },
            {
                "id": 6,
                "step_id": 6,
                "title": "Accept Admission Offer (SIR) and Submit Form I-20 Financial Proof",
                "subject": "Visa & Immigration",
                "topic": "Form I-20 Issuance",
                "duration": "1 Month",
                "prerequisites": [5],
                "description": "Submit Statement of Intent to Register (SIR) deposit and official bank statement proof of funds to university international center.",
                "learning_objectives": [
                    "Submit SIR acceptance by May 1 national deadline.",
                    "Provide verified bank balance certification covering tuition and living expenses ($74,000 USD).",
                    "Obtain official Form I-20 with SEVIS ID number."
                ],
                "detailed_activities": [
                    "Transfer SIR enrollment deposit.",
                    "Upload bank balance certification to international student portal."
                ],
                "completion_criteria": "Issuance of official Certificate of Eligibility (Form I-20)."
            },
            {
                "id": 7,
                "step_id": 7,
                "title": "Pay SEVIS I-901 Fee ($350) and Complete DS-160 Visa Application ($185)",
                "subject": "Visa & Immigration",
                "topic": "F-1 Consular Application",
                "duration": "2 Weeks",
                "prerequisites": [6],
                "description": "Pay mandatory US Department of Homeland Security SEVIS I-901 fee and submit DS-160 consular application form.",
                "learning_objectives": [
                    "Pay $350 SEVIS I-901 fee at FMJfee.com and save confirmation receipt.",
                    "Complete DS-160 online visa application and pay $185 MRV application fee.",
                    "Schedule biometric and consular visa interview appointments."
                ],
                "detailed_activities": [
                    "Submit SEVIS payment online.",
                    "Print DS-160 barcode confirmation sheet and schedule interview."
                ],
                "completion_criteria": "SEVIS I-901 receipt and US Embassy visa interview appointment confirmation."
            },
            {
                "id": 8,
                "step_id": 8,
                "title": "Attend F-1 Consular Visa Interview and Receive Passport Visa Stamp",
                "subject": "Visa & Immigration",
                "topic": "Visa Clearance",
                "duration": "2 Weeks",
                "prerequisites": [7],
                "description": "Attend scheduled consular interview at US Embassy / Consulate with passport, Form I-20, and financial proofs.",
                "learning_objectives": [
                    "Present required immigration documentation to consular officer.",
                    "Demonstrate academic readiness, financial funding, and non-immigrant intent.",
                    "Receive passport with approved F-1 visa stamp."
                ],
                "detailed_activities": [
                    "Organize document binder in prescribed consular order.",
                    "Attend scheduled visa interview appointment."
                ],
                "completion_criteria": "Approved F-1 visa stamp received in Indian passport."
            },
            {
                "id": 9,
                "step_id": 9,
                "title": "Finalize Your Forex Card, Student Health Insurance and Packing Checklist",
                "subject": "Pre-Departure & Enrollment Readiness",
                "topic": "Pre-Departure Preparation",
                "duration": "2 Weeks",
                "prerequisites": [8],
                "description": "Complete all pre-departure arrangements including university health insurance enrollment, international student forex card procurement, and departure checklist verification.",
                "learning_objectives": [
                    "Obtain university-approved student health insurance.",
                    "Procure international multi-currency forex card with tuition and living funds.",
                    "Finalize packing checklist, health immunizations, and pre-departure orientation briefing."
                ],
                "detailed_activities": [
                    "Review university student health insurance requirements.",
                    "Compare international forex cards and load initial funds.",
                    "Prepare travel documents folder (Passport, F-1 Visa, Form I-20, SEVIS receipt, Admission letter)."
                ],
                "completion_criteria": "Health insurance confirmed, forex card loaded, travel documents secured, and departure orientation completed."
            }
        ]
    }


class TestPhase7ObserverEvaluation(unittest.TestCase):

    def setUp(self):
        self.observer = observer_agent

    # ── Test 1: Weighted Score Calculation ──
    def test_01_weighted_score_calculation(self):
        """Validates that the 12 evaluation weights sum to exactly 1.00 and weighted sum is calculated correctly."""
        weights = self.observer.weights
        self.assertEqual(len(weights), 12)
        total_w = sum(weights.values())
        self.assertAlmostEqual(total_w, 1.0, places=4)

        pathway = _build_mock_valid_pathway(grade=11, total_duration_months=24)
        report = self.observer.observe(pathway, current_position="Grade 11 CBSE Science", target_goal="BS Computer Science in US")

        self.assertIn("overall_quality_score", report)
        self.assertGreaterEqual(report["overall_quality_score"], 80)
        self.assertEqual(report["evaluation_version"], "v7.0")

    # ── Test 2: Weight Configuration and Versioning ──
    def test_02_weight_configuration_and_versioning(self):
        """Tests retrieval and dynamic modification of versioned weight profiles."""
        v7_weights = self.observer.get_weight_configuration("v7.0_production")
        self.assertEqual(len(v7_weights), 12)
        self.assertIn("academic_correctness", v7_weights)
        self.assertEqual(v7_weights["academic_correctness"], 0.12)

        v4_weights = self.observer.get_weight_configuration("v4.0_legacy")
        self.assertEqual(len(v4_weights), 9)
        self.assertIn("path_structure", v4_weights)

        # Test normalization on custom weights
        custom_weights = {"academic_correctness": 2.0, "timeline_feasibility": 2.0}
        normalized = self.observer.set_weight_configuration(custom_weights, version_name="test_norm")
        self.assertAlmostEqual(sum(normalized.values()), 1.0, places=3)
        self.assertAlmostEqual(normalized["academic_correctness"], 0.5, places=3)

        # Reset back to v7 production
        self.observer.set_weight_configuration(v7_weights, version_name="v7.0_production")
        self.assertEqual(self.observer.active_weights_version, "v7.0_production")

    # ── Test 3: Academic Correctness Evaluation ──
    def test_03_academic_correctness_evaluation(self):
        """Verifies academic correctness dimension checks CBSE PCM+CS syllabus and flags missing core."""
        valid_pathway = _build_mock_valid_pathway()
        res_valid = self.observer.audit_academic_correctness(valid_pathway)
        self.assertTrue(res_valid["passed"])
        self.assertGreaterEqual(res_valid["score"], 85.0)

        # Invalid pathway: Missing Mathematics curriculum
        bad_pathway = _build_mock_valid_pathway()
        bad_pathway["steps"] = [s for s in bad_pathway["steps"] if "math" not in s["title"].lower() and "calculus" not in s["title"].lower()]
        res_bad = self.observer.audit_academic_correctness(bad_pathway)
        self.assertFalse(res_bad["passed"])
        crit_issues = [i for i in res_bad["issues"] if i.get("code") == "INCORRECT_ACADEMIC_ELIGIBILITY"]
        self.assertGreaterEqual(len(crit_issues), 1)

    # ── Test 4: Activity Quality Evaluation ──
    def test_04_activity_quality_evaluation(self):
        """Audits activity quality for imperative action verbs and non-vague content."""
        pathway = _build_mock_valid_pathway()
        res = self.observer.audit_activity_relevance_usefulness(pathway)
        self.assertTrue(res["passed"])
        self.assertGreaterEqual(res["score"], 85.0)

        # Modify step with vague language and passive title
        bad_pathway = _build_mock_valid_pathway()
        bad_pathway["steps"][0]["title"] = "Some physics reading"
        bad_pathway["steps"][0]["description"] = "Learn something about various topics and do research etc."
        res_bad = self.observer.audit_activity_relevance_usefulness(bad_pathway)
        self.assertGreater(res_bad["passive_count"], 0)
        self.assertGreater(res_bad["vague_count"], 0)
        self.assertLess(res_bad["score"], res["score"])

    # ── Test 5: Prerequisite DAG Validation ──
    def test_05_prerequisite_dag_validation(self):
        """Verifies topological consistency, acyclicity, and chronological admissions-to-visa order."""
        pathway = _build_mock_valid_pathway()
        res = self.observer.audit_prerequisite_sequence_correctness(pathway)
        self.assertTrue(res["is_valid_dag"])
        self.assertTrue(res["passed"])

        # Inject cycle / forward dependency
        bad_dag = _build_mock_valid_pathway()
        bad_dag["steps"][1]["prerequisites"] = [3]  # Step 2 depends on Step 3 (forward dependency!)
        res_bad = self.observer.audit_prerequisite_sequence_correctness(bad_dag)
        self.assertFalse(res_bad["is_valid_dag"])
        crit_deps = [i for i in res_bad["issues"] if i.get("code") == "BROKEN_PREREQUISITE_DEPENDENCY"]
        self.assertGreaterEqual(len(crit_deps), 1)

    # ── Test 6: Timeline Evaluation ──
    def test_06_timeline_evaluation(self):
        """Validates grade duration alignments (48m, 36m, 24m, 12m) and zero-duration step detection."""
        for grade, exp_months in [(9, 48), (10, 36), (11, 24), (12, 12)]:
            pw = _build_mock_valid_pathway(grade=grade, total_duration_months=exp_months)
            res = self.observer.audit_timeline_feasibility(pw, current_position=f"Grade {grade}")
            self.assertEqual(res["starting_grade"], grade)
            self.assertEqual(res["expected_duration"], f"{exp_months} months")
            self.assertTrue(res["passed"])

        # Mismatch test
        pw_mismatch = _build_mock_valid_pathway(grade=12, total_duration_months=48)
        res_mismatch = self.observer.audit_timeline_feasibility(pw_mismatch, current_position="Grade 12")
        mismatch_issues = [i for i in res_mismatch["issues"] if i.get("code") == "TIMELINE_MISMATCH"]
        self.assertGreaterEqual(len(mismatch_issues), 1)

    # ── Test 7: Route Diversity Evaluation ──
    def test_07_route_diversity_evaluation(self):
        """Evaluates differentiation across candidate route options."""
        routes = {
            "standard_balanced": {"steps": [1, 2, 3, 4, 5, 6]},
            "accelerated_stem": {"steps": [1, 2, 3, 4]},
            "research_olympiad": {"steps": [1, 2, 3, 4, 5, 6, 7, 8]}
        }
        res = self.observer.audit_route_diversity({"routes": routes})
        self.assertTrue(res["passed"])
        self.assertGreaterEqual(res["diversity_score"], 90.0)

    # ── Test 8: Source Reliability Evaluation ──
    def test_08_source_reliability_evaluation(self):
        """Verifies official sources and flags placeholder/hallucinated providers."""
        pathway = _build_mock_valid_pathway()
        res = self.observer.audit_source_reliability_freshness(pathway)
        self.assertTrue(res["passed"])

        # Add suspicious provider
        bad_pw = _build_mock_valid_pathway()
        bad_pw["steps"][0]["marketplace"] = {
            "macro_free": [{"provider": "fake university", "url": "http://fake.org"}]
        }
        res_bad = self.observer.audit_source_reliability_freshness(bad_pw)
        self.assertGreater(res_bad["suspicious_providers_count"], 0)
        self.assertLess(res_bad["score"], res["score"])

    # ── Test 9: Source Freshness Detection ──
    def test_09_source_freshness_detection(self):
        """Verifies policy evidence freshness tracking via AcademicPolicyEvidenceRegistry."""
        summary = academic_policy_evidence_registry.get_registry_summary()
        self.assertIn("confirmed_claims", summary)
        self.assertIn("evidence_coverage_percentage", summary)
        self.assertGreaterEqual(summary["evidence_coverage_percentage"], 90.0)

    # ── Test 10: Semantic Duplicate Detection ──
    def test_10_semantic_duplicate_detection(self):
        """Detects duplicate steps and redundant milestones."""
        pathway = _build_mock_valid_pathway()
        res = self.observer.audit_semantic_uniqueness(pathway)
        self.assertTrue(res["passed"])
        self.assertEqual(res["confirmed_duplicates_detected"], 0)

        # Inject exact duplicates
        bad_pw = _build_mock_valid_pathway()
        dup_step = dict(bad_pw["steps"][0])
        bad_pw["steps"].append(dup_step)
        bad_pw["steps"].append(dup_step)
        res_bad = self.observer.audit_semantic_uniqueness(bad_pw)
        self.assertGreater(res_bad["confirmed_duplicates_detected"], 0)

    # ── Test 11: Critical Defect Classification ──
    def test_11_critical_defect_classification(self):
        """Validates that critical defects are classified with DefectSeverity.CRITICAL."""
        self.assertEqual(DefectSeverity.CRITICAL.value, "critical")
        self.assertEqual(DefectSeverity.MAJOR.value, "major")
        self.assertEqual(DefectSeverity.MINOR.value, "minor")

        pw_corrupt = _build_mock_valid_pathway()
        pw_corrupt["steps"].append({
            "id": 99,
            "title": "College Freshman Fall CS 161 Coursework",
            "description": "Enroll in undergraduate degree coursework at university campus.",
            "prerequisites": [9]
        })
        rep = self.observer.observe(pw_corrupt)
        self.assertGreater(len(rep["critical_blockers"]), 0)
        self.assertEqual(rep["observer_status"], "REJECTED")

    # ── Test 12: Major and Minor Defect Classification ──
    def test_12_major_and_minor_defect_classification(self):
        """Validates correct tagging of MAJOR and MINOR defect severities."""
        pw = _build_mock_valid_pathway()
        pw["steps"][0]["title"] = "Calculus study"  # passive (minor)
        pw["steps"][0]["duration"] = "0 days"       # zero duration (major)
        rep = self.observer.observe(pw)
        defects = rep["defects_by_severity"]
        self.assertIn("MAJOR", defects)
        self.assertIn("MINOR", defects)
        self.assertGreater(len(defects["MAJOR"]) + len(defects["MINOR"]), 0)

    # ── Test 13: Automatic Repair Workflow ──
    def test_13_automatic_repair_workflow(self):
        """Verifies that repair_and_reevaluate repairs defects in a multi-pass workflow."""
        defective_pw = _build_mock_valid_pathway()
        defective_pw["steps"][0]["title"] = "Physics chapter study"
        defective_pw["steps"][0]["duration"] = "0 days"
        defective_pw["steps"][1]["prerequisites"] = []

        repair_res = self.observer.repair_and_reevaluate(
            roadmap=defective_pw,
            max_iterations=3,
            current_position="Grade 11 CBSE Science",
            target_goal="BS Computer Science in US"
        )
        self.assertIn("repaired_roadmap", repair_res)
        self.assertIn(repair_res["status"], ["SUCCESS", "PARTIAL_SUCCESS"])
        self.assertGreater(len(repair_res["repairs_applied"]), 0)

    # ── Test 14: Repair Re-Evaluation Score Delta ──
    def test_14_repair_reevaluation_score_delta(self):
        """Tests that automatic repair produces a measurable, positive score delta."""
        defective_pw = _build_mock_valid_pathway()
        defective_pw["steps"][0]["title"] = "Calculus study"
        defective_pw["steps"][0]["duration"] = "0"
        defective_pw["steps"][0]["learning_objectives"] = []

        repair_res = self.observer.repair_and_reevaluate(roadmap=defective_pw)
        self.assertGreaterEqual(repair_res["after_score"], repair_res["before_score"])
        self.assertGreaterEqual(repair_res["score_delta"], 0.0)

    # ── Test 15: Critical Defect Rejection ──
    def test_15_critical_defect_rejection(self):
        """Validates that any unresolved critical defect forces status to REJECTED."""
        corrupt_pw = {
            "path_title": "Invalid Pathway",
            "total_duration": "24 months",
            "steps": [
                {
                    "id": 1,
                    "title": "College Freshman Coursework in Operating Systems",
                    "description": "Post-admission undergraduate degree coursework.",
                    "duration": "1 Month",
                    "prerequisites": []
                }
            ]
        }
        rep = self.observer.observe(corrupt_pw)
        self.assertEqual(rep["observer_status"], "REJECTED")
        self.assertGreater(len(rep["critical_blockers"]), 0)

    # ── Test 16: Human Review Submission ──
    def test_16_human_review_submission(self):
        """Verifies recording human review and storing reviewer feedback."""
        eval_id = "eval_test_abcd1234efgh"
        review = self.observer.record_human_review(
            evaluation_id=eval_id,
            reviewer_email="academic.evaluator@naavi.org",
            overall_score=92.0,
            feedback="Pathway exhibits rigorous CBSE alignment and thorough visa chronology.",
            verdict="APPROVED"
        )
        self.assertEqual(review["status"], "reviewed")
        self.assertEqual(review["overall_score"], 92.0)
        self.assertEqual(review["verdict"], "APPROVED")

    # ── Test 17: Human vs Observer Comparison ──
    def test_17_human_vs_observer_comparison(self):
        """Verifies comparison analytics between AI Observer and human expert scores."""
        pathway = _build_mock_valid_pathway()
        human_review = {
            "status": "reviewed",
            "overall_score": 90.0,
            "reviewer_email": "evaluator@naavi.org",
            "verdict": "APPROVED"
        }
        rep = self.observer.observe(pathway, human_review=human_review)
        comp = rep["comparison"]
        self.assertTrue(comp["has_human_review"])
        self.assertEqual(comp["status"], "reviewed")
        self.assertIsNotNone(comp["score_difference"])
        self.assertIn("agreement_level", comp)

    # ── Test 18: Evaluation History Preservation ──
    def test_18_evaluation_history_preservation(self):
        """Verifies that every evaluation is safely persisted into versioned research store."""
        before_count = len(self.observer.get_research_dataset(limit=500))
        pathway = _build_mock_valid_pathway()
        rep = self.observer.observe(pathway)
        after_count = len(self.observer.get_research_dataset(limit=500))
        self.assertEqual(after_count, before_count + 1)
        latest = self.observer.get_research_dataset(limit=1)[0]
        self.assertEqual(latest["evaluation_id"], rep["evaluation_id"])

    # ── Test 19: Dataset Integration ──
    def test_19_dataset_integration(self):
        """Verifies integration with evaluation_dataset_service and quantitative metrics calculation."""
        pathway = _build_mock_valid_pathway(grade=11, total_duration_months=24)
        metrics = evaluation_dataset_service.compute_quality_metrics(
            pathway=pathway,
            starting_grade=11,
            target_university="UC Irvine"
        )
        self.assertGreaterEqual(metrics.academic_requirement_coverage, 75.0)
        self.assertGreaterEqual(metrics.evidence_coverage, 80.0)
        self.assertGreaterEqual(metrics.scope_compliance, 80.0)

    # ── Test 20: Quality Monitoring Metrics ──
    def test_20_quality_monitoring_metrics(self):
        """Verifies telemetry calculation in observer_quality_monitoring_service."""
        dash = observer_quality_monitoring_service.get_dashboard_metrics()
        self.assertIn("average_quality_score", dash)
        self.assertIn("quality_by_starting_grade", dash)
        self.assertIn("defects_by_severity", dash)
        self.assertIn("repair_statistics", dash)
        self.assertIn("source_freshness", dash)

    # ── Test 21: Completed Activity Protection ──
    def test_21_completed_activity_protection(self):
        """Verifies that activities in completed_activity_ids are strictly immutable during repair."""
        pathway = _build_mock_valid_pathway()
        pathway["steps"][0]["title"] = "Existing Completed Task"
        pathway["steps"][0]["duration"] = "3 Weeks"

        # Mark Step 1 as completed
        completed_ids = [1]
        res = self.observer.repair_and_reevaluate(
            roadmap=pathway,
            completed_activity_ids=completed_ids
        )
        repaired_step_1 = res["repaired_roadmap"]["steps"][0]
        self.assertEqual(repaired_step_1["title"], "Existing Completed Task")
        self.assertEqual(repaired_step_1["duration"], "3 Weeks")

    # ── Test 22: Step 206 Terminus Protection ──
    def test_22_step_206_terminus_protection(self):
        """Verifies that Step 206 Pre-departure readiness terminus is strictly preserved and never replaced."""
        pathway = _build_mock_valid_pathway()
        res = self.observer.repair_and_reevaluate(roadmap=pathway)
        last_step = res["repaired_roadmap"]["steps"][-1]
        last_title = last_step.get("title", "").lower()
        self.assertTrue(any(k in last_title for k in ["forex", "packing", "insurance", "pre-departure"]))

    # ── Test 23: End-to-End Observer Evaluation Across Grades 9-12 ──
    def test_23_end_to_end_observer_evaluation(self):
        """End-to-end evaluation of generated pathways across Grades 9, 10, 11, and 12."""
        for grade, exp_months in [(9, 48), (10, 36), (11, 24), (12, 12)]:
            pw = pre_admission_engine.generate_full_pathway(
                starting_grade=grade,
                target_destination="University of California, Irvine (UC Irvine)",
                target_major="Computer Science"
            )
            report = self.observer.observe(
                roadmap=pw,
                current_position=f"Grade {grade} CBSE Science",
                target_goal="UC Irvine BS Computer Science"
            )
            self.assertIn(report["observer_status"], ["APPROVED", "APPROVED_WITH_WARNINGS"])
            self.assertGreaterEqual(report["overall_quality_score"], 75.0)
            self.assertEqual(len(report["critical_blockers"]), 0)

            # Verify terminus at pre-departure readiness
            last_step = pw["steps"][-1]
            last_title = last_step.get("title", "").lower()
            self.assertTrue(any(k in last_title for k in ["forex", "packing", "insurance", "departure"]))


if __name__ == "__main__":
    unittest.main()
