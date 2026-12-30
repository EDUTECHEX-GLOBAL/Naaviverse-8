"""
=============================================================================
NAAVI STUDENT PROGRESS SERVICE (PHASE 2.3)
=============================================================================
Manages real-time activity status transitions, DAG dependency evaluations,
navigation-style positioning, and MongoDB persistence.
=============================================================================
"""

import copy
import hashlib
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from student_progress_model import (
    ActivityEvidenceReference,
    ActivityProgressRecord,
    ActivityStatus,
    CurrentStudentPosition,
    EvidenceType,
    FullStudentProgressDocument,
    FutureStudentPosition,
    JourneyEventRecord,
    RouteVersionRecord,
    StudentNavigationState,
    StudentPathAssignmentRecord,
    AcademicProfileTracking,
    SubjectExamResult,
    StandardizedTestScore,
    UniversityApplicationRecord,
    VerificationState
)


def _compute_step_weight(step: Dict[str, Any]) -> Tuple[float, str]:
    """
    Computes step weight using explicit policy:
    2. duration_months > 0 -> max(1.0, duration_months * 10.0) (duration_derived)
    3. fallback -> 1.0 (immediate_milestone_min)
    """
    effort = step.get("student_effort_hours") or step.get("effort_hours") or step.get("estimated_hours") or 0
    try:
        effort_f = float(effort)
    except (TypeError, ValueError):
        effort_f = 0.0
    if effort_f > 0:
        return round(effort_f, 2), "effort_hours"

    dur = step.get("duration_months") or 0
    try:
        dur_f = float(dur)
    except (TypeError, ValueError):
        dur_f = 0.0
    if dur_f > 0:
        return max(1.0, round(dur_f * 10.0, 2)), "duration_derived"

    return 1.0, "immediate_milestone_min"


def _is_effectively_completed(rec: ActivityProgressRecord) -> bool:
    """
    Only COMPLETED or explicitly waiver-approved SKIPPED_WITH_APPROVAL count as completed.
    Unapproved skips are excluded.
    """
    if rec.status == ActivityStatus.COMPLETED:
        return True
    if rec.status == ActivityStatus.SKIPPED_WITH_APPROVAL and getattr(rec, "waiver_approved", False):
        return True
    return False


# Normalize step titles by stripping punctuation and lowercasing for secondary fuzzy matching.
def _normalize_title(title: str) -> str:
    return re.sub(r"[^a-z0-9\s]", "", (title or "").strip().lower())


# Generate a deterministic SHA-256 event ID so duplicate retries with the same idempotency_key are ignored.
def _compute_event_id(path_id: str, activity_id: Optional[str], event_type: str, idempotency_key: str) -> str:
    raw = f"{path_id}|{activity_id or ''}|{event_type}|{idempotency_key}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


=======
    """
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
        self._memory_events: Dict[str, List[JourneyEventRecord]] = {}
        self._memory_assignments: Dict[str, List[StudentPathAssignmentRecord]] = {}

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
        """
        # 1. Check MongoDB if connected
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

        # 2. Check Memory Store
        if path_id in self._memory_store:
            return self._memory_store[path_id]

        # 3. Initialize fresh record from roadmap
        rm = roadmap_data or {}
        steps = rm.get("steps") or []
        route_type = rm.get("selected_route_type") or "standard_balanced"
        activities_progress: Dict[str, ActivityProgressRecord] = {}
        for s in steps:
            s_id = str(s.get("step_id") or s.get("id"))
            is_mand = (
                True
            )
<<<<<<< HEAD
            step_weight, weight_source = _compute_step_weight(s)
=======
            activities_progress[s_id] = ActivityProgressRecord(
                activity_title=s.get("title", f"Activity {s_id}"),
                academic_stage=s.get("academic_stage", "Phase 1: Student Profile and Academic Assessment"),
                is_mandatory=is_mand,
                status=ActivityStatus.NOT_STARTED,
<<<<<<< HEAD
                is_prerequisite_satisfied=True,
                canonical_step_id=s.get("canonical_step_id") or f"step_{s_id}",
                step_weight=step_weight,
                weight_source=weight_source,
            )

        self._evaluate_dag_dependencies(activities_progress, rm)
=======
                is_prerequisite_satisfied=True
            )

>>>>>>> origin/feature/chatbots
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

<<<<<<< HEAD
    async def record_journey_event(
        self,
        path_id: str,
        student_email: str,
        activity_id: Optional[str],
        event_type: str,
        idempotency_key: str,
        payload: Optional[Dict[str, Any]] = None,
        applied_to_progress: bool = False,
        path_version: int = 1,
        previous_status: Optional[str] = None,
        new_status: Optional[str] = None,
        source: str = "student",
        evidence_ref: Optional[str] = None,
    ) -> Tuple[JourneyEventRecord, bool]:
        """
        Two-phase append-only event persistence.
        Returns (event_record, is_already_applied_duplicate).
        """
        event_id = _compute_event_id(path_id, activity_id, event_type, idempotency_key)
        now_iso = datetime.now(timezone.utc).isoformat()
        ev = JourneyEventRecord(
            event_id=event_id,
            path_id=path_id,
            student_email=student_email,
            path_version=path_version,
            activity_id=activity_id,
            event_type=event_type,
            previous_status=previous_status,
            new_status=new_status,
            source=source,
            evidence_ref=evidence_ref,
            idempotency_key=idempotency_key,
            payload=payload or {},
            applied_to_progress=applied_to_progress,
            created_at=now_iso,
            applied_at=now_iso if applied_to_progress else None,
        )

        if self.db is not None:
            try:
                existing = await self.db.journey_events.find_one({"event_id": event_id})
                if existing:
                    existing.pop("_id", None)
                    existing_rec = JourneyEventRecord(**existing)
                    return existing_rec, existing_rec.applied_to_progress
                await self.db.journey_events.insert_one(ev.model_dump())
            except Exception as e:
                print(f"[StudentProgressService Event DB Notice] {e}")

        mem_list = self._memory_events.setdefault(path_id, [])
        for existing_rec in mem_list:
            if existing_rec.event_id == event_id:
                return existing_rec, existing_rec.applied_to_progress
        mem_list.append(ev)
        return ev, False

    async def mark_event_applied(self, path_id: str, event_id: str) -> None:
        now_iso = datetime.now(timezone.utc).isoformat()
        for rec in self._memory_events.get(path_id, []):
            if rec.event_id == event_id:
                rec.applied_to_progress = True
                rec.applied_at = now_iso
        if self.db is not None:
            try:
                await self.db.journey_events.update_one(
                    {"event_id": event_id},
                    {"$set": {"applied_to_progress": True, "applied_at": now_iso}},
                )
            except Exception as e:
                print(f"[StudentProgressService Event Mark Notice] {e}")

    async def get_journey_events(self, path_id: str, limit: int = 50) -> List[Dict[str, Any]]:
        if self.db is not None:
            try:
                cursor = self.db.journey_events.find({"path_id": path_id}).sort("created_at", -1).limit(limit)
                docs = await cursor.to_list(length=limit)
                for d in docs:
                    d.pop("_id", None)
                if docs:
                    return docs
            except Exception as e:
                print(f"[StudentProgressService Event Fetch Notice] {e}")
        return [e.model_dump() for e in reversed(self._memory_events.get(path_id, [])[-limit:])]

    async def reconcile_unapplied_events(
        self,
        path_id: str,
        roadmap_data: Optional[Dict[str, Any]] = None,
    ) -> int:
        """
        Recovers any journey_events written with applied_to_progress=False (e.g. after a mid-request crash).
        """
        unapplied: List[JourneyEventRecord] = []
        if self.db is not None:
            try:
                cursor = self.db.journey_events.find({"path_id": path_id, "applied_to_progress": False}).sort("created_at", 1)
                raw_docs = await cursor.to_list(length=100)
                for d in raw_docs:
                    d.pop("_id", None)
                    unapplied.append(JourneyEventRecord(**d))
            except Exception as e:
                print(f"[StudentProgressService Reconcile DB Notice] {e}")
        if not unapplied:
            unapplied = [e for e in self._memory_events.get(path_id, []) if not e.applied_to_progress]

        reconciled = 0
        for ev in unapplied:
            if ev.activity_id and ev.event_type in ["ACTIVITY_STARTED", "ACTIVITY_COMPLETED", "ACTIVITY_SKIPPED", "ACTIVITY_UPDATED"]:
                p = ev.payload or {}
                status_val = p.get("status")
                if not status_val:
                    status_val = (
                        ActivityStatus.IN_PROGRESS.value if ev.event_type == "ACTIVITY_STARTED"
                        else ActivityStatus.COMPLETED.value if ev.event_type == "ACTIVITY_COMPLETED"
                        else ActivityStatus.SKIPPED_WITH_APPROVAL.value
                    )
                await self.update_activity_progress(
                    path_id=path_id,
                    activity_id=ev.activity_id,
                    status=ActivityStatus(str(status_val).upper()),
                    time_spent_hours=float(p.get("time_spent_hours") or 0.0),
                    student_notes=p.get("student_notes") or "",
                    uploaded_evidence=p.get("uploaded_evidence"),
                    assessment_scores=p.get("assessment_scores"),
                    student_reported_outcome=p.get("student_reported_outcome"),
                    roadmap_data=roadmap_data,
                    idempotency_key=ev.idempotency_key,
                    waiver_approved=bool(p.get("waiver_approved", False)),
                )
                reconciled += 1
        return reconciled

