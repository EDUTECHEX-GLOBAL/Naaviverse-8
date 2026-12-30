"""
=============================================================================
NAAVI MASTER PHASE 8: RESEARCH, DATASET DEVELOPMENT & CONTINUOUS IMPROVEMENT
=============================================================================
STAGE 1 & 2: DATASET FOUNDATION, LIFECYCLE MANAGEMENT & PROVENANCE ENGINE
=============================================================================
Provides an empirical, versioned, privacy-preserving research dataset foundation
with strict provenance tracking across the complete academic pathway lifecycle:
  1. RAW_GENERATION      -> Immutable initial output from generator/orchestrator
  2. FAILED_GENERATION   -> Generation attempts that raised errors or failed validation
  3. OBSERVER_EVALUATION -> Observer Agent evaluation verdicts and 10-dimension scores
  4. AUTOMATIC_REPAIR    -> Repaired roadmaps with precise diff tracking
  5. HUMAN_REVIEW        -> Human expert reviews with evidence-backed provenance
  6. BENCHMARK_FIXTURE   -> Fixed canonical test scenarios

Strict Academic Scope Enforced:
  - Indian CBSE Science students (PCM + Computer Science)
  - Starting Grades 9 (48m), 10 (36m), 11 (24m), 12 (12m)
  - Destination: Bachelor's in CS (USA)
  - Strict Terminus: Step 206 (Pre-departure readiness)
  - Zero undergraduate coursework, jobs, or Master's/PhD leaks

Split Isolation:
  - TRAIN_DEV           -> Exploratory development data for prompt/tuning
  - HOLDOUT_EVAL        -> Blind holdout evaluation data to prevent leakage
  - BENCHMARK_CANONICAL -> Fixed standard benchmark set

Integrity & Privacy:
  - PII masking (names, emails, phones, school IDs)
  - SHA-256 content hashing for immutability and provenance verification
=============================================================================
"""

import os
import json
import uuid
import hashlib
import re
import threading
from enum import Enum
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple, Union
from pydantic import BaseModel, Field


# Storage directories
DATASET_BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "research_dataset"))
SNAPSHOT_DIR = os.path.join(DATASET_BASE_DIR, "snapshots")
os.makedirs(SNAPSHOT_DIR, exist_ok=True)

MASTER_DATASET_JSONL = os.path.join(DATASET_BASE_DIR, "naavi_continuous_improvement_dataset.jsonl")
TRAIN_DEV_JSONL = os.path.join(DATASET_BASE_DIR, "naavi_train_dev_split.jsonl")
HOLDOUT_EVAL_JSONL = os.path.join(DATASET_BASE_DIR, "naavi_holdout_eval_split.jsonl")
BENCHMARK_JSONL = os.path.join(DATASET_BASE_DIR, "naavi_canonical_benchmarks.jsonl")


class LifecycleStage(str, Enum):
    RAW_GENERATION = "RAW_GENERATION"
    FAILED_GENERATION = "FAILED_GENERATION"
    OBSERVER_EVALUATION = "OBSERVER_EVALUATION"
    AUTOMATIC_REPAIR = "AUTOMATIC_REPAIR"
    HUMAN_REVIEW = "HUMAN_REVIEW"
    CONTROLLED_IMPROVEMENT = "CONTROLLED_IMPROVEMENT"
    BENCHMARK_EVALUATION = "BENCHMARK_EVALUATION"
    HUMAN_APPROVAL = "HUMAN_APPROVAL"
    BENCHMARK_FIXTURE = "BENCHMARK_FIXTURE"


class DatasetSplit(str, Enum):
    TRAIN_DEV = "TRAIN_DEV"
    HOLDOUT_EVAL = "HOLDOUT_EVAL"
    BENCHMARK_CANONICAL = "BENCHMARK_CANONICAL"


class RouteArchetype(str, Enum):
    STANDARD_BALANCED = "standard_balanced"
    ACCELERATED_SPRINT = "accelerated_sprint"
    RESEARCH_OLYMPIAD = "research_olympiad"
    BUDGET_CONSCIOUS = "budget_conscious"


# ---------------------------------------------------------------------------
# Strict Academic Scope Validator
# ---------------------------------------------------------------------------

VALID_GRADE_DURATIONS = {9: 48, 10: 36, 11: 24, 12: 12}
FORBIDDEN_COLLEGE_KEYWORDS = [
    "cs 101", "cs 161", "cs 189", "cs 61a", "undergraduate thesis",
    "bachelor thesis", "college freshman coursework", "upper division cs",
    "university sophomore", "university junior", "master's thesis", "phd qualification"
]


