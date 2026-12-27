"""
=============================================================================
NAAVI STUDENT PROGRESS & ADAPTIVE REPLANNING DATA MODELS (PHASE 2.3)
=============================================================================
Defines standard progress tracking, navigation-style current/future positioning,
performance records, and route versioning schemas.
=============================================================================
"""

import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional, Set, Tuple, Union
from pydantic import BaseModel, Field


# ─── ENUMS ───────────────────────────────────────────────────────────────────

# Status lifecycle for each academic step/activity in a student's journey.
class ActivityStatus(str, Enum):
    NOT_STARTED = "NOT_STARTED"
    IN_PROGRESS = "IN_PROGRESS"
    BLOCKED = "BLOCKED"
    COMPLETED = "COMPLETED"
    SKIPPED_WITH_APPROVAL = "SKIPPED_WITH_APPROVAL"
    NEEDS_REVIEW = "NEEDS_REVIEW"


# Supported document/proof types a student can attach to verify completion.
class EvidenceType(str, Enum):
    TRANSCRIPT = "transcript"
    SCORE_REPORT = "score_report"
    PORTFOLIO_LINK = "portfolio_link"
    CERTIFICATE = "certificate"
    COUNSELOR_ATTESTATION = "counselor_attestation"
    ASSESSMENT_REPORT = "assessment_report"
    OTHER = "other"


# Real-world events (score drop, deadline missed, budget change) that trigger route replanning.
class ReplanTriggerType(str, Enum):
    ACADEMIC_PERFORMANCE_DROP = "academic_performance_drop"
    ACADEMIC_PERFORMANCE_RISE = "academic_performance_rise"
    SAT_SCORE_LOWER_THAN_TARGET = "sat_score_lower_than_target"
    SAT_RETAKE_SCHEDULED = "sat_retake_scheduled"
    MISSED_SAT_ACT = "missed_sat_act"
    LOW_EXAM_SCORES = "low_exam_scores"
    ENGLISH_TEST_DELAYED = "english_test_delayed"
    MISSED_APPLICATION_DEADLINE = "missed_application_deadline"
    EARLY_TO_REGULAR_DECISION = "early_to_regular_decision"
    BUDGET_REDUCTION = "budget_reduction"
    STUDY_HOURS_REDUCTION = "study_hours_reduction"
    STUDY_HOURS_INCREASE = "study_hours_increase"
    TARGET_UNIVERSITY_CHANGED = "target_university_changed"
    UNIVERSITY_POLICY_CHANGED = "university_policy_changed"
    MANUAL_STUDENT_REQUEST = "manual_student_request"
    PREREQUISITE_BLOCKED = "prerequisite_blocked"
    INSUFFICIENT_FINANCIAL_PREP = "insufficient_financial_prep"
    MISSING_DOCUMENTS = "missing_documents"
    UNIVERSITY_ELIGIBILITY_CHANGED = "university_eligibility_changed"


# Separates self-reported student completions from counselor/admin-verified completions.
class VerificationState(str, Enum):
    STUDENT_REPORTED = "student_reported"
    VERIFIED_EVIDENCE = "verified_evidence"
    SYSTEM_GENERATED = "system_generated"
    MISSING_INFORMATION = "missing_information"


# ─── CORE PROGRESS DATA STRUCTURES ──────────────────────────────────────────

# Stores one uploaded proof item (transcript, score report, certificate, etc.) for a step.
class ActivityEvidenceReference(BaseModel):
    evidence_id: str = Field(default_factory=lambda: f"ev_{uuid.uuid4().hex[:8]}")
    evidence_type: EvidenceType = EvidenceType.OTHER
    title: str
    url_or_hash: str
    uploaded_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    verified_by_counselor: bool = False
    source: str = "student"  # "student" | "counselor" | "nali" | "system"
    metadata: Dict[str, Any] = Field(default_factory=dict)


