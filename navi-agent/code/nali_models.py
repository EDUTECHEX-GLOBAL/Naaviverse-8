"""
=============================================================================
NAAVIVERSE ADAPTIVE LEARNING INTELLIGENCE (NALI) – DATA MODELS
=============================================================================
Defines Pydantic schemas for all 9 NALI MongoDB collections, algorithm
parameters, step intelligence classification, and API request/response DTOs.
=============================================================================
"""

import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class StepIntelligenceType(str, Enum):
    SUBJECT_LEARNING = "subject_learning"
    TOPIC_PRACTICE = "topic_practice"
    SKILL_DEVELOPMENT = "skill_development"
    ENTRANCE_EXAM_PREP = "entrance_exam_prep"
    PROJECT_PRACTICAL = "project_practical"
    DOCUMENT_PREP = "document_prep"
    UNIVERSITY_APPLICATION = "university_application"
    INTERVIEW_PREP = "interview_prep"
    NON_LEARNING_ADMIN = "non_learning_admin"
    NON_ACADEMIC_COUNSELLING = "non_academic_counselling"


class AssessmentMode(str, Enum):
    DIAGNOSTIC = "diagnostic"
    PRACTICE = "practice"
    REASSESSMENT = "reassessment"
    RETENTION = "retention"


class AssessmentStatus(str, Enum):
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    EXPIRED = "expired"


class ContentStatus(str, Enum):
    DRAFT = "draft"
    APPROVED = "approved"
    ARCHIVED = "archived"
    RETIRED = "retired"


class MasteryStatus(str, Enum):
    GAP = "gap"
    DEVELOPING = "developing"
    MASTERED = "mastered"


class InterventionStatus(str, Enum):
    ASSIGNED = "assigned"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"


class DifficultyTier(str, Enum):
    EASY = "easy"
    MEDIUM = "medium"
    HARD = "hard"


class QuestionType(str, Enum):
    MCQ = "mcq"
    SHORT = "short"
    RUBRIC = "rubric"


# ─── MONGODB DOCUMENT MODELS ────────────────────────────────────────────────

class CurriculumObjective(BaseModel):
    objective_id: str = Field(default_factory=lambda: f"obj_{uuid.uuid4().hex[:10]}")
    curriculum: str
    grade: str
    subject: str
    unit: str = "General"
    title: str
    domain: str = "academic"
    skill_ids: List[str] = Field(default_factory=list)
    content_version: int = 1
    status: ContentStatus = ContentStatus.DRAFT
    approved_by: Optional[str] = None
    created_at: str = Field(default_factory=_utc_now_iso)


class SkillNode(BaseModel):
    skill_id: str
    name: str
    domain: str = "academic"  # academic | practical | jobs
    curriculum_tags: List[str] = Field(default_factory=list)
    prerequisite_skill_ids: List[str] = Field(default_factory=list)
    bloom_level: str = "apply"
    remediation_steps: List[str] = Field(default_factory=list)
    content_version: int = 1
    status: ContentStatus = ContentStatus.DRAFT
    approved_by: Optional[str] = None
    created_at: str = Field(default_factory=_utc_now_iso)


class QuestionItem(BaseModel):
    question_id: str = Field(default_factory=lambda: f"q_{uuid.uuid4().hex[:10]}")
    skill_ids: List[str] = Field(default_factory=list)
    q_matrix: Dict[str, float] = Field(default_factory=dict)
    curriculum: str
    grade: str
    subject: str
    domain: str = "academic"
    question_type: QuestionType = QuestionType.MCQ
    prompt: str
    options: List[str] = Field(default_factory=list)
    correct_answer: str
    explanation: str = ""
    distractor_error_codes: Dict[str, str] = Field(default_factory=dict)
    difficulty_tier: DifficultyTier = DifficultyTier.MEDIUM
    irt_a: Optional[float] = None
    irt_b: Optional[float] = None
    response_count: int = 0
    calibration_status: str = "uncalibrated"
    quality_status: str = "verified"
    difficulty_estimate: Optional[float] = None
    discrimination_estimate: Optional[float] = None
    exposure_count: int = 0
    last_calibrated_at: Optional[str] = None
    calibration_version: Optional[str] = None
    content_version: int = 1
    status: ContentStatus = ContentStatus.DRAFT
    approved_by: Optional[str] = None
    created_at: str = Field(default_factory=_utc_now_iso)


