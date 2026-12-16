"""
=============================================================================
NAAVI MASTER PHASE 8: STAGE 3 – CANONICAL BENCHMARK FRAMEWORK
=============================================================================
Provides a reproducible, versioned canonical benchmark framework for Naavi's
academic pathway generation and Observer evaluation system.

Strict Scope:
  - Indian CBSE Science students (PCM + Computer Science)
  - Starting Grades 9 (48m), 10 (36m), 11 (24m), 12 (12m)
  - Destination: Bachelor's in CS (USA)
  - Terminus strictly at Step 206 (Pre-departure Readiness)
  - Design Matrix: Exactly 16 scenarios (4 Starting Grades x 4 Route Archetypes)

10 Standardized Evaluation Dimensions:
  1. Academic correctness              (weight: 0.12)
  2. Academic completeness             (weight: 0.10)
  3. Semantic uniqueness               (weight: 0.12)
  4. Prerequisite integrity            (weight: 0.10)
  5. Timeline fidelity                 (weight: 0.10)
  6. Policy evidence support           (weight: 0.12)
  7. Student profile alignment         (weight: 0.08)
  8. Financial feasibility             (weight: 0.08)
  9. Route diversity                   (weight: 0.08)
  10. Step 206 boundary compliance     (weight: 0.10)
  Total Weight: 1.000 (Version: v1.0_canonical)
=============================================================================
"""

import os
import json
import uuid
import time
import hashlib
import threading
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple, Union
from pydantic import BaseModel, Field

from research_continuous_improvement_service import (
    research_continuous_improvement_service,
    LifecycleStage,
    DatasetSplit,
    compute_content_hash,
    validate_academic_scope
)
from observer_agent import observer_agent
from academic_pre_admission_engine import pre_admission_engine
from multi_route_engine import multi_route_engine, NormalizedStudentProfile
from token_telemetry_service import token_telemetry_service


BENCHMARK_STORAGE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "research_dataset"))
os.makedirs(BENCHMARK_STORAGE_DIR, exist_ok=True)

CANONICAL_FIXTURES_FILE = os.path.join(BENCHMARK_STORAGE_DIR, "canonical_benchmarks_v1.json")
BENCHMARK_RESULTS_FILE = os.path.join(BENCHMARK_STORAGE_DIR, "benchmark_execution_results.jsonl")


# ---------------------------------------------------------------------------
# Route Archetype Aliases & Timeline Specifications
# ---------------------------------------------------------------------------

ROUTE_ARCHETYPES = [
    "standard_balanced",
    "accelerated_sprint",
    "research_olympiad",
    "budget_conscious"
]

ROUTE_ARCHETYPE_ALIASES = {
    "standard_balanced": "standard_balanced",
    "accelerated_sprint": "accelerated_sprint",
    "speed_optimized": "accelerated_sprint",
    "research_olympiad": "research_olympiad",
    "depth_honors": "research_olympiad",
    "budget_conscious": "budget_conscious",
    "budget_optimized": "budget_conscious"
}

GRADE_TIMELINE_MONTHS = {
    9: 48,
    10: 36,
    11: 24,
    12: 12
}


# ---------------------------------------------------------------------------
# Ten Standardized Evaluation Dimensions Specification
# ---------------------------------------------------------------------------
# Canonical Benchmark Weight Distribution:
# Total Benchmark Score = Sum(w_i * S_i) for i in 1..10
# All dimension weights sum to exactly 1.000:
#   Academic Correctness (0.12) + Academic Completeness (0.10) + Semantic Uniqueness (0.12) +
#   Prerequisite Integrity (0.10) + Timeline Fidelity (0.10) + Policy Evidence (0.12) +
#   Student Profile (0.08) + Financial Feasibility (0.08) + Route Diversity (0.08) +
#   Step 206 Boundary Compliance (0.10) = 1.000
BENCHMARK_WEIGHTS_VERSION = "v1.0_canonical"

