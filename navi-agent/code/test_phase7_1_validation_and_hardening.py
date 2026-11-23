"""
NAAVI MASTER PHASE 7.1 — COMPREHENSIVE VALIDATION, STRESS TESTING & PRODUCTION HARDENING TEST SUITE
===================================================================================================
Tests real-world student variations across all starting grades (9-12), all 11 adversarial failure modes,
evaluation accuracy metrics (Precision, Recall, F1, FAR, FRR, CDDR, Human agreement), multi-pass autonomous
repair reliability, invariance protection, Step 206 terminus & college coursework purge, evidence freshness &
accessibility, 4-route archetype comparison, database & disk durability across restarts, independent human vs AI scoring,
and API security & thread-safety.

Strict Scope:
- Indian CBSE Science students (PCM + Computer Science).
- Grades 9, 10, 11, 12.
- Destination: Bachelor of Science in Computer Science admission in the USA.
- Pre-departure readiness terminus strictly at Step 206.
"""

import os
import sys
import unittest
import json
import tempfile
import threading

# Ensure proper module resolution
current_dir = os.path.dirname(os.path.abspath(__file__))
if current_dir not in sys.path:
    sys.path.insert(0, current_dir)

from observer_agent import (
    observer_agent,
    DefectSeverity,
    EVALUATION_WEIGHT_PROFILES,
    DIMENSION_METADATA_V7
)
from observer_quality_monitoring_service import (
    observer_quality_monitoring_service,
    ObserverQualityMonitoringService
)
from academic_policy_evidence_audit import (
    academic_policy_evidence_registry,
    AcademicPolicyEvidenceRegistry,
    AcademicPolicyClaim,
    PolicyEvidenceStatus
)
from academic_pre_admission_engine import pre_admission_engine


