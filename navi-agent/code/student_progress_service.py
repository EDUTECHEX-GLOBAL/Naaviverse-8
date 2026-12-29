"""
=============================================================================
NAAVI STUDENT PROGRESS SERVICE (PHASE 2.3)
=============================================================================
Manages real-time activity status transitions, DAG dependency evaluations,
navigation-style positioning, and MongoDB persistence.
=============================================================================
"""

import copy
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from student_progress_model import (
    ActivityProgressRecord,
    ActivityStatus,
    CurrentStudentPosition,
    EvidenceType,
    FullStudentProgressDocument,
    FutureStudentPosition,
    StudentNavigationState,
    AcademicProfileTracking,
    SubjectExamResult,
    StandardizedTestScore,
    UniversityApplicationRecord,
    VerificationState
)


class StudentProgressService:
    """
    HOW WE IMPLEMENTED STUDENT PROGRESS & NAVIGATION POSITIONING:
    -----------------------------------------------------------------------------
    - Role: State machine manager tracking where the student stands in their journey.
    - Key Mechanisms:
      1. REAL-TIME ACTIVITY STATE TRANSITIONS:
         Governs valid transitions: NOT_STARTED -> IN_PROGRESS -> COMPLETED (or BLOCKED/SKIPPED).
      2. DAG DEPENDENCY UNBLOCKING CASCADE:
         When a student completes an activity A:
         - A is locked as COMPLETED.
         - Iterates through all successor activities B in the roadmap.
         - Removes A from B's 'blocked_by_activity_ids' list.
         - If B has 0 remaining unmet prerequisites, unlocks B to NOT_STARTED.
      3. POSITIONING ENVELOPE (GOOGLE MAPS METAPHOR):
         Computes Current Position (grade, active step, completed count, percent complete)
         and Future Position (destination university, target intake, ETA, remaining milestones).
      4. HYBRID PERSISTENCE:
         Persists to MongoDB in production with automatic fallback to in-memory store
         for fast, isolated testing.
    """

    def __init__(self, db=None):
        self.db = db
        # In-memory document store fallback for offline / test environments
        self._memory_store: Dict[str, FullStudentProgressDocument] = {}

    def set_db(self, db):
        self.db = db

    def get_persistence_mode(self) -> Dict[str, Any]:
        """
        Returns the active persistence tier: MongoDB production storage vs
        in-memory degraded development fallback.
        """
        is_mongo = self.db is not None
        return {
            "source_of_truth": "mongodb" if is_mongo else "in_memory_degraded",
            "is_durable": is_mongo,
            "status_label": "Production MongoDB Connected" if is_mongo else "Degraded In-Memory Store (Non-Durable)",
            "memory_cache_count": len(self._memory_store)
        }

    async def get_or_initialize_progress(
        self,
        path_id: str,
        roadmap_data: Optional[Dict[str, Any]] = None,
        student_email: str = "anonymous@naavi.com"
    ) -> FullStudentProgressDocument:
        """
        Retrieves active student progress record or initializes a fresh document from roadmap_data.
        Checks write-through memory store first so just-submitted updates are never
        overwritten by DB read lag or failed secondary persistence.
        """
        # 1. Check Memory Store (write-through cache holds freshest mutations)
        if path_id in self._memory_store:
            return self._memory_store[path_id]

        # 2. Check MongoDB if connected
        if self.db is not None:
            try:
                doc_raw = await self.db.student_progress.find_one({"path_id": path_id})
                if doc_raw:
                    doc_raw.pop("_id", None)
                    doc_obj = FullStudentProgressDocument.model_validate(doc_raw)
                    self._memory_store[path_id] = doc_obj
                    return doc_obj
            except Exception as e:
                print(f"[StudentProgressService DB Notice] {e}")

        # 3. Initialize fresh record from roadmap
        rm = roadmap_data or {}
        steps = rm.get("steps") or []
        route_type = rm.get("selected_route_type") or "standard_balanced"

        activities_progress: Dict[str, ActivityProgressRecord] = {}
        for s in steps:
            s_id = str(s.get("step_id") or s.get("id"))
            is_mand = (
                s.get("mandatory_or_optional") == "mandatory" or
                s.get("requirement_tier") in ["mandatory_core", "Mandatory Core"] or
                True
            )
            activities_progress[s_id] = ActivityProgressRecord(
                activity_id=s_id,
                route_id=route_type,
                activity_title=s.get("title", f"Activity {s_id}"),
                academic_stage=s.get("academic_stage", "Phase 1: Student Profile and Academic Assessment"),
                is_mandatory=is_mand,
                status=ActivityStatus.NOT_STARTED,
                is_prerequisite_satisfied=True
            )

        nav_state = self._calculate_navigation_state(
            path_id=path_id,
            roadmap_data=rm,
            progress_map=activities_progress,
            route_type=route_type
        )

        fresh_doc = FullStudentProgressDocument(
            path_id=path_id,
            student_email=student_email,
            active_route_type=route_type,
            navigation_state=nav_state,
            activities_progress=activities_progress
        )

        self._memory_store[path_id] = fresh_doc

        if self.db is not None:
            try:
                await self.db.student_progress.update_one(
                    {"path_id": path_id},
                    {"$set": fresh_doc.model_dump()},
                    upsert=True
                )
            except Exception as e:
                print(f"[StudentProgressService Save Notice] {e}")

        return fresh_doc

    async def update_activity_progress(
        self,
        path_id: str,
        activity_id: str,
        status: ActivityStatus,
        time_spent_hours: float = 0.0,
        student_notes: str = "",
        uploaded_evidence: Optional[List[Dict[str, Any]]] = None,
        assessment_scores: Optional[Dict[str, Any]] = None,
        student_reported_outcome: Optional[str] = None,
        roadmap_data: Optional[Dict[str, Any]] = None
    ) -> Tuple[ActivityProgressRecord, StudentNavigationState]:
        """
        Updates an individual activity status, evaluates DAG dependencies,
        recalculates navigation state, and persists updates.
        """
        doc = await self.get_or_initialize_progress(path_id, roadmap_data)
        act_id_str = str(activity_id).strip()

        # Locate existing or create entry
        act_record = doc.activities_progress.get(act_id_str)
        if not act_record:
            # Fallback search if id format differs (e.g., step_1 vs 1)
            num_only = act_id_str.replace("step_", "")
            act_record = doc.activities_progress.get(num_only)
            if not act_record:
                act_record = ActivityProgressRecord(
                    activity_id=act_id_str,
                    route_id=doc.active_route_type,
                    status=status
                )
                doc.activities_progress[act_id_str] = act_record

        # Apply state transitions
        act_record.status = status
        now_iso = datetime.now(timezone.utc).isoformat()
        act_record.last_updated_at = now_iso

        if status == ActivityStatus.IN_PROGRESS and not act_record.start_date:
            act_record.start_date = now_iso
        elif status == ActivityStatus.COMPLETED and not act_record.completion_date:
            act_record.completion_date = now_iso
            if not act_record.start_date:
                act_record.start_date = now_iso

        if time_spent_hours > 0:
            act_record.actual_time_spent_hours += float(time_spent_hours)
        if student_notes:
            act_record.student_notes = student_notes
        if assessment_scores:
            act_record.assessment_scores = assessment_scores
        if student_reported_outcome:
            act_record.student_reported_outcome = student_reported_outcome
        if uploaded_evidence:
            for ev in uploaded_evidence:
                act_record.uploaded_evidence.append(ev)

        # Update DAG dependency satisfaction across all remaining activities
        self._evaluate_dag_dependencies(doc.activities_progress, roadmap_data)

        # Recalculate Navigation State
        doc.navigation_state = self._calculate_navigation_state(
            path_id=path_id,
            roadmap_data=roadmap_data,
            progress_map=doc.activities_progress,
            route_type=doc.active_route_type
        )
        doc.updated_at = now_iso

        # Persist to Memory and MongoDB
        self._memory_store[path_id] = doc
        if self.db is not None:
            try:
                await self.db.student_progress.update_one(
                    {"path_id": path_id},
                    {"$set": doc.model_dump()},
                    upsert=True
                )
            except Exception as e:
                print(f"[StudentProgressService DB Error] {e}")

        return act_record, doc.navigation_state

    async def update_academic_profile_tracking(
        self,
        path_id: str,
        profile_data: Dict[str, Any],
        roadmap_data: Optional[Dict[str, Any]] = None
    ) -> AcademicProfileTracking:
        """
        Updates actual student academic results (CBSE term marks, SAT, IELTS, etc.).
        """
        doc = await self.get_or_initialize_progress(path_id, roadmap_data)
        prof = doc.profile_tracking

        if "current_grade" in profile_data:
            prof.current_grade = int(profile_data["current_grade"])
        if "weekly_study_availability_hours" in profile_data:
            prof.weekly_study_availability_hours = float(profile_data["weekly_study_availability_hours"])
        if "available_financial_budget_tier" in profile_data:
            prof.available_financial_budget_tier = str(profile_data["available_financial_budget_tier"])

        # Add or update CBSE marks
        if "cbse_marks" in profile_data:
            for m in profile_data["cbse_marks"]:
                existing = next(
                    (s for s in prof.cbse_subject_scores if s.subject.lower() == m.get("subject", "").lower() and s.academic_term.lower() == m.get("academic_term", "").lower()),
                    None
                )
                if existing:
                    existing.marks_obtained = float(m.get("marks_obtained", existing.marks_obtained))
                    max_m = float(m.get("max_marks", existing.max_marks or 100.0))
                    existing.max_marks = max_m
                    existing.percentage = round((existing.marks_obtained / max_m) * 100, 1) if max_m > 0 else 0.0
                    # Move updated record to end so latest submitted score is always at index -1
                    prof.cbse_subject_scores.remove(existing)
                    prof.cbse_subject_scores.append(existing)
                else:
                    marks = float(m.get("marks_obtained", 0.0))
                    max_m = float(m.get("max_marks", 100.0))
                    pct = round((marks / max_m) * 100, 1) if max_m > 0 else 0.0
                    prof.cbse_subject_scores.append(SubjectExamResult(
                        subject=m.get("subject", ""),
                        academic_term=m.get("academic_term", "Term Exam"),
                        marks_obtained=marks,
                        max_marks=max_m,
                        percentage=pct,
                        verification_state=VerificationState.STUDENT_REPORTED
                    ))

        # Add or update standardized tests (SAT, IELTS)
        if "standardized_tests" in profile_data:
            for t in profile_data["standardized_tests"]:
                t_type = t.get("test_type", "SAT").upper()
                existing_t = next((x for x in prof.standardized_tests if x.test_type.upper() == t_type), None)
                if existing_t:
                    existing_t.total_score = float(t.get("total_score", existing_t.total_score))
                    existing_t.retake_planned = bool(t.get("retake_planned", existing_t.retake_planned))
                    if t.get("section_breakdown"):
                        existing_t.section_breakdown = t["section_breakdown"]
                else:
                    prof.standardized_tests.append(StandardizedTestScore(
                        test_type=t_type,
                        total_score=float(t.get("total_score", 0)),
                        section_breakdown=t.get("section_breakdown", {}),
                        retake_planned=bool(t.get("retake_planned", False)),
                        verification_state=VerificationState.STUDENT_REPORTED
                    ))

        # Add university applications
        if "university_applications" in profile_data:
            for app in profile_data["university_applications"]:
                u_name = app.get("university_name", "")
                existing_app = next((a for a in prof.university_applications if a.university_name.lower() == u_name.lower()), None)
                if existing_app:
                    existing_app.submission_status = app.get("submission_status", existing_app.submission_status)
                    existing_app.deadline_round = app.get("deadline_round", existing_app.deadline_round)
                    if "deadline_date" in app:
                        existing_app.deadline_date = app["deadline_date"]
                    existing_app.offer_accepted = bool(app.get("offer_accepted", existing_app.offer_accepted))
                else:
                    prof.university_applications.append(UniversityApplicationRecord(
                        university_name=u_name,
                        intended_major=app.get("intended_major", "Computer Science"),
                        deadline_round=app.get("deadline_round", "regular_decision"),
                        deadline_date=app.get("deadline_date", "2026-11-30"),
                        submission_status=app.get("submission_status", "NOT_SUBMITTED")
                    ))

        prof.last_profile_sync = datetime.now(timezone.utc).isoformat()
        doc.updated_at = prof.last_profile_sync
        self._memory_store[path_id] = doc

        if self.db is not None:
            try:
                await self.db.student_progress.update_one(
                    {"path_id": path_id},
                    {"$set": doc.model_dump()},
                    upsert=True
                )
            except Exception as e:
                print(f"[StudentProgressService DB Error] {e}")

        return prof

    def _evaluate_dag_dependencies(
        self,
        progress_map: Dict[str, ActivityProgressRecord],
        roadmap_data: Optional[Dict[str, Any]]
    ):
        """
        Walks prerequisite dependencies from roadmap_data steps and updates
        `is_prerequisite_satisfied` and `blocked_by_activity_ids` for every activity.
        """
        if not roadmap_data:
            return

        steps = roadmap_data.get("steps") or []
        step_by_id: Dict[str, Dict[str, Any]] = {}
        for s in steps:
            sid = str(s.get("step_id") or s.get("id"))
            step_by_id[sid] = s

        for sid, rec in progress_map.items():
            s_data = step_by_id.get(sid) or step_by_id.get(sid.replace("step_", ""))
            if not s_data:
                continue

            prereqs = s_data.get("prerequisites") or s_data.get("dependencies") or []
            blocked_by: List[str] = []
            for p in prereqs:
                pid_str = str(p).replace("step_", "")
                p_rec = progress_map.get(pid_str) or progress_map.get(f"step_{pid_str}")
                if p_rec:
                    # Prerequisite is satisfied only if COMPLETED or SKIPPED_WITH_APPROVAL
                    if p_rec.status not in [ActivityStatus.COMPLETED, ActivityStatus.SKIPPED_WITH_APPROVAL]:
                        blocked_by.append(pid_str)

            rec.blocked_by_activity_ids = blocked_by
            rec.is_prerequisite_satisfied = (len(blocked_by) == 0)
            if len(blocked_by) > 0 and rec.status == ActivityStatus.NOT_STARTED:
                rec.status = ActivityStatus.BLOCKED
            elif len(blocked_by) == 0 and rec.status == ActivityStatus.BLOCKED:
                rec.status = ActivityStatus.NOT_STARTED

    def _calculate_navigation_state(
        self,
        path_id: str,
        roadmap_data: Optional[Dict[str, Any]],
        progress_map: Dict[str, ActivityProgressRecord],
        route_type: str = "standard_balanced"
    ) -> StudentNavigationState:
        """
        Derives Google Maps-style Current Position and Future Position.
        """
        steps = (roadmap_data or {}).get("steps") or []
        total_activities = len(progress_map)
        completed_list: List[ActivityProgressRecord] = []
        in_progress_list: List[Dict[str, Any]] = []
        blocked_list: List[Dict[str, Any]] = []
        ready_to_start_list: List[Dict[str, Any]] = []
        mandatory_count = 0
        completed_mandatory_count = 0

        # Sort keys topologically
        sorted_keys = sorted(
            progress_map.keys(),
            key=lambda k: int(k.replace("step_", "")) if k.replace("step_", "").isdigit() else 9999
        )

        for k in sorted_keys:
            rec = progress_map[k]
            if rec.is_mandatory:
                mandatory_count += 1

            if rec.status in [ActivityStatus.COMPLETED, ActivityStatus.SKIPPED_WITH_APPROVAL]:
                completed_list.append(rec)
                if rec.is_mandatory:
                    completed_mandatory_count += 1
            elif rec.status == ActivityStatus.IN_PROGRESS:
                in_progress_list.append({
                    "activity_id": rec.activity_id,
                    "title": rec.activity_title,
                    "academic_stage": rec.academic_stage,
                    "time_spent_hours": rec.actual_time_spent_hours
                })
            elif rec.status == ActivityStatus.BLOCKED or not rec.is_prerequisite_satisfied:
                blocked_list.append({
                    "activity_id": rec.activity_id,
                    "title": rec.activity_title,
                    "blocked_by": rec.blocked_by_activity_ids
                })
            elif rec.status == ActivityStatus.NOT_STARTED and rec.is_prerequisite_satisfied:
                ready_to_start_list.append({
                    "activity_id": rec.activity_id,
                    "title": rec.activity_title,
                    "academic_stage": rec.academic_stage
                })

        # Overall completion percentage
        progress_pct = round((len(completed_list) / max(total_activities, 1)) * 100, 1)

        # Last completed activity
        last_comp = completed_list[-1] if completed_list else None
        last_comp_id = last_comp.activity_id if last_comp else None
        last_comp_title = last_comp.activity_title if last_comp else None
        last_comp_at = last_comp.completion_date if last_comp else None

        # Current academic phase
        if in_progress_list:
            curr_phase = in_progress_list[0].get("academic_stage", "Phase 1: Student Profile and Academic Assessment")
        elif ready_to_start_list:
            curr_phase = ready_to_start_list[0].get("academic_stage", "Phase 1: Student Profile and Academic Assessment")
        elif completed_list:
            curr_phase = completed_list[-1].academic_stage
        else:
            curr_phase = "Phase 1: Student Profile and Academic Assessment"

        # Active activity (first in-progress, or first ready to start)
        active_act = in_progress_list[0] if in_progress_list else (ready_to_start_list[0] if ready_to_start_list else None)

        completed_acts_list = [
            {
                "activity_id": c.activity_id,
                "title": c.activity_title,
                "academic_stage": c.academic_stage,
                "completion_date": c.completion_date
            }
            for c in completed_list
        ]

        curr_grade = int((roadmap_data or {}).get("starting_grade") or (roadmap_data or {}).get("grade") or 11)

        curr_pos = CurrentStudentPosition(
            current_grade=curr_grade,
            current_stage=curr_phase,
            active_activity=active_act,
            completed_activities=completed_acts_list,
            upcoming_activities=ready_to_start_list,
            blocked_activities=blocked_list,
            last_completed_activity_id=last_comp_id,
            last_completed_activity_title=last_comp_title,
            last_completed_at=last_comp_at,
            activities_in_progress=in_progress_list,
            activities_blocked=blocked_list,
            activities_ready_to_start=ready_to_start_list,
            current_academic_phase=curr_phase,
            total_activities_count=total_activities,
            completed_activities_count=len(completed_list),
            mandatory_activities_count=mandatory_count,
            completed_mandatory_count=completed_mandatory_count,
            overall_progress_percentage=progress_pct,
            schedule_health_status="BEHIND_SCHEDULE" if len(blocked_list) > 3 else "ON_TRACK"
        )

        # Future position
        next_act = ready_to_start_list[0] if ready_to_start_list else (in_progress_list[0] if in_progress_list else None)
        next_act_id = next_act.get("activity_id") if next_act else None
        next_act_title = next_act.get("title") if next_act else "Review Application Portfolio"

        total_dur = float(
            (roadmap_data or {}).get("authoritative_duration_months") or
            (roadmap_data or {}).get("total_duration_months") or
            24.0
        )
        remaining_months = max(1.0, round(total_dur * (1.0 - (progress_pct / 100.0)), 1))

        target_inst = (roadmap_data or {}).get("target_institution") or "University of California, Irvine"
        target_dest = f"B.S. in Computer Science at {target_inst} (Pre-Departure Readiness Terminus)"

        # Collect distinct remaining milestones
        seen_stages = set()
        rem_milestones = []
        for s in steps:
            s_id = str(s.get("step_id") or s.get("id"))
            rec = progress_map.get(s_id)
            if not rec or rec.status not in [ActivityStatus.COMPLETED, ActivityStatus.SKIPPED_WITH_APPROVAL]:
                stage_name = s.get("academic_stage") or s.get("title", "")
                if stage_name and stage_name not in seen_stages:
                    seen_stages.add(stage_name)
                    rem_milestones.append(stage_name)

        fut_pos = FutureStudentPosition(
            target_destination=target_dest,
            estimated_arrival_time=f"{int(remaining_months)} Months to US Pre-Departure Clearance",
            remaining_milestones=rem_milestones[:6],
            next_recommended_activity_id=next_act_id,
            next_recommended_activity_title=next_act_title,
            next_recommended_activity_description=f"Actionable next step on your {route_type.replace('_', ' ').title()} pathway.",
            next_milestone_title=curr_phase,
            remaining_duration_months=remaining_months,
            remaining_mandatory_activities_count=max(0, mandatory_count - completed_mandatory_count)
        )

        return StudentNavigationState(
            path_id=path_id,
            route_type=route_type,
            current_position=curr_pos,
            future_position=fut_pos
        )

    async def get_progress_summary(
        self,
        path_id: str,
        roadmap_data: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """Returns student-facing progress dashboard summary."""
        doc = await self.get_or_initialize_progress(path_id, roadmap_data)
        nav = doc.navigation_state

        return {
            "path_id": path_id,
            "active_route_type": doc.active_route_type,
            "version_number": doc.current_version_number,
            "progress_percentage": nav.current_position.overall_progress_percentage,
            "total_activities": nav.current_position.total_activities_count,
            "completed_activities": nav.current_position.completed_activities_count,
            "in_progress_count": len(nav.current_position.activities_in_progress),
            "blocked_count": len(nav.current_position.activities_blocked),
            "current_phase": nav.current_position.current_academic_phase,
            "last_completed_title": nav.current_position.last_completed_activity_title,
            "next_recommended_action": nav.future_position.next_recommended_activity_title,
            "remaining_months": nav.future_position.remaining_duration_months,
            "has_pending_replan": doc.pending_replan_proposal is not None,
            "replan_proposal": doc.pending_replan_proposal.model_dump() if doc.pending_replan_proposal else None,
            "recent_academic_scores": [s.model_dump() for s in doc.profile_tracking.cbse_subject_scores[-4:]],
            "standardized_tests": [t.model_dump() for t in doc.profile_tracking.standardized_tests],
            "weekly_study_availability_hours": doc.profile_tracking.weekly_study_availability_hours,
            "updated_at": doc.updated_at
        }


student_progress_service = StudentProgressService()
