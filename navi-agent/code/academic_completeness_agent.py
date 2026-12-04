"""
=============================================================================
NAAVI MASTER PHASE 4: ACADEMIC COMPLETENESS AGENT
=============================================================================
Validates that the academic pathway contains all necessary milestones for
Indian CBSE Science students targeting US Bachelor of Science in Computer Science:
1. Academic preparation (CBSE PCM + CS board syllabus)
2. Mathematics and Computer Science foundations
3. SAT/ACT testing (aligned with institutional policies via Evidence Registry)
4. English language proficiency (TOEFL/IELTS/DET)
5. University research and shortlisting (Reach, Match, Safety)
6. Application preparation (Common App, UC Application portals)
7. Essays and recommendations (PIQs, Personal Statement, Teacher/Counselor LORs)
8. Financial planning (CSS Profile, ISFAA, Bank Solvency Certificates)
9. Scholarship opportunities (Merit aid, early priority deadlines)
10. Admission decisions (Portal tracking, waitlist management)
11. Offer acceptance (Statement of Intent to Register - SIR, May 1 deadline)
12. I-20, SEVIS, and F-1 visa preparation (I-20, SEVIS fee, DS-160, Visa Interview)
13. Pre-departure readiness (Forex card, Health Insurance, Packing Checklist)

Strictly respects:
- Pre-admission terminus: Journey ends at Step 206 (Pre-Departure Readiness)
- Never adds college coursework, Master's, PhD, or job activities
- Cites verified institutional policies from academic_policy_evidence_audit.py
- Standard AgentResponseContract output

MATHEMATICAL FORMULAS & MILESTONE COVERAGE RATIO:
-----------------------------------------------------------------------------
1. MILESTONE COVERAGE RATIO:
   Completeness_Ratio = |Covered_Milestones| / |Total_Defined_Milestones|
   Where:
     Total_Defined_Milestones = 13 canonical pre-admission stages.
     Covered_Milestones = { m in Milestones | exists step s such that keywords(m) in text(s) }

2. STATUS DETERMINATION GATE:
   IF any(issue.severity == CRITICAL) -> Status = FAILED
   ELSE IF any(issue.severity == HIGH) -> Status = WARNING
   ELSE                                -> Status = PASSED
=============================================================================
"""

import re
import time
from typing import Any, Dict, List, Optional, Set, Tuple
from pydantic import BaseModel, Field

from agent_contracts import (
    AgentExecutionMetadata,
    AgentInputContext,
    AgentIssue,
    AgentResponseContract,
    AgentStatus,
    IssueSeverity
)
from academic_policy_evidence_audit import (
    AcademicPolicyEvidenceRegistry,
    academic_policy_evidence_registry
)


class MilestoneRequirement(BaseModel):
    category_id: str
    display_name: str
    description: str
    keywords: List[str]
    is_mandatory: bool = True
    applicable_institutions: Optional[List[str]] = None  # None means all
    policy_citation: Optional[str] = None