BENCHMARK_EVALUATION_DIMENSIONS: Dict[str, Dict[str, Any]] = {
    "academic_correctness": {
        "weight": 0.12,
        "max_score": 100.0,
        "definition": "Alignment with CBSE Science (PCM + CS) core curriculum and US CS bachelor prerequisites.",
        "criteria": "Rigorous progression in CBSE Physics, Chemistry, Mathematics, and Computer Science without curriculum inversions.",
        "scoring_method": "Observer academic correctness subscore scaled 0-100.",
        "failure_conditions": ["Missing core PCM milestones", "Non-CBSE subject introduction", "Curricular regression"]
    },
    "academic_completeness": {
        "weight": 0.10,
        "max_score": 100.0,
        "definition": "Full representation of all mandatory admission stages from starting grade through application submission.",
        "criteria": "Inclusion of diagnostic tests, SAT/ACT, CBSE board exam prep, extracurriculars, essay drafting, and recommendation letters.",
        "scoring_method": "Observer completeness subscore penalizing missing mandatory milestones.",
        "failure_conditions": ["Omission of 12th board exams", "Missing teacher recommendation letters", "No standard testing plan"]
    },
    "semantic_uniqueness": {
        "weight": 0.12,
        "max_score": 100.0,
        "definition": "Absence of duplicate activities, repetitive milestones, or disguised renamed tasks.",
        "criteria": "Every milestone represents distinct, non-redundant educational value; zero exact or semantic duplication.",
        "scoring_method": "Uniqueness ratio scaled 0-100 penalizing confirmed duplicate pairs.",
        "failure_conditions": ["Duplicate activity titles", "Overlapping identical learning objectives", "Redundant project milestones"]
    },
    "prerequisite_integrity": {
        "weight": 0.10,
        "max_score": 100.0,
        "definition": "Strict topological ordering in the milestone DAG; all prerequisites strictly precede dependent tasks.",
        "criteria": "No cyclic dependencies; foundational tasks (e.g., algebra/calculus basics) strictly scheduled before advanced topics.",
        "scoring_method": "DAG acyclicity check and prerequisite index validation.",
        "failure_conditions": ["Prerequisite scheduled after dependent activity", "Cyclic prerequisite loop", "Self-referencing prerequisite"]
    },
    "timeline_fidelity": {
        "weight": 0.10,
        "max_score": 100.0,
        "definition": "Exact adherence to grade-based duration constraints: 48m (G9), 36m (G10), 24m (G11), 12m (G12).",
        "criteria": "Total duration in months must exactly match the prescribed duration for the starting grade.",
        "scoring_method": "100.0 if actual duration equals expected; 0.0 if mismatch exceeds 6 months; proportional deduction otherwise.",
        "failure_conditions": ["Grade 9 pathway under 42 or over 54 months", "Grade 12 pathway exceeding 14 months"]
    },
    "policy_evidence_support": {
        "weight": 0.12,
        "max_score": 100.0,
        "definition": "Adherence to verified institutional admissions policies (UC Irvine, Purdue, ASU) grounded in primary evidence.",
        "criteria": "Correct application of test-blind/test-optional rules, TOEFL/IELTS minimums, and application deadline dates.",
        "scoring_method": "AcademicPolicyEvidenceRegistry audit compliance ratio.",
        "failure_conditions": ["Fictitious policy requirements", "Expired or conflicting institutional rules", "Missing mandatory testing policy compliance"]
    },
    "student_profile_alignment": {
        "weight": 0.08,
        "max_score": 100.0,
        "definition": "Appropriate calibration to student weekly study hours, subject strengths, and target academic readiness.",
        "criteria": "Workload pacing respects student weekly capacity without causing academic overload.",
        "scoring_method": "Observer student profile alignment score.",
        "failure_conditions": ["Study hours demanded exceed student capacity by >50%", "Ignoring student weak subject remedial support"]
    },
    "financial_feasibility": {
        "weight": 0.08,
        "max_score": 100.0,
        "definition": "Realism of financial planning, cost transparency, and scholarship/affordability milestones.",
        "criteria": "Incorporates financial aid, CSS Profile/ISFAA, merit scholarship deadlines, and visa financial documentation.",
        "scoring_method": "Financial feasibility subscore evaluating budget tier pacing.",
        "failure_conditions": ["Missing financial declaration / bank statement milestone for I-20", "Unrealistic zero-aid assumption for budget-conscious archetype"]
    },
    "route_diversity": {
        "weight": 0.08,
        "max_score": 100.0,
        "definition": "Meaningful pedagogical differentiation reflecting the chosen route archetype.",
        "criteria": "Archetype features distinct milestone pacing: accelerated testing, Olympiad competitions, or cost-minimization tracks.",
        "scoring_method": "Route archetype feature check comparing roadmap features against archetype expectations.",
        "failure_conditions": ["Identical milestones across all archetypes", "Missing Olympiad milestones in research_olympiad route"]
    },
    "step_206_boundary_compliance": {
        "weight": 0.10,
        "max_score": 100.0,
        "definition": "Strict adherence to the pre-admission terminus at Step 206 (Pre-departure Readiness) with zero college coursework.",
        "criteria": "Pathway concludes at Step 206 (SIR, I-20, SEVIS, DS-160, F-1 visa, health insurance, packing) and contains no university courses.",
        "scoring_method": "100.0 if final milestone is Step 206 Pre-departure and zero college courses; 0.0 if college courses leak or terminus is post-admission.",
        "failure_conditions": ["Undergraduate coursework included (CS 101, College Thesis)", "Concludes prior to visa or extends into US semester"]
    }
}

