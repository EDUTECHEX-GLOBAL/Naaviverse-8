"""
=============================================================================
NAAVI NOTIFICATION & REMINDER SERVICE (PHASE 2.4)
=============================================================================
Provides persistent, event-driven academic notifications and navigation
reminders stored in MongoDB. Supports read/unread states, deduplication,
activity and deadline alerts, replan proposals, and visa/pre-departure tracking.
=============================================================================
"""

import uuid
from datetime import datetime, timezone, timedelta
from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


# Event categories used to classify student alerts and enforce deduplication.
class NotificationType(str, Enum):
    UPCOMING_ACTIVITY = "UPCOMING_ACTIVITY"
    OVERDUE_ACTIVITY = "OVERDUE_ACTIVITY"
    BLOCKED_PREREQUISITE = "BLOCKED_PREREQUISITE"
    ACADEMIC_PERFORMANCE_ALERT = "ACADEMIC_PERFORMANCE_ALERT"
    TEST_REMINDER = "TEST_REMINDER"
    APPLICATION_DEADLINE = "APPLICATION_DEADLINE"
    NEW_ROUTE_RECOMMENDED = "NEW_ROUTE_RECOMMENDED"
    REPLAN_PROPOSAL_PENDING = "REPLAN_PROPOSAL_PENDING"
    ROUTE_UPDATED = "ROUTE_UPDATED"
    ADMISSION_MILESTONE = "ADMISSION_MILESTONE"
    VISA_PREDEPARTURE = "VISA_PREDEPARTURE"
    SYSTEM_ANNOUNCEMENT = "SYSTEM_ANNOUNCEMENT"


class NotificationSeverity(str, Enum):
    INFO = "info"
    SUCCESS = "success"
    WARNING = "warning"
    CRITICAL = "critical"


class NotificationRecord(BaseModel):
    notification_id: str = Field(default_factory=lambda: f"notif_{uuid.uuid4().hex[:10]}")
    student_id: str
    path_id: Optional[str] = None
    activity_id: Optional[str] = None
    proposal_id: Optional[str] = None
    type: NotificationType
    severity: NotificationSeverity = NotificationSeverity.INFO
    title: str
    message: str
    action_url: Optional[str] = None
    is_read: bool = False
    read_at: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    metadata: Dict[str, Any] = Field(default_factory=dict)