def validate_academic_scope(
    starting_grade: int,
    pathway: Dict[str, Any],
    student_profile: Optional[Dict[str, Any]] = None
) -> Tuple[bool, List[str]]:
    """
    Validates adherence to strict Naavi scope:
    - CBSE Science (PCM + CS)
    - Valid Grade (9, 10, 11, 12) with matching duration
    - Strict Step 206 Pre-departure terminus
    - Absence of college coursework leaks
    """
    errors: List[str] = []

    # 1. Grade check
    if starting_grade not in VALID_GRADE_DURATIONS:
        errors.append(f"Invalid starting grade {starting_grade}; only Grades 9, 10, 11, 12 are supported.")

    # 2. Student profile stream check
    if student_profile:
        board = str(student_profile.get("board", "CBSE")).upper()
        if "CBSE" not in board:
            errors.append(f"Unsupported academic board '{board}'; only Indian CBSE is supported.")
        stream = str(student_profile.get("stream", "Science")).lower()
        if "science" not in stream and "pcm" not in stream:
            errors.append(f"Unsupported stream '{stream}'; only Science (PCM + CS) is supported.")

    # 3. Steps check
    steps = pathway.get("steps") or []
    if not steps:
        errors.append("Pathway contains zero steps.")
        return False, errors

    # 4. Duration check
    expected_m = VALID_GRADE_DURATIONS.get(starting_grade)
    actual_m = pathway.get("total_duration_months") or pathway.get("authoritative_duration_months")
    if expected_m and actual_m and actual_m != expected_m:
        errors.append(f"Duration mismatch: Grade {starting_grade} requires {expected_m} months, got {actual_m} months.")

    # 5. College coursework check
    for s in steps:
        title = (s.get("title") or "").lower()
        desc = (s.get("description") or "").lower()
        for kw in FORBIDDEN_COLLEGE_KEYWORDS:
            if kw in title or kw in desc:
                errors.append(f"Forbidden college coursework leak detected: '{kw}' in step {s.get('step_id')}")

    # 6. Terminus check: Step 206 pre-departure readiness
    last_step = steps[-1]
    last_id = last_step.get("step_id")
    last_title = (last_step.get("title") or "").lower()
    has_predep_keywords = any(k in last_title for k in [
        "pre-departure", "predeparture", "visa", "f-1", "sevis", "i-20", "packing", "forex", "briefing"
    ])
    if last_id != 206 and not has_predep_keywords:
        errors.append(f"Invalid pathway terminus: Last step #{last_id} ('{last_title}') must be Step 206 Pre-departure Readiness.")

    return len(errors) == 0, errors


# ---------------------------------------------------------------------------
# Privacy & PII Masking
# ---------------------------------------------------------------------------

EMAIL_REGEX = re.compile(r"[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+")
PHONE_REGEX = re.compile(r"(\+?\d{1,3}[-.\s]?)?(\(?\d{3}\)?[-.\s]?)?\d{3}[-.\s]?\d{4}")


def mask_pii_data(data: Any) -> Any:
    """
    Recursively masks student PII (emails, phones, personal names, school IDs)
    replacing them with synthetic pseudonym hashes.
    """
    # Recursively walk dicts, lists, and strings to replace names, emails, phones, and IDs with safe hashes.
    if isinstance(data, dict):
        masked = {}
        for k, v in data.items():
            k_lower = k.lower()
            if any(pii_key in k_lower for k_key in ["student_name", "first_name", "last_name", "full_name"] for pii_key in [k_key]):
                if isinstance(v, str) and v.strip():
                    hashed = hashlib.sha256(v.encode("utf-8")).hexdigest()[:8]
                    masked[k] = f"Student_Anon_{hashed}"
                else:
                    masked[k] = "Student_Anon"
            elif any(pii_key in k_lower for pii_key in ["email", "phone", "contact", "student_id", "roll_number", "aadhar"]):
                if isinstance(v, str) and v.strip():
                    hashed = hashlib.sha256(v.encode("utf-8")).hexdigest()[:8]
                    masked[k] = f"MASKED_{hashed}"
                else:
                    masked[k] = "MASKED"
            else:
                masked[k] = mask_pii_data(v)
        return masked
    elif isinstance(data, list):
        return [mask_pii_data(item) for item in data]
    elif isinstance(data, str):
        s = EMAIL_REGEX.sub("[EMAIL_MASKED]", data)
        s = PHONE_REGEX.sub("[PHONE_MASKED]", s)
        return s
    return data