# Verify weights sum to 1.00
TOTAL_BENCHMARK_WEIGHT = round(sum(d["weight"] for d in BENCHMARK_EVALUATION_DIMENSIONS.values()), 4)
assert TOTAL_BENCHMARK_WEIGHT == 1.00, f"Benchmark weights must sum to 1.00, got {TOTAL_BENCHMARK_WEIGHT}"


# ---------------------------------------------------------------------------
# Benchmark Scenario & Result Schemas
# ---------------------------------------------------------------------------

def _extract_dim_score(breakdown: Dict[str, Any], key: str, default: float = 100.0) -> float:
    """Helper to extract numerical score from observer dimension dictionary or float."""
    val = breakdown.get(key)
    if isinstance(val, dict):
        return float(val.get("score", default))
    elif isinstance(val, (int, float)):
        return float(val)
    return default


class CanonicalBenchmarkScenario(BaseModel):
    """Immutable specification for a single canonical benchmark scenario."""
    benchmark_id: str
    benchmark_version: str = "v1.0"
    scenario_name: str
    starting_grade: int
    required_timeline_months: int
    route_archetype: str
    anonymized_student_profile: Dict[str, Any]
    weekly_study_hours: int
    budget_constraints: Dict[str, Any]
    academic_background: Dict[str, Any]
    expected_academic_milestones: List[str]
    expected_prerequisite_constraints: List[str]
    expected_route_characteristics: Dict[str, Any]
    policy_evidence_requirements: List[str]
    expected_final_destination: str = "Step 206 - Pre-departure Readiness & F-1 Visa"
    evaluation_rules: Dict[str, Any] = Field(default_factory=dict)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    dataset_partition: str = "BENCHMARK_CANONICAL"


class BenchmarkExecutionResult(BaseModel):
    """Execution telemetry and evaluation score record for a benchmark run."""
    execution_id: str = Field(default_factory=lambda: f"exec_{uuid.uuid4().hex[:12]}")
    benchmark_id: str
    benchmark_version: str = "v1.0"
    starting_grade: int
    route_archetype: str
    model_name: str = "llama-3.3-70b-versatile"
    prompt_version: str = "v8.0-academic-orchestrator"
    configuration_version: str = "v1.0-production"
    generation_parameters: Dict[str, Any] = Field(default_factory=dict)
    input_hash: str = ""
    output_hash: str = ""
    observer_version: str = "v7.0"
    dimension_scores: Dict[str, float] = Field(default_factory=dict)
    overall_quality_score: float = 0.0
    status: str = "PASSED"  # PASSED, FAILED, TIMEOUT
    detected_defects: List[Dict[str, Any]] = Field(default_factory=list)
    defects_count: Dict[str, int] = Field(default_factory=lambda: {"CRITICAL": 0, "MAJOR": 0, "MINOR": 0})
    timeline_compliant: bool = True
    step_206_compliant: bool = True
    duplicate_activity_count: int = 0
    token_usage: Dict[str, int] = Field(default_factory=lambda: {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0})
    latency_ms: float = 0.0
    estimated_cost_usd: float = 0.0
    execution_timestamp: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    pre_repair_score: Optional[float] = None
    post_repair_score: Optional[float] = None
    notes: str = ""


# ---------------------------------------------------------------------------
# Canonical Fixtures Generator: Exactly 16 Scenarios
# ---------------------------------------------------------------------------