class NALIAssessmentSession(BaseModel):
    assessment_id: str = Field(default_factory=lambda: f"assess_{uuid.uuid4().hex[:10]}")
    student_email: str
    path_id: str
    path_version: int = 1
    activity_id: str
    canonical_step_id: str
    curriculum: str = "General"
    grade: str = "General"
    subject: str = "General"
    domain: str = "academic"
    mode: AssessmentMode = AssessmentMode.DIAGNOSTIC
    status: AssessmentStatus = AssessmentStatus.IN_PROGRESS
    expires_at: str
    target_skill_ids: List[str] = Field(default_factory=list)
    selected_question_ids: List[str] = Field(default_factory=list)
    answered_question_ids: List[str] = Field(default_factory=list)
    selection_log: List[Dict[str, Any]] = Field(default_factory=list)
    current_difficulty: DifficultyTier = DifficultyTier.EASY
    max_items: int = 6
    correct_count: int = 0
    theta_est: Optional[float] = None
    readiness_passed: Optional[bool] = None
    intervention_id: Optional[str] = None
    model_version: str = "bkt_staircase_v1"
    policy_version: str = "readiness_v1"
    idempotency_key: str
    created_at: str = Field(default_factory=_utc_now_iso)
    completed_at: Optional[str] = None


class NALIAttemptRecord(BaseModel):
    attempt_id: str = Field(default_factory=lambda: f"att_{uuid.uuid4().hex[:10]}")
    assessment_id: str
    student_email: str
    question_id: str
    skill_ids: List[str] = Field(default_factory=list)
    objective_ids: List[str] = Field(default_factory=list)
    selected_option: str
    is_correct: bool
    difficulty_tier: str = "medium"
    distractor_selected: Optional[str] = None
    latency_ms: int = 0
    hint_used: bool = False
    error_code: Optional[str] = None
    attempt_number: int = 1
    assessment_mode: str = "diagnostic"
    curriculum: str = "General"
    grade: str = "General"
    assessment_version: int = 1
    question_version: int = 1
    is_valid_attempt: bool = True
    validation_flags: List[str] = Field(default_factory=list)
    idempotency_key: str
    created_at: str = Field(default_factory=_utc_now_iso)


class SkillMasteryRecord(BaseModel):
    student_email: str
    skill_id: str
    skill_name: str = ""
    curriculum: str = "General"
    grade: str = "General"
    subject: str = "General"
    domain: str = "academic"
    mastery_prob: float = 0.30
    last_assessed_mastery: Optional[float] = None
    confidence: float = 0.0
    evidence_count: int = 0
    stability_days: float = 14.0
    last_assessed_at: str = Field(default_factory=_utc_now_iso)
    retention_due_at: Optional[str] = None
    status: MasteryStatus = MasteryStatus.DEVELOPING
    active_misconceptions: List[Dict[str, Any]] = Field(default_factory=list)
    resolved_misconceptions: List[str] = Field(default_factory=list)
    gap_reappearance_count: int = 0
    state_history: List[Dict[str, Any]] = Field(default_factory=list)
    model_version: str = "bkt_staircase_v1"
    updated_at: str = Field(default_factory=_utc_now_iso)


class NALIInterventionRecord(BaseModel):
    intervention_id: str = Field(default_factory=lambda: f"intv_{uuid.uuid4().hex[:10]}")
    student_email: str
    path_id: str
    canonical_step_id: str
    target_skill_ids: List[str] = Field(default_factory=list)
    root_cause_skill_ids: List[str] = Field(default_factory=list)
    intervention_type: str = "concept_remediation"
    preferred_format: str = "interactive_practice"
    budget_tier: str = "free"
    plan_steps: List[Dict[str, Any]] = Field(default_factory=list)
    recommended_resource_ids: List[str] = Field(default_factory=list)
    marketplace_recommendations: List[Dict[str, Any]] = Field(default_factory=list)
    status: InterventionStatus = InterventionStatus.ASSIGNED
    pre_mastery: Dict[str, float] = Field(default_factory=dict)
    post_mastery: Optional[Dict[str, float]] = None
    time_spent_mins: int = 0
    idempotency_key: str
    created_at: str = Field(default_factory=_utc_now_iso)
    completed_at: Optional[str] = None


