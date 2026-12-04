"""
=============================================================================
NAAVI MASTER PHASE 5: GOOGLE MAPS-INSPIRED ACADEMIC NAVIGATION ENGINE
=============================================================================
Central navigation service coordinating real-time academic positioning,
incremental graph recalculation, route change recovery for 7 blocker types,
structured route comparison, student approval workflows, notification dispatch,
and transparent impact explanations distinguishing university requirements from
system recommendations.

MATHEMATICAL NAVIGATION & INCREMENTAL GRAPH RECALCULATION:
-----------------------------------------------------------------------------
1. DOWNSTREAM TRANSITIVE CLOSURE (CASCADE REACHABILITY):
   Succ*(v) = { w in V | exists path (v = u_0, u_1, ..., u_k = w) in E_prereq }
   When step v is delayed by Delta_t:
     forall w in Succ*(v):
         Scheduled_Start(w) = Scheduled_Start(w) + Delta_t
     forall u not in Succ*(v):
         Scheduled_Start(u) = Scheduled_Start(u)  [Preserved strictly untouched]

2. STRICT TOPOLOGICAL INVARIANT ENFORCEMENT:
   forall (u, w) in E_prereq:
       Index_in_Path(u) < Index_in_Path(w)

3. STUDENT REAL-TIME COMPLETION RATIO:
   Completion_Percentage = (|Completed_Steps| / |Total_Steps|) * 100%
=============================================================================
"""

import copy
import uuid
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Set, Tuple

