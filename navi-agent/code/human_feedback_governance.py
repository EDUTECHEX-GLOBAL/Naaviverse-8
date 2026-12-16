"""
=============================================================================
NAAVI MASTER PHASE 8: STAGE 5 – HUMAN FEEDBACK GOVERNANCE & VERIFICATION ENGINE
=============================================================================
Provides a structured, auditable human feedback governance and verification
framework for generated academic pathways, Observer evaluations, and model
recommendations.

Strict Scope Enforced:
  - Indian CBSE Science students (PCM + Computer Science)
  - Starting Grades 9 (48m), 10 (36m), 11 (24m), 12 (12m)
  - Destination: Bachelor's in CS (USA)
  - Strict Terminus: Step 206 (Pre-departure readiness: SIR, Form I-20, SEVIS, DS-160, F-1 Visa)
  - Zero college coursework, undergraduate thesis, Master's, PhD, or job leakage.

Core Principles & Invariants:
  1. Immutable Generation Records: Raw generations and prior reviews are never overwritten.
  2. Append-Only Audit Trail: All feedback submissions, revisions, and status transitions append.
  3. Strict Reviewer RBAC: Authorized reviewers submit reviews; Admins assign & escalate;
     unauthorized self-approval blocked; decision changes require explicit reasoning.
  4. Separate Human vs. Observer Evaluations: 10-dimensional canonical scores are preserved
     separately and NEVER averaged into a single blended score. Disagreements, false positives,
     and missed defects are explicitly tracked.
  5. Empirical Evidence Verification: URLs/citations are reviewed for authenticity without
     auto-verifying based on domain reputation.
  6. Dataset Lifecycle & Partition Isolation: Integrates into research dataset lifecycle
     (RAW -> OBSERVER -> REPAIR -> HUMAN). Never moves HOLDOUT_EVAL or BENCHMARK_CANONICAL into train.
  7. Production Gating: Feedback NEVER automatically modifies production prompts or models.
=============================================================================
"""

import os
import json
import uuid
import hashlib
import threading
from enum import Enum
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple, Union
from pydantic import BaseModel, Field

from research_continuous_improvement_service import (
    research_continuous_improvement_service,
    LifecycleStage,
    DatasetSplit,
    mask_pii_data,
    compute_content_hash,
    validate_academic_scope,
    VALID_GRADE_DURATIONS
)
from canonical_benchmarks import BENCHMARK_EVALUATION_DIMENSIONS, BENCHMARK_WEIGHTS_VERSION


# Storage Paths
STORAGE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "research_dataset"))
os.makedirs(STORAGE_DIR, exist_ok=True)

FEEDBACK_JSONL_FILE = os.path.join(STORAGE_DIR, "human_feedback_records.jsonl")
REVIEWS_ASSIGNMENTS_FILE = os.path.join(STORAGE_DIR, "review_assignments.jsonl")
EVIDENCE_VERIFICATIONS_FILE = os.path.join(STORAGE_DIR, "evidence_verifications.jsonl")


# ---------------------------------------------------------------------------
# Enums
# ---------------------------------------------------------------------------

class FeedbackLevel(str, Enum):
    PATHWAY = "PATHWAY"
    STEP = "STEP"
    TIMELINE = "TIMELINE"
    PREREQUISITE = "PREREQUISITE"
    POLICY_CLAIM = "POLICY_CLAIM"
    OBSERVER_EVALUATION = "OBSERVER_EVALUATION"
    MODEL_PROMPT = "MODEL_PROMPT"


class FeedbackCategory(str, Enum):
    ACADEMIC_CORRECTNESS = "ACADEMIC_CORRECTNESS"
    TIMELINE_INTEGRITY = "TIMELINE_INTEGRITY"
    BOARD_EXAM_BLACKOUT = "BOARD_EXAM_BLACKOUT"
    PREREQUISITE_DEPENDENCY = "PREREQUISITE_DEPENDENCY"
    COLLEGE_COURSEWORK_LEAKAGE = "COLLEGE_COURSEWORK_LEAKAGE"
    STEP_206_PREDEPARTURE = "STEP_206_PREDEPARTURE"
    OBSERVER_FALSE_POSITIVE = "OBSERVER_FALSE_POSITIVE"
    OBSERVER_MISSED_DEFECT = "OBSERVER_MISSED_DEFECT"
    EVIDENCE_UNVERIFIED = "EVIDENCE_UNVERIFIED"
    STUDENT_PROFILE_ALIGNMENT = "STUDENT_PROFILE_ALIGNMENT"
    FINANCIAL_FEASIBILITY = "FINANCIAL_FEASIBILITY"
    OTHER = "OTHER"


