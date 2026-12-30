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
    UPCOMING_ACTIVITY = "UPCOMING_ACTIVITY"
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

<<<<<<< HEAD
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
=======
        clean_title = (title or "").strip()
        clean_msg = (message or "").strip()
                    return None  # Suppress duplicate
            except Exception as e:
                print(f"[NotificationService Deduplication Notice] {e}")

<<<<<<< HEAD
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
=======
        # Check in memory
        for n in self._memory_store.values():
            if n.student_id.lower() == sid and n.created_at >= cutoff_iso:
                if n.type == type and (n.title.strip().lower() == clean_title.lower() or n.message.strip().lower() == clean_msg.lower()):
                    return None
                if activity_id and n.activity_id == str(activity_id):
                    return None
                if proposal_id and n.proposal_id == str(proposal_id):
                    return None
                if path_id and n.path_id == path_id and n.type == type:
                    return None

>>>>>>> origin/feature/chatbots
        record = NotificationRecord(
            student_id=sid,
            path_id=path_id,
            activity_id=str(activity_id) if activity_id is not None else None,
            proposal_id=str(proposal_id) if proposal_id is not None else None,
            type=type,
            severity=severity,
<<<<<<< HEAD
            title=title,
            message=message,
=======
            title=clean_title,
            message=clean_msg,
>>>>>>> origin/feature/chatbots
            action_url=action_url,
            metadata=metadata or {}
        )

        self._memory_store[record.notification_id] = record

        if self.db is not None:
            try:
<<<<<<< HEAD
                await self.db.notifications.insert_one(record.model_dump())
=======
                dump = record.model_dump()
                await self.db.notifications.insert_one(dump)
>>>>>>> origin/feature/chatbots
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
<<<<<<< HEAD
        Retrieves notifications for a student, returning the list and unread count.
=======
        Retrieves notifications for a student, returning deduplicated items and unread count.