=======
>>>>>>> origin/feature/chatbots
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
<<<<<<< HEAD
        roadmap_data: Optional[Dict[str, Any]] = None,
        idempotency_key: Optional[str] = None,
        waiver_approved: bool = False,
    ) -> Tuple[ActivityProgressRecord, StudentNavigationState]:
        """
        Updates an individual activity status, evaluates DAG dependencies,
        recalculates navigation state, and persists updates with two-phase event idempotency.
        """
        # Step 1: Load or initialize the student's progress document for this path.
        doc = await self.get_or_initialize_progress(path_id, roadmap_data)
        act_id_str = str(activity_id).strip()

        # Step 2: Map the incoming status into an auditable journey event type.
        event_type = (
            "ACTIVITY_STARTED" if status == ActivityStatus.IN_PROGRESS
            else "ACTIVITY_COMPLETED" if status == ActivityStatus.COMPLETED
            else "ACTIVITY_SKIPPED" if status == ActivityStatus.SKIPPED_WITH_APPROVAL
            else "ACTIVITY_UPDATED"
        )
        # Capture previous status and first evidence reference before mutating state.
        existing_act_for_prev = doc.activities_progress.get(act_id_str) or doc.activities_progress.get(act_id_str.replace("step_", ""))
        prev_status_val = existing_act_for_prev.status.value if existing_act_for_prev else ActivityStatus.NOT_STARTED.value
        ev_ref = None
        if uploaded_evidence and isinstance(uploaded_evidence, list) and len(uploaded_evidence) > 0:
            first_ev = uploaded_evidence[0]
            ev_ref = first_ev.get("url_or_hash") or first_ev.get("title") if isinstance(first_ev, dict) else getattr(first_ev, "url_or_hash", None)

        # Step 3: Two-phase idempotency: record the event first and exit early if this key was already processed.
        ev_rec: Optional[JourneyEventRecord] = None
        if idempotency_key:
            ev_rec, is_duplicate = await self.record_journey_event(
                path_id=path_id,
                student_email=doc.student_email,
                activity_id=act_id_str,
                event_type=event_type,
                idempotency_key=idempotency_key,
                payload={
                    "status": status.value,
                    "time_spent_hours": time_spent_hours,
                    "student_notes": student_notes,
                    "uploaded_evidence": uploaded_evidence,
                    "assessment_scores": assessment_scores,
                    "student_reported_outcome": student_reported_outcome,
                    "waiver_approved": waiver_approved,
                },
                applied_to_progress=False,
                path_version=doc.current_version_number,
                previous_status=prev_status_val,
                new_status=status.value,
                source="student",
                evidence_ref=ev_ref,
            )
            if is_duplicate:
                existing_act = doc.activities_progress.get(act_id_str) or doc.activities_progress.get(act_id_str.replace("step_", ""))
                if existing_act:
                    return existing_act, doc.navigation_state

        # Locate existing activity progress record or instantiate a new one
=======
        roadmap_data: Optional[Dict[str, Any]] = None
    ) -> Tuple[ActivityProgressRecord, StudentNavigationState]:
        """
        Updates an individual activity status, evaluates DAG dependencies,
        recalculates navigation state, and persists updates.
        """
        doc = await self.get_or_initialize_progress(path_id, roadmap_data)
        act_id_str = str(activity_id).strip()

        # Locate existing or create entry
>>>>>>> origin/feature/chatbots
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

<<<<<<< HEAD
        # State Machine Transitions & Timestamp Auditing:
        act_record.status = status
        now_iso = datetime.now(timezone.utc).isoformat()
        act_record.last_updated_at = now_iso
        if ev_rec:
            act_record.last_event_id = ev_rec.event_id
=======
        # Apply state transitions
        act_record.status = status
        now_iso = datetime.now(timezone.utc).isoformat()
        act_record.last_updated_at = now_iso
>>>>>>> origin/feature/chatbots

        if status == ActivityStatus.IN_PROGRESS and not act_record.start_date:
            act_record.start_date = now_iso
        elif status == ActivityStatus.COMPLETED and not act_record.completion_date:
            act_record.completion_date = now_iso
            if not act_record.start_date:
                act_record.start_date = now_iso
<<<<<<< HEAD
        elif status == ActivityStatus.SKIPPED_WITH_APPROVAL:
            act_record.waiver_approved = bool(waiver_approved or act_record.waiver_approved)
            if act_record.waiver_approved and not act_record.completion_date:
                act_record.completion_date = now_iso

        if time_spent_hours > 0:
            act_record.actual_time_spent_hours += float(time_spent_hours)
        elif status == ActivityStatus.COMPLETED and act_record.actual_time_spent_hours == 0 and act_record.start_date:
            try:
                st_dt = datetime.fromisoformat(str(act_record.start_date).replace("Z", "+00:00"))
                elapsed_hrs = max(0.05, round((now - st_dt).total_seconds() / 3600.0, 2))
                act_record.actual_time_spent_hours = elapsed_hrs
            except Exception:
                pass
=======

        if time_spent_hours > 0:
            act_record.actual_time_spent_hours += float(time_spent_hours)
>>>>>>> origin/feature/chatbots
        if student_notes:
            act_record.student_notes = student_notes
        if assessment_scores:
            act_record.assessment_scores = assessment_scores
        if student_reported_outcome:
            act_record.student_reported_outcome = student_reported_outcome
        if uploaded_evidence:
            for ev in uploaded_evidence:
<<<<<<< HEAD
                if isinstance(ev, dict):
                    act_record.uploaded_evidence.append(ActivityEvidenceReference(**ev))
                else:
                    act_record.uploaded_evidence.append(ev)

        # DAG Dependency Unblocking Cascade
        self._evaluate_dag_dependencies(doc.activities_progress, roadmap_data)

        # Real-time Navigation Envelope Recalculation
=======
                act_record.uploaded_evidence.append(ev)

        # Update DAG dependency satisfaction across all remaining activities
        self._evaluate_dag_dependencies(doc.activities_progress, roadmap_data)

        # Recalculate Navigation State
>>>>>>> origin/feature/chatbots
        doc.navigation_state = self._calculate_navigation_state(
            path_id=path_id,
            roadmap_data=roadmap_data,
            progress_map=doc.activities_progress,
<<<<<<< HEAD
            route_type=doc.active_route_type,
            created_at=doc.created_at,
            pending_reconciliation_count=len(doc.pending_reconciliation),
        )
        doc.updated_at = now_iso

        # Persist to Memory and MongoDB (Phase 2A)
=======
            route_type=doc.active_route_type
        )
        doc.updated_at = now_iso

        # Persist to Memory and MongoDB
>>>>>>> origin/feature/chatbots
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