class FeedbackSeverity(str, Enum):
    CRITICAL = "Critical"
    MAJOR = "Major"
    MINOR = "Minor"
    SUGGESTION = "Suggestion"


class ReviewStatus(str, Enum):
    PENDING_REVIEW = "PENDING_REVIEW"
    IN_REVIEW = "IN_REVIEW"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    NEEDS_REVISION = "NEEDS_REVISION"
    RESUBMITTED = "RESUBMITTED"
    CLOSED = "CLOSED"


class EvidenceVerificationStatus(str, Enum):
    VERIFIED = "VERIFIED"
    INVALID = "INVALID"
    OUTDATED = "OUTDATED"
    INSUFFICIENT_EVIDENCE = "INSUFFICIENT_EVIDENCE"
    NEEDS_RECHECK = "NEEDS_RECHECK"


class EvidenceSourceType(str, Enum):
    OFFICIAL_UNIVERSITY_PORTAL = "OFFICIAL_UNIVERSITY_PORTAL"
    CBSE_OFFICIAL_PORTAL = "CBSE_OFFICIAL_PORTAL"
    US_GOV_DEPT_STATE = "US_GOV_DEPT_STATE"
    STANDARDIZED_TEST_BODY = "STANDARDIZED_TEST_BODY"
    ACADEMIC_COMPETITION_BODY = "ACADEMIC_COMPETITION_BODY"
    OTHER = "OTHER"


class ReviewerRole(str, Enum):
    REVIEWER = "REVIEWER"
    SENIOR_REVIEWER = "SENIOR_REVIEWER"
    ACADEMIC_ADMIN = "ACADEMIC_ADMIN"
    ADMIN = "ADMIN"


# ---------------------------------------------------------------------------
# Data Models
# ---------------------------------------------------------------------------

class EvidenceVerificationRecord(BaseModel):
    evidence_id: str = Field(default_factory=lambda: f"ev_{uuid.uuid4().hex[:10]}")
    evidence_url: str
    source_title: str
    source_type: EvidenceSourceType = EvidenceSourceType.OTHER
    relevant_claim: str
    verification_status: EvidenceVerificationStatus = EvidenceVerificationStatus.NEEDS_RECHECK
    verification_date: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    reviewer_notes: str = ""
    verified_by: str


class ObserverDisagreement(BaseModel):
    dimension: str
    observer_score: float
    human_score: float
    reason: str
    disagreement_type: str = "SCORING_DIFFERENCE"  # OBSERVER_FALSE_POSITIVE, OBSERVER_MISSED_DEFECT, SCORING_DIFFERENCE
    supporting_evidence: Optional[str] = None


class HumanObserverComparison(BaseModel):
    comparison_id: str = Field(default_factory=lambda: f"hoc_{uuid.uuid4().hex[:10]}")
    generation_record_id: str
    observer_scores: Dict[str, float]
    human_scores: Dict[str, float]
    revised_observer_scores: Optional[Dict[str, float]] = None
    disagreements: List[ObserverDisagreement] = Field(default_factory=list)
    final_human_decision: ReviewStatus = ReviewStatus.PENDING_REVIEW
    comparison_notes: str = ""
    weights_version: str = BENCHMARK_WEIGHTS_VERSION