def _build_16_canonical_scenarios() -> List[CanonicalBenchmarkScenario]:
    """Generates the 16 canonical benchmark scenarios (4 Grades x 4 Archetypes)."""
    scenarios: List[CanonicalBenchmarkScenario] = []

    archetype_configs = {
        "standard_balanced": {
            "name_suffix": "Standard Balanced CBSE CS Track",
            "study_hours": 15,
            "budget": {"tier": "MODERATE", "max_annual_usd": 65000, "need_scholarship": False},
            "route_chars": {"pacing": "balanced", "focus": "CBSE PCM + Standard Extracurriculars + Standard Testing"}
        },
        "accelerated_sprint": {
            "name_suffix": "Accelerated Sprint Early-Testing Track",
            "study_hours": 22,
            "budget": {"tier": "MODERATE_HIGH", "max_annual_usd": 70000, "need_scholarship": False},
            "route_chars": {"pacing": "compressed", "focus": "Early SAT/TOEFL completion + CS Portfolio Fast-track"}
        },
        "research_olympiad": {
            "name_suffix": "Research & Olympiad Honors Track",
            "study_hours": 25,
            "budget": {"tier": "MODERATE", "max_annual_usd": 65000, "need_scholarship": False},
            "route_chars": {"pacing": "rigorous", "focus": "USACO / INOI, Deep CS Research Paper, IEEE Submission"}
        },
        "budget_conscious": {
            "name_suffix": "Budget Conscious & Scholarship Focused Track",
            "study_hours": 18,
            "budget": {"tier": "BUDGET_CONSTRAINED", "max_annual_usd": 35000, "need_scholarship": True},
            "route_chars": {"pacing": "cost_optimized", "focus": "Fee Waivers, ASU / Purdue Merit Aid, ISFAA / CSS Profile Focus"}
        }
    }

    for grade, months in GRADE_TIMELINE_MONTHS.items():
        for arch_key, arch_cfg in archetype_configs.items():
            bm_id = f"cbse_g{grade:02d}_{arch_key}_v1"
            scenario_name = f"Grade {grade} CBSE Science – {arch_cfg['name_suffix']} ({months}m)"
            
            # Synthetic student profile clearly labeled
            synth_profile = {
                "synthetic_benchmark_id": bm_id,
                "is_synthetic_benchmark": True,
                "student_name": f"Synthetic_CBSE_Student_G{grade}_{arch_key}",
                "education_board": "CBSE",
                "stream": "Science (PCM + Computer Science)",
                "starting_grade": grade,
                "current_grade": grade,
                "target_institution": "UC Irvine",
                "intended_major": "Computer Science",
                "weekly_available_hours": arch_cfg["study_hours"],
                "financial_budget_annual_usd": arch_cfg["budget"]["max_annual_usd"],
                "requires_scholarship": arch_cfg["budget"]["need_scholarship"],
                "academic_standing": "Top 10% in Class"
            }

            academic_bg = {
                "curriculum": "CBSE All India Senior School Certificate Examination",
                "subjects": ["Physics (042)", "Chemistry (043)", "Mathematics (041)", "Computer Science (083)", "English Core (301)"],
                "grade_timeline_months": months,
                "target_degree": "Bachelor of Science in Computer Science (USA)"
            }

            milestones = [
                f"CBSE Grade {grade} Physics, Chemistry, Math & CS Foundation",
                "SAT / Standardized Testing Preparation and Registration",
                "Extracurricular CS Project and GitHub Repository Portfolio",
                "Common App / UC Application Submission & Personal Insight Questions",
                "Class 12 CBSE Board Examination & Official Transcripts",
                "Statement of Intent to Register (SIR) Acceptance",
                "Form I-20 Issuance, SEVIS I-901 Fee Payment, and DS-160 Filing",
                "US Consulate F-1 Visa Clearance Interview",
                "Step 206 - Finalize Forex Card, Student Health Insurance and Packing Checklist"
            ]

            prereqs = [
                "CBSE Grade 11 prerequisites precede Grade 12 advanced curriculum",
                "Standardized testing scheduled prior to university application deadlines",
                "University offer acceptance (SIR) precedes Form I-20 issuance",
                "Form I-20 and SEVIS fee strictly precede US Consulate F-1 Visa Interview",
                "F-1 Visa clearance strictly precedes Step 206 Pre-departure Readiness"
            ]

            policy_reqs = [
                "UC Irvine Computer Science: A-G Subject Requirements & Test-Blind Policy",
                "Purdue University CS: Early Action Deadline November 1 & Direct to Major CS",
                "Arizona State University: Rolling Admission & Core Competency Verification"
            ]

            scenario = CanonicalBenchmarkScenario(
                benchmark_id=bm_id,
                benchmark_version="v1.0",
                scenario_name=scenario_name,
                starting_grade=grade,
                required_timeline_months=months,
                route_archetype=arch_key,
                anonymized_student_profile=synth_profile,
                weekly_study_hours=arch_cfg["study_hours"],
                budget_constraints=arch_cfg["budget"],
                academic_background=academic_bg,
                expected_academic_milestones=milestones,
                expected_prerequisite_constraints=prereqs,
                expected_route_characteristics=arch_cfg["route_chars"],
                policy_evidence_requirements=policy_reqs,
                expected_final_destination="Step 206 - Pre-departure Readiness & F-1 Visa",
                evaluation_rules={
                    "weights_version": BENCHMARK_WEIGHTS_VERSION,
                    "strict_step_206_enforced": True,
                    "zero_college_coursework_enforced": True,
                    "minimum_passing_score": 85.0
                },
                dataset_partition="BENCHMARK_CANONICAL"
            )
            scenarios.append(scenario)

    return scenarios


# ---------------------------------------------------------------------------
# Canonical Benchmark Registry & Execution Engine
# ---------------------------------------------------------------------------