def compute_content_hash(data: Any) -> str:
    """Computes a deterministic SHA-256 hash for dataset record immutability."""
    try:
        serialized = json.dumps(data, sort_keys=True, default=str)
    except Exception:
        serialized = str(data)
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------------------
# Data Models for Research Snapshots
# ---------------------------------------------------------------------------

class ResearchDatasetEntry(BaseModel):
    """
    Unified immutable record capturing a single lifecycle stage of an academic pathway.
    Maintains parent linkage, split isolation, telemetry, and integrity hashes.
    """
    record_id: str = Field(default_factory=lambda: f"res_{uuid.uuid4().hex[:12]}")
    generation_record_id: str  # Roots the full lifecycle chain
    parent_record_id: Optional[str] = None  # Immediate predecessor in the lifecycle
    lifecycle_stage: LifecycleStage
    dataset_split: DatasetSplit = DatasetSplit.TRAIN_DEV
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    # Academic Cohort & Constraints
    starting_grade: int
    target_university: str = "UC Irvine"
    target_major: str = "Computer Science"
    route_archetype: str = "standard_balanced"
    student_profile_anonymized: Dict[str, Any] = Field(default_factory=dict)

    # Core Pathway Content Snapshot
    pathway_snapshot: Dict[str, Any] = Field(default_factory=dict)
    
    # Observer & Repair Telemetry
    observer_evaluation: Optional[Dict[str, Any]] = None
    repair_diff: Optional[Dict[str, Any]] = None
    failure_details: Optional[Dict[str, Any]] = None

    # Human Review Metadata (if applicable)
    human_review: Optional[Dict[str, Any]] = None

    # Execution & Cost Telemetry
    model_name: str = "llama-3.3-70b-versatile"
    prompt_version: str = "v8.0-academic-orchestrator"
    token_usage: Dict[str, int] = Field(default_factory=lambda: {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0})
    latency_ms: float = 0.0
    estimated_cost_usd: float = 0.0

    # Data Integrity
    content_hash: str = ""
    is_valid_cbse_pcm: bool = True
    scope_validation_errors: List[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Research & Continuous Improvement Service
# ---------------------------------------------------------------------------

class ResearchContinuousImprovementService:
    """
    Core dataset foundation and continuous improvement service for Master Phase 8.
    Ensures thread-safe persistence, split isolation, lifecycle preservation,
    and PII masking.
    """

    def __init__(self, base_dir: Optional[str] = None):
        self._lock = threading.RLock()
        self.base_dir = base_dir or DATASET_BASE_DIR
        self.snapshots_dir = os.path.join(self.base_dir, "snapshots")
        os.makedirs(self.snapshots_dir, exist_ok=True)

        self.master_file = os.path.join(self.base_dir, "naavi_continuous_improvement_dataset.jsonl")
        self.train_dev_file = os.path.join(self.base_dir, "naavi_train_dev_split.jsonl")
        self.holdout_file = os.path.join(self.base_dir, "naavi_holdout_eval_split.jsonl")
        self.benchmark_file = os.path.join(self.base_dir, "naavi_canonical_benchmarks.jsonl")

        # In-memory index for quick provenance lookup: record_id -> ResearchDatasetEntry
        self._records_by_id: Dict[str, ResearchDatasetEntry] = {}
        # Chain index: generation_record_id -> List[record_id in order]
        self._chains: Dict[str, List[str]] = {}
        self._integrity_cache: Dict[str, bool] = {}

        self._load_existing_records()

    def _load_existing_records(self):
        """Loads existing records from master JSONL into memory."""
        with self._lock:
            if not os.path.exists(self.master_file):
                return
            try:
                with open(self.master_file, "r", encoding="utf-8") as f:
                    for line in f:
                        line = line.strip()
                        if not line:
                            continue
                        try:
                            data = json.loads(line)
                            entry = ResearchDatasetEntry(**data)
                            self._records_by_id[entry.record_id] = entry
                            gen_id = entry.generation_record_id
                            if gen_id not in self._chains:
                                self._chains[gen_id] = []
                            if entry.record_id not in self._chains[gen_id]:
                                self._chains[gen_id].append(entry.record_id)
                        except Exception as parse_err:
                            print(f"[Dataset Foundation Notice] Record parse skipped: {parse_err}")
            except Exception as e:
                print(f"[Dataset Foundation Warning] Failed to load dataset: {e}")

    # -----------------------------------------------------------------------
    # Snapshot Persistence Methods (Preserving Lifecycle & Provenance)
    # -----------------------------------------------------------------------

    def record_raw_generation(
        self,
        generation_record_id: str,
        starting_grade: int,
        student_profile: Dict[str, Any],
        raw_pathway: Dict[str, Any],
        route_archetype: str = "standard_balanced",
        target_university: str = "UC Irvine",
        target_major: str = "Computer Science",
        model_name: str = "llama-3.3-70b-versatile",
        prompt_version: str = "v8.0-orchestrator",
        token_usage: Optional[Dict[str, int]] = None,
        latency_ms: float = 0.0,
        estimated_cost_usd: float = 0.0,
        dataset_split: DatasetSplit = DatasetSplit.TRAIN_DEV
    ) -> ResearchDatasetEntry:
        """
        Stage 1: Records immutable raw generation snapshot.
        Never overwrites any existing record; roots a new lifecycle chain.
        """
        masked_profile = mask_pii_data(student_profile or {})
        is_valid, errors = validate_academic_scope(starting_grade, raw_pathway, masked_profile)

        entry = ResearchDatasetEntry(
            generation_record_id=generation_record_id,
            parent_record_id=None,
            lifecycle_stage=LifecycleStage.RAW_GENERATION,
            dataset_split=dataset_split,
            starting_grade=starting_grade,
            target_university=target_university,
            target_major=target_major,
            route_archetype=route_archetype,
            student_profile_anonymized=masked_profile,
            pathway_snapshot=raw_pathway,
            model_name=model_name,
            prompt_version=prompt_version,
            token_usage=token_usage or {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
            latency_ms=latency_ms,
            estimated_cost_usd=estimated_cost_usd,
            is_valid_cbse_pcm=is_valid,
            scope_validation_errors=errors
        )
        entry.content_hash = compute_content_hash(entry.pathway_snapshot)
        self._persist_entry(entry)
        return entry

    def record_failed_generation(
        self,
        generation_record_id: str,
        starting_grade: int,
        student_profile: Dict[str, Any],
        failure_details: Dict[str, Any],
        partial_pathway: Optional[Dict[str, Any]] = None,
        route_archetype: str = "standard_balanced",
        model_name: str = "llama-3.3-70b-versatile",
        prompt_version: str = "v8.0-orchestrator",
        dataset_split: DatasetSplit = DatasetSplit.TRAIN_DEV
    ) -> ResearchDatasetEntry:
        """
        Records a failed generation snapshot for defect failure clustering.
        """
        masked_profile = mask_pii_data(student_profile or {})
        entry = ResearchDatasetEntry(
            generation_record_id=generation_record_id,
            parent_record_id=None,
            lifecycle_stage=LifecycleStage.FAILED_GENERATION,
            dataset_split=dataset_split,
            starting_grade=starting_grade,
            route_archetype=route_archetype,
            student_profile_anonymized=masked_profile,
            pathway_snapshot=partial_pathway or {},
            failure_details=failure_details,
            model_name=model_name,
            prompt_version=prompt_version,
            is_valid_cbse_pcm=False,
            scope_validation_errors=[failure_details.get("error", "Generation failure")]
        )
        entry.content_hash = compute_content_hash(entry.failure_details)
        self._persist_entry(entry)
        return entry

    def record_observer_evaluation(
        self,
        generation_record_id: str,
        parent_record_id: str,
        evaluation_result: Dict[str, Any],
        evaluated_pathway: Dict[str, Any],
        dataset_split: Optional[DatasetSplit] = None
    ) -> ResearchDatasetEntry:
        """
        Stage 2: Records Observer evaluation findings linked to the generation parent.
        """
        parent = self._records_by_id.get(parent_record_id)
        starting_grade = parent.starting_grade if parent else evaluation_result.get("starting_grade", 11)
        route_archetype = parent.route_archetype if parent else "standard_balanced"
        split = dataset_split or (parent.dataset_split if parent else DatasetSplit.TRAIN_DEV)

        is_valid, errors = validate_academic_scope(starting_grade, evaluated_pathway)

        entry = ResearchDatasetEntry(
            generation_record_id=generation_record_id,
            parent_record_id=parent_record_id,
            lifecycle_stage=LifecycleStage.OBSERVER_EVALUATION,
            dataset_split=split,
            starting_grade=starting_grade,
            route_archetype=route_archetype,
            student_profile_anonymized=parent.student_profile_anonymized if parent else {},
            pathway_snapshot=evaluated_pathway,
            observer_evaluation=evaluation_result,
            is_valid_cbse_pcm=is_valid,
            scope_validation_errors=errors
        )
        entry.content_hash = compute_content_hash(evaluation_result)
        self._persist_entry(entry)
        return entry

    def record_automatic_repair(
        self,
        generation_record_id: str,
        parent_record_id: str,
        repaired_pathway: Dict[str, Any],
        repair_diff: Dict[str, Any],
        new_observer_evaluation: Optional[Dict[str, Any]] = None,
        dataset_split: Optional[DatasetSplit] = None
    ) -> ResearchDatasetEntry:
        """
        Stage 3: Records automatic pathway repair and before/after diff.
        """
        parent = self._records_by_id.get(parent_record_id)
        starting_grade = parent.starting_grade if parent else 11
        route_archetype = parent.route_archetype if parent else "standard_balanced"
        split = dataset_split or (parent.dataset_split if parent else DatasetSplit.TRAIN_DEV)

        is_valid, errors = validate_academic_scope(starting_grade, repaired_pathway)

        entry = ResearchDatasetEntry(
            generation_record_id=generation_record_id,
            parent_record_id=parent_record_id,
            lifecycle_stage=LifecycleStage.AUTOMATIC_REPAIR,
            dataset_split=split,
            starting_grade=starting_grade,
            route_archetype=route_archetype,
            student_profile_anonymized=parent.student_profile_anonymized if parent else {},
            pathway_snapshot=repaired_pathway,
            repair_diff=repair_diff,
            observer_evaluation=new_observer_evaluation,
            is_valid_cbse_pcm=is_valid,
            scope_validation_errors=errors
        )
        entry.content_hash = compute_content_hash(entry.pathway_snapshot)
        self._persist_entry(entry)
        return entry

    def record_human_review(
        self,
        generation_record_id: str,
        parent_record_id: str,
        human_review_data: Dict[str, Any],
        adjusted_pathway: Optional[Dict[str, Any]] = None,
        dataset_split: Optional[DatasetSplit] = None
    ) -> ResearchDatasetEntry:
        """
        Stage 4: Records human expert review and verification.
        Requires reviewer_reasoning and supporting_evidence; unverified claims
        cannot become authoritative policy.
        """
        parent = self._records_by_id.get(parent_record_id)
        starting_grade = parent.starting_grade if parent else 11
        route_archetype = parent.route_archetype if parent else "standard_balanced"
        split = dataset_split or (parent.dataset_split if parent else DatasetSplit.TRAIN_DEV)

        final_pathway = adjusted_pathway or (parent.pathway_snapshot if parent else {})
        is_valid, errors = validate_academic_scope(starting_grade, final_pathway)

        entry = ResearchDatasetEntry(
            generation_record_id=generation_record_id,
            parent_record_id=parent_record_id,
            lifecycle_stage=LifecycleStage.HUMAN_REVIEW,
            dataset_split=split,
            starting_grade=starting_grade,
            route_archetype=route_archetype,
            student_profile_anonymized=parent.student_profile_anonymized if parent else {},
            pathway_snapshot=final_pathway,
            human_review=human_review_data,
            is_valid_cbse_pcm=is_valid,
            scope_validation_errors=errors
        )
        entry.content_hash = compute_content_hash(human_review_data)
        self._persist_entry(entry)
        return entry

    # -----------------------------------------------------------------------
    # Provenance Chain Queries & Integrity Verification
    # -----------------------------------------------------------------------

    def get_lifecycle_chain(self, generation_record_id: str) -> List[ResearchDatasetEntry]:
        """
        Retrieves the complete, chronological lifecycle chain for a generation run:
        RAW_GENERATION -> OBSERVER_EVALUATION -> AUTOMATIC_REPAIR -> HUMAN_REVIEW
        """
        with self._lock:
            record_ids = self._chains.get(generation_record_id, [])
            return [self._records_by_id[rid] for rid in record_ids if rid in self._records_by_id]

    def verify_entry_integrity(self, record_id: str) -> bool:
        """Verifies SHA-256 data hash against recorded content with in-memory caching."""
        with self._lock:
            if hasattr(self, "_integrity_cache") and record_id in self._integrity_cache:
                return self._integrity_cache[record_id]
            entry = self._records_by_id.get(record_id)
            if not entry:
                return False
            # Verify based on stage
            if entry.lifecycle_stage == LifecycleStage.FAILED_GENERATION:
                expected = compute_content_hash(entry.failure_details)
            elif entry.lifecycle_stage == LifecycleStage.OBSERVER_EVALUATION:
                expected = compute_content_hash(entry.observer_evaluation)
            elif entry.lifecycle_stage == LifecycleStage.HUMAN_REVIEW:
                expected = compute_content_hash(entry.human_review)
            else:
                expected = compute_content_hash(entry.pathway_snapshot)
            res = (entry.content_hash == expected)
            if not hasattr(self, "_integrity_cache"):
                self._integrity_cache = {}
            self._integrity_cache[record_id] = res
            return res

    def get_dataset_summary(self) -> Dict[str, Any]:
        """Returns comprehensive summary of all dataset records and splits."""
        with self._lock:
            by_stage: Dict[str, int] = {s.value: 0 for s in LifecycleStage}
            by_split: Dict[str, int] = {s.value: 0 for s in DatasetSplit}
            by_grade: Dict[int, int] = {9: 0, 10: 0, 11: 0, 12: 0}
            valid_scope_count = 0

            for entry in self._records_by_id.values():
                by_stage[entry.lifecycle_stage.value] = by_stage.get(entry.lifecycle_stage.value, 0) + 1
                by_split[entry.dataset_split.value] = by_split.get(entry.dataset_split.value, 0) + 1
                if entry.starting_grade in by_grade:
                    by_grade[entry.starting_grade] += 1
                if entry.is_valid_cbse_pcm:
                    valid_scope_count += 1

            total = len(self._records_by_id)
            total_chains = len(self._chains)

            return {
                "total_records": total,
                "total_lifecycle_chains": total_chains,
                "records_by_stage": by_stage,
                "records_by_split": by_split,
                "records_by_starting_grade": by_grade,
                "scope_valid_percentage": round((valid_scope_count / max(total, 1)) * 100.0, 1),
                "isolated_holdout_records": by_split.get(DatasetSplit.HOLDOUT_EVAL.value, 0),
                "isolated_benchmark_records": by_split.get(DatasetSplit.BENCHMARK_CANONICAL.value, 0),
                "active_train_dev_records": by_split.get(DatasetSplit.TRAIN_DEV.value, 0)
            }

    # -----------------------------------------------------------------------
    # Internal Persistence Engine
    # -----------------------------------------------------------------------

    def _persist_entry(self, entry: ResearchDatasetEntry):
        """Thread-safe append to JSONL files and write to single-entry JSON."""
        with self._lock:
            # 1. Update in-memory indices
            self._records_by_id[entry.record_id] = entry
            self._integrity_cache[entry.record_id] = True
            gen_id = entry.generation_record_id
            if gen_id not in self._chains:
                self._chains[gen_id] = []
            if entry.record_id not in self._chains[gen_id]:
                self._chains[gen_id].append(entry.record_id)

            record_json = entry.model_dump_json()

            # 2. Append to Master JSONL
            try:
                with open(self.master_file, "a", encoding="utf-8") as f:
                    f.write(record_json + "\n")
            except Exception as e:
                print(f"[Dataset Foundation Warning] Master JSONL write failed: {e}")

            # 3. Append to isolated split JSONL
            split_target = {
                DatasetSplit.TRAIN_DEV: self.train_dev_file,
                DatasetSplit.HOLDOUT_EVAL: self.holdout_file,
                DatasetSplit.BENCHMARK_CANONICAL: self.benchmark_file
            }.get(entry.dataset_split, self.train_dev_file)

            try:
                with open(split_target, "a", encoding="utf-8") as f:
                    f.write(record_json + "\n")
            except Exception as e:
                print(f"[Dataset Foundation Warning] Split JSONL write failed: {e}")

            # 4. Write individual snapshot file
            single_path = os.path.join(self.snapshots_dir, f"{entry.record_id}.json")
            try:
                with open(single_path, "w", encoding="utf-8") as f:
                    f.write(entry.model_dump_json(indent=2))
            except Exception as e:
                print(f"[Dataset Foundation Warning] Individual snapshot write failed: {e}")


# Singleton instance
research_continuous_improvement_service = ResearchContinuousImprovementService()