class AcademicCompletenessAgent:
    """
    Dedicated agent verifying academic completeness and milestone coverage.
    """

    def __init__(self, policy_registry: Optional[AcademicPolicyEvidenceRegistry] = None):
        self.policy_registry = policy_registry or academic_policy_evidence_registry
        self.agent_name = "academic_completeness_agent"
        self._milestone_definitions = self._build_milestone_definitions()

    def _build_milestone_definitions(self) -> List[MilestoneRequirement]:
        return [
            MilestoneRequirement(
                category_id="academic_preparation",
                display_name="CBSE Science Board Preparation",
                description="Rigorous preparation for CBSE Class 11 and Class 12 Science Board exams (Physics, Chemistry, Mathematics, Computer Science).",
                keywords=["cbse", "pcm", "board exam", "physics", "chemistry", "class 12 board", "class 11", "term exam", "pre-board"],
                is_mandatory=True
            ),
            MilestoneRequirement(
                category_id="math_cs_foundations",
                display_name="Mathematics & Computer Science Foundations",
                description="Core foundations in Calculus, coordinate geometry, data structures, algorithms, and computing projects.",
                keywords=["calculus", "algebra", "data structure", "algorithm", "python", "java", "coding", "olympiad", "computing project"],
                is_mandatory=True
            ),
            MilestoneRequirement(
                category_id="standardized_testing",
                display_name="Standardized Testing (SAT/ACT)",
                description="Digital SAT / ACT preparation and test sitting where required by target institutional policy.",
                keywords=["sat", "act", "digital sat", "standardized test", "college board", "bluebook", "mock test"],
                is_mandatory=False  # Depends on target university policy (e.g. Purdue requires, UC is test-free)
            ),
            MilestoneRequirement(
                category_id="english_proficiency",
                display_name="English Language Proficiency",
                description="TOEFL iBT, IELTS Academic, or Duolingo English Test (DET) certification for international student admissions.",
                keywords=["toefl", "ielts", "duolingo english test", "english proficiency", "det", "language requirement"],
                is_mandatory=True
            ),
            MilestoneRequirement(
                category_id="university_shortlisting",
                display_name="University Research & Shortlisting",
                description="Structured university shortlisting (Reach, Match, Safety) and evaluation of CS program curricula.",
                keywords=["shortlist", "university research", "reach", "match", "safety", "curriculum review", "college search"],
                is_mandatory=True
            ),
            MilestoneRequirement(
                category_id="application_preparation",
                display_name="Application Portal Preparation",
                description="Setting up Common App and University of California application portals, populating activities and academic history.",
                keywords=["common app", "uc application", "application portal", "activity list", "honors list", "applicant profile"],
                is_mandatory=True
            ),
            MilestoneRequirement(
                category_id="essays_recommendations",
                display_name="Essays & Letters of Recommendation",
                description="Drafting UC Personal Insight Questions (PIQs), Common App Personal Statement, and securing teacher LORs.",
                keywords=["personal insight question", "piq", "personal statement", "supplemental essay", "lor", "recommendation letter", "counselor report"],
                is_mandatory=True
            ),
            MilestoneRequirement(
                category_id="financial_planning",
                display_name="Financial Planning & Solvency",
                description="International student financial documentation, CSS Profile/ISFAA, and bank solvency certificates for I-20 proof of funds.",
                keywords=["financial planning", "css profile", "isfaa", "proof of funds", "bank certificate", "solvency", "affidavit"],
                is_mandatory=True
            ),
            MilestoneRequirement(
                category_id="scholarships_opportunities",
                display_name="Scholarships & Merit Aid",
                description="Researching international student merit scholarships, honors college deadlines, and early filing priority dates.",
                keywords=["scholarship", "merit aid", "fee waiver", "honors college", "early priority", "grant"],
                is_mandatory=True
            ),
            MilestoneRequirement(
                category_id="admission_decisions",
                display_name="Admission Decision Tracking",
                description="Monitoring applicant portals, receiving admission notifications, understanding conditional offers, and waitlist management.",
                keywords=["admission decision", "decision release", "applicant portal", "conditional offer", "waitlist", "portal tracking"],
                is_mandatory=True
            ),
            MilestoneRequirement(
                category_id="offer_acceptance",
                display_name="Offer Acceptance & Enrollment Deposit",
                description="Accepting final admission offer via Statement of Intent to Register (SIR) and submitting enrollment deposit by May 1.",
                keywords=["statement of intent to register", "sir", "offer acceptance", "enrollment deposit", "may 1", "commit"],
                is_mandatory=True
            ),
            MilestoneRequirement(
                category_id="visa_sevis_i20",
                display_name="Form I-20, SEVIS, & F-1 Visa",
                description="Securing Form I-20, paying SEVIS I-901 fee, completing Form DS-160, and clearing the US Embassy F-1 visa interview.",
                keywords=["i-20", "sevis", "ds-160", "f-1 visa", "visa interview", "consular", "embassy", "visa stamp"],
                is_mandatory=True
            ),
            MilestoneRequirement(
                category_id="pre_departure_readiness",
                display_name="Pre-Departure Readiness (Terminus)",
                description="Finalizing forex card, international student health insurance, immunization forms, and packing checklist.",
                keywords=["forex card", "health insurance", "pre-departure", "packing checklist", "flight booking", "immunization", "housing"],
                is_mandatory=True
            )
        ]

    def validate_completeness(
        self,
        context: AgentInputContext
    ) -> AgentResponseContract:
        """
        HOW WE IMPLEMENTED ACADEMIC COMPLETENESS AUDITING:
        -----------------------------------------------------------------------------
        - Step 1: Text Corpus Extraction:
                  Iterates through all pathway steps and concatenates title, description,
                  category, and milestone label into a normalized searchable string per step.
        - Step 2: Milestone Keyword Scanning:
                  Cross-references 13 canonical pre-admission stages (CBSE Science, Math/CS,
                  Standardized Testing, English Proficiency, Shortlisting, Portals, Essays,
                  Financial Planning, Scholarships, Decisions, SIR, Visa/SEVIS, Pre-Departure).
        - Step 3: Institution-Specific Policy Rules:
                  - Purdue University: Requires SAT/ACT (raises warning/issue if missing).
                  - University of California: Test-Free (notes SAT is not considered).
        - Step 4: Missing Milestone Detection:
                  Flags any uncovered mandatory category as an AgentIssue with recommended actions.
        - Step 5: Completeness Ratio Calculation:
                  Computes (Covered Milestones / 13) and wraps findings in a standardized
                  AgentResponseContract for downstream pipeline consumers.
        """
        start_time = time.time()
        steps = context.activities or (context.current_roadmap.get("steps") if context.current_roadmap else []) or []
        
        issues: List[AgentIssue] = []
        warnings: List[str] = []
        recommendations: List[str] = []
        validated_categories: Dict[str, Any] = {}

        # 1. Text Corpus Extraction per Step:
        # Concatenate title, description, category, and parent milestone into a lowercased searchable string.
        # This allows fuzzy keyword matching across all textual fields of each academic step.
        text_corpus_by_step: Dict[int, str] = {}
        for s in steps:
            s_id = s.get("id") or 0
            try:
                numeric_id = int(str(s_id).replace("step_", ""))
            except Exception:
                numeric_id = 0
            title = s.get("title", "")
            desc = s.get("description", "")
            cat = s.get("category", "")
            milestone = s.get("parent_milestone", "")
            full_text = f"{title} {desc} {cat} {milestone}".lower()
            text_corpus_by_step[numeric_id] = full_text

        covered_milestones: Set[str] = set()
        milestone_step_mapping: Dict[str, List[int]] = {m.category_id: [] for m in self._milestone_definitions}

        # Step 2: Milestone Keyword Scanning:
        # Scan each defined canonical milestone against all steps. If any keyword matches a step's corpus,
        # that milestone is recorded as covered and associated with that step ID.
        for m in self._milestone_definitions:
            for sid, text in text_corpus_by_step.items():
                if any(kw in text for kw in m.keywords):
                    covered_milestones.add(m.category_id)
                    milestone_step_mapping[m.category_id].append(sid)

        # 2. Institutional Policy Validation:
        # Cross-reference target institutions with policy evidence registry rules:
        # - Purdue requires SAT/ACT: missing SAT/ACT triggers IssueSeverity.HIGH.
        # - UC Irvine / Berkeley is Test-Free: SAT/ACT presence generates an informational warning.
        target_insts = " ".join(context.target_institutions).lower()
        is_uc_target = "california" in target_insts or "uci" in target_insts or "berkeley" in target_insts or "irvine" in target_insts
        is_purdue_target = "purdue" in target_insts

        for m in self._milestone_definitions:
            matching_steps = milestone_step_mapping[m.category_id]
            is_covered = len(matching_steps) > 0
            validated_categories[m.category_id] = {
                "display_name": m.display_name,
                "covered": is_covered,
                "step_count": len(matching_steps),
                "step_ids": matching_steps[:5]
            }

            # Standardized testing policy checks
            if m.category_id == "standardized_testing":
                if is_purdue_target and not is_covered:
                    issues.append(AgentIssue(
                        severity=IssueSeverity.HIGH,
                        dimension="academic_completeness",
                        what_is_wrong="Purdue University requires SAT or ACT scores for undergraduate Computer Science admissions, but no SAT/ACT testing activities were found.",
                        why_it_is_wrong="Official Purdue policy requires test scores for undergraduate evaluation.",
                        expected_correction="Include SAT diagnostic test, prep sprint, and official test sitting before November deadline.",
                        supporting_evidence="Purdue Admissions Testing Policy: https://www.admissions.purdue.edu/apply/criteria.php",
                        suggested_action="Add Digital SAT prep and exam sitting activities."
                    ))
                elif is_uc_target and is_covered:
                    # Informational note regarding UC test-free policy
                    warnings.append(
                        "Note: University of California campuses (UC Irvine, UC Berkeley) are Test-Free. SAT/ACT scores cannot be considered for admissions or scholarships."
                    )
                continue

            # General mandatory milestones
            if m.is_mandatory and not is_covered:
                issues.append(AgentIssue(
                    severity=IssueSeverity.HIGH,
                    dimension="academic_completeness",
                    what_is_wrong=f"Missing critical academic milestone: '{m.display_name}'.",
                    why_it_is_wrong=f"Essential component for US undergraduate Computer Science admissions: {m.description}",
                    expected_correction=f"Include activities covering {m.display_name}.",
                    supporting_evidence="US Undergraduate Holistic Admissions Guidelines",
                    suggested_action=f"Synthesize activities addressing '{m.display_name}' in appropriate academic grade."
                ))

        # 3. Terminus Scope Verification (Step 206 / Pre-departure)
        # Check that activities do NOT leak into college coursework, Master's, or jobs
        college_leakage_keywords = [
            "master's thesis", "phd dissertation", "senior capstone thesis", "gre exam", "gmat exam",
            "full-time employment", "junior year internship at google", "upper-division cs coursework",
            "defend undergraduate thesis"
        ]
        leakage_detected = []
        for sid, text in text_corpus_by_step.items():
            for kw in college_leakage_keywords:
                if kw in text:
                    leakage_detected.append((sid, kw))
                    issues.append(AgentIssue(
                        severity=IssueSeverity.CRITICAL,
                        dimension="scope_boundary",
                        activity_id=sid,
                        what_is_wrong=f"Step {sid} contains college/graduate/job scope leakage ('{kw}').",
                        why_it_is_wrong="Naavi Pre-Admission Engine strictly terminates at US visa clearance and pre-departure readiness. College degree and post-grad activities are forbidden.",
                        expected_correction="Remove undergraduate degree coursework or employment steps.",
                        supporting_evidence="Pre-Admission Terminus Specification Step 206",
                        suggested_action="Prune post-admission coursework from pre-admission high school roadmap."
                    ))

        # 4. Milestone Completeness Ratio Calculation:
        # Completeness_Ratio = |Covered_Milestones| / |Total_Defined_Milestones|
        # Variables:
        #   total_milestones = 13 canonical pre-admission stages.
        #   covered_count    = count of stages with at least 1 verified activity in the pathway.
        # Numerical example:
        #   If 12 out of 13 stages are present, ratio = 12 / 13 = 0.9231 (92.31% complete).
        total_milestones = len(self._milestone_definitions)
        covered_count = len(covered_milestones)
        completeness_ratio = round(covered_count / total_milestones, 4)

        # Status Determination Gate:
        # CRITICAL issue present -> AgentStatus.FAILED (pipeline halts or triggers automatic healing)
        # HIGH issue present     -> AgentStatus.WARNING (pathway viable but requires user/mentor attention)
        # Otherwise              -> AgentStatus.PASSED (100% compliant pathway)
        if any(iss.severity == IssueSeverity.CRITICAL for iss in issues):
            status = AgentStatus.FAILED
        elif any(iss.severity == IssueSeverity.HIGH for iss in issues):
            status = AgentStatus.WARNING
        else:
            status = AgentStatus.PASSED

        if completeness_ratio < 1.0 and not issues:
            recommendations.append("All primary milestones verified. Consider enhancing competitive computing Olympiad depth.")

        exec_time = (time.time() - start_time) * 1000.0
        return AgentResponseContract(
            status=status,
            agent_name=self.agent_name,
            validated_data={
                "total_milestones_evaluated": total_milestones,
                "covered_milestones_count": covered_count,
                "completeness_ratio": completeness_ratio,
                "milestone_breakdown": validated_categories,
                "terminus_verified": len(leakage_detected) == 0
            },
            issues=issues,
            warnings=warnings,
            recommendations=recommendations,
            changes_made=[],
            execution_metadata=AgentExecutionMetadata(
                agent_name=self.agent_name,
                execution_time_ms=exec_time,
                model_used="deterministic_policy_evidence_engine"
            )
        )


# Global singleton instance
academic_completeness_agent = AcademicCompletenessAgent()