class NALIReflectionRecord(BaseModel):
    reflection_id: str = Field(default_factory=lambda: f"refl_{uuid.uuid4().hex[:10]}")
    intervention_id: Optional[str] = None
    assessment_id: str
    student_email: str
    curriculum: str = "General"
    grade: str = "General"
    subject: str = "General"
    domain: str = "academic"
    diagnosis_quality: float = 0.0
    learning_delta: float = 0.0
    retention_delta: Optional[float] = None
    retention_outcome: Optional[str] = None
    assessment_mode: str = "diagnostic"
    gap_reappeared: bool = False
    initial_mastery: Optional[Dict[str, float]] = None
    resource_effectiveness: Optional[float] = None
    failed_intervention: bool = False
    evidence_limitations: List[str] = Field(default_factory=list)
    recommended_resource_ids: List[str] = Field(default_factory=list)
    difficulty_progression: List[str] = Field(default_factory=list)
    misconceptions_resolved_count: int = 0
    assessment_confidence: Optional[float] = None
    question_quality_flags: List[str] = Field(default_factory=list)
    model_version: str = "bkt_staircase_v1"
    policy_version: str = "readiness_v1"
    created_at: str = Field(default_factory=_utc_now_iso)


class NALIPolicyConfig(BaseModel):
    policy_version: str = "readiness_v1"
    readiness_mastery_threshold: float = 0.75
    readiness_confidence_threshold: float = 0.50
    bkt_defaults: Dict[str, float] = Field(
        default_factory=lambda: {
            "p_init": 0.30,
            "p_transit": 0.15,
            "p_slip": 0.10,
            "p_guess": 0.20,
        }
    )
    irt_min_responses_per_item: int = 100
    irt_min_distinct_students: int = 30
    irt_min_p_value: float = 0.05
    irt_max_p_value: float = 0.95
    irt_max_exposure_soft_cap: int = 50
    misconception_min_occurrences: int = 2
    prereq_prior_weight: float = 0.35
    retention_baseline_prob: float = 0.30
    retention_grace_days: float = 1.0
    hint_guess_boost: float = 0.25
    hint_slip_penalty: float = 0.12
    difficulty_bkt_modifiers: Dict[str, Dict[str, float]] = Field(
        default_factory=lambda: {
            "easy": {"slip_delta": -0.02, "guess_delta": 0.05, "transit_mult": 0.9},
            "medium": {"slip_delta": 0.0, "guess_delta": 0.0, "transit_mult": 1.0},
            "hard": {"slip_delta": 0.08, "guess_delta": -0.05, "transit_mult": 1.15},
        }
    )
    auto_verify_enabled_types: List[str] = Field(default_factory=list)
    active: bool = True
    approved_by: str = "system_init"
    created_at: str = Field(default_factory=_utc_now_iso)


# ─── API REQUEST / RESPONSE SCHEMAS ─────────────────────────────────────────

class StepClassifyRequest(BaseModel):
    path_id: str = "default"
    step_id: str
    title: str
    description: str = ""
    category: str = "academic"
    sub_segment: str = ""
    curriculum: str = ""
    grade: str = ""
    subject: str = ""


class StepClassifyResponse(BaseModel):
    step_intelligence_type: StepIntelligenceType
    assessment_enabled: bool
    mastery_scoring_enabled: bool
    human_review_required: bool
    required_evidence_types: List[str] = Field(default_factory=list)
    learning_objective_ids: List[str] = Field(default_factory=list)
    skill_ids: List[str] = Field(default_factory=list)
    resolved_curriculum: str = "General"
    resolved_grade: str = "General"
    resolved_subject: str = "General"
    assessment_unavailable_reason: Optional[str] = None
    policy_version: str = "readiness_v1"


class AssessmentStartRequest(BaseModel):
    path_id: str
    path_version: int = 1
    activity_id: str
    canonical_step_id: Optional[str] = None
    mode: AssessmentMode = AssessmentMode.DIAGNOSTIC
    intervention_id: Optional[str] = None
    curriculum: Optional[str] = None
    grade: Optional[str] = None
    subject: Optional[str] = None
    idempotency_key: str


class AssessmentAnswerRequest(BaseModel):
    question_id: str
    selected_option: str
    latency_ms: int = 0
    hint_used: bool = False
    idempotency_key: str


class InterventionGenerateRequest(BaseModel):
    path_id: str
    canonical_step_id: str
    gap_skill_ids: List[str] = Field(default_factory=list)
    budget_tier: str = "free"
    preferred_format: str = "interactive_practice"
    idempotency_key: str


class InterventionCompleteRequest(BaseModel):
    completed_resource_ids: List[str] = Field(default_factory=list)
    time_spent_mins: int = 0
    idempotency_key: str
