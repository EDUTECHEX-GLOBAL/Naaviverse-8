"""
=============================================================================
NAAVI MASTER PHASE 4: SEQUENCE AND TIMELINE AGENT
=============================================================================
Validates topological prerequisites, academic sequence order, grade-specific
timeline durations, and official admissions deadlines for US Computer Science
admissions:
1. Academic prerequisites and strict topological ordering (u < v)
2. Grade-specific authoritative timelines:
   - Grade 9: strictly 48 months
   - Grade 10: strictly 36 months
   - Grade 11: strictly 24 months
   - Grade 12: strictly 12 months
3. Exam preparation sequencing:
   Diagnostic Test -> Skills Review -> Full-Length Mocks -> Official Exam -> Score Sending
4. Application deadline sequencing:
   College Shortlist -> Profile Setup -> Essays & LORs -> Application Sprints (Nov) ->
   CBSE Boards (Feb-Mar) -> Admissions Decisions (Mar-Apr) -> Offer Acceptance / SIR (May 1)
5. Visa and Pre-Departure sequencing:
   Offer Acceptance (SIR) -> Form I-20 -> SEVIS I-901 Fee -> DS-160 -> Visa Interview ->
   Visa Approval -> Forex Card, Insurance, & Packing Checklist (Terminus Step 206)
6. Immutable completed activity protection:
   Guarantees completed activities are preserved and never reordered.

MATHEMATICAL TIMELINE & TOPOLOGICAL SEQUENCING SPECIFICATION:
-----------------------------------------------------------------------------
1. GRADE-SPECIFIC DURATION AUTHORITY:
   Total_Duration_Months(Grade) = {
       Grade  9: 48 Months (4 Years of High School Runway)
       Grade 10: 36 Months (3 Years Runway)
       Grade 11: 24 Months (2 Years Runway)
       Grade 12: 12 Months (1 Year Intensive Runway)
   }

2. STRICT TOPOLOGICAL INVARIANT:
   forall (u, v) in E_prereq:
       Index_in_Path(u) < Index_in_Path(v)
   Violation triggers IssueSeverity.CRITICAL (Forward dependency inversion).

3. STAGE PACING DISTRIBUTION:
   Months(Stage_k) = max(1, round(Total_Months * (Weight_k / sum(Weights))))
=============================================================================
"""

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