class ActivityProgressRecord(BaseModel):
    """
    Individual tracking record for a single academic activity in a pathway.
    """
    activity_id: str
    route_id: Optional[str] = None
    activity_title: str = ""
    academic_stage: str = ""
    is_mandatory: bool = True
    status: ActivityStatus = ActivityStatus.NOT_STARTED

    start_date: Optional[str] = None
    completion_date: Optional[str] = None
    actual_time_spent_hours: float = 0.0

    student_notes: str = ""
    uploaded_evidence: List[ActivityEvidenceReference] = Field(default_factory=list)
    student_reported_outcome: Optional[str] = None
    assessment_scores: Optional[Dict[str, Any]] = None

    verification_state: VerificationState = VerificationState.STUDENT_REPORTED
    is_prerequisite_satisfied: bool = True
    blocked_by_activity_ids: List[str] = Field(default_factory=list)
    canonical_step_id: Optional[str] = None
    step_weight: float = 1.0
    weight_source: str = "immediate_milestone_min"  # "effort_hours" | "duration_derived" | "immediate_milestone_min"
    waiver_approved: bool = False
    last_event_id: Optional[str] = None
    last_updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# Academic exam mark record (e.g., Class 11 Term 1) tracked inside the student's profile.
class SubjectExamResult(BaseModel):
    subject: str
    academic_term: str  # e.g. "Class 11 Term 1", "Class 11 Finals", "Class 12 Pre-Boards"
    marks_obtained: float
    max_marks: float = 100.0
    percentage: float = 0.0
    verification_state: VerificationState = VerificationState.STUDENT_REPORTED
    exam_date: Optional[str] = None


# Standardized test score record (SAT, IELTS, TOEFL) used for readiness and replanning checks.
class StandardizedTestScore(BaseModel):
    test_type: str  # "SAT", "IELTS", "TOEFL"
    test_date: Optional[str] = None
    total_score: float
    section_breakdown: Dict[str, float] = Field(default_factory=dict)
    is_official_report: bool = False
    verification_state: VerificationState = VerificationState.STUDENT_REPORTED
    retake_planned: bool = False
    next_planned_date: Optional[str] = None


# Tracks application, admission, I-20, and F-1 visa milestones per target university.
class UniversityApplicationRecord(BaseModel):
    university_name: str
    intended_major: str = "Computer Science"
    deadline_round: str = "regular_decision"  # "early_action", "early_decision", "regular_decision"
    deadline_date: str = "2026-11-30"
    application_portal: str = "Common Application"  # "Common App", "UC Portal"
    submission_status: str = "NOT_SUBMITTED"  # "NOT_SUBMITTED", "SUBMITTED", "ACCEPTED", "DEFERRED", "WAITLISTED", "REJECTED"
    submission_date: Optional[str] = None
    decision_date: Optional[str] = None
    offer_accepted: bool = False
    i20_received: bool = False
    visa_approved: bool = False


class AcademicProfileTracking(BaseModel):
    """
    Continuous student academic profile tracking containing actual performance signals.
    """
    current_grade: int = 11
    education_board: str = "CBSE"
    stream: str = "Science (PCM + Computer Science)"
    
    cbse_subject_scores: List[SubjectExamResult] = Field(default_factory=list)
    strong_subjects: List[str] = Field(default_factory=lambda: ["Mathematics", "Computer Science"])
    weak_subjects: List[str] = Field(default_factory=list)

    standardized_tests: List[StandardizedTestScore] = Field(default_factory=list)
    extracurricular_milestones: List[Dict[str, Any]] = Field(default_factory=list)
    software_projects_portfolio: List[Dict[str, Any]] = Field(default_factory=list)
    university_applications: List[UniversityApplicationRecord] = Field(default_factory=list)

    weekly_study_availability_hours: float = 20.0
    available_financial_budget_tier: str = "standard"  # "low_cost", "moderate", "standard"
    fee_waivers_needed: bool = False

    last_profile_sync: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# ─── NAVIGATION POSITIONING ──────────────────────────────────────────────────

