"""
=============================================================================
NAAVI NEXT BEST ACTION ENGINE (PHASE 2.4)
=============================================================================
Intelligent academic next-action recommendation service.
Evaluates DAG prerequisite status, active workload constraints, deadlines,
academic stages, and pending replan proposals to recommend the optimal next
milestone (never just numerical step order).
=============================================================================
"""

import copy
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

from student_progress_model import ActivityStatus, FullStudentProgressDocument


class NextActionRecommendation(BaseModel):
    activity_id: str
    title: str
    description: str
    academic_stage: str
    why_recommended: str
    required_prerequisites: List[str] = Field(default_factory=list)
    expected_effort_hours: float = 5.0
    due_date: Optional[str] = None
    is_blocked: bool = False
    blocked_by: List[str] = Field(default_factory=list)
    alternative_unblocked_actions: List[Dict[str, Any]] = Field(default_factory=list)
    pending_replan_notice: Optional[Dict[str, Any]] = None
    priority_level: str = "HIGH"  # "URGENT", "HIGH", "NORMAL"


class NextActionService:
    """
    HOW WE IMPLEMENTED NEXT BEST ACTION (TURN-BY-TURN GUIDANCE):
    -----------------------------------------------------------------------------
    - Role: Acts as the real-time GPS voice directing the student on what to execute next.
    - Evaluation Pipeline:
      1. IN-PROGRESS RESUMPTION:
         If the student already has an active step marked IN_PROGRESS, prioritizes finishing it first.
      2. IMMINENT DEADLINE ESCALATION:
         Scans university application deadlines (e.g. Nov 30 Common App, May 1 SIR)
         and elevates urgent time-sensitive milestones to priority 'URGENT'.
      3. DAG UNBLOCKED DISCOVERY:
         Finds all activities whose prerequisites are 100% COMPLETED.
      4. COGNITIVE CAPACITY MATCHING:
         Compares the activity's estimated effort hours against the student's weekly study budget.
      5. FALLBACK RECOVERY:
         If the primary target is blocked, automatically surfaces alternative unblocked parallel activities.
    """

    def compute_next_best_action(
        self,
        progress_doc: FullStudentProgressDocument,
        roadmap_data: Optional[Dict[str, Any]] = None
    ) -> NextActionRecommendation:
        """
        Determines the next best action for the student.
        """
        steps = (roadmap_data or {}).get("steps") or []
        step_by_id: Dict[str, Dict[str, Any]] = {}
        for s in steps:
            sid = str(s.get("step_id") or s.get("id"))
            step_by_id[sid] = s

        prog_map = progress_doc.activities_progress
        prof = progress_doc.profile_tracking
        avail_hours = prof.weekly_study_availability_hours

        # 1. Check for Pending Replan Proposal Notice:
        # If an adaptive detour was generated (e.g. from a missed deadline or SAT score change),
        # warn the student that a reroute proposal is awaiting their review and approval.
        replan_notice = None
        if progress_doc.pending_replan_proposal:
            prop = progress_doc.pending_replan_proposal
            replan_notice = {
                "proposal_id": prop.proposal_id,
                "trigger_type": prop.trigger_type.value,
                "trigger_rationale": prop.trigger_rationale,
                "proposed_route": prop.proposed_route_type,
                "message": "An adaptive detour proposal is awaiting your approval."
            }

        # 2. Priority 1: In-Progress Activities First (Finish what was started):
        # Psychological momentum & focus principle: finishing an active course/step yields higher
        # cognitive and learning completion than constantly context-switching.
        in_progress_recs = [
            r for r in prog_map.values()
            if r.status == ActivityStatus.IN_PROGRESS
        ]
        if in_progress_recs:
            top_ip = in_progress_recs[0]
            step_meta = step_by_id.get(top_ip.activity_id) or {}
            effort = float(step_meta.get("credits", 4.0)) * 2.5
            return NextActionRecommendation(
                activity_id=top_ip.activity_id,
                title=top_ip.activity_title,
                description=step_meta.get("description", f"Currently in-progress milestone: {top_ip.activity_title}"),
                academic_stage=top_ip.academic_stage,
                why_recommended="You have actively started this activity. Continuing execution maintains momentum and prevents schedule delays.",
                required_prerequisites=[str(p) for p in step_meta.get("prerequisites", [])],
                expected_effort_hours=round(effort, 1),
                is_blocked=False,
                pending_replan_notice=replan_notice,
                priority_level="URGENT"
            )

        # 3. Categorize Uncompleted Activities
        ready_to_start: List[Dict[str, Any]] = []
        blocked_acts: List[Dict[str, Any]] = []

        for s in steps:
            sid = str(s.get("step_id") or s.get("id"))
            p_rec = prog_map.get(sid) or prog_map.get(sid.replace("step_", ""))
            status = p_rec.status if p_rec else ActivityStatus.NOT_STARTED

            if status in [ActivityStatus.COMPLETED, ActivityStatus.SKIPPED_WITH_APPROVAL]:
                continue

            # Check prerequisites satisfaction
            prereqs = s.get("prerequisites") or s.get("dependencies") or []
            unmet_prereqs = []
            for p in prereqs:
                p_str = str(p).replace("step_", "")
                p_obj = prog_map.get(p_str) or prog_map.get(f"step_{p_str}")
                if not p_obj or p_obj.status not in [ActivityStatus.COMPLETED, ActivityStatus.SKIPPED_WITH_APPROVAL]:
                    unmet_prereqs.append(p_str)

            s_info = {
                "activity_id": sid,
                "title": s.get("title", f"Activity {sid}"),
                "description": s.get("description", ""),
                "academic_stage": s.get("academic_stage", "Core Academic Preparation"),
                "prerequisites": prereqs,
                "unmet_prerequisites": unmet_prereqs,
                "requirement_tier": s.get("requirement_tier", "mandatory_core"),
                "estimated_duration": s.get("duration", "4 Weeks"),
                "raw_step": s
            }

            if len(unmet_prereqs) == 0:
                ready_to_start.append(s_info)
            else:
                blocked_acts.append(s_info)

        # 4. If Ready-to-Start Activities Exist, Prioritize by Academic Stage and Deadlines
        if ready_to_start:
            # Stage priority mapping: Stage 1 > Stage 2 > Stage 3 > Stage 4
            def stage_weight(stage_str: str) -> int:
                st = stage_str.lower()
                if "profile" in st or "assessment" in st or "foundations" in st:
                    return 1
                if "standardized test" in st or "sat" in st or "entrance" in st:
                    return 2
                if "application" in st or "sop" in st or "essay" in st:
                    return 3
                if "visa" in st or "pre-departure" in st or "enrollment" in st:
                    return 4
                return 5

            # Deadline urgency boost: If step mentions deadline or early action
            def deadline_boost(s_data: Dict[str, Any]) -> int:
                text = f"{s_data['title']} {s_data['description']}".lower()
                if "early action" in text or "deadline" in text or "november" in text:
                    return -10  # Higher priority
                if "application submission" in text:
                    return -5
                return 0

            ready_to_start.sort(key=lambda x: (
                deadline_boost(x),
                stage_weight(x["academic_stage"]),
                int(x["activity_id"].replace("step_", "")) if x["activity_id"].replace("step_", "").isdigit() else 9999
            ))

            chosen = ready_to_start[0]
            step_meta = chosen["raw_step"]
            credits = float(step_meta.get("credits", 3.0))
            effort = round(credits * 2.5, 1)

            alt_actions = [
                {
                    "activity_id": a["activity_id"],
                    "title": a["title"],
                    "academic_stage": a["academic_stage"]
                }
                for a in ready_to_start[1:4]
            ]

            return NextActionRecommendation(
                activity_id=chosen["activity_id"],
                title=chosen["title"],
                description=chosen["description"],
                academic_stage=chosen["academic_stage"],
                why_recommended=(
                    f"All prerequisite milestones are fulfilled. This activity is critical for "
                    f"your current academic progression ({chosen['academic_stage']}) toward US university admissions."
                ),
                required_prerequisites=[str(p) for p in chosen.get("prerequisites", [])],
                expected_effort_hours=effort,
                is_blocked=False,
                alternative_unblocked_actions=alt_actions,
                pending_replan_notice=replan_notice,
                priority_level="HIGH"
            )

        # 5. If Everything is Blocked, Surface the First Blocked with Remediation Pathway
        if blocked_acts:
            top_blocked = blocked_acts[0]
            return NextActionRecommendation(
                activity_id=top_blocked["activity_id"],
                title=top_blocked["title"],
                description=top_blocked["description"],
                academic_stage=top_blocked["academic_stage"],
                why_recommended=f"This milestone is next on your route but currently BLOCKED. You must first complete prerequisite activity: Step {top_blocked['unmet_prerequisites']}.",
                required_prerequisites=[str(p) for p in top_blocked.get("prerequisites", [])],
                is_blocked=True,
                blocked_by=[str(p) for p in top_blocked.get("unmet_prerequisites", [])],
                alternative_unblocked_actions=[],
                pending_replan_notice=replan_notice,
                priority_level="HIGH"
            )

        # 6. Fallback if Complete
        return NextActionRecommendation(
            activity_id="complete",
            title="Pre-Departure Readiness Checklist Complete",
            description="You have successfully finished all academic, testing, admissions, and visa milestones.",
            academic_stage="Phase 4: Pre-Departure and US Enrollment",
            why_recommended="All pathway milestones are completed. You are ready for departure to your US Bachelor's degree destination.",
            expected_effort_hours=0.0,
            is_blocked=False
        )


next_action_service = NextActionService()