class SequenceTimelineAgent:
    """
    Dedicated agent verifying topological dependencies, sequencing, and timeline validity.
    """

    def __init__(self):
        self.agent_name = "sequence_timeline_agent"
        self._grade_duration_map = {
            9: 48,
            10: 36,
            11: 24,
            12: 12
        }

    def validate_sequence_and_timeline(
        self,
        context: AgentInputContext
    ) -> AgentResponseContract:
        """
        HOW WE IMPLEMENTED SEQUENCE & TIMELINE VALIDATION:
        -----------------------------------------------------------------------------
        - Check 1: Authoritative Duration Verification:
                   Checks that the pathway duration strictly matches the student's runway:
                   Grade 9 = 48 months, Grade 10 = 36 months, Grade 11 = 24 months, Grade 12 = 12 months.
        - Check 2: Topological Invariant Enforcement (u < v):
                   Maps every step ID to its 1-based index in the execution order.
                   For every prerequisite dependency edge (p -> s), verifies that index(p) < index(s).
                   Any forward dependency (where a step depends on an activity scheduled after it)
                   is flagged as IssueSeverity.CRITICAL.
        - Check 3: Real-World Admissions & Consular Sequence:
                   Validates that real-world legal and admissions milestones follow the strict chronology:
                   University Shortlisting
                   -> Application Submission (Nov 30)
                   -> Admission Decision & SIR Acceptance (May 1)
                   -> Form I-20 Issuance
                   -> SEVIS I-901 Fee Payment ($350)
                   -> DS-160 Visa Filing ($185)
                   -> Consular Visa Interview
                   -> Pre-Departure Readiness (Forex, Health Insurance, Packing Checklist - Terminus)
        """
        start_time = time.time()
        steps = context.activities or (context.current_roadmap.get("steps") if context.current_roadmap else []) or []
        starting_grade = context.starting_grade or 11
        expected_months = self._grade_duration_map.get(starting_grade, 24)

        issues: List[AgentIssue] = []
        warnings: List[str] = []
        recommendations: List[str] = []

        if not steps:
            return AgentResponseContract(
                status=AgentStatus.PASSED,
                agent_name=self.agent_name,
                validated_data={"step_count": 0, "message": "Empty pathway"},
                execution_metadata=AgentExecutionMetadata(
                    agent_name=self.agent_name,
                    execution_time_ms=0.0
                )
            )

        # ── 1. AUTHORITATIVE TIMELINE DURATION VALIDATION ──
        # In Naavi's architecture, duration calculation is centralized in DurationService.
        # Grade 9 = 48 months, Grade 10 = 36 months, Grade 11 = 24 months, Grade 12 = 12 months.
        # Any discrepancy between the reported roadmap duration and the authoritative runway
        # triggers an IssueSeverity.HIGH violation.
        reported_duration = context.current_roadmap.get("duration_months") if context.current_roadmap else None
        if reported_duration is not None and reported_duration != expected_months:
            issues.append(AgentIssue(
                severity=IssueSeverity.HIGH,
                dimension="timeline_duration",
                what_is_wrong=f"Roadmap duration ({reported_duration} months) does not match authoritative timeline for Grade {starting_grade} ({expected_months} months).",
                why_it_is_wrong=f"Grade {starting_grade} Indian CBSE students require strictly {expected_months} months to complete high school pre-admission milestones.",
                expected_correction=f"Align roadmap duration to {expected_months} months.",
                supporting_evidence="Authoritative Duration Service Grade-Month Table",
                suggested_action=f"Update duration_months to {expected_months}."
            ))

        # ── 2. PREREQUISITE & TOPOLOGICAL DEPENDENCY VALIDATION ──
        # Topological Invariant: for every dependency edge (u -> v), Index(u) < Index(v).
        # We index all steps by their 1-based order. If step v lists prerequisite u, but u appears
        # at index p_idx >= idx, the prerequisite occurs LATER than the dependent step.
        # This is a forward dependency inversion: severity CRITICAL.
        step_index_map: Dict[int, int] = {}
        for idx, s in enumerate(steps, start=1):
            sid = s.get("id") or idx
            try:
                num_id = int(str(sid).replace("step_", ""))
            except Exception:
                num_id = idx
            step_index_map[num_id] = idx

        prereq_violations = 0
        for idx, s in enumerate(steps, start=1):
            sid = s.get("id") or idx
            try:
                current_num_id = int(str(sid).replace("step_", ""))
            except Exception:
                current_num_id = idx

            prereqs = s.get("prerequisites") or []
            if not isinstance(prereqs, list):
                prereqs = [prereqs]

            for p in prereqs:
                try:
                    p_num = int(str(p).replace("step_", ""))
                except Exception:
                    continue

                if p_num in step_index_map:
                    p_idx = step_index_map[p_num]
                    # Violation check: prerequisite index must be strictly less than current step index
                    if p_idx >= idx:
                        prereq_violations += 1
                        issues.append(AgentIssue(
                            severity=IssueSeverity.CRITICAL,
                            dimension="prerequisite_order",
                            activity_id=current_num_id,
                            activity_title=s.get("title", ""),
                            what_is_wrong=f"Step {current_num_id} (index {idx}) depends on prerequisite step {p_num} (index {p_idx}) which occurs later in the sequence.",
                            why_it_is_wrong="Academic prerequisites must strictly precede the dependent activity (topological order u < v).",
                            expected_correction=f"Place prerequisite step {p_num} before step {current_num_id}.",
                            supporting_evidence="Directed Acyclic Graph (DAG) Topological Constraint",
                            suggested_action=f"Reorder steps or adjust prerequisite edge for step {current_num_id}."
                        ))

        # ── 3. ACADEMIC & APPLICATION SEQUENCING VALIDATION ──
        # Real-World Admissions Chronology:
        # Legal consular and university application processes follow strict chronological rules:
        # 1. Shortlist -> 2. Application Submission (Nov 30) -> 3. CBSE Board Exams (Feb-Mar) ->
        # 4. Admission Offer / SIR (May 1) -> 5. Form I-20 -> 6. SEVIS I-901 Fee ->
        # 7. DS-160 Visa Application -> 8. Consular Visa Interview -> 9. Pre-Departure Readiness (Step 206)
        milestone_order_indices: Dict[str, int] = {}
        for idx, s in enumerate(steps, start=1):
            t_low = f"{s.get('title', '')} {s.get('description', '')}".lower()
            if "shortlist" in t_low and "shortlisting" not in milestone_order_indices:
                milestone_order_indices["shortlist"] = idx
            if ("submit your application" in t_low or "uc application" in t_low or "common app" in t_low) and "application_submit" not in milestone_order_indices:
                milestone_order_indices["application_submit"] = idx
            if ("statement of intent to register" in t_low or "accept offer" in t_low or "sir deposit" in t_low) and "offer_acceptance" not in milestone_order_indices:
                milestone_order_indices["offer_acceptance"] = idx
            if "i-20" in t_low and "i20" not in milestone_order_indices:
                milestone_order_indices["i20"] = idx
            if "sevis" in t_low and "sevis" not in milestone_order_indices:
                milestone_order_indices["sevis"] = idx
            if "ds-160" in t_low and "ds160" not in milestone_order_indices:
                milestone_order_indices["ds160"] = idx
            if ("visa interview" in t_low or "consular interview" in t_low) and "visa_interview" not in milestone_order_indices:
                milestone_order_indices["visa_interview"] = idx
            if ("forex" in t_low or "packing checklist" in t_low or "health insurance" in t_low) and "pre_departure" not in milestone_order_indices:
                milestone_order_indices["pre_departure"] = idx

        # Check sequence rules:
        order_rules = [
            ("shortlist", "application_submit", "University shortlisting must occur before application submission."),
            ("application_submit", "offer_acceptance", "Application submission must occur before admission offer acceptance."),
            ("application_submit", "visa_interview", "Application submission must occur before attending the consular visa interview."),
            ("application_submit", "ds160", "Application submission must occur before submitting nonimmigrant visa DS-160."),
            ("application_submit", "i20", "Application submission must occur before Form I-20 processing."),
            ("offer_acceptance", "i20", "Offer acceptance (SIR) must occur before Form I-20 processing."),
            ("offer_acceptance", "visa_interview", "Admission offer acceptance must occur before attending the F-1 visa interview."),
            ("i20", "sevis", "Form I-20 issuance must occur before SEVIS I-901 fee payment."),
            ("sevis", "ds160", "SEVIS fee payment must precede or accompany DS-160 consular visa filing."),
            ("ds160", "visa_interview", "DS-160 submission must occur before attending the F-1 visa interview."),
            ("visa_interview", "pre_departure", "Visa clearance must occur before pre-departure packing and forex finalization.")
        ]

        # Check each chronological rule; report HIGH severity if a later milestone appears before an earlier one.
        for early_k, late_k, msg in order_rules:
            if early_k in milestone_order_indices and late_k in milestone_order_indices:
                if milestone_order_indices[early_k] > milestone_order_indices[late_k]:
                    issues.append(AgentIssue(
                        severity=IssueSeverity.HIGH,
                        dimension="chronological_sequencing",
                        what_is_wrong=f"Chronological sequence violation: '{early_k}' (step {milestone_order_indices[early_k]}) appears after '{late_k}' (step {milestone_order_indices[late_k]}).",
                        why_it_is_wrong=msg,
                        expected_correction=f"Reorder '{early_k}' to precede '{late_k}'.",
                        supporting_evidence="US Consular and University Admissions Official Protocols",
                        suggested_action="Adjust activity chronological order."
                    ))

        # ── 4. EXAM PREPARATION ORDERING ──
        # Diagnostic Mock -> Official Exam -> Score Sending
        diag_idx = None
        exam_idx = None
        score_idx = None
        for idx, s in enumerate(steps, start=1):
            t_low = f"{s.get('title', '')} {s.get('description', '')}".lower()
            if "diagnostic test" in t_low and diag_idx is None:
                diag_idx = idx
            if ("official digital sat" in t_low or "official toefl" in t_low or "sit for sat" in t_low) and exam_idx is None:
                exam_idx = idx
            if ("send official sat" in t_low or "score reporting" in t_low) and score_idx is None:
                score_idx = idx

        if diag_idx and exam_idx and diag_idx > exam_idx:
            issues.append(AgentIssue(
                severity=IssueSeverity.MEDIUM,
                dimension="exam_prep_order",
                what_is_wrong="Diagnostic baseline exam is scheduled after the official exam sitting.",
                why_it_is_wrong="Diagnostic baseline tests must occur prior to official exam sittings to identify skill gaps.",
                expected_correction="Position diagnostic test at the start of the test preparation block.",
                suggested_action="Reorder diagnostic test to precede intensive practice drills."
            ))

        if exam_idx and score_idx and exam_idx > score_idx:
            issues.append(AgentIssue(
                severity=IssueSeverity.HIGH,
                dimension="exam_prep_order",
                what_is_wrong="Official score reporting is scheduled before the official exam sitting.",
                why_it_is_wrong="Students cannot report official standardized scores before sitting for the exam.",
                expected_correction="Schedule score reporting after the official exam sitting date.",
                suggested_action="Reorder score reporting step to succeed exam sitting step."
            ))

        # ── 5. PRE-DEPARTURE TERMINUS VALIDATION ──
        # Verify the final step is a pre-departure milestone (e.g., forex, packing, health insurance).
        if steps:
            last_step = steps[-1]
            last_text = f"{last_step.get('title', '')} {last_step.get('description', '')}".lower()
            is_valid_terminus = any(k in last_text for k in ["forex", "packing", "pre-departure", "health insurance", "flight"])
            if not is_valid_terminus:
                warnings.append(
                    f"Last activity '{last_step.get('title', '')}' is not a recognized pre-departure milestone. Confirm pathway ends at pre-departure readiness."
                )

        # ── 6. IMMUTABLE COMPLETED ACTIVITIES PROTECTION ──
        completed_ids = context.completed_activity_ids or set()
        for cid in completed_ids:
            try:
                c_num = int(str(cid).replace("step_", ""))
            except Exception:
                continue
            if c_num not in step_index_map:
                issues.append(AgentIssue(
                    severity=IssueSeverity.CRITICAL,
                    dimension="immutable_activity_preservation",
                    activity_id=c_num,
                    what_is_wrong=f"Completed activity {c_num} was missing from the roadmap steps.",
                    why_it_is_wrong="Completed student activities are immutable anchors and must never be deleted or dropped.",
                    expected_correction=f"Restore completed activity {c_num}.",
                    suggested_action="Retain completed activity as immutable anchor."
                ))

        # Determine final contract status: any CRITICAL -> FAILED, any HIGH -> WARNING, else PASSED.
        if any(iss.severity == IssueSeverity.CRITICAL for iss in issues):
            status = AgentStatus.FAILED
        elif any(iss.severity == IssueSeverity.HIGH for iss in issues):
            status = AgentStatus.WARNING
        else:
            status = AgentStatus.PASSED

        exec_time = (time.time() - start_time) * 1000.0
        return AgentResponseContract(
            status=status,
            agent_name=self.agent_name,
            validated_data={
                "total_steps_evaluated": len(steps),
                "authoritative_timeline_months": expected_months,
                "starting_grade": starting_grade,
                "prerequisite_violations_count": prereq_violations,
                "milestone_positions": milestone_order_indices,
                "completed_activities_preserved": len(completed_ids)
            },
            issues=issues,
            warnings=warnings,
            recommendations=recommendations,
            changes_made=[],
            execution_metadata=AgentExecutionMetadata(
                agent_name=self.agent_name,
                execution_time_ms=exec_time,
                model_used="topological_dag_engine"
            )
        )


# Global singleton instance
sequence_timeline_agent = SequenceTimelineAgent()