class NotificationService:
    """
    HOW WE IMPLEMENTED EVENT-DRIVEN STUDENT NOTIFICATIONS:
    -----------------------------------------------------------------------------
    - Role: Proactive communication channel alerting students to deadlines and events.
    - Features:
      1. CRITICAL ADMISSIONS & VISA REMINDERS:
         Dispatches high-priority notices for hard calendar deadlines:
         Common App Early/Regular deadlines, May 1 SIR acceptance, SEVIS I-901 fee payment.
      2. REPLAN PROPOSAL ALERTS:
         When the AdaptiveReplanningEngine generates an academic detour, dispatches
         a REPLAN_PROPOSAL_PENDING alert giving the student a one-click action link.
      3. DEDUPLICATION:
         Prevents duplicate alerts for the same activity or milestone within a 24-hour window.
      4. PERSISTENT STORAGE:
         Stores notifications in MongoDB 'notifications' collection with in-memory fallback.
    """

    def __init__(self, db=None):
        self.db = db
        self._memory_store: Dict[str, NotificationRecord] = {}

    def set_db(self, db):
        self.db = db

    def get_persistence_mode(self) -> Dict[str, Any]:
        """Returns the active persistence tier for notifications."""
        is_mongo = self.db is not None
        return {
            "source_of_truth": "mongodb" if is_mongo else "in_memory_degraded",
            "is_durable": is_mongo,
            "status_label": "Production MongoDB Connected" if is_mongo else "Degraded In-Memory Store (Non-Durable)",
            "memory_cache_count": len(self._memory_store)
        }

    async def create_notification(
        self,
        student_id: str,
        type: NotificationType,
        title: str,
        message: str,
        path_id: Optional[str] = None,
        activity_id: Optional[str] = None,
        proposal_id: Optional[str] = None,
        severity: NotificationSeverity = NotificationSeverity.INFO,
        action_url: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
        dedup_window_hours: int = 24
    ) -> Optional[NotificationRecord]:
        """
        Creates a notification, preventing duplicate notifications for the same event
        within the deduplication window.
        """
        # Normalize email and reject empty student IDs before checking for duplicates.
        sid = (student_id or "").strip().lower()
        if not sid:
            return None

        # Step 1: Compute the deduplication cutoff timestamp (e.g., 24 hours ago).
        cutoff_iso = (datetime.now(timezone.utc) - timedelta(hours=dedup_window_hours)).isoformat()

        # Step 2: Check MongoDB first so duplicates are suppressed across server restarts.
        if self.db is not None:
            try:
                query = {
                    "student_id": sid,
                    "type": type.value,
                    "created_at": {"$gte": cutoff_iso}
                }
                if path_id:
                    query["path_id"] = path_id
                if activity_id:
                    query["activity_id"] = str(activity_id)
                if proposal_id:
                    query["proposal_id"] = str(proposal_id)

                existing = await self.db.notifications.find_one(query)
                if existing:
                    return None  # Suppress duplicate
            except Exception as e:
                print(f"[NotificationService Deduplication Notice] {e}")

        # Step 3: Also check the in-memory store for offline mode or recent writes.
        for n in self._memory_store.values():
            if (
                n.student_id == sid and
                n.type == type and
                n.path_id == path_id and
                (not activity_id or n.activity_id == str(activity_id)) and
                (not proposal_id or n.proposal_id == str(proposal_id)) and
                n.created_at >= cutoff_iso
            ):
                return None

        # Step 4: Persist the new notification in memory and, when connected, in MongoDB.
        record = NotificationRecord(
            student_id=sid,
            path_id=path_id,
            activity_id=str(activity_id) if activity_id is not None else None,
            proposal_id=str(proposal_id) if proposal_id is not None else None,
            type=type,
            severity=severity,
            title=title,
            message=message,
            action_url=action_url,
            metadata=metadata or {}
        )

        self._memory_store[record.notification_id] = record

        if self.db is not None:
            try:
                await self.db.notifications.insert_one(record.model_dump())
            except Exception as e:
                print(f"[NotificationService Insert Notice] {e}")

        return record

    async def get_student_notifications(
        self,
        student_id: str,
        unread_only: bool = False,
        limit: int = 50
    ) -> Dict[str, Any]:
        """
        Retrieves notifications for a student, returning the list and unread count.
        """
        sid = (student_id or "").strip().lower()
        notifs: List[NotificationRecord] = []

        # Step 1: Try reading the student's notifications from MongoDB (newest first).
        if self.db is not None:
            try:
                query: Dict[str, Any] = {"student_id": sid}
                if unread_only:
                    query["is_read"] = False
                cursor = self.db.notifications.find(query).sort("created_at", -1).limit(limit)
                async for doc in cursor:
                    doc.pop("_id", None)
                    notifs.append(NotificationRecord.model_validate(doc))
            except Exception as e:
                print(f"[NotificationService Query Notice] {e}")

        # Step 2: Fall back to the in-memory store if MongoDB returned nothing or is disconnected.
        if not notifs:
            mem_list = [
                n for n in self._memory_store.values()
                if n.student_id == sid and (not unread_only or not n.is_read)
            ]
            mem_list.sort(key=lambda x: x.created_at, reverse=True)
            notifs = mem_list[:limit]

        unread_count = sum(1 for n in notifs if not n.is_read)

        return {
            "student_id": sid,
            "unread_count": unread_count,
            "total_count": len(notifs),
            "notifications": [n.model_dump() for n in notifs]
        }

    async def mark_as_read(self, notification_id: str, student_id: Optional[str] = None) -> bool:
        """Marks a single notification as read."""
        sid = (student_id or "").strip().lower() if student_id else None
        now_iso = datetime.now(timezone.utc).isoformat()

        if notification_id in self._memory_store:
            n = self._memory_store[notification_id]
            if sid and n.student_id != sid:
                return False
            n.is_read = True
            n.read_at = now_iso
            return True

        if self.db is not None:
            try:
                query: Dict[str, Any] = {"notification_id": notification_id}
                if sid:
                    query["student_id"] = sid
                res = await self.db.notifications.update_one(
                    query,
                    {"$set": {"is_read": True, "read_at": now_iso}}
                )
                return res.modified_count > 0
            except Exception as e:
                print(f"[NotificationService Update Notice] {e}")

        return False

    async def mark_all_as_read(self, student_id: str) -> int:
        """Marks all notifications for a student as read."""
        sid = (student_id or "").strip().lower()
        now_iso = datetime.now(timezone.utc).isoformat()
        count = 0

        for n in self._memory_store.values():
            if n.student_id == sid and not n.is_read:
                n.is_read = True
                n.read_at = now_iso
                count += 1

        if self.db is not None:
            try:
                res = await self.db.notifications.update_many(
                    {"student_id": sid, "is_read": False},
                    {"$set": {"is_read": True, "read_at": now_iso}}
                )
                return max(count, res.modified_count)
            except Exception as e:
                print(f"[NotificationService MarkAll Notice] {e}")

        return count

    async def generate_automatic_reminders(
        self,
        student_id: str,
        path_id: str,
        progress_doc: Any,
        roadmap_data: Optional[Dict[str, Any]] = None
    ) -> List[NotificationRecord]:
        """
        Scans student progress, blocked prerequisites, pending replan proposals,
        deadlines, and SAT schedules to generate real-time actionable notifications.
        """
        emitted: List[NotificationRecord] = []
        if not progress_doc:
            return emitted

        # 1. Pending Replan Proposal Reminder
        if progress_doc.pending_replan_proposal:
            prop = progress_doc.pending_replan_proposal
            n = await self.create_notification(
                student_id=student_id,
                path_id=path_id,
                proposal_id=prop.proposal_id,
                type=NotificationType.REPLAN_PROPOSAL_PENDING,
                severity=NotificationSeverity.WARNING,
                title="Academic Detour Proposal Awaiting Review",
                message=f"Circumstance update ({prop.trigger_rationale}) warrants an updated route. Review side-by-side comparison.",
                action_url=f"/dashboard?replan={prop.proposal_id}"
            )
            if n:
                emitted.append(n)

        # 2. Blocked Activities Warning
        nav = progress_doc.navigation_state
        blocked_acts = nav.current_position.activities_blocked or []
        if len(blocked_acts) > 0:
            top_blocked = blocked_acts[0]
            n = await self.create_notification(
                student_id=student_id,
                path_id=path_id,
                activity_id=top_blocked.get("activity_id"),
                type=NotificationType.BLOCKED_PREREQUISITE,
                severity=NotificationSeverity.WARNING,
                title="Activity Prerequisite Blocked",
                message=f"'{top_blocked.get('title')}' is blocked pending completion of prerequisite step(s).",
                action_url=f"/dashboard?step={top_blocked.get('activity_id')}"
            )
            if n:
                emitted.append(n)

        # 3. Next Recommended Activity Reminder
        fut = nav.future_position
        if fut.next_recommended_activity_id and fut.next_recommended_activity_title:
            n = await self.create_notification(
                student_id=student_id,
                path_id=path_id,
                activity_id=fut.next_recommended_activity_id,
                type=NotificationType.UPCOMING_ACTIVITY,
                severity=NotificationSeverity.INFO,
                title="Next Action Ready to Start",
                message=f"Step {fut.next_recommended_activity_id}: {fut.next_recommended_activity_title}. Prerequisites are satisfied.",
                action_url=f"/dashboard?step={fut.next_recommended_activity_id}"
            )
            if n:
                emitted.append(n)

        # 4. SAT Retake Reminder
        for test in progress_doc.profile_tracking.standardized_tests:
            t_type = getattr(test, "test_type", None) or (test.get("test_type") if isinstance(test, dict) else None)
            retake = getattr(test, "retake_planned", False) or (test.get("retake_planned", False) if isinstance(test, dict) else False)
            if t_type == "SAT" and retake:
                n = await self.create_notification(
                    student_id=student_id,
                    path_id=path_id,
                    type=NotificationType.TEST_REMINDER,
                    severity=NotificationSeverity.INFO,
                    title="Digital SAT Retake Sprint Active",
                    message="SAT retake preparation in progress. Complete Khan Academy official practice tests and diagnostic drill sets.",
                    action_url="/dashboard?tab=academic"
                )
                if n:
                    emitted.append(n)

        # 5. University Application Deadlines
        for app in progress_doc.profile_tracking.university_applications:
            sub_status = getattr(app, "submission_status", None) or (app.get("submission_status") if isinstance(app, dict) else None)
            d_round = getattr(app, "deadline_round", "regular_decision") or (app.get("deadline_round", "regular_decision") if isinstance(app, dict) else "regular_decision")
            u_name = getattr(app, "university_name", "Target University") or (app.get("university_name", "Target University") if isinstance(app, dict) else "Target University")
            d_date = getattr(app, "deadline_date", "2026-11-30") or (app.get("deadline_date", "2026-11-30") if isinstance(app, dict) else "2026-11-30")
            if sub_status == "NOT_SUBMITTED":
                round_display = d_round.replace("_", " ").title()
                n = await self.create_notification(
                    student_id=student_id,
                    path_id=path_id,
                    type=NotificationType.APPLICATION_DEADLINE,
                    severity=NotificationSeverity.WARNING,
                    title=f"Application Deadline Notice: {u_name}",
                    message=f"{round_display} deadline on {d_date}. Ensure Common App / UC essays, counselor recommendations, and transcripts are submitted.",
                    action_url="/dashboard?tab=admissions"
                )
                if n:
                    emitted.append(n)

        return emitted


notification_service = NotificationService()