>>>>>>> origin/feature/chatbots
        """
        sid = (student_id or "").strip().lower()
        notifs: List[NotificationRecord] = []

<<<<<<< HEAD
        # Step 1: Try reading the student's notifications from MongoDB (newest first).
        if self.db is not None:
            try:
                query: Dict[str, Any] = {"student_id": sid}
                if unread_only:
                    query["is_read"] = False
                cursor = self.db.notifications.find(query).sort("created_at", -1).limit(limit)
=======
        if self.db is not None:
            try:
                query: Dict[str, Any] = {
                    "$or": [
                        {"student_id": sid},
                        {"student_id": {"$regex": f"^{re.escape(sid)}$", "$options": "i"}}
                    ]
                }
                if unread_only:
                    query["is_read"] = False
                cursor = self.db.notifications.find(query).sort("created_at", -1).limit(max(limit * 2, 100))
>>>>>>> origin/feature/chatbots
                async for doc in cursor:
                    doc.pop("_id", None)
                    notifs.append(NotificationRecord.model_validate(doc))
            except Exception as e:
                print(f"[NotificationService Query Notice] {e}")

<<<<<<< HEAD
        # Step 2: Fall back to the in-memory store if MongoDB returned nothing or is disconnected.
        if not notifs:
            mem_list = [
                n for n in self._memory_store.values()
                if n.student_id == sid and (not unread_only or not n.is_read)
            ]
            mem_list.sort(key=lambda x: x.created_at, reverse=True)
            notifs = mem_list[:limit]

        unread_count = sum(1 for n in notifs if not n.is_read)
=======
        # Merge any memory store notifications that match
        mem_list = [
            n for n in self._memory_store.values()
            if (not sid or n.student_id.lower() == sid) and (not unread_only or not n.is_read)
        ]
        mem_ids = {n.notification_id for n in notifs}
        for m in mem_list:
            if m.notification_id not in mem_ids:
                notifs.append(m)

        notifs.sort(key=lambda x: x.created_at, reverse=True)

        # Collapse duplicate notifications (e.g. repeated "Academic Route Selected")
        seen_keys = set()
        unique_notifs: List[NotificationRecord] = []
        for n in notifs:
            t_str = n.type.value if hasattr(n.type, "value") else str(n.type)
            key = (t_str, n.title.strip().lower(), (n.activity_id or ""), (n.proposal_id or ""))
            if key not in seen_keys:
                seen_keys.add(key)
                unique_notifs.append(n)

        # Format output items with both schema conventions (id, desc, unread, etc.)
        formatted_list = []
        for n in unique_notifs[:limit]:
            dump = n.model_dump()
            dump["id"] = dump.get("notification_id")
            dump["unread"] = not dump.get("is_read", False)
            dump["desc"] = dump.get("message", "")
            dump["time"] = dump.get("created_at", "")
            formatted_list.append(dump)

        unread_count = sum(1 for n in formatted_list if n.get("unread", False))
>>>>>>> origin/feature/chatbots

        return {
            "student_id": sid,
            "unread_count": unread_count,
<<<<<<< HEAD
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
=======
            "total_count": len(formatted_list),
            "notifications": formatted_list
        }

    async def mark_as_read(self, notification_id: str, student_id: Optional[str] = None) -> bool:
        """Marks a single notification as read in both memory and MongoDB."""
        sid = (student_id or "").strip().lower() if student_id else None
        now_iso = datetime.now(timezone.utc).isoformat()
        marked = False

        # 1. Update in memory
        for k, n in list(self._memory_store.items()):
            if (n.notification_id == notification_id or getattr(n, "id", None) == notification_id or k == notification_id):
                if not sid or n.student_id.lower() == sid:
                    n.is_read = True
                    n.read_at = now_iso
                    marked = True

        # 2. Update in MongoDB
        if self.db is not None:
            try:
                from bson import ObjectId
                or_filters: List[Dict[str, Any]] = [
                    {"notification_id": notification_id},
                    {"id": notification_id}
                ]
                try:
                    if ObjectId.is_valid(notification_id):
                        or_filters.append({"_id": ObjectId(notification_id)})
                except Exception:
                    pass

                query: Dict[str, Any] = {"$or": or_filters}
                if sid:
                    query = {
                        "$and": [
                            {"$or": or_filters},
                            {"$or": [
                                {"student_id": sid},
                                {"student_id": {"$regex": f"^{re.escape(sid)}$", "$options": "i"}}
                            ]}
                        ]
                    }

>>>>>>> origin/feature/chatbots
                res = await self.db.notifications.update_one(
                    query,
                    {"$set": {"is_read": True, "read_at": now_iso}}
                )
<<<<<<< HEAD
                return res.modified_count > 0
            except Exception as e:
                print(f"[NotificationService Update Notice] {e}")

        return False

    async def mark_all_as_read(self, student_id: str) -> int:
        """Marks all notifications for a student as read."""
=======
                if res.modified_count > 0 or res.matched_count > 0:
                    marked = True
            except Exception as e:
                print(f"[NotificationService Update Notice] {e}")

        return marked

    async def mark_all_as_read(self, student_id: str) -> int:
        """Marks all notifications for a student as read in both memory and MongoDB."""
>>>>>>> origin/feature/chatbots
        sid = (student_id or "").strip().lower()
        now_iso = datetime.now(timezone.utc).isoformat()
        count = 0

        for n in self._memory_store.values():
<<<<<<< HEAD
            if n.student_id == sid and not n.is_read:
=======
            if (not sid or n.student_id.lower() == sid) and not n.is_read:
>>>>>>> origin/feature/chatbots
                n.is_read = True
                n.read_at = now_iso
                count += 1

        if self.db is not None:
            try:
<<<<<<< HEAD
                res = await self.db.notifications.update_many(
                    {"student_id": sid, "is_read": False},
=======
                query: Dict[str, Any] = {"is_read": False}
                if sid:
                    query["$or"] = [
                        {"student_id": sid},
                        {"student_id": {"$regex": f"^{re.escape(sid)}$", "$options": "i"}}
                    ]

                res = await self.db.notifications.update_many(
                    query,
>>>>>>> origin/feature/chatbots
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
<<<<<<< HEAD
        if not progress_doc:
            return emitted

        # 1. Pending Replan Proposal Reminder
        if progress_doc.pending_replan_proposal:
=======
        if not progress_doc and not roadmap_data:
            return emitted

        # 1. Pending Replan Proposal Reminder
        if progress_doc and getattr(progress_doc, "pending_replan_proposal", None):
>>>>>>> origin/feature/chatbots
            prop = progress_doc.pending_replan_proposal
            n = await self.create_notification(
                student_id=student_id,
                path_id=path_id,
<<<<<<< HEAD
                proposal_id=prop.proposal_id,
                type=NotificationType.REPLAN_PROPOSAL_PENDING,
                severity=NotificationSeverity.WARNING,
                title="Academic Detour Proposal Awaiting Review",
                message=f"Circumstance update ({prop.trigger_rationale}) warrants an updated route. Review side-by-side comparison.",
                action_url=f"/dashboard?replan={prop.proposal_id}"
=======
                proposal_id=getattr(prop, "proposal_id", "prop_1"),
                type=NotificationType.REPLAN_PROPOSAL_PENDING,
                severity=NotificationSeverity.WARNING,
                title="Academic Detour Proposal Awaiting Review",
                message=f"Circumstance update ({getattr(prop, 'trigger_rationale', 'Course adjustment')}) warrants an updated route. Review side-by-side comparison.",
                action_url=f"/dashboard?replan={getattr(prop, 'proposal_id', '')}"
>>>>>>> origin/feature/chatbots
            )
            if n:
                emitted.append(n)

        # 2. Blocked Activities Warning
<<<<<<< HEAD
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
=======
        if progress_doc and getattr(progress_doc, "navigation_state", None):
            nav = progress_doc.navigation_state
            blocked_acts = getattr(getattr(nav, "current_position", None), "activities_blocked", []) or []
            if len(blocked_acts) > 0:
                top_blocked = blocked_acts[0]
                n = await self.create_notification(
                    student_id=student_id,
                    path_id=path_id,
                    activity_id=top_blocked.get("activity_id"),
                    type=NotificationType.BLOCKED_PREREQUISITE,
                    severity=NotificationSeverity.WARNING,
                    title="Activity Prerequisite Blocked",
                    message=f"'{top_blocked.get('title', 'Next step')}' is blocked pending completion of prerequisite step(s).",
                    action_url=f"/dashboard?step={top_blocked.get('activity_id', '')}"
                )
                if n:
                    emitted.append(n)

            # 3. Next Recommended Activity Reminder
            fut = getattr(nav, "future_position", None)
            if fut and getattr(fut, "next_recommended_activity_id", None) and getattr(fut, "next_recommended_activity_title", None):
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
        if progress_doc and getattr(progress_doc, "profile_tracking", None):
            tests = getattr(progress_doc.profile_tracking, "standardized_tests", []) or []
            for test in tests:
                t_type = getattr(test, "test_type", None) or (test.get("test_type") if isinstance(test, dict) else None)
                retake = getattr(test, "retake_planned", False) or (test.get("retake_planned", False) if isinstance(test, dict) else False)
                if t_type == "SAT" and retake:
                    n = await self.create_notification(
                        student_id=student_id,
                        path_id=path_id,
                        type=NotificationType.TEST_REMINDER,
                        severity=NotificationSeverity.INFO,
                        title="Digital SAT Retake Sprint Active",
                        message="SAT retake preparation in progress. Complete official practice tests and diagnostic drill sets.",
                        action_url="/dashboard?tab=academic"
                    )
                    if n:
                        emitted.append(n)

            # 5. University Application Deadlines
            apps = getattr(progress_doc.profile_tracking, "university_applications", []) or []
            for app in apps:
                sub_status = getattr(app, "submission_status", None) or (app.get("submission_status") if isinstance(app, dict) else None)
                d_round = getattr(app, "deadline_round", "regular_decision") or (app.get("deadline_round", "regular_decision") if isinstance(app, dict) else "regular_decision")
                u_name = getattr(app, "university_name", "Target University") or (app.get("university_name", "Target University") if isinstance(app, dict) else "Target University")
                d_date = getattr(app, "deadline_date", "2026-11-30") or (app.get("deadline_date", "2026-11-30") if isinstance(app, dict) else "2026-11-30")
                if sub_status == "NOT_SUBMITTED":
                    round_display = str(d_round).replace("_", " ").title()
                    n = await self.create_notification(
                        student_id=student_id,
                        path_id=path_id,
                        type=NotificationType.APPLICATION_DEADLINE,
                        severity=NotificationSeverity.WARNING,
                        title=f"Application Deadline Notice: {u_name}",
                        message=f"{round_display} deadline on {d_date}. Ensure Common App essays, counselor recommendations, and transcripts are submitted.",
                        action_url="/dashboard?tab=admissions"
                    )
                    if n:
                        emitted.append(n)

        # 6. Real Roadmap Steps Deadlines & Active Milestone Check
        if roadmap_data and isinstance(roadmap_data, dict):
            steps = roadmap_data.get("steps") or []
            for s in steps:
                s_id = str(s.get("step_id") or s.get("id") or "")
                s_title = s.get("title") or s.get("name") or ""
                s_month = s.get("month") or s.get("academic_stage") or ""
                title_lower = s_title.lower()

                # University Application / Admissions Milestone
                if any(k in title_lower for k in ["application", "admission", "dossier", "submission"]) and not any(k in title_lower for k in ["fee", "portal account"]):
                    n = await self.create_notification(
                        student_id=student_id,
                        path_id=path_id,
                        activity_id=s_id,
                        type=NotificationType.APPLICATION_DEADLINE,
                        severity=NotificationSeverity.WARNING,
                        title=f"Application Milestone: Step {s_id}",
                        message=f"{s_title} ({s_month}). Ensure required essays, recommendations, and official dossier files are finalized.",
                        action_url=f"/dashboard?step={s_id}"
                    )
                    if n:
                        emitted.append(n)

                # Standardized Test & Academic Sprint Milestone
                elif any(k in title_lower for k in ["sat", "act", "ielts", "toefl", "board exam", "exam routine"]):
                    n = await self.create_notification(
                        student_id=student_id,
                        path_id=path_id,
                        activity_id=s_id,
                        type=NotificationType.TEST_REMINDER,
                        severity=NotificationSeverity.INFO,
                        title=f"Standardized Test Preparation: Step {s_id}",
                        message=f"{s_title}. Practice diagnostic mock tests and complete target subject drills.",
                        action_url=f"/dashboard?step={s_id}"
                    )
                    if n:
                        emitted.append(n)
>>>>>>> origin/feature/chatbots

        return emitted


notification_service = NotificationService()