<<<<<<< HEAD
        # Mark event applied (Phase 2B)
        if ev_rec:
            await self.mark_event_applied(path_id, ev_rec.event_id)

        return act_record, doc.navigation_state

    async def reject_activity_evidence(
        self,
        path_id: str,
        activity_id: str,
        rejected_by: str = "admin",
        reason: str = "Evidence requires correction",
        evidence_id: Optional[str] = None,
        roadmap_data: Optional[Dict[str, Any]] = None,
    ) -> Tuple[ActivityProgressRecord, StudentNavigationState]:
        """
        Rejects submitted evidence with a reason without erasing event history or silently altering completion.
        """
        doc = await self.get_or_initialize_progress(path_id, roadmap_data)
        act_id_str = str(activity_id).strip()
        act_record = doc.activities_progress.get(act_id_str) or doc.activities_progress.get(act_id_str.replace("step_", ""))
        if not act_record:
            raise KeyError(f"Activity {activity_id} not found for path {path_id}")

        for ev in act_record.uploaded_evidence:
            if isinstance(ev, dict):
                if evidence_id is None or ev.get("evidence_id") == evidence_id:
                    ev["verified_by_counselor"] = False
            elif evidence_id is None or ev.evidence_id == evidence_id:
                ev.verified_by_counselor = False

        act_record.verification_state = VerificationState.NEEDS_CORRECTION
        now_iso = datetime.now(timezone.utc).isoformat()
        act_record.last_updated_at = now_iso

        ev_rec, _ = await self.record_journey_event(
            path_id=path_id,
            student_email=doc.student_email,
            activity_id=act_record.activity_id,
            event_type="EVIDENCE_REJECTED",
            idempotency_key=f"reject_{act_record.activity_id}_{evidence_id or 'all'}_{now_iso}",
            payload={"rejected_by": rejected_by, "evidence_id": evidence_id, "reason": reason},
            applied_to_progress=True,
            path_version=doc.current_version_number,
            previous_status=act_record.status.value,
            new_status=act_record.status.value,
            source="admin",
            evidence_ref=evidence_id,
        )
        act_record.last_event_id = ev_rec.event_id
        doc.navigation_state = self._calculate_navigation_state(
            path_id=path_id,
            roadmap_data=roadmap_data,
            progress_map=doc.activities_progress,
            route_type=doc.active_route_type,
            created_at=doc.created_at,
            pending_reconciliation_count=len(doc.pending_reconciliation),
        )
        doc.updated_at = now_iso
        self._memory_store[path_id] = doc
        if self.db is not None:
            try:
                await self.db.student_progress.update_one({"path_id": path_id}, {"$set": doc.model_dump()}, upsert=True)
            except Exception as e:
                print(f"[StudentProgressService Reject DB Error] {e}")
        return act_record, doc.navigation_state

    async def add_admin_note_or_flag(
        self,
        path_id: str,
        admin_email: str,
        note: Optional[str] = None,
        flag_for_followup: Optional[bool] = None,
        followup_reason: str = "",
        roadmap_data: Optional[Dict[str, Any]] = None,
    ) -> FullStudentProgressDocument:
        doc = await self.get_or_initialize_progress(path_id, roadmap_data)
        now_iso = datetime.now(timezone.utc).isoformat()
        if note and note.strip():
            doc.admin_notes.append({
                "admin_email": admin_email,
                "note": note.strip(),
                "created_at": now_iso,
            })
            await self.record_journey_event(
                path_id=path_id,
                student_email=doc.student_email,
                activity_id=None,
                event_type="ADMIN_NOTE_ADDED",
                idempotency_key=f"note_{path_id}_{now_iso}",
                payload={"admin_email": admin_email, "note": note.strip()},
                applied_to_progress=True,
                path_version=doc.current_version_number,
                source="admin",
            )
        if flag_for_followup is not None:
            doc.flagged_for_followup = bool(flag_for_followup)
            doc.followup_reason = followup_reason.strip() if flag_for_followup else ""
            await self.record_journey_event(
                path_id=path_id,
                student_email=doc.student_email,
                activity_id=None,
                event_type="JOURNEY_FLAGGED",
                idempotency_key=f"flag_{path_id}_{now_iso}",
                payload={"admin_email": admin_email, "flagged": doc.flagged_for_followup, "reason": doc.followup_reason},
                applied_to_progress=True,
                path_version=doc.current_version_number,
                source="admin",
            )
        doc.updated_at = now_iso
        self._memory_store[path_id] = doc
        if self.db is not None:
            try:
                await self.db.student_progress.update_one({"path_id": path_id}, {"$set": doc.model_dump()}, upsert=True)
            except Exception as e:
                print(f"[StudentProgressService AdminNote DB Error] {e}")
        return doc

    async def assign_published_path(
        self,
        student_id: str,
        path_id: str,
        assigned_version: int = 1,
        assigned_by: str = "admin",
        academic_category: str = "academics",
        current_coordinate: str = "",
        destination_coordinate: str = "",
        path_title: str = "",
        roadmap_data: Optional[Dict[str, Any]] = None,
    ) -> StudentPathAssignmentRecord:
        """
        Assigns a published academic path version to a student.
        If already assigned, preserves the student's existing assigned_version unless explicitly reassigned.
        """
        student_norm = (student_id or "").strip().lower()
        if not student_norm:
            raise ValueError("student_id is required for assignment")

        existing = await self.get_assignment_for_path(path_id, student_norm)
        if existing:
            return existing

        asgn = StudentPathAssignmentRecord(
            student_id=student_norm,
            path_id=path_id,
            assigned_version=int(assigned_version or 1),
            assignment_status="active",
            assigned_by=assigned_by,
            progress_path_id=path_id,
            academic_category=academic_category or "academics",
            current_coordinate=current_coordinate,
            destination_coordinate=destination_coordinate,
            path_title=path_title,
        )

        # Initialize progress document for this student + path
        await self.get_or_initialize_progress(path_id, roadmap_data=roadmap_data, student_email=student_norm)

        mem_list = self._memory_assignments.setdefault(student_norm, [])
        mem_list.append(asgn)

        if self.db is not None:
            try:
                await self.db.student_path_assignments.update_one(
                    {"student_id": student_norm, "path_id": path_id},
                    {"$setOnInsert": asgn.model_dump()},
                    upsert=True,
                )
            except Exception as e:
                print(f"[StudentProgressService Assignment DB Error] {e}")

        await self.record_journey_event(
            path_id=path_id,
            student_email=student_norm,
            activity_id=None,
            event_type="PATH_ASSIGNED",
            idempotency_key=f"assign_{student_norm}_{path_id}_v{asgn.assigned_version}",
            payload={
                "assigned_version": asgn.assigned_version,
                "assigned_by": assigned_by,
                "destination": destination_coordinate,
            },
            applied_to_progress=True,
            path_version=asgn.assigned_version,
            source="admin",
        )
        return asgn

    async def get_assignment_for_path(self, path_id: str, student_id: Optional[str] = None) -> Optional[StudentPathAssignmentRecord]:
        student_norm = (student_id or "").strip().lower()
        if student_norm:
            for a in self._memory_assignments.get(student_norm, []):
                if a.path_id == path_id:
                    return a
        else:
            for lst in self._memory_assignments.values():
                for a in lst:
                    if a.path_id == path_id:
                        return a
        if self.db is not None:
            try:
                q: Dict[str, Any] = {"path_id": path_id}
                if student_norm:
                    q["student_id"] = student_norm
                raw = await self.db.student_path_assignments.find_one(q)
                if raw:
                    raw.pop("_id", None)
                    return StudentPathAssignmentRecord(**raw)
            except Exception as e:
                print(f"[StudentProgressService Assignment Lookup Notice] {e}")
        return None

    async def get_student_assignments(self, student_id: str) -> List[StudentPathAssignmentRecord]:
        student_norm = (student_id or "").strip().lower()
        if not student_norm:
            return []
        by_path: Dict[str, StudentPathAssignmentRecord] = {
            a.path_id: a for a in self._memory_assignments.get(student_norm, [])
        }
        if self.db is not None:
            try:
                cursor = self.db.student_path_assignments.find({"student_id": student_norm}).sort("assigned_at", -1)
                docs = await cursor.to_list(length=100)
                for d in docs:
                    d.pop("_id", None)
                    rec = StudentPathAssignmentRecord(**d)
                    by_path.setdefault(rec.path_id, rec)
            except Exception as e:
                print(f"[StudentProgressService Student Assignments Notice] {e}")
        return list(by_path.values())

    async def _list_all_progress_docs(self) -> List[FullStudentProgressDocument]:
        by_path: Dict[str, FullStudentProgressDocument] = dict(self._memory_store)
        if self.db is not None:
            try:
                # Exclude heavy historical roadmap snapshots when listing progress summaries
                proj = {
                    "versions_history": 0,
                    "replan_history": 0,
                    "pending_replan_proposal.proposed_roadmap_data": 0,
                }
                cursor = self.db.student_progress.find({}, proj).limit(500)
                raw_docs = await cursor.to_list(length=500)
                for d in raw_docs:
                    d.pop("_id", None)
                    pid = d.get("path_id")
                    if pid and pid not in by_path:
                        try:
                            by_path[pid] = FullStudentProgressDocument(**d)
                        except Exception:
                            pass
            except Exception as e:
                print(f"[StudentProgressService List All Notice] {e}")
        return list(by_path.values())

    @staticmethod
    def _is_real_student_email(email: Optional[str]) -> bool:
        norm = str(email or "").strip().lower()
        if not norm:
            return False
        excluded = {
            "anonymous@naavi.com",
            "pathengine.admin@gmail.com",
            "admin@gmail.com",
            "system@api-key",
            "agent@naaviverse.com",
        }
        env_admin = os.environ.get("ADMIN_USERNAME", "").strip().lower()
        if env_admin:
            excluded.add(env_admin)
        return norm not in excluded

    async def get_admin_monitoring_overview(self, published_paths_count: int = 0) -> Dict[str, Any]:
        docs = [
            d for d in await self._list_all_progress_docs()
            if self._is_real_student_email(d.student_email) and d.navigation_state.current_position.total_activities_count > 0
        ]
        all_assignments: List[StudentPathAssignmentRecord] = []
        seen_asgn: Set[Tuple[str, str]] = set()
        for lst in self._memory_assignments.values():
            for a in lst:
                if not self._is_real_student_email(a.student_id):
                    continue
                key = (a.student_id, a.path_id)
                if key not in seen_asgn:
                    seen_asgn.add(key)
                    all_assignments.append(a)
        if self.db is not None:
            try:
                cursor = self.db.student_path_assignments.find({}).limit(500)
                for d in await cursor.to_list(length=500):
                    d.pop("_id", None)
                    rec = StudentPathAssignmentRecord(**d)
                    if not self._is_real_student_email(rec.student_id):
                        continue
                    key = (rec.student_id, rec.path_id)
                    if key not in seen_asgn:
                        seen_asgn.add(key)
                        all_assignments.append(rec)
            except Exception:
                pass

        assigned_students = {a.student_id for a in all_assignments} | {
            d.student_email.lower() for d in docs if self._is_real_student_email(d.student_email)
        }
        active_journeys = 0
        on_track = 0
        needing_attention = 0
        blocked_journeys = 0
        evidence_awaiting = 0
        completed_journeys = 0

        for d in docs:
            nav = d.navigation_state.current_position
            if nav.overall_progress_percentage >= 100.0 and nav.total_activities_count > 0:
                completed_journeys += 1
            elif nav.total_activities_count > 0:
                active_journeys += 1

            if nav.schedule_health_status in ("BEHIND_SCHEDULE", "CRITICAL_DELAY") or d.flagged_for_followup or len(d.pending_reconciliation) > 0:
                needing_attention += 1
            elif nav.schedule_health_status in ("ON_TRACK", "AHEAD"):
                on_track += 1

            if len(nav.activities_blocked) > 0 and len(nav.activities_ready_to_start) == 0 and len(nav.activities_in_progress) == 0 and nav.overall_progress_percentage < 100.0:
                blocked_journeys += 1

            for rec in d.activities_progress.values():
                if rec.verification_state != VerificationState.VERIFIED_EVIDENCE and (
                    len(rec.uploaded_evidence) > 0 or rec.status == ActivityStatus.COMPLETED
                ):
                    evidence_awaiting += 1

        return {
            "total_published_academic_paths": published_paths_count,
            "total_assigned_students": len(assigned_students),
            "active_student_journeys": active_journeys,
            "students_on_track": on_track,
            "students_needing_attention": needing_attention,
            "blocked_journeys": blocked_journeys,
            "evidence_awaiting_verification": evidence_awaiting,
            "completed_journeys": completed_journeys,
        }

    async def get_admin_monitoring_students(
        self,
        search: str = "",
        status_filter: str = "all",
        path_id_filter: str = "",
    ) -> List[Dict[str, Any]]:
        docs = await self._list_all_progress_docs()
        rows: List[Dict[str, Any]] = []
        q = (search or "").strip().lower()

        # Bulk-fetch all matching assignments in a single MongoDB roundtrip (eliminates N+1 queries)
        asgn_by_key: Dict[Tuple[str, str], StudentPathAssignmentRecord] = {}
        asgn_by_path: Dict[str, StudentPathAssignmentRecord] = {}
        for k_asgn, v_asgn in self._memory_assignments.items():
            for rec in (v_asgn if isinstance(v_asgn, list) else [v_asgn]):
                if rec and getattr(rec, "path_id", None):
                    asgn_by_key[(rec.student_id, rec.path_id)] = rec
                    asgn_by_path.setdefault(rec.path_id, rec)
        if self.db is not None and docs:
            try:
                pids = list({d.path_id for d in docs if d.path_id})
                if pids:
                    cur = self.db.student_path_assignments.find({"path_id": {"$in": pids}}).sort("assigned_at", -1)
                    for ad in await cur.to_list(length=1000):
                        ad.pop("_id", None)
                        try:
                            rec = StudentPathAssignmentRecord(**ad)
                            asgn_by_key.setdefault((rec.student_id, rec.path_id), rec)
                            asgn_by_path.setdefault(rec.path_id, rec)
                        except Exception:
                            pass
            except Exception as e:
                print(f"[StudentProgressService Bulk Assignment Notice] {e}")

        for d in docs:
            if not self._is_real_student_email(d.student_email):
                continue
            if path_id_filter and d.path_id != path_id_filter:
                continue
            asgn = asgn_by_key.get((d.student_email.strip().lower(), d.path_id)) or asgn_by_path.get(d.path_id)
            nav = d.navigation_state
            curr = nav.current_position
            fut = nav.future_position
            if curr.total_activities_count <= 0:
                continue

            if q:
                hay = f"{d.student_email} {d.path_id} {fut.target_destination} {curr.current_academic_phase}".lower()
                if q not in hay:
                    continue

            health = curr.schedule_health_status
            if status_filter == "attention" and not (health in ("BEHIND_SCHEDULE", "CRITICAL_DELAY") or d.flagged_for_followup):
                continue
            elif status_filter == "completed" and curr.overall_progress_percentage < 100.0:
                continue
            elif status_filter == "flagged" and not d.flagged_for_followup:
                continue

            awaiting_count = sum(
                1 for r in d.activities_progress.values()
                if r.verification_state != VerificationState.VERIFIED_EVIDENCE and (len(r.uploaded_evidence) > 0 or r.status == ActivityStatus.COMPLETED)
            )
            resolved_dest = (
                (asgn.destination_coordinate if asgn and asgn.destination_coordinate else "")
                or (asgn.path_title if asgn and asgn.path_title else "")
                or (fut.target_destination if fut.target_destination and "::" not in str(fut.target_destination) and len(str(fut.target_destination)) != 24 else "")
                or "Academic Pathway"
            )
            rows.append({
                "path_id": d.path_id,
                "student_email": d.student_email,
                "assigned_version": asgn.assigned_version if asgn else d.current_version_number,
                "current_version_number": d.current_version_number,
                "current_coordinate": (asgn.current_coordinate if asgn else "") or curr.current_academic_phase,
                "target_destination": resolved_dest,
                "path_title": (asgn.path_title if asgn and asgn.path_title else resolved_dest),
                "current_academic_stage": curr.current_academic_phase,
                "overall_progress_percentage": curr.overall_progress_percentage,
                "verified_progress_percentage": curr.verified_progress_percentage,
                "completed_weight": getattr(curr, "completed_weight", 0.0),
                "total_weight": getattr(curr, "total_weight", 0.0),
                "remaining_months": getattr(fut, "planned_remaining_duration_months", 0.0),
                "completed_activities_count": curr.completed_activities_count,
                "total_activities_count": curr.total_activities_count,
                "verified_completed_count": curr.verified_completed_count,
                "evidence_awaiting_verification": awaiting_count,
                "last_activity_at": d.updated_at,
                "schedule_health_status": health,
                "eta_status": fut.eta_status,
                "actual_pace_eta_date": fut.actual_pace_eta_date,
                "flagged_for_followup": d.flagged_for_followup,
                "followup_reason": d.followup_reason,
                "pending_reconciliation_count": len(d.pending_reconciliation),
            })
        rows.sort(key=lambda r: r.get("last_activity_at") or "", reverse=True)
        return rows

    async def get_admin_monitoring_events(
        self,
        student_id: str = "",
        path_id: str = "",
        step_id: str = "",
        event_type: str = "",
        date_from: str = "",
        date_to: str = "",
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        events: List[Dict[str, Any]] = []
        seen_ids: Set[str] = set()
        for pid, mem_evs in self._memory_events.items():
            if path_id and pid != path_id:
                continue
            for ev in mem_evs:
                if not self._is_real_student_email(ev.student_email):
                    continue
                if ev.event_id not in seen_ids:
                    seen_ids.add(ev.event_id)
                    events.append(ev.model_dump())

        if self.db is not None:
            try:
                query: Dict[str, Any] = {}
                if path_id:
                    query["path_id"] = path_id
                if student_id:
                    query["student_email"] = student_id.strip().lower()
                if event_type:
                    query["event_type"] = event_type
                cursor = self.db.journey_events.find(query).sort("created_at", -1).limit(limit)
                for d in await cursor.to_list(length=limit):
                    d.pop("_id", None)
                    if not self._is_real_student_email(d.get("student_email")):
                        continue
                    eid = d.get("event_id")
                    if eid and eid not in seen_ids:
                        seen_ids.add(eid)
                        events.append(d)
            except Exception as e:
                print(f"[StudentProgressService Admin Events Notice] {e}")

        filtered: List[Dict[str, Any]] = []
        st_norm = (student_id or "").strip().lower()
        for ev in events:
            if st_norm and st_norm not in (ev.get("student_email") or "").lower():
                continue
            if step_id and str(ev.get("activity_id") or "") != str(step_id):
                continue
            if event_type and ev.get("event_type") != event_type:
                continue
            ts = ev.get("created_at") or ""
            if date_from and ts < date_from:
                continue
            if date_to and ts > date_to:
                continue
            filtered.append(ev)

        filtered.sort(key=lambda e: e.get("created_at") or "", reverse=True)
        return filtered[:limit]

    async def verify_activity_evidence(
        self,
        path_id: str,
        activity_id: str,
        verified_by: str = "counselor",
        evidence_id: Optional[str] = None,
        notes: str = "",
        roadmap_data: Optional[Dict[str, Any]] = None,
    ) -> Tuple[ActivityProgressRecord, StudentNavigationState]:
        """
        Transitions an activity's verification_state from STUDENT_REPORTED to VERIFIED_EVIDENCE.
        """
        doc = await self.get_or_initialize_progress(path_id, roadmap_data)
        act_id_str = str(activity_id).strip()
        act_record = doc.activities_progress.get(act_id_str) or doc.activities_progress.get(act_id_str.replace("step_", ""))
        if not act_record:
            raise KeyError(f"Activity {activity_id} not found for path {path_id}")

        for ev in act_record.uploaded_evidence:
            if isinstance(ev, dict):
                if evidence_id is None or ev.get("evidence_id") == evidence_id:
                    ev["verified_by_counselor"] = True
            elif evidence_id is None or ev.evidence_id == evidence_id:
                ev.verified_by_counselor = True

        act_record.verification_state = VerificationState.VERIFIED_EVIDENCE
        now_iso = datetime.now(timezone.utc).isoformat()
        act_record.last_updated_at = now_iso

        ev_rec, _ = await self.record_journey_event(
            path_id=path_id,
            student_email=doc.student_email,
            activity_id=act_record.activity_id,
            event_type="EVIDENCE_VERIFIED",
            idempotency_key=f"verify_{act_record.activity_id}_{evidence_id or 'all'}_{now_iso}",
            payload={"verified_by": verified_by, "evidence_id": evidence_id, "notes": notes},
            applied_to_progress=True,
            path_version=doc.current_version_number,
            previous_status=act_record.status.value,
            new_status=act_record.status.value,
            source="admin",
            evidence_ref=evidence_id,
        )
        act_record.last_event_id = ev_rec.event_id

        doc.navigation_state = self._calculate_navigation_state(
            path_id=path_id,
            roadmap_data=roadmap_data,
            progress_map=doc.activities_progress,
            route_type=doc.active_route_type,
            created_at=doc.created_at,
            pending_reconciliation_count=len(doc.pending_reconciliation),
        )
        doc.updated_at = now_iso

        self._memory_store[path_id] = doc
        if self.db is not None:
            try:
                await self.db.student_progress.update_one(
                    {"path_id": path_id},
                    {"$set": doc.model_dump()},
                    upsert=True,
                )
            except Exception as e:
                print(f"[StudentProgressService Verify DB Error] {e}")

        return act_record, doc.navigation_state

    async def reject_activity_evidence(
        self,
        path_id: str,
        activity_id: str,
        rejected_by: str = "admin",
        reason: str = "Evidence requires correction",
        evidence_id: Optional[str] = None,
        roadmap_data: Optional[Dict[str, Any]] = None,
    ) -> Tuple[ActivityProgressRecord, StudentNavigationState]:
        """
        Rejects submitted evidence with a reason without erasing event history or silently altering completion.
        """
        doc = await self.get_or_initialize_progress(path_id, roadmap_data)
        act_id_str = str(activity_id).strip()
        act_record = doc.activities_progress.get(act_id_str) or doc.activities_progress.get(act_id_str.replace("step_", ""))
        if not act_record:
            raise KeyError(f"Activity {activity_id} not found for path {path_id}")

        for ev in act_record.uploaded_evidence:
            if isinstance(ev, dict):
                if evidence_id is None or ev.get("evidence_id") == evidence_id:
                    ev["verified_by_counselor"] = False
            elif evidence_id is None or ev.evidence_id == evidence_id:
                ev.verified_by_counselor = False

        act_record.verification_state = VerificationState.NEEDS_CORRECTION
        now_iso = datetime.now(timezone.utc).isoformat()
        act_record.last_updated_at = now_iso

        ev_rec, _ = await self.record_journey_event(
            path_id=path_id,
            student_email=doc.student_email,
            activity_id=act_record.activity_id,
            event_type="EVIDENCE_REJECTED",
            idempotency_key=f"reject_{act_record.activity_id}_{evidence_id or 'all'}_{now_iso}",
            payload={"rejected_by": rejected_by, "evidence_id": evidence_id, "reason": reason},
            applied_to_progress=True,
            path_version=doc.current_version_number,
            previous_status=act_record.status.value,
            new_status=act_record.status.value,
            source="admin",
            evidence_ref=evidence_id,
        )
        act_record.last_event_id = ev_rec.event_id
        doc.navigation_state = self._calculate_navigation_state(
            path_id=path_id,
            roadmap_data=roadmap_data,
            progress_map=doc.activities_progress,
            route_type=doc.active_route_type,
            created_at=doc.created_at,
            pending_reconciliation_count=len(doc.pending_reconciliation),
        )
        doc.updated_at = now_iso
        self._memory_store[path_id] = doc
        if self.db is not None:
            try:
                await self.db.student_progress.update_one({"path_id": path_id}, {"$set": doc.model_dump()}, upsert=True)
            except Exception as e:
                print(f"[StudentProgressService Reject DB Error] {e}")
        return act_record, doc.navigation_state

    async def add_admin_note_or_flag(
        self,
        path_id: str,
        admin_email: str,
        note: Optional[str] = None,
        flag_for_followup: Optional[bool] = None,
        followup_reason: str = "",
        roadmap_data: Optional[Dict[str, Any]] = None,
    ) -> FullStudentProgressDocument:
        doc = await self.get_or_initialize_progress(path_id, roadmap_data)
        now_iso = datetime.now(timezone.utc).isoformat()
        if note and note.strip():
            doc.admin_notes.append({
                "admin_email": admin_email,
                "note": note.strip(),
                "created_at": now_iso,
            })
            await self.record_journey_event(
                path_id=path_id,
                student_email=doc.student_email,
                activity_id=None,
                event_type="ADMIN_NOTE_ADDED",
                idempotency_key=f"note_{path_id}_{now_iso}",
                payload={"admin_email": admin_email, "note": note.strip()},
                applied_to_progress=True,
                path_version=doc.current_version_number,
                source="admin",
            )
        if flag_for_followup is not None:
            doc.flagged_for_followup = bool(flag_for_followup)
            doc.followup_reason = followup_reason.strip() if flag_for_followup else ""
            await self.record_journey_event(
                path_id=path_id,
                student_email=doc.student_email,
                activity_id=None,
                event_type="JOURNEY_FLAGGED",
                idempotency_key=f"flag_{path_id}_{now_iso}",
                payload={"admin_email": admin_email, "flagged": doc.flagged_for_followup, "reason": doc.followup_reason},
                applied_to_progress=True,
                path_version=doc.current_version_number,
                source="admin",
            )
        doc.updated_at = now_iso
        self._memory_store[path_id] = doc
        if self.db is not None:
            try:
                await self.db.student_progress.update_one({"path_id": path_id}, {"$set": doc.model_dump()}, upsert=True)
            except Exception as e:
                print(f"[StudentProgressService AdminNote DB Error] {e}")
        return doc

    async def assign_published_path(
        self,
        student_id: str,
        path_id: str,
        assigned_version: int = 1,
        assigned_by: str = "admin",
        academic_category: str = "academics",
        current_coordinate: str = "",
        destination_coordinate: str = "",
        path_title: str = "",
        roadmap_data: Optional[Dict[str, Any]] = None,
    ) -> StudentPathAssignmentRecord:
        """
        Assigns a published academic path version to a student.
        If already assigned, preserves the student's existing assigned_version unless explicitly reassigned.
        """
        student_norm = (student_id or "").strip().lower()
        if not student_norm:
            raise ValueError("student_id is required for assignment")

        existing = await self.get_assignment_for_path(path_id, student_norm)
        if existing:
            return existing

        asgn = StudentPathAssignmentRecord(
            student_id=student_norm,
            path_id=path_id,
            assigned_version=int(assigned_version or 1),
            assignment_status="active",
            assigned_by=assigned_by,
            progress_path_id=path_id,
            academic_category=academic_category or "academics",
            current_coordinate=current_coordinate,
            destination_coordinate=destination_coordinate,
            path_title=path_title,
        )

        # Initialize progress document for this student + path
        await self.get_or_initialize_progress(path_id, roadmap_data=roadmap_data, student_email=student_norm)

        mem_list = self._memory_assignments.setdefault(student_norm, [])
        mem_list.append(asgn)

        if self.db is not None:
            try:
                await self.db.student_path_assignments.update_one(
                    {"student_id": student_norm, "path_id": path_id},
                    {"$setOnInsert": asgn.model_dump()},
                    upsert=True,
                )
            except Exception as e:
                print(f"[StudentProgressService Assignment DB Error] {e}")

        await self.record_journey_event(
            path_id=path_id,
            student_email=student_norm,
            activity_id=None,
            event_type="PATH_ASSIGNED",
            idempotency_key=f"assign_{student_norm}_{path_id}_v{asgn.assigned_version}",
            payload={
                "assigned_version": asgn.assigned_version,
                "assigned_by": assigned_by,
                "destination": destination_coordinate,
            },
            applied_to_progress=True,
            path_version=asgn.assigned_version,
            source="admin",
        )
        return asgn

    async def get_assignment_for_path(self, path_id: str, student_id: Optional[str] = None) -> Optional[StudentPathAssignmentRecord]:
        student_norm = (student_id or "").strip().lower()
        if student_norm:
            for a in self._memory_assignments.get(student_norm, []):
                if a.path_id == path_id:
                    return a
        else:
            for lst in self._memory_assignments.values():
                for a in lst:
                    if a.path_id == path_id:
                        return a
        if self.db is not None:
            try:
                q: Dict[str, Any] = {"path_id": path_id}
                if student_norm:
                    q["student_id"] = student_norm
                raw = await self.db.student_path_assignments.find_one(q)
                if raw:
                    raw.pop("_id", None)
                    return StudentPathAssignmentRecord(**raw)
            except Exception as e:
                print(f"[StudentProgressService Assignment Lookup Notice] {e}")
        return None

    async def get_student_assignments(self, student_id: str) -> List[StudentPathAssignmentRecord]:
        student_norm = (student_id or "").strip().lower()
        if not student_norm:
            return []
        by_path: Dict[str, StudentPathAssignmentRecord] = {
            a.path_id: a for a in self._memory_assignments.get(student_norm, [])
        }
        if self.db is not None:
            try:
                cursor = self.db.student_path_assignments.find({"student_id": student_norm}).sort("assigned_at", -1)
                docs = await cursor.to_list(length=100)
                for d in docs:
                    d.pop("_id", None)
                    rec = StudentPathAssignmentRecord(**d)
                    by_path.setdefault(rec.path_id, rec)
            except Exception as e:
                print(f"[StudentProgressService Student Assignments Notice] {e}")
        return list(by_path.values())

    async def _list_all_progress_docs(self) -> List[FullStudentProgressDocument]:
        by_path: Dict[str, FullStudentProgressDocument] = dict(self._memory_store)
        if self.db is not None:
            try:
                # Exclude heavy historical roadmap snapshots when listing progress summaries
                proj = {
                    "versions_history": 0,
                    "replan_history": 0,
                    "pending_replan_proposal.proposed_roadmap_data": 0,
                }
                cursor = self.db.student_progress.find({}, proj).limit(500)
                raw_docs = await cursor.to_list(length=500)
                for d in raw_docs:
                    d.pop("_id", None)
                    pid = d.get("path_id")
                    if pid and pid not in by_path:
                        try:
                            by_path[pid] = FullStudentProgressDocument(**d)
                        except Exception:
                            pass
            except Exception as e:
                print(f"[StudentProgressService List All Notice] {e}")
        return list(by_path.values())

    @staticmethod
    def _is_real_student_email(email: Optional[str]) -> bool:
        norm = str(email or "").strip().lower()
        if not norm:
            return False
        excluded = {
            "anonymous@naavi.com",
            "pathengine.admin@gmail.com",
            "admin@gmail.com",
            "system@api-key",
            "agent@naaviverse.com",
        }
        env_admin = os.environ.get("ADMIN_USERNAME", "").strip().lower()
        if env_admin:
            excluded.add(env_admin)
        return norm not in excluded

    async def get_admin_monitoring_overview(self, published_paths_count: int = 0) -> Dict[str, Any]:
        docs = [
            d for d in await self._list_all_progress_docs()
            if self._is_real_student_email(d.student_email) and d.navigation_state.current_position.total_activities_count > 0
        ]
        all_assignments: List[StudentPathAssignmentRecord] = []
        seen_asgn: Set[Tuple[str, str]] = set()
        for lst in self._memory_assignments.values():
            for a in lst:
                if not self._is_real_student_email(a.student_id):
                    continue
                key = (a.student_id, a.path_id)
                if key not in seen_asgn:
                    seen_asgn.add(key)
                    all_assignments.append(a)
        if self.db is not None:
            try:
                cursor = self.db.student_path_assignments.find({}).limit(500)
                for d in await cursor.to_list(length=500):
                    d.pop("_id", None)
                    rec = StudentPathAssignmentRecord(**d)
                    if not self._is_real_student_email(rec.student_id):
                        continue
                    key = (rec.student_id, rec.path_id)
                    if key not in seen_asgn:
                        seen_asgn.add(key)
                        all_assignments.append(rec)
            except Exception:
                pass

        assigned_students = {a.student_id for a in all_assignments} | {
            d.student_email.lower() for d in docs if self._is_real_student_email(d.student_email)
        }
        active_journeys = 0
        on_track = 0
        needing_attention = 0
        blocked_journeys = 0
        evidence_awaiting = 0
        completed_journeys = 0

        for d in docs:
            nav = d.navigation_state.current_position
            if nav.overall_progress_percentage >= 100.0 and nav.total_activities_count > 0:
                completed_journeys += 1
            elif nav.total_activities_count > 0:
                active_journeys += 1

            if nav.schedule_health_status in ("BEHIND_SCHEDULE", "CRITICAL_DELAY") or d.flagged_for_followup or len(d.pending_reconciliation) > 0:
                needing_attention += 1
            elif nav.schedule_health_status in ("ON_TRACK", "AHEAD"):
                on_track += 1

            if len(nav.activities_blocked) > 0 and len(nav.activities_ready_to_start) == 0 and len(nav.activities_in_progress) == 0 and nav.overall_progress_percentage < 100.0:
                blocked_journeys += 1

            for rec in d.activities_progress.values():
                if rec.verification_state != VerificationState.VERIFIED_EVIDENCE and (
                    len(rec.uploaded_evidence) > 0 or rec.status == ActivityStatus.COMPLETED
                ):
                    evidence_awaiting += 1

        return {
            "total_published_academic_paths": published_paths_count,
            "total_assigned_students": len(assigned_students),
            "active_student_journeys": active_journeys,
            "students_on_track": on_track,
            "students_needing_attention": needing_attention,
            "blocked_journeys": blocked_journeys,
            "evidence_awaiting_verification": evidence_awaiting,
            "completed_journeys": completed_journeys,
        }

    async def get_admin_monitoring_students(
        self,
        search: str = "",
        status_filter: str = "all",
        path_id_filter: str = "",
    ) -> List[Dict[str, Any]]:
        docs = await self._list_all_progress_docs()
        rows: List[Dict[str, Any]] = []
        q = (search or "").strip().lower()

        # Bulk-fetch all matching assignments in a single MongoDB roundtrip (eliminates N+1 queries)
        asgn_by_key: Dict[Tuple[str, str], StudentPathAssignmentRecord] = {}
        asgn_by_path: Dict[str, StudentPathAssignmentRecord] = {}
        for k_asgn, v_asgn in self._memory_assignments.items():
            for rec in (v_asgn if isinstance(v_asgn, list) else [v_asgn]):
                if rec and getattr(rec, "path_id", None):
                    asgn_by_key[(rec.student_id, rec.path_id)] = rec
                    asgn_by_path.setdefault(rec.path_id, rec)
        if self.db is not None and docs:
            try:
                pids = list({d.path_id for d in docs if d.path_id})
                if pids:
                    cur = self.db.student_path_assignments.find({"path_id": {"$in": pids}}).sort("assigned_at", -1)
                    for ad in await cur.to_list(length=1000):
                        ad.pop("_id", None)
                        try:
                            rec = StudentPathAssignmentRecord(**ad)
                            asgn_by_key.setdefault((rec.student_id, rec.path_id), rec)
                            asgn_by_path.setdefault(rec.path_id, rec)
                        except Exception:
                            pass
            except Exception as e:
                print(f"[StudentProgressService Bulk Assignment Notice] {e}")

        for d in docs:
            if not self._is_real_student_email(d.student_email):
                continue
            if path_id_filter and d.path_id != path_id_filter:
                continue
            asgn = asgn_by_key.get((d.student_email.strip().lower(), d.path_id)) or asgn_by_path.get(d.path_id)
            nav = d.navigation_state
            curr = nav.current_position
            fut = nav.future_position
            if curr.total_activities_count <= 0:
                continue

            if q:
                hay = f"{d.student_email} {d.path_id} {fut.target_destination} {curr.current_academic_phase}".lower()
                if q not in hay:
                    continue

            health = curr.schedule_health_status
            if status_filter == "attention" and not (health in ("BEHIND_SCHEDULE", "CRITICAL_DELAY") or d.flagged_for_followup):
                continue
            elif status_filter == "completed" and curr.overall_progress_percentage < 100.0:
                continue
            elif status_filter == "flagged" and not d.flagged_for_followup:
                continue

            awaiting_count = sum(
                1 for r in d.activities_progress.values()
                if r.verification_state != VerificationState.VERIFIED_EVIDENCE and (len(r.uploaded_evidence) > 0 or r.status == ActivityStatus.COMPLETED)
            )
            resolved_dest = (
                (asgn.destination_coordinate if asgn and asgn.destination_coordinate else "")
                or (asgn.path_title if asgn and asgn.path_title else "")
                or (fut.target_destination if fut.target_destination and "::" not in str(fut.target_destination) and len(str(fut.target_destination)) != 24 else "")
                or "Academic Pathway"
            )
            rows.append({
                "path_id": d.path_id,
                "student_email": d.student_email,
                "assigned_version": asgn.assigned_version if asgn else d.current_version_number,
                "current_version_number": d.current_version_number,
                "current_coordinate": (asgn.current_coordinate if asgn else "") or curr.current_academic_phase,
                "target_destination": resolved_dest,
                "path_title": (asgn.path_title if asgn and asgn.path_title else resolved_dest),
                "current_academic_stage": curr.current_academic_phase,
                "overall_progress_percentage": curr.overall_progress_percentage,
                "verified_progress_percentage": curr.verified_progress_percentage,
                "completed_weight": getattr(curr, "completed_weight", 0.0),
                "total_weight": getattr(curr, "total_weight", 0.0),
                "remaining_months": getattr(fut, "planned_remaining_duration_months", 0.0),
                "completed_activities_count": curr.completed_activities_count,
                "total_activities_count": curr.total_activities_count,
                "verified_completed_count": curr.verified_completed_count,
                "evidence_awaiting_verification": awaiting_count,
                "last_activity_at": d.updated_at,
                "schedule_health_status": health,
                "eta_status": fut.eta_status,
                "actual_pace_eta_date": fut.actual_pace_eta_date,
                "flagged_for_followup": d.flagged_for_followup,
                "followup_reason": d.followup_reason,
                "pending_reconciliation_count": len(d.pending_reconciliation),
            })
        rows.sort(key=lambda r: r.get("last_activity_at") or "", reverse=True)
        return rows

    async def get_admin_monitoring_events(
        self,
        student_id: str = "",
        path_id: str = "",
        step_id: str = "",
        event_type: str = "",
        date_from: str = "",
        date_to: str = "",
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        events: List[Dict[str, Any]] = []
        seen_ids: Set[str] = set()
        for pid, mem_evs in self._memory_events.items():
            if path_id and pid != path_id:
                continue
            for ev in mem_evs:
                if not self._is_real_student_email(ev.student_email):
                    continue
                if ev.event_id not in seen_ids:
                    seen_ids.add(ev.event_id)
                    events.append(ev.model_dump())

        if self.db is not None:
            try:
                query: Dict[str, Any] = {}
                if path_id:
                    query["path_id"] = path_id
                if student_id:
                    query["student_email"] = student_id.strip().lower()
                if event_type:
                    query["event_type"] = event_type
                cursor = self.db.journey_events.find(query).sort("created_at", -1).limit(limit)
                for d in await cursor.to_list(length=limit):
                    d.pop("_id", None)
                    if not self._is_real_student_email(d.get("student_email")):
                        continue
                    eid = d.get("event_id")
                    if eid and eid not in seen_ids:
                        seen_ids.add(eid)
                        events.append(d)
            except Exception as e:
                print(f"[StudentProgressService Admin Events Notice] {e}")

        filtered: List[Dict[str, Any]] = []
        st_norm = (student_id or "").strip().lower()
        for ev in events:
            if st_norm and st_norm not in (ev.get("student_email") or "").lower():
                continue
            if step_id and str(ev.get("activity_id") or "") != str(step_id):
                continue
            if event_type and ev.get("event_type") != event_type:
                continue
            ts = ev.get("created_at") or ""
            if date_from and ts < date_from:
                continue
            if date_to and ts > date_to:
                continue
            filtered.append(ev)

        filtered.sort(key=lambda e: e.get("created_at") or "", reverse=True)
        return filtered[:limit]

    async def sync_regenerated_roadmap_progress(
        self,
        path_id: str,
        new_roadmap_data: Dict[str, Any],
        trigger_reason: str = "Academic Path Regenerated",
    ) -> FullStudentProgressDocument:
        """
        Preserves completed/in-progress work and evidence when an academic path is regenerated.
        Matches by canonical_step_id -> (old_step_id, academic_stage) -> unique (academic_stage, norm_title)
        -> unique norm_title. Ambiguous multi-matches are flagged in pending_reconciliation instead of guessed.
        """
        doc = await self.get_or_initialize_progress(path_id, new_roadmap_data)
        old_progress = dict(doc.activities_progress)

        # Snapshot previous version into versions_history
        completed_ids_at_switch = [
            aid for aid, rec in old_progress.items() if _is_effectively_completed(rec)
        ]
        doc.versions_history.append(
            RouteVersionRecord(
                path_id=path_id,
                version_number=doc.current_version_number,
                route_type=doc.active_route_type,
                route_title=new_roadmap_data.get("title", f"Academic Route v{doc.current_version_number}"),
                trigger_reason=trigger_reason,
                completed_activity_ids_at_switch=completed_ids_at_switch,
            )
        )
        doc.current_version_number += 1

        new_steps = new_roadmap_data.get("steps") or []
        new_progress_map: Dict[str, ActivityProgressRecord] = {}
        reconciliation_flags: List[Dict[str, Any]] = []

        # Index old records for deterministic priority matching
        old_by_canonical: Dict[str, List[ActivityProgressRecord]] = {}
        old_by_id_stage: Dict[Tuple[str, str], List[ActivityProgressRecord]] = {}
        old_by_stage_title: Dict[Tuple[str, str], List[ActivityProgressRecord]] = {}
        old_by_title: Dict[str, List[ActivityProgressRecord]] = {}

        for rec in old_progress.values():
            if rec.canonical_step_id:
                old_by_canonical.setdefault(rec.canonical_step_id, []).append(rec)
            stage_norm = (rec.academic_stage or "").strip().lower()
            title_norm = _normalize_title(rec.activity_title)
            old_by_id_stage.setdefault((str(rec.activity_id), stage_norm), []).append(rec)
            if title_norm:
                old_by_stage_title.setdefault((stage_norm, title_norm), []).append(rec)
                old_by_title.setdefault(title_norm, []).append(rec)

        for s in new_steps:
            s_id = str(s.get("step_id") or s.get("id"))
            canonical_id = s.get("canonical_step_id") or f"step_{s_id}"
            stage_raw = s.get("academic_stage", "Phase 1: Student Profile and Academic Assessment")
            stage_norm = stage_raw.strip().lower()
            title_raw = s.get("title", f"Activity {s_id}")
            title_norm = _normalize_title(title_raw)
            step_weight, weight_source = _compute_step_weight(s)
            is_mand = (
                s.get("mandatory_or_optional") == "mandatory" or
                s.get("requirement_tier") in ["mandatory_core", "Mandatory Core"] or
                True
            )

            candidates: List[ActivityProgressRecord] = []
            match_tier = ""
            for tier_name, tier_list in [
                ("canonical_step_id", old_by_canonical.get(canonical_id, [])),
                ("id_and_stage", old_by_id_stage.get((s_id, stage_norm), [])),
                ("stage_and_title", old_by_stage_title.get((stage_norm, title_norm), [])),
                ("title_only", old_by_title.get(title_norm, [])),
            ]:
                if tier_list:
                    candidates = tier_list
                    match_tier = tier_name
                    break

            if len(candidates) == 1:
                matched = candidates[0]
                new_rec = ActivityProgressRecord(
                    activity_id=s_id,
                    route_id=doc.active_route_type,
                    activity_title=title_raw,
                    academic_stage=stage_raw,
                    is_mandatory=is_mand,
                    status=matched.status,
                    start_date=matched.start_date,
                    completion_date=matched.completion_date,
                    actual_time_spent_hours=matched.actual_time_spent_hours,
                    student_notes=matched.student_notes,
                    uploaded_evidence=list(matched.uploaded_evidence),
                    student_reported_outcome=matched.student_reported_outcome,
                    assessment_scores=matched.assessment_scores,
                    verification_state=matched.verification_state,
                    waiver_approved=matched.waiver_approved,
                    last_event_id=matched.last_event_id,
                    canonical_step_id=canonical_id,
                    step_weight=step_weight,
                    weight_source=weight_source,
                )
            else:
                if len(candidates) > 1:
                    reconciliation_flags.append({
                        "new_activity_id": s_id,
                        "new_title": title_raw,
                        "match_tier": match_tier,
                        "reason": "ambiguous_multiple_matches",
                        "candidate_old_activity_ids": [c.activity_id for c in candidates],
                    })
                new_rec = ActivityProgressRecord(
                    activity_id=s_id,
                    route_id=doc.active_route_type,
                    activity_title=title_raw,
                    academic_stage=stage_raw,
                    is_mandatory=is_mand,
                    status=ActivityStatus.NOT_STARTED,
                    canonical_step_id=canonical_id,
                    step_weight=step_weight,
                    weight_source=weight_source,
                )
            new_progress_map[s_id] = new_rec

        doc.activities_progress = new_progress_map
        doc.pending_reconciliation = reconciliation_flags
        self._evaluate_dag_dependencies(doc.activities_progress, new_roadmap_data)
        doc.navigation_state = self._calculate_navigation_state(
            path_id=path_id,
            roadmap_data=new_roadmap_data,
            progress_map=doc.activities_progress,
            route_type=doc.active_route_type,
            created_at=doc.created_at,
            pending_reconciliation_count=len(doc.pending_reconciliation),
        )
        doc.updated_at = datetime.now(timezone.utc).isoformat()

        await self.record_journey_event(
            path_id=path_id,
            student_email=doc.student_email,
            activity_id=None,
            event_type="PATH_REGENERATED",
            idempotency_key=f"regen_v{doc.current_version_number}_{doc.updated_at}",
            payload={
                "version_number": doc.current_version_number,
                "trigger_reason": trigger_reason,
                "preserved_completed_count": len(completed_ids_at_switch),
                "pending_reconciliation_count": len(reconciliation_flags),
            },
            applied_to_progress=True,
        )

        self._memory_store[path_id] = doc
        if self.db is not None:
            try:
                await self.db.student_progress.update_one(
                    {"path_id": path_id},
                    {"$set": doc.model_dump()},
                    upsert=True,
                )
            except Exception as e:
                print(f"[StudentProgressService Sync DB Error] {e}")

        return doc

=======
        return act_record, doc.navigation_state

>>>>>>> origin/feature/chatbots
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
<<<<<<< HEAD
                    existing.percentage = round((existing.marks_obtained / existing.max_marks) * 100, 1)
=======
                    max_m = float(m.get("max_marks", existing.max_marks or 100.0))
                    existing.max_marks = max_m
                    existing.percentage = round((existing.marks_obtained / max_m) * 100, 1) if max_m > 0 else 0.0
                    # Move updated record to end so latest submitted score is always at index -1
                    prof.cbse_subject_scores.remove(existing)
                    prof.cbse_subject_scores.append(existing)
>>>>>>> origin/feature/chatbots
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
<<<<<<< HEAD
                    # Prerequisite is satisfied only if COMPLETED or waiver-approved SKIPPED_WITH_APPROVAL
                    if not _is_effectively_completed(p_rec):
=======
                    # Prerequisite is satisfied only if COMPLETED or SKIPPED_WITH_APPROVAL
                    if p_rec.status not in [ActivityStatus.COMPLETED, ActivityStatus.SKIPPED_WITH_APPROVAL]:
>>>>>>> origin/feature/chatbots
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
<<<<<<< HEAD
        route_type: str = "standard_balanced",
        created_at: Optional[str] = None,
        pending_reconciliation_count: int = 0,
    ) -> StudentNavigationState:
        """
        Derives SJTE Current Position and Future Position using weighted progress,
        separated Reported vs. Verified counts, and separated Planned vs. Actual-Pace ETAs.
=======
        route_type: str = "standard_balanced"
    ) -> StudentNavigationState:
        """
        Derives Google Maps-style Current Position and Future Position.
>>>>>>> origin/feature/chatbots
        """
        steps = (roadmap_data or {}).get("steps") or []
        total_activities = len(progress_map)
        completed_list: List[ActivityProgressRecord] = []
        in_progress_list: List[Dict[str, Any]] = []
        blocked_list: List[Dict[str, Any]] = []
        ready_to_start_list: List[Dict[str, Any]] = []
        mandatory_count = 0
        completed_mandatory_count = 0

<<<<<<< HEAD
        total_weight = 0.0
        completed_weight = 0.0
        verified_weight = 0.0
        student_reported_completed_count = 0
        verified_completed_count = 0

=======
>>>>>>> origin/feature/chatbots
        # Sort keys topologically
        sorted_keys = sorted(
            progress_map.keys(),
            key=lambda k: int(k.replace("step_", "")) if k.replace("step_", "").isdigit() else 9999
        )

        for k in sorted_keys:
            rec = progress_map[k]
<<<<<<< HEAD
            w = float(getattr(rec, "step_weight", 1.0) or 1.0)
            total_weight += w
            if rec.is_mandatory:
                mandatory_count += 1

            if _is_effectively_completed(rec):
                completed_list.append(rec)
                completed_weight += w
                if rec.verification_state == VerificationState.VERIFIED_EVIDENCE:
                    verified_completed_count += 1
                    verified_weight += w
                else:
                    student_reported_completed_count += 1
=======
            if rec.is_mandatory:
                mandatory_count += 1

            if rec.status in [ActivityStatus.COMPLETED, ActivityStatus.SKIPPED_WITH_APPROVAL]:
                completed_list.append(rec)
>>>>>>> origin/feature/chatbots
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

<<<<<<< HEAD
        # Weighted completion percentages
        progress_pct = round((completed_weight / total_weight) * 100, 1) if total_weight > 0 else 0.0
        verified_pct = round((verified_weight / total_weight) * 100, 1) if total_weight > 0 else 0.0
        pending_count = max(0, total_activities - len(completed_list))
=======
        # Overall completion percentage
        progress_pct = round((len(completed_list) / max(total_activities, 1)) * 100, 1)
>>>>>>> origin/feature/chatbots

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

<<<<<<< HEAD
        # Velocity & Actual-Pace ETA (requires >= 2 timed completions)
        timed_starts: List[datetime] = []
        timed_ends: List[datetime] = []
        timed_count = 0
        for rec in completed_list:
            if rec.completion_date:
                try:
                    c_dt = datetime.fromisoformat(rec.completion_date.replace("Z", "+00:00"))
                    s_dt = datetime.fromisoformat(rec.start_date.replace("Z", "+00:00")) if rec.start_date else c_dt
                    timed_starts.append(s_dt)
                    timed_ends.append(c_dt)
                    timed_count += 1
                except Exception:
                    pass

        total_dur = float(
            (roadmap_data or {}).get("authoritative_duration_months") or
            (roadmap_data or {}).get("total_duration_months") or
            sum(float(s.get("duration_months") or 0.0) for s in steps) or
            0.0
        )
        planned_remaining = 0.0 if (total_activities == 0 or progress_pct >= 100.0) else (
            round(total_dur * (1.0 - (completed_weight / total_weight)), 1) if total_weight > 0 else 0.0
        )

        velocity_wpw: Optional[float] = None
        actual_pace_rem: Optional[float] = None
        actual_pace_eta_date: Optional[str] = None
        eta_status = "unavailable"
        eta_reason = "Insufficient timed completions (< 2)"

        if timed_count >= 2 and timed_starts and timed_ends:
            earliest = min(timed_starts)
            latest = max(timed_ends)
            elapsed_weeks = max(1.0, (latest - earliest).total_seconds() / (7.0 * 86400.0))
            velocity_wpw = round(completed_weight / elapsed_weeks, 2)
            rem_weight = max(0.0, total_weight - completed_weight)
            if rem_weight == 0.0:
                actual_pace_rem = 0.0
                actual_pace_eta_date = latest.strftime("%Y-%m-%d")
                eta_status = "available"
                eta_reason = "All weighted activities completed"
            elif velocity_wpw > 0:
                rem_weeks = rem_weight / velocity_wpw
                actual_pace_rem = round(rem_weeks / 4.345, 1)
                actual_pace_eta_date = (datetime.now(timezone.utc) + timedelta(days=rem_weeks * 7.0)).strftime("%Y-%m-%d")
                eta_status = "available" if timed_count >= 3 else "provisional"
                eta_reason = f"Computed from {timed_count} timed completions"

        # Schedule Performance Index (SPI) & deviation health
        planned_progress_pct = 0.0
        spi: Optional[float] = None
        health_status = "BEHIND_SCHEDULE" if len(blocked_list) > 3 else "ON_TRACK"
        ref_start_str = (min(timed_starts).isoformat() if timed_starts else created_at)
        if total_dur > 0 and ref_start_str:
            try:
                ref_dt = datetime.fromisoformat(ref_start_str.replace("Z", "+00:00"))
                elapsed_months = max(0.0, (datetime.now(timezone.utc) - ref_dt).total_seconds() / (30.4375 * 86400.0))
                planned_progress_pct = round(min(100.0, (elapsed_months / total_dur) * 100.0), 1)
                if planned_progress_pct >= 5.0:
                    spi = round(progress_pct / planned_progress_pct, 2)
                    if spi >= 1.1:
                        health_status = "AHEAD"
                    elif spi >= 0.85:
                        health_status = "ON_TRACK"
                    elif spi >= 0.65:
                        health_status = "BEHIND_SCHEDULE"
                    else:
                        health_status = "CRITICAL_DELAY"
            except Exception:
                pass

=======
>>>>>>> origin/feature/chatbots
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
<<<<<<< HEAD
            verified_progress_percentage=verified_pct,
            pending_count=pending_count,
            student_reported_completed_count=student_reported_completed_count,
            verified_completed_count=verified_completed_count,
            pending_reconciliation_count=pending_reconciliation_count,
            total_weight=round(total_weight, 2),
            completed_weight=round(completed_weight, 2),
            verified_weight=round(verified_weight, 2),
            velocity_weight_per_week=velocity_wpw,
            planned_progress_percentage=planned_progress_pct,
            schedule_performance_index=spi,
            schedule_health_status=health_status,
        )

        # Future position (no hardcoded destination or admission date)
        next_act = ready_to_start_list[0] if ready_to_start_list else (in_progress_list[0] if in_progress_list else None)
        next_act_id = next_act.get("activity_id") if next_act else None
        next_act_title = next_act.get("title") if next_act else None

        target_inst = (roadmap_data or {}).get("target_institution") or (roadmap_data or {}).get("destination") or ""
        target_dest = target_inst or (roadmap_data or {}).get("target_goal") or ""

        explicit_admission_date = ""
        explicit_admission_milestone = ""
        for s in steps:
            t_low = (s.get("title") or "").lower()
            st_low = (s.get("academic_stage") or "").lower()
            if "admission" in t_low or "application" in t_low or "admission" in st_low:
                dt_val = s.get("target_date") or s.get("expected_date") or s.get("deadline") or ""
                if dt_val:
                    explicit_admission_date = str(dt_val)
                    explicit_admission_milestone = s.get("title") or ""
                    break
=======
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
>>>>>>> origin/feature/chatbots

        # Collect distinct remaining milestones
        seen_stages = set()
        rem_milestones = []
        for s in steps:
            s_id = str(s.get("step_id") or s.get("id"))
            rec = progress_map.get(s_id)
<<<<<<< HEAD
            if not rec or not _is_effectively_completed(rec):
=======
            if not rec or rec.status not in [ActivityStatus.COMPLETED, ActivityStatus.SKIPPED_WITH_APPROVAL]:
>>>>>>> origin/feature/chatbots
                stage_name = s.get("academic_stage") or s.get("title", "")
                if stage_name and stage_name not in seen_stages:
                    seen_stages.add(stage_name)
                    rem_milestones.append(stage_name)

<<<<<<< HEAD
        est_arrival = (
            f"{actual_pace_rem} months (actual pace)" if actual_pace_rem is not None
            else (f"{planned_remaining} months (planned)" if total_activities > 0 else "")
        )

        fut_pos = FutureStudentPosition(
            target_destination=target_dest,
            estimated_arrival_time=est_arrival,
            remaining_milestones=rem_milestones[:6],
            next_recommended_activity_id=next_act_id,
            next_recommended_activity_title=next_act_title,
            next_recommended_activity_description=(
                f"Actionable next step on your {route_type.replace('_', ' ').title()} pathway." if next_act_title else ""
            ),
            next_milestone_title=curr_phase if total_activities > 0 else None,
            expected_completion_date=actual_pace_eta_date or "",
            remaining_duration_months=planned_remaining,
            planned_remaining_duration_months=planned_remaining,
            actual_pace_remaining_months=actual_pace_rem,
            actual_pace_eta_date=actual_pace_eta_date,
            eta_status=eta_status,
            eta_reason=eta_reason,
            remaining_mandatory_activities_count=max(0, mandatory_count - completed_mandatory_count),
            expected_admission_readiness_milestone=explicit_admission_milestone,
            expected_admission_date=explicit_admission_date,
=======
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
>>>>>>> origin/feature/chatbots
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
<<<<<<< HEAD
        roadmap_data: Optional[Dict[str, Any]] = None,
        progress_doc: Optional[FullStudentProgressDocument] = None,
    ) -> Dict[str, Any]:
        """Returns student-facing progress dashboard summary."""
        doc = progress_doc or await self.get_or_initialize_progress(path_id, roadmap_data)
=======
        roadmap_data: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """Returns student-facing progress dashboard summary."""
        doc = await self.get_or_initialize_progress(path_id, roadmap_data)
>>>>>>> origin/feature/chatbots
        nav = doc.navigation_state

        return {
            "path_id": path_id,
            "active_route_type": doc.active_route_type,
            "version_number": doc.current_version_number,
            "progress_percentage": nav.current_position.overall_progress_percentage,
<<<<<<< HEAD
            "verified_progress_percentage": nav.current_position.verified_progress_percentage,
            "total_activities": nav.current_position.total_activities_count,
            "completed_activities": nav.current_position.completed_activities_count,
            "pending_count": nav.current_position.pending_count,
            "student_reported_completed_count": nav.current_position.student_reported_completed_count,
            "verified_completed_count": nav.current_position.verified_completed_count,
            "pending_reconciliation_count": nav.current_position.pending_reconciliation_count,
            "pending_reconciliation": doc.pending_reconciliation,
            "total_weight": nav.current_position.total_weight,
            "completed_weight": nav.current_position.completed_weight,
            "verified_weight": nav.current_position.verified_weight,
            "velocity_weight_per_week": nav.current_position.velocity_weight_per_week,
            "planned_progress_percentage": nav.current_position.planned_progress_percentage,
            "schedule_performance_index": nav.current_position.schedule_performance_index,
            "schedule_health_status": nav.current_position.schedule_health_status,
            "in_progress_count": len(nav.current_position.activities_in_progress),
            "blocked_count": len(nav.current_position.activities_blocked),
            "current_phase": nav.current_position.current_academic_phase,
            "target_destination": nav.future_position.target_destination,
            "last_completed_title": nav.current_position.last_completed_activity_title,
            "next_recommended_action": nav.future_position.next_recommended_activity_title,
            "remaining_months": nav.future_position.planned_remaining_duration_months,
            "planned_remaining_duration_months": nav.future_position.planned_remaining_duration_months,
            "actual_pace_remaining_months": nav.future_position.actual_pace_remaining_months,
            "actual_pace_eta_date": nav.future_position.actual_pace_eta_date,
            "eta_status": nav.future_position.eta_status,
            "eta_reason": nav.future_position.eta_reason,
            "expected_admission_date": nav.future_position.expected_admission_date,
            "activities_in_progress": nav.current_position.activities_in_progress,
            "activities_ready_to_start": nav.current_position.activities_ready_to_start,
            "activities_blocked": nav.current_position.activities_blocked,
            "completed_activities_list": nav.current_position.completed_activities,
=======
            "total_activities": nav.current_position.total_activities_count,
            "completed_activities": nav.current_position.completed_activities_count,
            "in_progress_count": len(nav.current_position.activities_in_progress),
            "blocked_count": len(nav.current_position.activities_blocked),
            "current_phase": nav.current_position.current_academic_phase,
            "last_completed_title": nav.current_position.last_completed_activity_title,
            "next_recommended_action": nav.future_position.next_recommended_activity_title,
            "remaining_months": nav.future_position.remaining_duration_months,
>>>>>>> origin/feature/chatbots
            "has_pending_replan": doc.pending_replan_proposal is not None,
            "replan_proposal": doc.pending_replan_proposal.model_dump() if doc.pending_replan_proposal else None,
            "recent_academic_scores": [s.model_dump() for s in doc.profile_tracking.cbse_subject_scores[-4:]],
            "standardized_tests": [t.model_dump() for t in doc.profile_tracking.standardized_tests],
<<<<<<< HEAD
=======
            "weekly_study_availability_hours": doc.profile_tracking.weekly_study_availability_hours,
>>>>>>> origin/feature/chatbots
            "updated_at": doc.updated_at
        }


student_progress_service = StudentProgressService()