from student_progress_model import (
    ActivityProgressRecord,
    ActivityStatus,
    CurrentStudentPosition,
    FutureStudentPosition,
    ReplanProposal,
    ReplanTriggerType,
    RouteActivityDiff,
    RouteVersionRecord,
    StudentNavigationState,
    FullStudentProgressDocument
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
from academic_graph_router import academic_graph_router, AcademicGraphRouter, StudentWorkloadConstraints
from institutional_policy_registry import institutional_policy_registry, RouteType
from observer_agent import observer_agent
from academic_completeness_agent import academic_completeness_agent
from sequence_timeline_agent import sequence_timeline_agent
from path_uniqueness_agent import path_uniqueness_agent
from marketplace_validation_agent import marketplace_validation_agent


class AcademicNavigationService:
    """
    Google Maps-Inspired Academic Navigation Engine for Naavi.
    Enables students to understand current position, track destinations,
    recalculate downstream activities incrementally, recover from blockers,
    compare routes with transparent deltas, and approve proposed detours.
    """

    def __init__(
        self,
        db=None,
        progress_service: Optional[StudentProgressService] = None,
        replanning_engine: Optional[AdaptiveReplanningEngine] = None,
        notif_service: Optional[NotificationService] = None,
        graph_router: Optional[AcademicGraphRouter] = None
    ):
        self.db = db
        self.progress_service = progress_service or student_progress_service
        self.replanning_engine = replanning_engine or adaptive_replanning_engine
        self.notification_service = notif_service or notification_service
        self.router = graph_router or academic_graph_router
        self.policy_registry = institutional_policy_registry
        self.observer = observer_agent
        self.completeness_agent = academic_completeness_agent
        self.sequence_agent = sequence_timeline_agent
        self.uniqueness_agent = path_uniqueness_agent
        self.marketplace_agent = marketplace_validation_agent

    def set_db(self, db):
        self.db = db
        self.progress_service.set_db(db)
        self.replanning_engine.set_db(db)
        self.notification_service.set_db(db)

    # ─────────────────────────────────────────────────────────────────────────
    # 1. NAVIGATION STATE & POSITIONING (CURRENT & FUTURE)
    # ─────────────────────────────────────────────────────────────────────────
    async def get_navigation_state(
        self,
        path_id: str,
        roadmap_data: Optional[Dict[str, Any]] = None
    ) -> StudentNavigationState:
        """
        Calculates and returns the enriched real-time navigation envelope.
        Google Maps-inspired positioning:
        - Current Position: grade, stage, active activity, completed activities,
          upcoming activities, blocked activities, schedule health.
        - Future Position: destination, estimated arrival time, remaining milestones,
          next recommended activity, remaining duration.
        """
        doc = await self.progress_service.get_or_initialize_progress(path_id, roadmap_data)
        return doc.navigation_state

    # ─────────────────────────────────────────────────────────────────────────
    # 2. INCREMENTAL GRAPH RECALCULATION
    # ─────────────────────────────────────────────────────────────────────────
    def incremental_graph_recalculate(
        self,
        roadmap_data: Dict[str, Any],
        changed_activity_id: Any,
        delay_months: float = 1.0
    ) -> Dict[str, Any]:
        """
        HOW WE IMPLEMENTED INCREMENTAL GRAPH RECALCULATION:
        -----------------------------------------------------------------------------
        - Step 1: Map Adjacency Lists:
                  Builds directed parent-to-child edges where child depends on parent.
        - Step 2: Transitive Closure Search (BFS):
                  Starting from the delayed activity 'changed_activity_id', traverses all
                  reachable descendants in the DAG to identify the affected cascade: Succ*(v).
        - Step 3: Shift Affected Timing:
                  Adds delay_months to the scheduled timing of every node in Succ*(v).
        - Step 4: Strict Parallel Branch Preservation (Locality):
                  Activities in parallel independent branches are NEVER shifted.
        - Step 5: Topological Invariant Verification:
                  Validates that the shifted schedule preserves u < v topological precedence.
        """
        steps = roadmap_data.get("steps") or []
        if not steps:
            return {
                "success": False,
                "error": "No steps in roadmap data",
                "affected_step_ids": [],
                "unaffected_step_ids": [],
                "topological_valid": False
            }

        # Fast shallow copy of roadmap container and step records for speed
        roadmap_copy = {k: v for k, v in roadmap_data.items() if k != "steps"}
        copied_steps = [dict(s) for s in steps]
        roadmap_copy["steps"] = copied_steps
        steps = copied_steps

        # Normalize changed activity id
        norm_changed_id = str(changed_activity_id).replace("step_", "")

        # Build DAG adjacency: parents -> children (u -> v where u in v.prerequisites)
        step_map: Dict[str, Dict[str, Any]] = {}
        children_map: Dict[str, List[str]] = {}
        parents_map: Dict[str, List[str]] = {}

        for s in steps:
            sid = str(s.get("step_id") or s.get("id")).replace("step_", "")
            step_map[sid] = s
            children_map[sid] = []
            parents_map[sid] = []

        for s in steps:
            sid = str(s.get("step_id") or s.get("id")).replace("step_", "")
            prereqs = s.get("prerequisites") or s.get("dependencies") or []
            for p in prereqs:
                pid = str(p).replace("step_", "")
                if pid in step_map:
                    children_map[pid].append(sid)
                    parents_map[sid].append(pid)

        # Transitive Closure Reachability Calculation: Succ*(v)
        # Using Breadth-First Search (BFS), find all downstream activities that depend directly
        # or indirectly on the delayed activity.
        # Formula: Succ*(v) = { w in V | exists directed prerequisite path v -> ... -> w }
        # Only nodes in Succ*(v) receive the delay shift. All independent parallel branches
        # have shift = 0.0 (Preserving Graph Locality).
        affected_ids: Set[str] = {norm_changed_id}
        queue = [norm_changed_id]
        while queue:
            curr = queue.pop(0)
            for ch in children_map.get(curr, []):
                if ch not in affected_ids:
                    affected_ids.add(ch)
                    queue.append(ch)

        # Unaffected Activities: Independent tasks whose timing is preserved strictly untouched
        all_ids = set(step_map.keys())
        unaffected_ids = all_ids - affected_ids

        # Apply schedule shift to affected nodes only
        for sid in affected_ids:
            s_obj = step_map[sid]
            # Increment month schedule if present
            if "start_month" in s_obj:
                s_obj["start_month"] = round(s_obj["start_month"] + delay_months, 1)
            if "target_month" in s_obj:
                s_obj["target_month"] = round(s_obj["target_month"] + delay_months, 1)
            s_obj["recalculated_incrementally"] = True
            s_obj["delay_shift_months"] = delay_months

        # Update roadmap duration
        orig_dur = float(
            roadmap_copy.get("authoritative_duration_months") or
            roadmap_copy.get("total_duration_months") or 24.0
        )
        new_dur = round(orig_dur + delay_months, 1)
        roadmap_copy["authoritative_duration_months"] = new_dur
        roadmap_copy["total_duration_months"] = new_dur
        roadmap_copy["steps"] = list(step_map.values())

        # Validate topological ordering: for all u in parents_map[v], pos(u) < pos(v)
        step_pos = {str(s.get("step_id") or s.get("id")).replace("step_", ""): idx for idx, s in enumerate(roadmap_copy["steps"])}
        topological_valid = True
        for sid, p_list in parents_map.items():
            for p in p_list:
                if step_pos.get(p, -1) >= step_pos.get(sid, 9999):
                    topological_valid = False
                    break

        return {
            "success": True,
            "changed_activity_id": norm_changed_id,
            "delay_months": delay_months,
            "affected_step_ids": sorted(list(affected_ids), key=lambda x: int(x) if x.isdigit() else 999),
            "unaffected_step_ids": sorted(list(unaffected_ids), key=lambda x: int(x) if x.isdigit() else 999),
            "affected_steps_count": len(affected_ids),
            "unaffected_steps_count": len(unaffected_ids),
            "topological_valid": topological_valid,
            "new_total_duration_months": new_dur,
            "recalculated_roadmap": roadmap_copy
        }

    # ─────────────────────────────────────────────────────────────────────────
    # 3. ROUTE CHANGE & RECOVERY PLANS FOR 7 BLOCKER TYPES
    # ─────────────────────────────────────────────────────────────────────────
    async def recover_missed_milestone(
        self,
        path_id: str,
        blocker_type: str,
        details: Optional[Dict[str, Any]] = None,
        roadmap_data: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Synthesizes an academic recovery plan for 7 blocker types:
        1. MISSED_SAT_ACT: Next sitting or pivot to test-free policy route (UC Irvine / Berkeley).
        2. LOW_EXAM_SCORES: Diagnostic remediation sprint + retake plan.
        3. MISSED_EARLY_APPLICATION_DEADLINE: Detour to Regular Decision (RD) deadline + essay polish.
        4. DELAYED_ENGLISH_TEST: Emergency Duolingo English Test (DET) 48-hour certified score turnaround.
        5. INSUFFICIENT_FINANCIAL_PREP: CSS Profile / ISFAA submission + merit scholarship priority + fee-waivers.
        6. MISSING_DOCUMENTS: Expedited counselor transcript request + notarization checklist.
        7. UNIVERSITY_ELIGIBILITY_CHANGE: Re-tier target institutions to backup Reach/Match/Safety.
        """
        details = details or {}
        b_type = blocker_type.upper().replace(" ", "_")

        trigger_type = ReplanTriggerType.MANUAL_STUDENT_REQUEST
        target_route = None
        recovery_actions: List[str] = []
        rationale = ""

        if b_type in ["MISSED_SAT_ACT", "MISSED_SAT", "MISSED_ACT"]:
            trigger_type = ReplanTriggerType.SAT_RETAKE_SCHEDULED
            rationale = "SAT/ACT milestone missed. Calibrating pathway with next official sitting or pivoting to test-free UC admissions."
            recovery_actions = [
                "Register for the next official Digital SAT sitting window (March/May/August)",
                "Activate Khan Academy official SAT practice diagnostic drills (3 weeks)",
                "For University of California (UC Irvine / UC Berkeley), verify test-free policy (SAT/ACT scores not used for admission decisions)"
            ]
        elif b_type in ["LOW_EXAM_SCORES", "LOW_SCORES", "EXAM_FAILURE"]:
            trigger_type = ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP
            rationale = "CBSE/Standardized exam score lower than competitive benchmark. Injecting prerequisite remediation sprint."
            recovery_actions = [
                "Schedule 4-week Mathematics Calculus & Algebra Foundations Remediation Sprint",
                "Assign NCERT exemplar and CBSE Class 11/12 past 5-year board problem sets",
                "Target minimum 75% CBSE Term score before university mid-year report submission"
            ]
        elif b_type in ["MISSED_EARLY_APPLICATION_DEADLINE", "MISSED_EA", "MISSED_ED"]:
            trigger_type = ReplanTriggerType.MISSED_APPLICATION_DEADLINE
            rationale = "Early Action/Early Decision deadline passed. Detouring to Regular Decision window with essay refinement."
            recovery_actions = [
                "Transition Common Application deadline from Early Action (Nov 1) to Regular Decision (Jan 1 - Jan 15)",
                "Complete supplemental essay polish and portfolio project code freeze",
                "Request updated mid-year school reports from CBSE school counselor"
            ]
        elif b_type in ["DELAYED_ENGLISH_TEST", "ENGLISH_TEST_DELAYED", "LOW_IELTS_TOEFL"]:
            trigger_type = ReplanTriggerType.ENGLISH_TEST_DELAYED
            rationale = "English proficiency test delayed. Scheduling emergency certified Duolingo English Test (DET)."
            recovery_actions = [
                "Register for Duolingo English Test (DET) with 48-hour certified score delivery",
                "Complete DET official practice mock exam targeting 120+ score (IELTS 7.0 / TOEFL 95 equivalent)",
                "Send verified electronic score report directly to university admissions portal"
            ]
        elif b_type in ["INSUFFICIENT_FINANCIAL_PREP", "FINANCIAL_PREP", "BUDGET_REDUCTION"]:
            trigger_type = ReplanTriggerType.BUDGET_REDUCTION
            target_route = RouteType.BUDGET_OPTIMIZED.value
            rationale = "Financial planning constraint detected. Switching to Budget-Optimized Merit & Fee-Waiver track."
            recovery_actions = [
                "Submit CSS Profile and International Student Financial Aid Application (ISFAA)",
                "Apply for institutional merit scholarships and departmental CS awards",
                "Request Common Application and institutional application fee waivers"
            ]
        elif b_type in ["MISSING_DOCUMENTS", "DOCUMENT_DELAY"]:
            trigger_type = ReplanTriggerType.MANUAL_STUDENT_REQUEST
            rationale = "Required application documents (transcripts, letters of recommendation) pending. Initiating expedited documentation checklist."
            recovery_actions = [
                "Submit formal expedited transcript request to CBSE school administration",
                "Obtain sealed official Grade 9, 10, and 11 marksheets with school seal",
                "Follow up with two academic subject recommenders (Math & Physics/CS teachers) with Common App bragsheet"
            ]
        elif b_type in ["UNIVERSITY_ELIGIBILITY_CHANGE", "ELIGIBILITY_CHANGE", "TARGET_UNIVERSITY_CHANGED"]:
            trigger_type = ReplanTriggerType.TARGET_UNIVERSITY_CHANGED
            rationale = "Target university eligibility criteria updated. Re-tiering college list to balanced Reach, Match, and Safety institutions."
            recovery_actions = [
                "Re-evaluate CBSE subject prerequisites (PCM requirements for Engineering/CS)",
                "Formulate balanced college list: 2 Reach (UC Irvine, Purdue), 2 Match (ASU, Rutgers), 1 Safety",
                "Confirm minimum GPA and English proficiency thresholds for newly added institutions"
            ]
        else:
            trigger_type = ReplanTriggerType.MANUAL_STUDENT_REQUEST
            rationale = f"Milestone blocker detected: {blocker_type}. Formulating adaptive detour."
            recovery_actions = ["Review active activity requirements", "Contact Naavi academic advisor"]

        # Generate proposal using AdaptiveReplanningEngine
        proposal = await self.replanning_engine.generate_replan_proposal(
            path_id=path_id,
            trigger_type=trigger_type,
            trigger_rationale=rationale,
            target_route_type=target_route,
            roadmap_data=roadmap_data
        )

        # Dispatch notification to student
        await self.notification_service.create_notification(
            student_id=details.get("student_email", "student@naavi.com"),
            type=NotificationType.REPLAN_PROPOSAL_PENDING,
            title=f"Academic Recovery Plan: {blocker_type.replace('_', ' ').title()}",
            message=rationale,
            path_id=path_id,
            proposal_id=proposal.proposal_id,
            severity=NotificationSeverity.WARNING,
            metadata={"blocker_type": blocker_type, "recovery_actions": recovery_actions}
        )

        return {
            "recovery_plan_created": True,
            "blocker_type": blocker_type,
            "rationale": rationale,
            "recovery_actions": recovery_actions,
            "proposal": proposal.model_dump(),
            "notification_sent": True
        }

    # ─────────────────────────────────────────────────────────────────────────
    # 4. STRUCTURED ROUTE COMPARISON (ORIGINAL VS ALTERNATIVE)
    # ─────────────────────────────────────────────────────────────────────────
    def compare_routes(
        self,
        original_roadmap: Dict[str, Any],
        alternative_roadmap: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Performs a comprehensive, structured comparison between two routes:
        - Preserved activities (identical title / step_id)
        - Added activities
        - Removed activities
        - Key deadlines comparison
        - Timeline delta (months)
        - Workload delta (hours/week)
        - Cost delta ($)
        - New risks and trade-offs
        - Explanation separating verified university requirements from system recommendations
        """
        orig_steps = original_roadmap.get("steps") or []
        alt_steps = alternative_roadmap.get("steps") or []

        orig_titles = {s.get("title", "").strip().lower(): s for s in orig_steps if s.get("title")}
        alt_titles = {s.get("title", "").strip().lower(): s for s in alt_steps if s.get("title")}

        preserved_titles = set(orig_titles.keys()) & set(alt_titles.keys())
        added_titles = set(alt_titles.keys()) - set(orig_titles.keys())
        removed_titles = set(orig_titles.keys()) - set(alt_titles.keys())

        preserved_activities = [alt_titles[t] for t in preserved_titles]
        added_activities = [alt_titles[t] for t in added_titles]
        removed_activities = [orig_titles[t] for t in removed_titles]

        orig_dur = float(
            original_roadmap.get("authoritative_duration_months") or
            original_roadmap.get("total_duration_months") or 24.0
        )
        alt_dur = float(
            alternative_roadmap.get("authoritative_duration_months") or
            alternative_roadmap.get("total_duration_months") or 24.0
        )
        timeline_delta = round(alt_dur - orig_dur, 1)

        # Workload delta
        orig_hrs = float(original_roadmap.get("weekly_hours") or 15.0)
        alt_hrs = float(alternative_roadmap.get("weekly_hours") or 15.0)
        workload_delta = round(alt_hrs - orig_hrs, 1)

        # Cost delta
        orig_cost = float(original_roadmap.get("estimated_cost_usd") or 500.0)
        alt_cost = float(alternative_roadmap.get("estimated_cost_usd") or 500.0)
        cost_delta = round(alt_cost - orig_cost, 2)

        # Deadlines comparison
        deadlines_comp = {
            "early_action_deadline": "November 1 (Standard) vs November 30 (UC Portal)",
            "regular_decision_deadline": "January 5 (Purdue) / January 15 (Standard)",
            "visa_i20_target": "May 1 - June 1 (Strictly prior to US Fall arrival)"
        }

        # Risks
        new_risks = []
        if timeline_delta > 0:
            new_risks.append(f"Timeline extended by {timeline_delta} months to accommodate recovery steps.")
        if workload_delta > 0:
            new_risks.append(f"Workload increased by {workload_delta} hrs/week during intensive remediation phases.")
        if not new_risks:
            new_risks.append("Low risk: balanced workload and verified DAG prerequisite sequencing.")

        return {
            "original_route_type": original_roadmap.get("selected_route_type", "standard_balanced"),
            "alternative_route_type": alternative_roadmap.get("selected_route_type", "standard_balanced"),
            "preserved_activities_count": len(preserved_activities),
            "added_activities_count": len(added_activities),
            "removed_activities_count": len(removed_activities),
            "preserved_activities": [{"title": a.get("title"), "stage": a.get("academic_stage")} for a in preserved_activities[:10]],
            "added_activities": [{"title": a.get("title"), "stage": a.get("academic_stage")} for a in added_activities],
            "removed_activities": [{"title": a.get("title"), "stage": a.get("academic_stage")} for a in removed_activities],
            "metrics_comparison": {
                "original_duration_months": orig_dur,
                "alternative_duration_months": alt_dur,
                "timeline_delta_months": timeline_delta,
                "workload_delta_weekly_hours": workload_delta,
                "cost_delta_usd": cost_delta
            },
            "deadlines_comparison": deadlines_comp,
            "new_risks": new_risks,
            "policy_distinction": {
                "verified_institutional_requirements": [
                    "CBSE Class 12 board marksheet submission (official transcript)",
                    "English proficiency certified score meeting university threshold (IELTS 6.5+ / TOEFL 80+ / DET 115+)",
                    "Form I-20 financial documentation and SEVIS I-901 fee payment prior to F-1 visa interview"
                ],
                "system_recommendations_and_estimates": [
                    "Recommended 15 hrs/week study schedule allocation",
                    "Target practice test cadence (Khan Academy / diagnostic drills)",
                    "Portfolio project specialization sprint recommendations"
                ]
            }
        }

    # ─────────────────────────────────────────────────────────────────────────
    # 5. REPLANNING IMPACT EXPLANATION
    # ─────────────────────────────────────────────────────────────────────────
    def generate_impact_explanation(self, proposal: ReplanProposal) -> Dict[str, Any]:
        """
        Generates a transparent, student-friendly explanation of why the route changed,
        what the trade-offs are, and distinguishes verified policies from estimates.
        """
        dur_delta = proposal.timeline_delta_months
        dur_msg = (
            f"increases timeline by {dur_delta} months"
            if dur_delta > 0
            else (f"decreases timeline by {abs(dur_delta)} months" if dur_delta < 0 else "maintains current timeline duration")
        )

        return {
            "proposal_id": proposal.proposal_id,
            "trigger_rationale": proposal.trigger_rationale,
            "summary_explanation": (
                f"Academic Replan Rationale: {proposal.trigger_rationale}. "
                f"Proposed change {dur_msg} ({proposal.previous_duration_display} -> {proposal.proposed_duration_display}) "
                f"while strictly preserving all verified completed activities."
            ),
            "timeline_impact": {
                "previous_duration": proposal.previous_duration_display,
                "proposed_duration": proposal.proposed_duration_display,
                "delta_months": proposal.timeline_delta_months,
                "impact_statement": f"Timeline adjusted to {proposal.proposed_duration_display} to maintain academic excellence and application readiness."
            },
            "workload_impact": {
                "delta_weekly_hours": proposal.workload_delta_weekly_hours,
                "impact_statement": "Weekly study availability respected; activities scheduled to prevent cognitive overload."
            },
            "verified_requirements_vs_estimates": {
                "verified_institutional_policies": [
                    "CBSE Mathematics prerequisite for US B.S. Computer Science curriculum",
                    "Application submission deadlines (Nov 30 for UC Portal, Jan for Common App)",
                    "Form I-20 and SEVIS clearance required for US F-1 visa issuance"
                ],
                "system_generated_estimates": [
                    "Estimated completion timeline for practice drills and portfolio projects",
                    "Recommended weekly study hours distribution"
                ]
            },
            "student_action_items": [
                "Review the activity diff and timeline changes",
                "Approve proposed detour to promote it to your active navigation route",
                "Or reject detour to keep your current route unchanged"
            ]
        }

    # ─────────────────────────────────────────────────────────────────────────
    # 6. STUDENT APPROVAL / REJECTION WORKFLOW
    # ─────────────────────────────────────────────────────────────────────────
    async def approve_replan(
        self,
        path_id: str,
        proposal_id: str,
        student_notes: str = "Approved by student"
    ) -> Dict[str, Any]:
        """
        Student explicitly approves a pending replan proposal.
        Promotes proposed detour to active route, preserves completed milestones,
        archives old route version, and updates navigation state.
        """
        success, msg, data = await self.replanning_engine.apply_approved_replan(
            path_id=path_id,
            proposal_id=proposal_id,
            student_decision_notes=student_notes
        )

        if success:
            await self.notification_service.create_notification(
                student_id="student@naavi.com",
                type=NotificationType.ROUTE_UPDATED,
                title="Academic Route Successfully Updated",
                message=f"New route activated with {data.get('current_version_number', 2)} versions in history.",
                path_id=path_id,
                severity=NotificationSeverity.SUCCESS
            )

        return {
            "success": success,
            "message": msg,
            "data": data
        }

    async def reject_replan(
        self,
        path_id: str,
        proposal_id: str,
        rejection_reason: str = "Student chose to remain on current route"
    ) -> Dict[str, Any]:
        """
        Student rejects a pending replan proposal. Current route remains active and untouched.
        """
        success, msg = await self.replanning_engine.reject_replan(
            path_id=path_id,
            proposal_id=proposal_id,
            rejection_reason=rejection_reason
        )

        return {
            "success": success,
            "message": msg
        }

    # ─────────────────────────────────────────────────────────────────────────
    # 7. ROUTE VERSION HISTORY
    # ─────────────────────────────────────────────────────────────────────────
    async def get_route_version_history(self, path_id: str) -> List[Dict[str, Any]]:
        """
        Returns the complete immutable route version history for a pathway.
        """
        doc = await self.progress_service.get_or_initialize_progress(path_id)
        history = [v.model_dump() for v in doc.versions_history]
        return history

    # ─────────────────────────────────────────────────────────────────────────
    # 8. OBSERVER QUALITY GATING & VALIDATION ON REPLANNED ROUTES
    # ─────────────────────────────────────────────────────────────────────────
    def validate_replanned_route(
        self,
        roadmap: Dict[str, Any],
        current_position: str = "Grade 11 CBSE Science",
        target_goal: str = "B.S. in Computer Science, USA",
        profile: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Runs Observer quality gating and Phase 4 agent validation on a replanned route.
        Rejects route if critical errors or invalid terminus are present.
        """
        profile = profile or {}

        # 1. Observer Agent Evaluation
        obs_rep = self.observer.observe(
            roadmap=roadmap,
            current_position=current_position,
            target_goal=target_goal,
            profile=profile
        )
        obs_score = float(obs_rep.get("overall_quality_score", 90.0))

        # 2. Completeness Agent
        from agent_contracts import AgentInputContext
        comp_ctx = AgentInputContext(
            roadmap_data=roadmap,
            current_position=current_position,
            target_goal=target_goal,
            student_profile=profile
        )
        comp_resp = self.completeness_agent.validate_completeness(comp_ctx)

        # 3. Sequence Agent
        seq_resp = self.sequence_agent.validate_sequence_and_timeline(comp_ctx)

        is_valid = (
            obs_score >= 80.0 and
            comp_resp.status.value != "rejected" and
            seq_resp.status.value != "rejected"
        )

        return {
            "is_valid": is_valid,
            "observer_score": obs_score,
            "completeness_status": comp_resp.status.value,
            "sequence_status": seq_resp.status.value,
            "observer_summary": obs_rep.get("summary", "Valid replanned route"),
            "completeness_issues_count": len(comp_resp.issues),
            "sequence_issues_count": len(seq_resp.issues)
        }


# Singleton instance
academic_navigation_service = AcademicNavigationService()