class CurrentStudentPosition(BaseModel):
    """
    Navigation-style Current Position (where the student is right now).
    """
    current_grade: int = 11
    current_stage: str = "Phase 1: Student Profile and Academic Assessment"
    active_activity: Optional[Dict[str, Any]] = None
    completed_activities: List[Dict[str, Any]] = Field(default_factory=list)
    upcoming_activities: List[Dict[str, Any]] = Field(default_factory=list)
    blocked_activities: List[Dict[str, Any]] = Field(default_factory=list)

    last_completed_activity_id: Optional[str] = None
    last_completed_activity_title: Optional[str] = None
    last_completed_at: Optional[str] = None

    activities_in_progress: List[Dict[str, Any]] = Field(default_factory=list)
    activities_blocked: List[Dict[str, Any]] = Field(default_factory=list)
    activities_ready_to_start: List[Dict[str, Any]] = Field(default_factory=list)

    current_academic_phase: str = "Phase 1: Student Profile and Academic Assessment"
    total_activities_count: int = 0
    completed_activities_count: int = 0
    mandatory_activities_count: int = 0
    completed_mandatory_count: int = 0
    overall_progress_percentage: float = 0.0
    verified_progress_percentage: float = 0.0
    pending_count: int = 0
    student_reported_completed_count: int = 0
    verified_completed_count: int = 0
    pending_reconciliation_count: int = 0
    total_weight: float = 0.0
    completed_weight: float = 0.0
    verified_weight: float = 0.0
    velocity_weight_per_week: Optional[float] = None
    planned_progress_percentage: float = 0.0
    schedule_performance_index: Optional[float] = None
    schedule_health_status: str = "ON_TRACK"  # "ON_TRACK", "AHEAD", "BEHIND_SCHEDULE", "CRITICAL_DELAY"


class FutureStudentPosition(BaseModel):
    """
    Navigation-style Future Position (what comes next and expected arrival).
    """
    target_destination: str = ""
    estimated_arrival_time: str = ""
    remaining_milestones: List[str] = Field(default_factory=list)

    next_recommended_activity_id: Optional[str] = None
    next_recommended_activity_title: Optional[str] = None
    next_recommended_activity_description: Optional[str] = None
    next_milestone_title: Optional[str] = None

    expected_completion_date: str = ""
    remaining_duration_months: float = 0.0
    planned_remaining_duration_months: float = 0.0
    actual_pace_remaining_months: Optional[float] = None
    actual_pace_eta_date: Optional[str] = None
    eta_status: str = "unavailable"  # "unavailable" | "provisional" | "available"
    eta_reason: str = "Insufficient timed completions (< 2)"
    remaining_mandatory_activities_count: int = 0

    expected_admission_readiness_milestone: str = ""
    expected_admission_date: str = ""

    remaining_visa_and_predeparture_milestones: List[str] = Field(
        default_factory=lambda: [
            "Receive Official Form I-20 and Verify SEVIS ID",
            "Pay SEVIS I-901 Fee and Complete DS-160 Visa Application",
            "Attend US Visa Consular Interview and Obtain F-1 Visa",
            "Finalize Forex Card, Student Health Insurance and Packing Checklist"
        ]
    )


class StudentNavigationState(BaseModel):
    """
    Combined real-time navigation envelope.
    """
    path_id: str
    route_type: str = "standard_balanced"
    current_position: CurrentStudentPosition = Field(default_factory=CurrentStudentPosition)
    future_position: FutureStudentPosition = Field(default_factory=FutureStudentPosition)
    last_calculated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# ─── REPLANNING & ROUTE VERSIONING ───────────────────────────────────────────

# Tracks which steps were kept, added, removed, or rescheduled during an adaptive replan.
class RouteActivityDiff(BaseModel):
    preserved_activity_ids: List[str] = Field(default_factory=list)
    added_activities: List[Dict[str, Any]] = Field(default_factory=list)
    removed_activity_ids: List[str] = Field(default_factory=list)
    rescheduled_activities: List[Dict[str, Any]] = Field(default_factory=list)