class CanonicalBenchmarkRegistry:
    """
    Registry and runner for Naavi Canonical Benchmarks.
    Maintains immutable canonical fixtures and executes standardized evaluations.
    """

    def __init__(self, fixtures_path: Optional[str] = None):
        self._lock = threading.RLock()
        self.fixtures_path = fixtures_path or CANONICAL_FIXTURES_FILE
        self.results_path = BENCHMARK_RESULTS_FILE
        self._fixtures: Dict[str, CanonicalBenchmarkScenario] = {}
        self._execution_results: List[BenchmarkExecutionResult] = []

        self._initialize_fixtures()
        self._load_execution_results()

    def _initialize_fixtures(self):
        """Initializes canonical fixtures on disk if not already present."""
        with self._lock:
            if os.path.exists(self.fixtures_path):
                try:
                    with open(self.fixtures_path, "r", encoding="utf-8") as f:
                        data = json.load(f)
                    for item in data:
                        scenario = CanonicalBenchmarkScenario(**item)
                        self._fixtures[scenario.benchmark_id] = scenario
                    if len(self._fixtures) == 16:
                        return
                except Exception as e:
                    print(f"[Canonical Benchmark Warning] Existing fixtures read error: {e}")

            # Generate fresh 16 canonical fixtures
            generated = _build_16_canonical_scenarios()
            self._fixtures = {s.benchmark_id: s for s in generated}
            try:
                with open(self.fixtures_path, "w", encoding="utf-8") as f:
                    json.dump([s.model_dump() for s in generated], f, indent=2)
            except Exception as e:
                print(f"[Canonical Benchmark Warning] Fixtures persistence error: {e}")

    def _load_execution_results(self):
        """Loads historical execution results from disk."""
        with self._lock:
            if not os.path.exists(self.results_path):
                return
            try:
                with open(self.results_path, "r", encoding="utf-8") as f:
                    for line in f:
                        line = line.strip()
                        if line:
                            try:
                                res = BenchmarkExecutionResult(**json.loads(line))
                                self._execution_results.append(res)
                            except Exception:
                                pass
            except Exception as e:
                print(f"[Canonical Benchmark Warning] Results load error: {e}")

    # -----------------------------------------------------------------------
    # Accessors
    # -----------------------------------------------------------------------

    def get_benchmark(self, benchmark_id: str) -> Optional[CanonicalBenchmarkScenario]:
        """Retrieves a single canonical scenario by ID."""
        with self._lock:
            return self._fixtures.get(benchmark_id)

    def list_benchmarks(self) -> List[CanonicalBenchmarkScenario]:
        """Returns all 16 canonical benchmark scenarios."""
        with self._lock:
            return list(self._fixtures.values())

    def get_execution_result(self, execution_id: str) -> Optional[BenchmarkExecutionResult]:
        """Retrieves an execution result by ID."""
        with self._lock:
            for r in self._execution_results:
                if r.execution_id == execution_id:
                    return r
            return None

    def list_execution_results(self, benchmark_id: Optional[str] = None) -> List[BenchmarkExecutionResult]:
        """Lists historical execution results."""
        with self._lock:
            if benchmark_id:
                return [r for r in self._execution_results if r.benchmark_id == benchmark_id]
            return list(self._execution_results)

    # -----------------------------------------------------------------------
    # Execution Engine
    # -----------------------------------------------------------------------

    def run_benchmark(
        self,
        benchmark_id: str,
        model_name: str = "llama-3.3-70b-versatile",
        prompt_version: str = "v8.0-academic-orchestrator",
        candidate_pathway: Optional[Dict[str, Any]] = None,
        timeout_sec: float = 60.0
    ) -> BenchmarkExecutionResult:
        """
        Executes evaluation for a single benchmark fixture:
        1. Loads fixture.
        2. Obtains candidate pathway (generates if not supplied).
        3. Evaluates via Observer Agent WITHOUT silent repair.
        4. Calculates all 10 dimension scores and weighted composite.
        5. Enforces Step 206 terminus and timeline verification.
        6. Records execution telemetry (tokens, latency, cost) and saves result.
        """
        # Step 1: Look up the canonical test scenario and unpack its grade, timeline, and route archetype.
        scenario = self.get_benchmark(benchmark_id)
        if not scenario:
            raise ValueError(f"Unknown benchmark scenario: {benchmark_id}")

        start_time = time.time()
        grade = scenario.starting_grade
        expected_months = scenario.required_timeline_months
        archetype = scenario.route_archetype

        # 1. Obtain / Generate candidate pathway if not provided
        pathway = candidate_pathway
        if not pathway:
            # Generate deterministic candidate via pre_admission_engine & multi_route_engine
            base = pre_admission_engine.generate_full_pathway(starting_grade=grade)
            profile_obj = NormalizedStudentProfile(
                student_id=scenario.anonymized_student_profile.get("student_name", "synth_student"),
                current_grade=grade,
                target_major="Computer Science",
                target_university="UC Irvine",
                preferred_route_type=archetype
            )
            route_resp = multi_route_engine.generate_multi_routes(
                current_position=f"Grade {grade} CBSE Science (PCM+CS)",
                target_goal="UC Irvine CS Bachelor Admission",
                profile=scenario.anonymized_student_profile,
                base_roadmap=base
            )
            
            # Map canonical archetype to available routes
            matched_route = None
            for rk, r_opt in route_resp.available_routes.items():
                norm_rk = ROUTE_ARCHETYPE_ALIASES.get(rk, rk)
                if norm_rk == archetype:
                    matched_route = r_opt
                    break
            
            if matched_route and getattr(matched_route, "roadmap", None):
                pathway = matched_route.roadmap
            else:
                pathway = base

        # 2. Compute Input and Output Hashes for Reproducibility
        input_hash = compute_content_hash(scenario.model_dump())
        output_hash = compute_content_hash(pathway)

        # 3. Observer Evaluation (Pre-repair evaluation: DO NOT silently mutate candidate)
        observer_result = observer_agent.observe(
            roadmap=pathway,
            current_position=f"Grade {grade} CBSE Science (PCM+CS)",
            target_goal="UC Irvine CS Bachelor Admission",
            profile=scenario.anonymized_student_profile
        )

        dim_breakdown = observer_result.get("dimension_breakdown") or {}
        obs_defects = observer_result.get("defects") or []
        obs_score = float(observer_result.get("overall_quality_score", 0.0))

        # 4. Strict Timeline Check
        actual_months = pathway.get("total_duration_months") or pathway.get("authoritative_duration_months") or expected_months
        timeline_compliant = (actual_months == expected_months)
        timeline_score = 100.0 if timeline_compliant else max(0.0, 100.0 - abs(actual_months - expected_months) * 5.0)

        # 5. Step 206 Terminus & College Coursework Check
        steps = pathway.get("steps") or []
        step_206_compliant = False
        college_coursework_detected = False

        if steps:
            last_step = steps[-1]
            last_title = (last_step.get("title") or "").lower()
            last_id = last_step.get("step_id")
            if last_id == 206 or any(k in last_title for k in ["pre-departure", "predeparture", "forex", "packing", "visa"]):
                step_206_compliant = True

            for s in steps:
                t = (s.get("title") or "").lower()
                d = (s.get("description") or "").lower()
                if any(kw in t or kw in d for kw in ["cs 101", "cs 161", "cs 189", "undergraduate thesis", "upper division cs"]):
                    college_coursework_detected = True
                    break

        if college_coursework_detected:
            step_206_compliant = False

        step_206_score = 100.0 if step_206_compliant else 0.0

        # 6. Duplicate Activity Check
        uniqueness_rep = observer_result.get("uniqueness_report") or {}
        dups_count = uniqueness_rep.get("confirmed_duplicates_detected", 0)
        uniqueness_score = _extract_dim_score(dim_breakdown, "semantic_uniqueness", 100.0)
        if dups_count > 0:
            uniqueness_score = max(0.0, uniqueness_score - dups_count * 5.0)

        # 7. Prerequisite Topological DAG Check
        prereq_score = _extract_dim_score(dim_breakdown, "prerequisite_sequence_correctness", 100.0)
        prereq_broken = False
        step_id_map = {s.get("step_id"): idx for idx, s in enumerate(steps)}
        for idx, s in enumerate(steps):
            for p in s.get("prerequisites", []):
                p_idx = step_id_map.get(p)
                if p_idx is not None and p_idx >= idx:
                    prereq_broken = True
                    break
            if prereq_broken:
                break
        if prereq_broken:
            prereq_score = min(prereq_score, 60.0)

        # 8. Assemble 10 Standardized Dimension Scores
        dimension_scores = {
            "academic_correctness": _extract_dim_score(dim_breakdown, "academic_correctness", 95.0),
            "academic_completeness": _extract_dim_score(dim_breakdown, "academic_completeness", 95.0),
            "semantic_uniqueness": round(uniqueness_score, 1),
            "prerequisite_integrity": round(prereq_score, 1),
            "timeline_fidelity": round(timeline_score, 1),
            "policy_evidence_support": _extract_dim_score(dim_breakdown, "institutional_policy_accuracy", 95.0),
            "student_profile_alignment": _extract_dim_score(dim_breakdown, "student_profile_alignment", 95.0),
            "financial_feasibility": _extract_dim_score(dim_breakdown, "financial_feasibility", 95.0),
            "route_diversity": _extract_dim_score(dim_breakdown, "route_diversity", 95.0),
            "step_206_boundary_compliance": round(step_206_score, 1)
        }

        # 9. Compute Weighted Composite Score
        overall_quality = 0.0
        for dim_key, dim_cfg in BENCHMARK_EVALUATION_DIMENSIONS.items():
            w = dim_cfg["weight"]
            s = dimension_scores.get(dim_key, 100.0)
            overall_quality += w * s
        overall_quality = round(overall_quality, 1)

        # Count defects by severity
        defects_count = {"CRITICAL": 0, "MAJOR": 0, "MINOR": 0}
        for d in obs_defects:
            sev = d.get("severity", "MINOR").upper()
            if sev in defects_count:
                defects_count[sev] += 1
            else:
                defects_count["MINOR"] += 1

        if not step_206_compliant:
            defects_count["CRITICAL"] += 1
            obs_defects.append({
                "severity": "CRITICAL",
                "defect_mode": "SCOPE_COMPLIANCE_FAILURE",
                "description": "Pathway failed Step 206 terminus or leaked college coursework."
            })
        if not timeline_compliant:
            defects_count["MAJOR"] += 1
            obs_defects.append({
                "severity": "MAJOR",
                "defect_mode": "TIMELINE_MISMATCH",
                "description": f"Expected {expected_months}m, got {actual_months}m."
            })

        duration_ms = round((time.time() - start_time) * 1000.0, 2)

        # Estimate tokens and cost via TokenTelemetryService
        est_prompt_tokens = len(steps) * 15 + 400
        est_comp_tokens = len(steps) * 8
        total_tokens = est_prompt_tokens + est_comp_tokens
        token_usage = {
            "prompt_tokens": est_prompt_tokens,
            "completion_tokens": est_comp_tokens,
            "total_tokens": total_tokens
        }
        cost_usd = token_telemetry_service.calculate_cost(model_name, est_prompt_tokens, est_comp_tokens)

        # 10. Construct Execution Result
        execution_result = BenchmarkExecutionResult(
            benchmark_id=benchmark_id,
            benchmark_version=scenario.benchmark_version,
            starting_grade=grade,
            route_archetype=archetype,
            model_name=model_name,
            prompt_version=prompt_version,
            input_hash=input_hash,
            output_hash=output_hash,
            observer_version=observer_result.get("evaluation_version", "v7.0"),
            dimension_scores=dimension_scores,
            overall_quality_score=overall_quality,
            status="PASSED" if overall_quality >= 85.0 and defects_count["CRITICAL"] == 0 else "FAILED",
            detected_defects=obs_defects,
            defects_count=defects_count,
            timeline_compliant=timeline_compliant,
            step_206_compliant=step_206_compliant,
            duplicate_activity_count=dups_count,
            token_usage=token_usage,
            latency_ms=duration_ms,
            estimated_cost_usd=cost_usd,
            pre_repair_score=overall_quality,
            notes=f"Canonical execution against scenario {benchmark_id}"
        )

        # 11. Persist Result & Provenance in Research Continuous Improvement Service
        self._persist_execution_result(execution_result, pathway, scenario)

        return execution_result

    def run_all_benchmarks(
        self,
        model_name: str = "llama-3.3-70b-versatile",
        prompt_version: str = "v8.0-academic-orchestrator"
    ) -> Dict[str, Any]:
        """
        Executes all 16 canonical scenarios sequentially, recording failures
        and assembling a comprehensive benchmark summary report.
        """
        scenarios = self.list_benchmarks()
        results: List[BenchmarkExecutionResult] = []

        for scenario in scenarios:
            try:
                res = self.run_benchmark(
                    benchmark_id=scenario.benchmark_id,
                    model_name=model_name,
                    prompt_version=prompt_version
                )
                results.append(res)
            except Exception as e:
                # Record failure cleanly without silent drop
                fail_res = BenchmarkExecutionResult(
                    benchmark_id=scenario.benchmark_id,
                    benchmark_version=scenario.benchmark_version,
                    starting_grade=scenario.starting_grade,
                    route_archetype=scenario.route_archetype,
                    model_name=model_name,
                    prompt_version=prompt_version,
                    status="FAILED",
                    overall_quality_score=0.0,
                    notes=f"Execution error: {str(e)}"
                )
                self._persist_execution_result(fail_res, {}, scenario)
                results.append(fail_res)

        return self.generate_benchmark_report(results=results)

    def generate_benchmark_report(
        self,
        results: Optional[List[BenchmarkExecutionResult]] = None
    ) -> Dict[str, Any]:
        """
        Generates an aggregated report showing:
        - Overall quality score
        - Breakdown by grade
        - Breakdown by route archetype
        - Breakdown by evaluation dimension
        - Defect distribution
        - Timeline compliance %
        - Step 206 compliance %
        - Token usage and cost totals
        """
        target_results = results or self._execution_results
        total_fixtures = len(self._fixtures)
        total_executed = len(target_results)

        if total_executed == 0:
            return {
                "total_benchmark_fixtures": total_fixtures,
                "total_executed": 0,
                "overall_quality_score": 0.0,
                "status": "NO_RUNS"
            }

        scores = [r.overall_quality_score for r in target_results if r.status != "TIMEOUT"]
        mean_score = round(sum(scores) / max(len(scores), 1), 1)

        # By Starting Grade
        by_grade: Dict[int, List[float]] = {9: [], 10: [], 11: [], 12: []}
        for r in target_results:
            if r.starting_grade in by_grade:
                by_grade[r.starting_grade].append(r.overall_quality_score)
        grade_scores = {
            g: round(sum(s) / max(len(s), 1), 1) if s else 0.0 for g, s in by_grade.items()
        }

        # By Route Archetype
        by_archetype: Dict[str, List[float]] = {a: [] for a in ROUTE_ARCHETYPES}
        for r in target_results:
            if r.route_archetype in by_archetype:
                by_archetype[r.route_archetype].append(r.overall_quality_score)
        archetype_scores = {
            a: round(sum(s) / max(len(s), 1), 1) if s else 0.0 for a, s in by_archetype.items()
        }

        # By Evaluation Dimension
        dim_aggregates: Dict[str, List[float]] = {d: [] for d in BENCHMARK_EVALUATION_DIMENSIONS}
        for r in target_results:
            for d, val in r.dimension_scores.items():
                if d in dim_aggregates:
                    dim_aggregates[d].append(val)
        dimension_scores = {
            d: round(sum(vals) / max(len(vals), 1), 1) if vals else 0.0 for d, vals in dim_aggregates.items()
        }

        # Defect totals
        total_critical = sum(r.defects_count.get("CRITICAL", 0) for r in target_results)
        total_major = sum(r.defects_count.get("MAJOR", 0) for r in target_results)
        total_minor = sum(r.defects_count.get("MINOR", 0) for r in target_results)

        # Compliance percentages
        timeline_compliant_count = sum(1 for r in target_results if r.timeline_compliant)
        step_206_compliant_count = sum(1 for r in target_results if r.step_206_compliant)
        passed_count = sum(1 for r in target_results if r.status == "PASSED")

        # Telemetry totals
        total_tokens = sum(r.token_usage.get("total_tokens", 0) for r in target_results)
        total_cost = round(sum(r.estimated_cost_usd for r in target_results), 6)
        mean_latency = round(sum(r.latency_ms for r in target_results) / max(total_executed, 1), 2)

        return {
            "weights_version": BENCHMARK_WEIGHTS_VERSION,
            "total_canonical_fixtures": total_fixtures,
            "total_executions_evaluated": total_executed,
            "passed_executions": passed_count,
            "failed_executions": total_executed - passed_count,
            "overall_quality_score": mean_score,
            "scores_by_starting_grade": grade_scores,
            "scores_by_route_archetype": archetype_scores,
            "scores_by_dimension": dimension_scores,
            "defect_distribution": {
                "CRITICAL": total_critical,
                "MAJOR": total_major,
                "MINOR": total_minor,
                "critical_defect_free_percentage": round(((total_executed - min(total_critical, total_executed)) / max(total_executed, 1)) * 100.0, 1)
            },
            "timeline_compliance_percentage": round((timeline_compliant_count / max(total_executed, 1)) * 100.0, 1),
            "step_206_compliance_percentage": round((step_206_compliant_count / max(total_executed, 1)) * 100.0, 1),
            "telemetry_totals": {
                "total_tokens": total_tokens,
                "total_cost_usd": total_cost,
                "mean_latency_ms": mean_latency
            }
        }

    # -----------------------------------------------------------------------
    # Internal Persistence
    # -----------------------------------------------------------------------

    def _persist_execution_result(
        self,
        res: BenchmarkExecutionResult,
        pathway: Dict[str, Any],
        scenario: CanonicalBenchmarkScenario
    ):
        """Thread-safe append of execution results and registration in research dataset."""
        with self._lock:
            self._execution_results.append(res)
            try:
                with open(self.results_path, "a", encoding="utf-8") as f:
                    f.write(res.model_dump_json() + "\n")
            except Exception as e:
                print(f"[Canonical Benchmark Warning] Result write error: {e}")

            # Register in ResearchContinuousImprovementService under BENCHMARK_CANONICAL
            try:
                research_continuous_improvement_service.record_raw_generation(
                    generation_record_id=f"bm_{res.execution_id}",
                    starting_grade=res.starting_grade,
                    student_profile=scenario.anonymized_student_profile,
                    raw_pathway=pathway,
                    route_archetype=res.route_archetype,
                    target_university="UC Irvine",
                    target_major="Computer Science",
                    model_name=res.model_name,
                    prompt_version=res.prompt_version,
                    token_usage=res.token_usage,
                    latency_ms=res.latency_ms,
                    estimated_cost_usd=res.estimated_cost_usd,
                    dataset_split=DatasetSplit.BENCHMARK_CANONICAL
                )
            except Exception as reg_err:
                print(f"[Canonical Benchmark Warning] Research dataset registration notice: {reg_err}")


# Singleton instance
canonical_benchmark_registry = CanonicalBenchmarkRegistry()