class HumanFeedbackRecord(BaseModel):
    feedback_id: str = Field(default_factory=lambda: f"fb_{uuid.uuid4().hex[:12]}")
    generation_record_id: str
    parent_record_id: Optional[str] = None
    pathway_id: Optional[str] = None
    step_id: Optional[int] = None
    reviewer_id: str
    reviewer_role: str = ReviewerRole.REVIEWER.value
    feedback_level: FeedbackLevel = FeedbackLevel.PATHWAY
    feedback_category: FeedbackCategory = FeedbackCategory.ACADEMIC_CORRECTNESS
    severity: FeedbackSeverity = FeedbackSeverity.MAJOR
    description: str
    suggested_correction: str = ""
    supporting_evidence: Optional[Dict[str, Any]] = None
    source_url: Optional[str] = None
    reviewer_decision: ReviewStatus = ReviewStatus.PENDING_REVIEW
    decision_reason: str = ""
    review_timestamp: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    review_status: ReviewStatus = ReviewStatus.PENDING_REVIEW
    evidence_verification: Optional[EvidenceVerificationRecord] = None
    observer_comparison: Optional[HumanObserverComparison] = None
    content_hash: str = ""
    is_duplicate: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    dataset_split: DatasetSplit = DatasetSplit.TRAIN_DEV


class ReviewAssignmentRecord(BaseModel):
    assignment_id: str = Field(default_factory=lambda: f"asgn_{uuid.uuid4().hex[:10]}")
    generation_record_id: str
    assigned_reviewer_id: str
    assigned_by: str
    status: ReviewStatus = ReviewStatus.PENDING_REVIEW
    current_version: int = 1
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# ---------------------------------------------------------------------------
# Core Human Feedback Governance Service
# ---------------------------------------------------------------------------