class ReplanProposal(BaseModel):
    """
    Proposed dynamic detour / replan generated when circumstances change.
    Requires student preview and confirmation before activation.
    """
    proposal_id: str = Field(default_factory=lambda: f"replan_{uuid.uuid4().hex[:8]}")
    path_id: str
    target_institution: str
    current_route_type: str
    proposed_route_type: str

    trigger_type: ReplanTriggerType
    trigger_rationale: str
    explanation: str

    timeline_delta_months: float = 0.0
    workload_delta_weekly_hours: float = 0.0
    cost_delta_estimate: float = 0.0

    previous_duration_display: str = ""
    proposed_duration_display: str = ""

    diff: RouteActivityDiff = Field(default_factory=RouteActivityDiff)
    proposed_roadmap_data: Dict[str, Any] = Field(default_factory=dict)
    observer_quality_score: float = 95.0
    observer_audit_summary: Union[str, Dict[str, Any]] = ""

    status: str = "PENDING_STUDENT_APPROVAL"  # "PENDING_STUDENT_APPROVAL", "APPROVED", "REJECTED"
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    reviewed_at: Optional[str] = None
    student_decision_notes: Optional[str] = None


class RouteVersionRecord(BaseModel):
    """
    Immutable audit record of an active or historical route version.
    """
    version_id: str = Field(default_factory=lambda: f"ver_{uuid.uuid4().hex[:8]}")
    path_id: str
    version_number: int = 1
    route_type: str
    route_title: str

    trigger_reason: str = "Initial Route Creation"
    profile_snapshot: Dict[str, Any] = Field(default_factory=dict)
    roadmap_snapshot: Dict[str, Any] = Field(default_factory=dict)

    completed_activity_ids_at_switch: List[str] = Field(default_factory=list)
    observer_score: float = 95.0
    approved_by: str = "student"
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class JourneyEventRecord(BaseModel):
    """
    Append-only telemetry event record in naaviagent.journey_events.
    """
    event_id: str
    path_id: str
    student_email: str = "anonymous@naavi.com"
    path_version: int = 1
    activity_id: Optional[str] = None
    event_type: str  # ACTIVITY_STARTED, ACTIVITY_COMPLETED, ACTIVITY_SKIPPED, EVIDENCE_UPLOADED, EVIDENCE_VERIFIED, EVIDENCE_REJECTED, PATH_REGENERATED, PATH_REPLANNED, PATH_PUBLISHED, PATH_ASSIGNED, ADMIN_NOTE_ADDED, JOURNEY_FLAGGED
    previous_status: Optional[str] = None
    new_status: Optional[str] = None
    source: str = "student"  # "student" | "admin" | "system"
    evidence_ref: Optional[str] = None
    idempotency_key: str
    payload: Dict[str, Any] = Field(default_factory=dict)
    applied_to_progress: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    applied_at: Optional[str] = None


class StudentPathAssignmentRecord(BaseModel):
    """
    Authoritative assignment linking a student to a specific published academic path version.
    """
    assignment_id: str = Field(default_factory=lambda: f"asgn_{uuid.uuid4().hex[:10]}")
    student_id: str  # normalized lowercase email
    path_id: str
    assigned_version: int = 1
    assignment_status: str = "active"  # "active" | "completed" | "reassigned"
    assigned_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    assigned_by: str = "admin"
    progress_path_id: str = ""
    academic_category: str = "academics"
    current_coordinate: str = ""
    destination_coordinate: str = ""
    path_title: str = ""


class FullStudentProgressDocument(BaseModel):
    """
    Complete MongoDB persistence document for a student's active pathway.
    """
    path_id: str
    student_email: str = "anonymous@naavi.com"
    active_route_type: str = "standard_balanced"
    current_version_number: int = 1

    navigation_state: StudentNavigationState
    profile_tracking: AcademicProfileTracking = Field(default_factory=AcademicProfileTracking)
    activities_progress: Dict[str, ActivityProgressRecord] = Field(default_factory=dict)
    
    pending_replan_proposal: Optional[ReplanProposal] = None
    pending_reconciliation: List[Dict[str, Any]] = Field(default_factory=list)
    versions_history: List[RouteVersionRecord] = Field(default_factory=list)
    replan_history: List[Dict[str, Any]] = Field(default_factory=list)
    admin_notes: List[Dict[str, Any]] = Field(default_factory=list)
    flagged_for_followup: bool = False
    followup_reason: str = ""

    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