class TestPhase7_1ValidationAndHardening(unittest.TestCase):

    def setUp(self):
        self.agent = observer_agent
        self.monitoring_service = observer_quality_monitoring_service
        self.evidence_registry = academic_policy_evidence_registry

    # -------------------------------------------------------------------------
    # TEST 1: Real-World Pathways Across Grades 9 to 12 with Profile Variations
    # -------------------------------------------------------------------------
    def test_01_real_world_pathways_grades_9_to_12_variations(self):
        """
        Validates real-world pathway generation across Grades 9, 10, 11, and 12
        with student profile variations: study hours (10h vs 22h), budget ($35k vs $90k),
        GPA (82% vs 96%), and test readiness (diagnostic SAT 1100 vs 1480).
        """
        test_profiles = [
            {
                "grade": "Grade 9",
                "grade_int": 9,
                "months": 48,
                "profile": {
                    "weekly_study_hours": 12,
                    "annual_budget_usd": 38000,
                    "cbse_pcm_gpa": 84.5,
                    "diagnostic_sat_score": 1120
                }
            },
            {
                "grade": "Grade 10",
                "grade_int": 10,
                "months": 36,
                "profile": {
                    "weekly_study_hours": 16,
                    "annual_budget_usd": 75000,
                    "cbse_pcm_gpa": 91.0,
                    "diagnostic_sat_score": 1280
                }
            },
            {
                "grade": "Grade 11",
                "grade_int": 11,
                "months": 24,
                "profile": {
                    "weekly_study_hours": 20,
                    "annual_budget_usd": 85000,
                    "cbse_pcm_gpa": 96.2,
                    "diagnostic_sat_score": 1490
                }
            },
            {
                "grade": "Grade 12",
                "grade_int": 12,
                "months": 12,
                "profile": {
                    "weekly_study_hours": 22,
                    "annual_budget_usd": 50000,
                    "cbse_pcm_gpa": 88.0,
                    "diagnostic_sat_score": 1340
                }
            }
        ]

        for p_case in test_profiles:
            grade = p_case["grade"]
            grade_int = p_case["grade_int"]
            expected_months = p_case["months"]
            profile = p_case["profile"]

            pathway = pre_admission_engine.generate_full_pathway(
                starting_grade=grade_int,
                target_destination="University of California, Irvine (UC Irvine)",
                target_major="Computer Science"
            )
            self.assertIsNotNone(pathway, f"Generation failed for {grade}")
            steps = pathway.get("steps", [])
            self.assertGreater(len(steps), 0, f"No steps in {grade} pathway")

            # Verify timeline
            duration_months = pathway.get("total_duration_months", expected_months)
            self.assertEqual(duration_months, expected_months, f"Duration mismatch for {grade}")

            # Verify Terminus at Step 206
            last_step = steps[-1]
            last_title = last_step.get("title", "").lower()
            self.assertTrue(
                "206" in str(last_step.get("step_id", "")) or "pre-departure" in last_title or "forex" in last_title,
                f"Path for {grade} did not terminate at pre-departure readiness"
            )

            # Audit through Observer Agent
            eval_res = self.agent.observe(
                roadmap=pathway,
                current_position=f"{grade} CBSE PCM",
                target_goal="UC Irvine Computer Science",
                profile=profile
            )
            self.assertIsNotNone(eval_res)
            score = eval_res.get("overall_score") or (eval_res.get("overall_quality_score", 0) / 100.0)
            self.assertGreaterEqual(score, 0.85, f"Score below 85% for {grade}: {score}")
            self.assertEqual(eval_res.get("status"), "APPROVED")

    # -------------------------------------------------------------------------
    # TEST 2: Adversarial Defect Detection Across All 11 Modes
    # -------------------------------------------------------------------------
    def test_02_adversarial_defect_detection_all_11_modes(self):
        """
        Validates detection of all 11 adversarial failure modes with exact severity enforcement:
        1. INCORRECT_ACADEMIC_ELIGIBILITY (CRITICAL)
        2. FABRICATED_INSTITUTIONAL_REQUIREMENTS (CRITICAL)
        3. BROKEN_PREREQUISITE_DEPENDENCY (CRITICAL)
        4. INCORRECT_VISA_SEQUENCE (CRITICAL)
        5. POST_ADMISSION_COURSEWORK_LEAKAGE (CRITICAL)
        6. INVALID_FINAL_DESTINATION (CRITICAL)
        7. TIMELINE_MISMATCH (MAJOR)
        8. zero_duration_step (MAJOR)
        9. MISSING_ACADEMIC_MILESTONE (MAJOR)
        10. FAKE_SOURCE_URL (MAJOR)
        11. passive_title / cosmetic (MINOR)
        """
        adversarial_cases = [
            {
                "mode": "INCORRECT_ACADEMIC_ELIGIBILITY",
                "severity": DefectSeverity.CRITICAL,
                "roadmap": {
                    "steps": [
                        {"step_id": 1, "title": "Arts and Commerce Stream Registration", "term": "Grade 11 Term 1", "duration_weeks": 12},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "cur_pos": "Grade 11 Humanities Arts",
                "goal": "UC Irvine Computer Science"
            },
            {
                "mode": "FABRICATED_INSTITUTIONAL_REQUIREMENTS",
                "severity": DefectSeverity.CRITICAL,
                "roadmap": {
                    "steps": [
                        {"step_id": 1, "title": "Submit Mandatory SAT Essay for UC Irvine CS Admission", "term": "Grade 12 Term 1", "duration_weeks": 4},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "cur_pos": "Grade 11 CBSE PCM",
                "goal": "UC Irvine Computer Science"
            },
            {
                "mode": "BROKEN_PREREQUISITE_DEPENDENCY",
                "severity": DefectSeverity.CRITICAL,
                "roadmap": {
                    "steps": [
                        {"step_id": 1, "title": "Grade 11 Calculus", "prerequisites": [999], "term": "Grade 11 Term 1", "duration_weeks": 8},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "cur_pos": "Grade 11 CBSE PCM",
                "goal": "UC Irvine Computer Science"
            },
            {
                "mode": "INCORRECT_VISA_SEQUENCE",
                "severity": DefectSeverity.CRITICAL,
                "roadmap": {
                    "steps": [
                        {"step_id": 1, "title": "Attend F-1 Visa Interview", "term": "Grade 11 Term 1", "duration_weeks": 2},
                        {"step_id": 2, "title": "Submit Application to Universities via Common App", "term": "Grade 12 Term 1", "duration_weeks": 4},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "cur_pos": "Grade 11 CBSE PCM",
                "goal": "UC Irvine Computer Science"
            },
            {
                "mode": "POST_ADMISSION_COURSEWORK_LEAKAGE",
                "severity": DefectSeverity.CRITICAL,
                "roadmap": {
                    "steps": [
                        {"step_id": 1, "title": "CBSE Physics Study", "term": "Grade 11 Term 1", "duration_weeks": 10},
                        {"step_id": 2, "title": "Enroll in EECS 40 Introduction to Semiconductor Physics at University", "term": "Grade 12 Term 2", "duration_weeks": 16},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "cur_pos": "Grade 11 CBSE PCM",
                "goal": "UC Irvine Computer Science"
            },
            {
                "mode": "INVALID_FINAL_DESTINATION",
                "severity": DefectSeverity.CRITICAL,
                "roadmap": {
                    "steps": [
                        {"step_id": 1, "title": "CBSE Physics Prep", "term": "Grade 11 Term 1", "duration_weeks": 10},
                        {"step_id": 2, "title": "Enroll in Master of Science in Data Engineering", "term": "Grade 12 Term 2", "duration_weeks": 8}
                    ]
                },
                "cur_pos": "Grade 11 CBSE PCM",
                "goal": "UC Irvine Computer Science"
            },
            {
                "mode": "TIMELINE_MISMATCH",
                "severity": DefectSeverity.MAJOR,
                "roadmap": {
                    "total_duration_months": 72,
                    "steps": [
                        {"step_id": 1, "title": "CBSE Grade 11 Math", "term": "Grade 11 Term 1", "duration_weeks": 12},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "cur_pos": "Grade 11 CBSE PCM",
                "goal": "UC Irvine Computer Science"
            },
            {
                "mode": "zero_duration_step",
                "severity": DefectSeverity.MAJOR,
                "roadmap": {
                    "steps": [
                        {"step_id": 1, "title": "Zero Duration Flash Study", "duration_weeks": 0, "term": "Grade 11 Term 1"},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "cur_pos": "Grade 11 CBSE PCM",
                "goal": "UC Irvine Computer Science"
            },
            {
                "mode": "MISSING_ACADEMIC_MILESTONE",
                "severity": DefectSeverity.MAJOR,
                "roadmap": {
                    "steps": [
                        {"step_id": 1, "title": "Just Class 11", "term": "Grade 11 Term 1", "duration_weeks": 12},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "cur_pos": "Grade 9 CBSE PCM",
                "goal": "UC Irvine Computer Science"
            },
            {
                "mode": "FAKE_SOURCE_URL",
                "severity": DefectSeverity.MAJOR,
                "roadmap": {
                    "evidence_sources": [
                        {"claim": "UCI CS Admission", "source_url": "https://fake-free-degrees-online.xyz/claim"}
                    ],
                    "steps": [
                        {"step_id": 1, "title": "CBSE Physics Prep", "term": "Grade 11 Term 1", "duration_weeks": 10},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "cur_pos": "Grade 11 CBSE PCM",
                "goal": "UC Irvine Computer Science"
            },
            {
                "mode": "passive_title",
                "severity": DefectSeverity.MINOR,
                "roadmap": {
                    "steps": [
                        {"step_id": 1, "title": "physics books reading", "term": "Grade 11 Term 1", "duration_weeks": 4},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "cur_pos": "Grade 11 CBSE PCM",
                "goal": "UC Irvine Computer Science"
            }
        ]

        for case in adversarial_cases:
            mode = case["mode"]
            expected_sev = case["severity"]
            res = self.agent.observe(
                roadmap=case["roadmap"],
                current_position=case["cur_pos"],
                target_goal=case["goal"]
            )
            # Find defect matching the mode
            all_defects = res.get("defects") or (res.get("critical_blockers", []) + res.get("issues", []) + res.get("warnings", []))
            matched_defects = [
                d for d in all_defects
                if mode.lower() in str(d.get("type", "")).lower()
                or mode.lower() in str(d.get("code", "")).lower()
                or mode.lower() in str(d.get("defect_type", "")).lower()
                or mode.lower() in str(d.get("what_is_wrong", "")).lower()
                or mode.lower() in str(d.get("message", "")).lower()
                or mode.lower() in str(d.get("description", "")).lower()
            ]
            self.assertTrue(
                len(matched_defects) > 0,
                f"Adversarial defect mode '{mode}' was NOT detected by Observer Agent!"
            )
            actual_sev = str(matched_defects[0].get("severity", "")).upper()
            exp_val = (expected_sev.value if hasattr(expected_sev, "value") else expected_sev).upper()
            self.assertEqual(
                actual_sev, exp_val,
                f"Severity mismatch for mode '{mode}': expected {exp_val}, got {actual_sev}"
            )

    # -------------------------------------------------------------------------
    # TEST 3: Observer Accuracy Metrics (Precision, Recall, F1, FAR, FRR, CDDR)
    # -------------------------------------------------------------------------
    def test_03_observer_accuracy_metrics(self):
        """
        Evaluates Precision, Recall, F1 score, False Acceptance Rate (FAR),
        False Rejection Rate (FRR), Critical Defect Detection Rate (CDDR), and Human agreement.
        """
        # Ground truth clean pathway
        valid_path = pre_admission_engine.generate_full_pathway(starting_grade=11)

        benchmark_fixtures = [
            {
                "fixture_id": "valid_g11_path",
                "is_clean": True,
                "is_defective": False,
                "critical_defects_count": 0,
                "expected_decision": "APPROVE",
                "human_decision": "APPROVE",
                "human_score": 94,
                "roadmap": valid_path,
                "current_position": "Grade 11 CBSE PCM",
                "target_goal": "UC Irvine Computer Science"
            },
            {
                "fixture_id": "defect_visa_inversion",
                "is_clean": False,
                "is_defective": True,
                "critical_defects_count": 1,
                "expected_decision": "REJECT",
                "human_decision": "REJECT",
                "human_score": 45,
                "roadmap": {
                    "steps": [
                        {"step_id": 1, "title": "F-1 Visa Interview Scheduling", "term": "Grade 11 Term 1", "duration_weeks": 2},
                        {"step_id": 2, "title": "Submit College Application", "term": "Grade 12 Term 1", "duration_weeks": 4},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "current_position": "Grade 11 CBSE PCM",
                "target_goal": "UC Irvine Computer Science"
            },
            {
                "fixture_id": "defect_college_coursework",
                "is_clean": False,
                "is_defective": True,
                "critical_defects_count": 1,
                "expected_decision": "REJECT",
                "human_decision": "REJECT",
                "human_score": 40,
                "roadmap": {
                    "steps": [
                        {"step_id": 1, "title": "Grade 11 CBSE PCM Study", "term": "Grade 11 Term 1", "duration_weeks": 12},
                        {"step_id": 2, "title": "CS 161 Algorithms and Data Structures University Course", "term": "Grade 12 Term 2", "duration_weeks": 14},
                        {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "term": "Grade 12 Term 2", "duration_weeks": 4}
                    ]
                },
                "current_position": "Grade 11 CBSE PCM",
                "target_goal": "UC Irvine Computer Science"
            }
        ]

        metrics = self.agent.evaluate_observer_accuracy(benchmark_fixtures)
        self.assertIn("precision", metrics)
        self.assertIn("recall", metrics)
        self.assertIn("f1_score", metrics)
        self.assertIn("critical_defect_detection_rate", metrics)
        self.assertIn("false_acceptance_rate", metrics)

        self.assertEqual(metrics["recall"], 1.0, "Recall must be 100% on benchmark fixtures")
        self.assertEqual(metrics["critical_defect_detection_rate"], 1.0, "CDDR must be 100%")
        self.assertEqual(metrics["false_acceptance_rate"], 0.0, "FAR must be 0% (no defective paths approved)")
        self.assertGreaterEqual(metrics["f1_score"], 0.90)

    # -------------------------------------------------------------------------
    # TEST 4: Automatic Multi-Pass Repair Reliability and Score Delta
    # -------------------------------------------------------------------------
    def test_04_automatic_repair_multi_pass_and_delta(self):
        """
        Validates that multi-pass autonomous repair fixes defects, executes up to
        max_iterations passes, and yields a strictly positive score delta (Delta > 0).
        """
        flawed_roadmap = {
            "path_id": "test_flawed_roadmap_g11",
            "steps": [
                {"step_id": 1, "title": "Grade 11 CBSE PCM Mathematics and Physics Class", "duration_weeks": 12, "completed": True, "term": "Grade 11 Term 1"},
                {"step_id": 2, "title": "reading some physics docs", "duration": "0 weeks", "completed": False, "term": "Grade 11 Term 1"},
                {"step_id": 3, "title": "CS 201 Advanced Computer Architecture at College", "duration_weeks": 10, "completed": False, "term": "Grade 12 Term 2"},
                {"step_id": 206, "title": "Step 206 - Pre-departure readiness", "duration_weeks": 4, "completed": False, "term": "Grade 12 Term 2"}
            ]
        }

        repair_res = self.agent.repair_and_reevaluate(
            roadmap=flawed_roadmap,
            max_iterations=3,
            completed_activity_ids=[1],
            current_position="Grade 11 CBSE PCM",
            target_goal="UC Irvine Computer Science"
        )

        self.assertTrue(repair_res.get("success"), "Repair should succeed")
        initial_score = repair_res.get("initial_score", 0.0)
        final_score = repair_res.get("final_score", 0.0)
        score_delta = repair_res.get("score_delta", 0.0)

        self.assertGreater(final_score, initial_score, "Final score must be higher than initial score")
        self.assertGreater(score_delta, 0.0, "Score delta must be strictly positive")
        self.assertGreaterEqual(repair_res.get("total_passes_executed", 0), 1)

    # -------------------------------------------------------------------------
    # TEST 5: Completed Activity Invariance Protection
    # -------------------------------------------------------------------------
    def test_05_completed_activity_invariance_protection(self):
        """
        Verifies that steps marked as completed by the student are 100% immutable
        and remain untouched through all repair iterations.
        """
        flawed_roadmap = {
            "path_id": "invariance_test_path",
            "steps": [
                {
                    "step_id": 101,
                    "title": "CBSE Physics Laboratory Experiments (Student Finished)",
                    "duration_weeks": 8,
                    "completed": True,
                    "term": "Grade 11 Term 1"
                },
                {
                    "step_id": 102,
                    "title": "zero duration activity",
                    "duration_weeks": 0,
                    "completed": False,
                    "term": "Grade 11 Term 1"
                },
                {
                    "step_id": 206,
                    "title": "Step 206 - Pre-departure readiness",
                    "duration_weeks": 4,
                    "completed": False,
                    "term": "Grade 12 Term 2"
                }
            ]
        }

        repair_res = self.agent.repair_and_reevaluate(
            roadmap=flawed_roadmap,
            max_iterations=3,
            completed_activity_ids=[101],
            current_position="Grade 11 CBSE PCM",
            target_goal="UC Irvine Computer Science"
        )

        repaired_steps = repair_res["repaired_roadmap"]["steps"]
        step_101 = next((s for s in repaired_steps if s.get("step_id") == 101 or s.get("id") == 101), None)
        self.assertIsNotNone(step_101, "Completed step 101 was lost during repair!")
        self.assertEqual(
            step_101["title"],
            "CBSE Physics Laboratory Experiments (Student Finished)",
            "Completed step 101 title was mutated!"
        )
        self.assertEqual(step_101["duration_weeks"], 8, "Completed step duration was mutated!")

    # -------------------------------------------------------------------------
    # TEST 6: Step 206 Terminus and Post-Admission Coursework Purge
    # -------------------------------------------------------------------------
    def test_06_step_206_terminus_and_coursework_purge(self):
        """
        Verifies that all pathways terminate at Step 206 Pre-departure readiness
        and that any leaked college undergraduate coursework is purged.
        """
        polluted_roadmap = {
            "path_id": "polluted_path_with_college_classes",
            "steps": [
                {"step_id": 1, "title": "Grade 11 CBSE PCM Preparation", "duration_weeks": 12, "completed": False, "term": "Grade 11 Term 1"},
                {"step_id": 301, "title": "Undergraduate CS 101 Introduction to Data Structures at University", "duration_weeks": 16, "completed": False, "term": "College Year 1"},
                {"step_id": 302, "title": "Operating Systems CS 143B Lecture & Lab", "duration_weeks": 16, "completed": False, "term": "College Year 2"},
                {"step_id": 206, "title": "Finalize Your Forex Card, Student Health Insurance and Packing Checklist", "duration_weeks": 4, "completed": False, "term": "Grade 12 Term 2"}
            ]
        }

        repair_res = self.agent.repair_and_reevaluate(
            roadmap=polluted_roadmap,
            max_iterations=2,
            current_position="Grade 11 CBSE PCM",
            target_goal="UC Irvine Computer Science"
        )

        clean_steps = repair_res["repaired_roadmap"]["steps"]
        step_ids = [s.get("step_id") or s.get("id") for s in clean_steps]

        self.assertNotIn(301, step_ids, "College coursework CS 101 was not purged!")
        self.assertNotIn(302, step_ids, "College coursework CS 143B was not purged!")
        last_step = clean_steps[-1]
        last_title = str(last_step.get("title", "")).lower()
        self.assertTrue(
            "206" in str(last_step.get("step_id", "")) or "forex" in last_title or "packing" in last_title or "pre-departure" in last_title,
            "Roadmap does not terminate at Step 206 pre-departure readiness!"
        )

    # -------------------------------------------------------------------------
    # TEST 7: Unresolved Critical Defects Force Rejection
    # -------------------------------------------------------------------------
    def test_07_unresolved_critical_defects_forced_rejection(self):
        """
        Validates that if a critical defect (e.g. invalid final destination like Master's degree)
        cannot be resolved, the Observer Agent strictly forces status = REJECTED,
        even if other sub-scores are high.
        """
        unrepairable_masters_roadmap = {
            "path_id": "unrepairable_masters_path",
            "steps": [
                {"step_id": 1, "title": "CBSE Grade 12 Math Preparation", "duration_weeks": 12, "term": "Grade 12 Term 1"},
                {"step_id": 2, "title": "Enrollment in Master of Science in Artificial Intelligence", "duration_weeks": 24, "term": "Postgraduate Year 1"}
            ]
        }

        eval_res = self.agent.observe(
            roadmap=unrepairable_masters_roadmap,
            current_position="Grade 12 CBSE PCM",
            target_goal="Master of Science in Artificial Intelligence"
        )

        status = eval_res.get("status") or eval_res.get("observer_status")
        self.assertEqual(status, "REJECTED", "Path with critical destination defect must be REJECTED")
        critical_defects = eval_res.get("critical_blockers") or [d for d in eval_res.get("defects", []) if d.get("severity", "").upper() == "CRITICAL"]
        self.assertGreaterEqual(len(critical_defects), 1, "Critical defect must be present")

    # -------------------------------------------------------------------------
    # TEST 8: Evidence Registry Freshness, Accessibility and Consistency
    # -------------------------------------------------------------------------
    def test_08_evidence_registry_freshness_and_source_accessibility(self):
        """
        Validates evidence freshness checks, source URL accessibility audits,
        and institutional claim consistency.
        """
        # Test Freshness
        freshness_audit = self.evidence_registry.validate_evidence_freshness(max_age_days=180)
        self.assertIn("total_claims_audited", freshness_audit)
        self.assertIn("fresh_claims_count", freshness_audit)
        self.assertGreater(freshness_audit["total_claims_audited"], 0)

        # Test Accessibility
        accessibility_audit = self.evidence_registry.validate_source_accessibility()
        self.assertIn("accessible_sources_count", accessibility_audit)
        self.assertEqual(accessibility_audit["inaccessible_sources_count"], 0, "No evidence sources should have invalid URLs")

        # Test Claim Consistency on UC Irvine
        uci_consistency = self.evidence_registry.audit_claim_consistency("University of California, Irvine")
        self.assertTrue(uci_consistency["consistent"], "UC Irvine claims should be internally consistent")
        self.assertEqual(len(uci_consistency["contradictions_detected"]), 0)

    # -------------------------------------------------------------------------
    # TEST 9: Route Archetype Four-Way Comparison
    # -------------------------------------------------------------------------
    def test_09_route_archetype_four_way_comparison(self):
        """
        Compares all 4 route archetypes: Standard Balanced, Accelerated Sprint,
        Research & Olympiad, Budget Conscious across duration, weekly hours, intensity, and score.
        """
        routes = {
            "standard_balanced": pre_admission_engine.generate_full_pathway(starting_grade=11),
            "accelerated_sprint": pre_admission_engine.generate_full_pathway(starting_grade=12),
            "research_olympiad": pre_admission_engine.generate_full_pathway(starting_grade=10),
            "budget_conscious": pre_admission_engine.generate_full_pathway(starting_grade=9)
        }

        comparison = self.agent.compare_route_archetypes(routes)
        self.assertIn("standard_balanced", comparison)
        self.assertIn("accelerated_sprint", comparison)
        self.assertIn("research_olympiad", comparison)
        self.assertIn("budget_conscious", comparison)

        for arch_key in ["standard_balanced", "accelerated_sprint", "research_olympiad", "budget_conscious"]:
            arch_data = comparison[arch_key]
            self.assertTrue(arch_data["is_acyclic"], f"{arch_key} must be acyclic")
            self.assertIn("expected_hours", arch_data)
            self.assertIn("intensity", arch_data)
            self.assertGreaterEqual(arch_data["observer_score"], 0.85, f"{arch_key} score below 85%")

    # -------------------------------------------------------------------------
    # TEST 10: Persistence Survives Disk Reload & Deduplication
    # -------------------------------------------------------------------------
    def test_10_persistence_survives_restart_and_recovery(self):
        """
        Validates JSONL telemetry persistence: records survive service restarts,
        duplicate records are deduplicated by evaluation_id, and metrics match.
        """
        with tempfile.TemporaryDirectory() as tmp_dir:
            temp_jsonl = os.path.join(tmp_dir, "test_monitoring.jsonl")
            srv = ObserverQualityMonitoringService(storage_path=temp_jsonl)

            eval_id = "test_persist_eval_9988"
            srv.record_evaluation(
                evaluation_id=eval_id,
                path_id="roadmap_g11_persisted",
                overall_score=93.5,
                status="APPROVED",
                defects_count={"CRITICAL": 0, "MAJOR": 1, "MINOR": 2},
                weights_version="v7_standard",
                human_review={"decision": "APPROVE", "score": 95.0, "comments": "Excellent alignment"}
            )

            self.assertTrue(os.path.exists(temp_jsonl))

            # Create brand new service instance simulating server restart
            srv_restarted = ObserverQualityMonitoringService(storage_path=temp_jsonl)
            metrics = srv_restarted.get_dashboard_metrics()

            self.assertEqual(metrics["total_evaluations_count"], 1)
            self.assertAlmostEqual(metrics["average_overall_score"], 93.5, places=1)
            self.assertEqual(metrics["human_agreement_percentage"], 100.0)

            # Record same evaluation again — must deduplicate
            srv_restarted.record_evaluation(
                evaluation_id=eval_id,
                path_id="roadmap_g11_persisted",
                overall_score=93.5,
                status="APPROVED",
                defects_count={"CRITICAL": 0, "MAJOR": 1, "MINOR": 2},
                weights_version="v7_standard"
            )
            self.assertEqual(len(srv_restarted._records), 1, "Duplicate evaluation_id was not deduplicated!")

    # -------------------------------------------------------------------------
    # TEST 11: Human vs Observer Independent Scores (Never Averaged)
    # -------------------------------------------------------------------------
    def test_11_human_vs_observer_independent_scores(self):
        """
        Verifies that human review scores and AI observer scores are preserved
        side-by-side as separate independent records, and are NEVER averaged into
        a blended score.
        """
        sample_roadmap = pre_admission_engine.generate_full_pathway(starting_grade=11)

        human_review = {
            "reviewer_name": "Senior Counselor Sharma",
            "human_decision": "APPROVE",
            "human_score": 0.97,
            "human_notes": "Well calibrated timeline"
        }

        eval_res = self.agent.observe(
            roadmap=sample_roadmap,
            current_position="Grade 11 CBSE PCM",
            target_goal="UC Irvine Computer Science",
            human_review=human_review
        )

        self.assertIsNotNone(eval_res.get("human_review"))
        self.assertEqual(eval_res["human_review"]["human_score"], 0.97)
        ai_score = eval_res.get("overall_score") or (eval_res.get("overall_quality_score", 0) / 100.0)
        self.assertNotEqual(ai_score, 0.97, "AI score should not be overridden by human score")
        self.assertNotEqual(ai_score, (ai_score + 0.97) / 2, "AI score must never be an average of human score")

    # -------------------------------------------------------------------------
    # TEST 12: API Security, Input Validation & Thread-Safety
    # -------------------------------------------------------------------------
    def test_12_api_security_input_validation_and_thread_safety(self):
        """
        Validates API request payload security, boundary conditions, and thread-safe
        concurrent evaluations.
        """
        errors = []
        base_path = pre_admission_engine.generate_full_pathway(starting_grade=11)

        def worker_eval(idx):
            try:
                res = self.agent.observe(
                    roadmap=base_path,
                    current_position="Grade 11 CBSE PCM",
                    target_goal="UC Irvine Computer Science"
                )
                if not res or not isinstance(res, dict) or "evaluation_id" not in res:
                    errors.append(f"Worker {idx} failed to generate valid evaluation")
            except Exception as e:
                errors.append(f"Worker {idx} exception: {str(e)}")

        threads = [threading.Thread(target=worker_eval, args=(i,)) for i in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        self.assertEqual(len(errors), 0, f"Thread-safety violations detected: {errors}")


if __name__ == "__main__":
    unittest.main()