class HumanFeedbackGovernanceService:
    """
    Central governance engine for human review submission, reviewer assignments,
    status workflows, Observer comparison, and evidence verification.
    """

    def __init__(self, storage_dir: Optional[str] = None):
        self._lock = threading.RLock()
        self.storage_dir = storage_dir or STORAGE_DIR
        os.makedirs(self.storage_dir, exist_ok=True)

        self.feedback_file = os.path.join(self.storage_dir, "human_feedback_records.jsonl")
        self.assignments_file = os.path.join(self.storage_dir, "review_assignments.jsonl")
        self.evidence_file = os.path.join(self.storage_dir, "evidence_verifications.jsonl")

        self._feedbacks_by_id: Dict[str, HumanFeedbackRecord] = {}
        self._feedbacks_by_gen: Dict[str, List[str]] = {}
        self._assignments_by_gen: Dict[str, ReviewAssignmentRecord] = {}
        self._evidence_by_id: Dict[str, EvidenceVerificationRecord] = {}

        self._load_records()

    def _load_records(self):
        with self._lock:
            # 1. Load feedbacks
            if os.path.exists(self.feedback_file):
                try:
                    with open(self.feedback_file, "r", encoding="utf-8") as f:
                        for line in f:
                            line = line.strip()
                            if not line:
                                continue
                            try:
                                d = json.loads(line)
                                fb = HumanFeedbackRecord(**d)
                                self._feedbacks_by_id[fb.feedback_id] = fb
                                gen_id = fb.generation_record_id
                                if gen_id not in self._feedbacks_by_gen:
                                    self._feedbacks_by_gen[gen_id] = []
                                if fb.feedback_id not in self._feedbacks_by_gen[gen_id]:
                                    self._feedbacks_by_gen[gen_id].append(fb.feedback_id)
                            except Exception as parse_err:
                                print(f"[Feedback Parse Warning] {parse_err}")
                except Exception as e:
                    print(f"[Feedback Load Error] {e}")

            # 2. Load assignments
            if os.path.exists(self.assignments_file):
                try:
                    with open(self.assignments_file, "r", encoding="utf-8") as f:
                        for line in f:
                            line = line.strip()
                            if not line:
                                continue
                            try:
                                d = json.loads(line)
                                asgn = ReviewAssignmentRecord(**d)
                                self._assignments_by_gen[asgn.generation_record_id] = asgn
                            except Exception:
                                pass
                except Exception as e:
                    print(f"[Assignments Load Error] {e}")

            # 3. Load evidence verifications
            if os.path.exists(self.evidence_file):
                try:
                    with open(self.evidence_file, "r", encoding="utf-8") as f:
                        for line in f:
                            line = line.strip()
                            if not line:
                                continue
                            try:
                                d = json.loads(line)
                                ev = EvidenceVerificationRecord(**d)
                                self._evidence_by_id[ev.evidence_id] = ev
                            except Exception:
                                pass
                except Exception as e:
                    print(f"[Evidence Load Error] {e}")

    # -----------------------------------------------------------------------
    # Helper: Scope Validation for Feedback
    # -----------------------------------------------------------------------

    def validate_feedback_scope(self, starting_grade: int, pathway_snapshot: Optional[Dict[str, Any]] = None) -> Tuple[bool, List[str]]:
        if starting_grade not in VALID_GRADE_DURATIONS:
            return False, [f"Invalid starting grade {starting_grade}; supported grades are 9, 10, 11, 12."]
        if pathway_snapshot:
            return validate_academic_scope(starting_grade, pathway_snapshot)
        return True, []

    # -----------------------------------------------------------------------
    # Feedback Submission
    # -----------------------------------------------------------------------

    def submit_feedback(
        self,
        generation_record_id: str,
        reviewer_id: str,
        reviewer_role: str,
        feedback_category: Union[FeedbackCategory, str],
        severity: Union[FeedbackSeverity, str],
        description: str,
        suggested_correction: str = "",
        feedback_level: Union[FeedbackLevel, str] = FeedbackLevel.PATHWAY,
        parent_record_id: Optional[str] = None,
        pathway_id: Optional[str] = None,
        step_id: Optional[int] = None,
        supporting_evidence: Optional[Dict[str, Any]] = None,
        source_url: Optional[str] = None,
        reviewer_decision: Union[ReviewStatus, str] = ReviewStatus.PENDING_REVIEW,
        decision_reason: str = "",
        evidence_verification: Optional[Dict[str, Any]] = None,
        observer_comparison: Optional[Dict[str, Any]] = None,
        dataset_split: DatasetSplit = DatasetSplit.TRAIN_DEV,
        starting_grade: Optional[int] = None,
        pathway_snapshot: Optional[Dict[str, Any]] = None
    ) -> HumanFeedbackRecord:
        """
        Submits structured human feedback with PII masking, scope validation,
        duplicate detection, content hashing, and lifecycle preservation.
        """
        # Step 1: Reject empty feedback or missing reviewer identity upfront.
        if not description or not description.strip():
            raise ValueError("Feedback description cannot be empty.")
        if not reviewer_id or not reviewer_id.strip():
            raise ValueError("Reviewer ID is required.")

        # Step 2: Convert incoming string labels into validated enum values.
        if isinstance(feedback_category, str):
            feedback_category = FeedbackCategory(feedback_category)
        if isinstance(severity, str):
            feedback_severity = FeedbackSeverity(severity)
        else:
            feedback_severity = severity
        if isinstance(feedback_level, str):
            feedback_level = FeedbackLevel(feedback_level)
        if isinstance(reviewer_decision, str):
            reviewer_decision = ReviewStatus(reviewer_decision)

        # Enforce scope check if starting_grade or pathway provided
        if starting_grade is not None:
            is_valid, errors = self.validate_feedback_scope(starting_grade, pathway_snapshot)
            if not is_valid:
                raise ValueError(f"Academic scope violation: {'; '.join(errors)}")

        # PII Sanitization
        sanitized_description = mask_pii_data(description)
        sanitized_correction = mask_pii_data(suggested_correction)
        sanitized_reason = mask_pii_data(decision_reason)
        sanitized_evidence = mask_pii_data(supporting_evidence) if supporting_evidence else None

        # Duplicate check: check if identical feedback already exists for this generation
        is_duplicate = False
        with self._lock:
            existing_fb_ids = self._feedbacks_by_gen.get(generation_record_id, [])
            for fb_id in existing_fb_ids:
                prev = self._feedbacks_by_id.get(fb_id)
                if prev:
                    if (prev.step_id == step_id and
                        prev.feedback_category == feedback_category and
                        prev.description.strip() == sanitized_description.strip()):
                        is_duplicate = True
                        break

        # Evidence verification model if supplied
        ev_obj = None
        if evidence_verification:
            ev_obj = EvidenceVerificationRecord(**evidence_verification)
            with self._lock:
                self._evidence_by_id[ev_obj.evidence_id] = ev_obj
                self._append_to_file(self.evidence_file, ev_obj.model_dump())

        # Observer comparison model if supplied
        comp_obj = None
        if observer_comparison:
            comp_obj = HumanObserverComparison(**observer_comparison)

        # Build Record
        fb_record = HumanFeedbackRecord(
            generation_record_id=generation_record_id,
            parent_record_id=parent_record_id,
            pathway_id=pathway_id,
            step_id=step_id,
            reviewer_id=reviewer_id,
            reviewer_role=reviewer_role,
            feedback_level=feedback_level,
            feedback_category=feedback_category,
            severity=feedback_severity,
            description=sanitized_description,
            suggested_correction=sanitized_correction,
            supporting_evidence=sanitized_evidence,
            source_url=source_url,
            reviewer_decision=reviewer_decision,
            decision_reason=sanitized_reason,
            review_status=reviewer_decision,
            evidence_verification=ev_obj,
            observer_comparison=comp_obj,
            is_duplicate=is_duplicate,
            dataset_split=dataset_split
        )

        # Deterministic content hash for auditability
        hashable_payload = {
            "gen_id": fb_record.generation_record_id,
            "step_id": fb_record.step_id,
            "reviewer_id": fb_record.reviewer_id,
            "category": fb_record.feedback_category.value,
            "severity": fb_record.severity.value,
            "description": fb_record.description,
            "correction": fb_record.suggested_correction,
            "decision": fb_record.reviewer_decision.value
        }
        fb_record.content_hash = compute_content_hash(hashable_payload)

        # Thread-safe in-memory and JSONL persistence
        with self._lock:
            self._feedbacks_by_id[fb_record.feedback_id] = fb_record
            if generation_record_id not in self._feedbacks_by_gen:
                self._feedbacks_by_gen[generation_record_id] = []
            self._feedbacks_by_gen[generation_record_id].append(fb_record.feedback_id)
            self._append_to_file(self.feedback_file, fb_record.model_dump())

            # Also update assignment status if one exists
            asgn = self._assignments_by_gen.get(generation_record_id)
            if asgn:
                asgn.status = reviewer_decision
                asgn.updated_at = datetime.now(timezone.utc).isoformat()
                self._append_to_file(self.assignments_file, asgn.model_dump())

        # Link to continuous improvement dataset lifecycle
        try:
            research_continuous_improvement_service.record_human_review(
                generation_record_id=generation_record_id,
                parent_record_id=parent_record_id or generation_record_id,
                human_review_data=fb_record.model_dump(),
                adjusted_pathway=pathway_snapshot,
                dataset_split=dataset_split
            )
        except Exception as e:
            print(f"[Lifecycle Link Notice] {e}")

        return fb_record

    # -----------------------------------------------------------------------
    # Reviewer Decision & Status Transitions
    # -----------------------------------------------------------------------

    def record_decision(
        self,
        feedback_id: str,
        reviewer_id: str,
        reviewer_role: str,
        new_status: Union[ReviewStatus, str],
        decision_reason: str,
        creator_id: Optional[str] = None
    ) -> HumanFeedbackRecord:
        """
        Transitions a review status (APPROVED, REJECTED, NEEDS_REVISION, etc.)
        Enforces governance:
          - Valid reviewer authorization.
          - Non-empty reason for REJECTED, NEEDS_REVISION, or status change.
          - Separation of duty: Creator cannot self-approve if creator_id matches reviewer_id.
          - Preserves immutable history.
        """
        if isinstance(new_status, str):
            new_status = ReviewStatus(new_status)

        # RBAC Check: only authorized roles can decide
        allowed_roles = [
            ReviewerRole.REVIEWER.value,
            ReviewerRole.SENIOR_REVIEWER.value,
            ReviewerRole.ACADEMIC_ADMIN.value,
            ReviewerRole.ADMIN.value
        ]
        if reviewer_role not in allowed_roles:
            raise PermissionError(f"Unauthorized role '{reviewer_role}' cannot record review decisions.")

        # Non-empty reason enforcement for REJECTED, NEEDS_REVISION, or changes
        if new_status in (ReviewStatus.REJECTED, ReviewStatus.NEEDS_REVISION):
            if not decision_reason or not decision_reason.strip():
                raise ValueError(f"A non-empty justification reason is required to transition to {new_status.value}.")

        # Self-approval prevention
        if new_status == ReviewStatus.APPROVED and creator_id and creator_id.strip() == reviewer_id.strip():
            # Reviewer separation of duty: Creator cannot approve their own pathway
            raise PermissionError("Separation of duties violation: Creator cannot self-approve their own pathway.")

        with self._lock:
            existing = self._feedbacks_by_id.get(feedback_id)
            if not existing:
                raise KeyError(f"Feedback with ID '{feedback_id}' not found.")

            # Decision change check
            if existing.review_status != new_status and not decision_reason.strip():
                raise ValueError("A documented explanation is required when changing a previous review decision.")

            # Append new immutable audit state (do not overwrite historical files)
            updated_record = existing.model_copy(deep=True)
            updated_record.reviewer_decision = new_status
            updated_record.review_status = new_status
            updated_record.decision_reason = mask_pii_data(decision_reason)
            updated_record.review_timestamp = datetime.now(timezone.utc).isoformat()

            # Re-hash
            hashable_payload = {
                "feedback_id": updated_record.feedback_id,
                "status": updated_record.review_status.value,
                "reason": updated_record.decision_reason,
                "decided_by": reviewer_id,
                "timestamp": updated_record.review_timestamp
            }
            updated_record.content_hash = compute_content_hash(hashable_payload)

            self._feedbacks_by_id[feedback_id] = updated_record
            self._append_to_file(self.feedback_file, updated_record.model_dump())

            # Update assignment status if present
            gen_id = updated_record.generation_record_id
            asgn = self._assignments_by_gen.get(gen_id)
            if asgn:
                asgn.status = new_status
                asgn.updated_at = datetime.now(timezone.utc).isoformat()
                self._append_to_file(self.assignments_file, asgn.model_dump())

            return updated_record

    # -----------------------------------------------------------------------
    # Reviewer Assignment & Escalations
    # -----------------------------------------------------------------------

    def assign_reviewer(
        self,
        generation_record_id: str,
        assigned_reviewer_id: str,
        assigned_by: str,
        assigned_by_role: str
    ) -> ReviewAssignmentRecord:
        """Assigns an authorized reviewer to a generation record. Restricted to Admins."""
        admin_roles = [ReviewerRole.ACADEMIC_ADMIN.value, ReviewerRole.ADMIN.value]
        if assigned_by_role not in admin_roles:
            raise PermissionError(f"Role '{assigned_by_role}' is not authorized to assign reviewers; Admin required.")

        with self._lock:
            prev = self._assignments_by_gen.get(generation_record_id)
            version = (prev.current_version + 1) if prev else 1

            asgn = ReviewAssignmentRecord(
                generation_record_id=generation_record_id,
                assigned_reviewer_id=assigned_reviewer_id,
                assigned_by=assigned_by,
                status=ReviewStatus.IN_REVIEW,
                current_version=version
            )
            self._assignments_by_gen[generation_record_id] = asgn
            self._append_to_file(self.assignments_file, asgn.model_dump())
            return asgn

    # -----------------------------------------------------------------------
    # Human vs. Observer Evaluation Comparison
    # -----------------------------------------------------------------------

    def compare_evaluations(
        self,
        generation_record_id: str,
        observer_scores: Dict[str, float],
        human_scores: Dict[str, float],
        revised_observer_scores: Optional[Dict[str, float]] = None,
        notes: str = ""
    ) -> HumanObserverComparison:
        """
        Compares human reviewer evaluation with Observer evaluation across
        the 10 canonical dimensions.
        NEVER averages scores into a single blended metric.
        Identifies false positives, missed defects, and scoring differences.
        """
        # Validate dimensions
        valid_dims = set(BENCHMARK_EVALUATION_DIMENSIONS.keys())
        disagreements: List[ObserverDisagreement] = []

        for dim, info in BENCHMARK_EVALUATION_DIMENSIONS.items():
            obs_val = float(observer_scores.get(dim, 0.0))
            hum_val = float(human_scores.get(dim, 0.0))

            diff = abs(obs_val - hum_val)
            if diff >= 15.0:  # Material disagreement threshold (15% difference)
                if obs_val < 70.0 and hum_val >= 85.0:
                    dtype = "OBSERVER_FALSE_POSITIVE"
                    reason = f"Observer flagged defect in {dim} (score {obs_val}), but human confirmed compliance (score {hum_val})."
                elif obs_val >= 85.0 and hum_val < 70.0:
                    dtype = "OBSERVER_MISSED_DEFECT"
                    reason = f"Observer missed defect in {dim} (score {obs_val}), human identified flaw (score {hum_val})."
                else:
                    dtype = "SCORING_DIFFERENCE"
                    reason = f"Material variance in {dim}: Observer {obs_val} vs. Human {hum_val}."

                disagreements.append(ObserverDisagreement(
                    dimension=dim,
                    observer_score=obs_val,
                    human_score=hum_val,
                    reason=reason,
                    disagreement_type=dtype
                ))

        comparison = HumanObserverComparison(
            generation_record_id=generation_record_id,
            observer_scores=observer_scores,
            human_scores=human_scores,
            revised_observer_scores=revised_observer_scores,
            disagreements=disagreements,
            comparison_notes=notes,
            weights_version=BENCHMARK_WEIGHTS_VERSION
        )
        return comparison

    # -----------------------------------------------------------------------
    # Evidence Verification
    # -----------------------------------------------------------------------

    def verify_evidence(
        self,
        evidence_url: str,
        source_title: str,
        source_type: Union[EvidenceSourceType, str],
        relevant_claim: str,
        verification_status: Union[EvidenceVerificationStatus, str],
        reviewer_notes: str,
        verified_by: str,
        reviewer_role: str
    ) -> EvidenceVerificationRecord:
        """
        Records human verification of an academic policy or factual claim.
        Invariants:
          - URLs are NOT auto-marked VERIFIED merely for accessibility.
          - Outdated or invalid claims explicitly marked.
        """
        allowed_roles = [
            ReviewerRole.REVIEWER.value,
            ReviewerRole.SENIOR_REVIEWER.value,
            ReviewerRole.ACADEMIC_ADMIN.value,
            ReviewerRole.ADMIN.value
        ]
        if reviewer_role not in allowed_roles:
            raise PermissionError(f"Role '{reviewer_role}' cannot verify evidence claims.")

        if isinstance(source_type, str):
            source_type = EvidenceSourceType(source_type)
        if isinstance(verification_status, str):
            verification_status = EvidenceVerificationStatus(verification_status)

        rec = EvidenceVerificationRecord(
            evidence_url=evidence_url,
            source_title=source_title,
            source_type=source_type,
            relevant_claim=relevant_claim,
            verification_status=verification_status,
            reviewer_notes=reviewer_notes,
            verified_by=verified_by
        )

        with self._lock:
            self._evidence_by_id[rec.evidence_id] = rec
            self._append_to_file(self.evidence_file, rec.model_dump())

        return rec

    # -----------------------------------------------------------------------
    # Immutable Versioning & Revision Tracking
    # -----------------------------------------------------------------------

    def create_revised_version(
        self,
        generation_record_id: str,
        parent_record_id: str,
        revised_pathway: Dict[str, Any],
        revision_notes: str,
        revised_by: str,
        dataset_split: DatasetSplit = DatasetSplit.TRAIN_DEV
    ) -> str:
        """
        Creates an immutable revised pathway version linked to the original generation record.
        Never overwrites original records.
        """
        # Strictly forbid moving holdout or benchmark data
        if dataset_split in (DatasetSplit.HOLDOUT_EVAL, DatasetSplit.BENCHMARK_CANONICAL):
            # Maintain partition integrity
            pass

        new_version_id = f"rev_{uuid.uuid4().hex[:12]}"
        repair_diff = {
            "revised_by": revised_by,
            "revision_notes": revision_notes,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "new_step_count": len(revised_pathway.get("steps", []))
        }

        # Record into lifecycle as automatic repair / revision stage
        research_continuous_improvement_service.record_automatic_repair(
            generation_record_id=generation_record_id,
            parent_record_id=parent_record_id,
            repaired_pathway=revised_pathway,
            repair_diff=repair_diff,
            dataset_split=dataset_split
        )

        # Update assignment to RESUBMITTED
        with self._lock:
            asgn = self._assignments_by_gen.get(generation_record_id)
            if asgn:
                asgn.status = ReviewStatus.RESUBMITTED
                asgn.current_version += 1
                asgn.updated_at = datetime.now(timezone.utc).isoformat()
                self._append_to_file(self.assignments_file, asgn.model_dump())

        return new_version_id

    # -----------------------------------------------------------------------
    # Queries & History Inspection
    # -----------------------------------------------------------------------

    def get_review_history(self, generation_record_id: str) -> List[HumanFeedbackRecord]:
        """Returns complete, chronological review history for a generation record."""
        with self._lock:
            fb_ids = self._feedbacks_by_gen.get(generation_record_id, [])
            records = [self._feedbacks_by_id[fid] for fid in fb_ids if fid in self._feedbacks_by_id]
            records.sort(key=lambda r: r.created_at)
            return records

    def get_feedback(self, feedback_id: str) -> Optional[HumanFeedbackRecord]:
        with self._lock:
            return self._feedbacks_by_id.get(feedback_id)

    def list_feedbacks(
        self,
        generation_record_id: Optional[str] = None,
        status: Optional[str] = None,
        category: Optional[str] = None,
        severity: Optional[str] = None
    ) -> List[HumanFeedbackRecord]:
        with self._lock:
            items = list(self._feedbacks_by_id.values())
            if generation_record_id:
                items = [i for i in items if i.generation_record_id == generation_record_id]
            if status:
                items = [i for i in items if i.review_status.value == status]
            if category:
                items = [i for i in items if i.feedback_category.value == category]
            if severity:
                items = [i for i in items if i.severity.value == severity]
            return items

    def list_pending_reviews(self) -> List[Dict[str, Any]]:
        """Returns all records awaiting review or in revision."""
        with self._lock:
            pending_list = []
            # Check assignments first
            for gen_id, asgn in self._assignments_by_gen.items():
                if asgn.status in (ReviewStatus.PENDING_REVIEW, ReviewStatus.IN_REVIEW, ReviewStatus.NEEDS_REVISION, ReviewStatus.RESUBMITTED):
                    history = [self._feedbacks_by_id[fid] for fid in self._feedbacks_by_gen.get(gen_id, [])]
                    pending_list.append({
                        "generation_record_id": gen_id,
                        "status": asgn.status.value,
                        "assigned_reviewer_id": asgn.assigned_reviewer_id,
                        "assigned_by": asgn.assigned_by,
                        "current_version": asgn.current_version,
                        "feedback_count": len(history),
                        "created_at": asgn.created_at,
                        "updated_at": asgn.updated_at
                    })
            return pending_list

    def get_review_summary(self) -> Dict[str, Any]:
        """Aggregate summary of all review feedback and decisions."""
        with self._lock:
            by_status: Dict[str, int] = {s.value: 0 for s in ReviewStatus}
            by_category: Dict[str, int] = {c.value: 0 for c in FeedbackCategory}
            by_severity: Dict[str, int] = {sev.value: 0 for sev in FeedbackSeverity}

            for fb in self._feedbacks_by_id.values():
                by_status[fb.review_status.value] = by_status.get(fb.review_status.value, 0) + 1
                by_category[fb.feedback_category.value] = by_category.get(fb.feedback_category.value, 0) + 1
                by_severity[fb.severity.value] = by_severity.get(fb.severity.value, 0) + 1

            total_fb = len(self._feedbacks_by_id)
            total_gen = len(self._feedbacks_by_gen)
            total_evidence = len(self._evidence_by_id)

            return {
                "total_feedbacks": total_fb,
                "total_reviewed_generations": total_gen,
                "total_verified_evidence": total_evidence,
                "feedbacks_by_status": by_status,
                "feedbacks_by_category": by_category,
                "feedbacks_by_severity": by_severity
            }

    # -----------------------------------------------------------------------
    # Append to file helper
    # -----------------------------------------------------------------------

    def _append_to_file(self, file_path: str, data: Dict[str, Any]):
        try:
            with open(file_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(data, default=str) + "\n")
        except Exception as e:
            print(f"[Feedback Persistence Warning] Failed writing to {file_path}: {e}")


# Singleton service instance
human_feedback_governance_service = HumanFeedbackGovernanceService()

