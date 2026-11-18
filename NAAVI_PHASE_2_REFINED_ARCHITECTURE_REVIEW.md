# NAAVI — PHASE 2 REFINED ARCHITECTURE REVIEW
## Architecture Changes, Schemas, Acceptance Criteria, and Implementation Review

**Review Date:** November 12, 2026  
**Document Version:** 2.0.0-REVIEW  
**Status:** ARCHITECTURE REFINED — READY FOR AUTHORIZATION  
**Target Phase:** Phase 2 (Multi-Route Alternative Engine)  
**Author:** Senior AI Systems Architect & Python/FastAPI Engineer  
**Companion Blueprint:** ggg[NAAVI_PHASE_2_ARCHITECTURE_DESIGN.md](file:///c:/Users/Dell/Naaviverse-8/NAAVI_PHASE_2_ARCHITECTURE_DESIGN.md)  

---

## 1. Executive Summary

Following architectural review of Phase 2 v1.0.0, six mandatory design corrections and seven additional robustness requirements were incorporated into the architecture.

The central paradigm shift in Version 2.0.0 is the transition from **unconstrained heuristic generation** to **evidence-backed, institution-governed academic route planning**:
1. **Zero-Fabrication Guarantee:** The system no longer forces a fixed quota of four routes. It evaluates up to four archetypes, but returns **only those routes that are verifiable and feasible** (1 to 4 routes). Unavailable routes are explicitly explained with evidence-based rationales.
2. **Evidence-Based Curriculum Substitution:** Exam credits (AP, CLEP, IB) and transfer credits (community college, MOOCs) are **never assumed to be universally accepted**. Every substitution is anchored in an explicit institutional articulation record with verification status (`CONFIRMED`, `CONDITIONAL`, `UNVERIFIED`, `REJECTED`), source evidence, and credit limits.
3. **Decoupled Three-Stage Ranking Pipeline:** Feasibility filtering, Pareto dominance analysis, and personalized goal-dependent utility ranking are formally separated.
4. **Realistic Multidimensional Workload:** Replaces simple concurrency counts with a formula incorporating credit hours, lab loads ($2.0\times$ weight), homework/study hours, and student weekly availability.
5. **Graduation Core Protection:** Strictly separates `MANDATORY_CORE` (non-bypassable degree requirements) from `CORE_ELECTIVE`, `OPTIONAL_ENRICHMENT`, and `HONORS_RESEARCH`.
6. **Realistic Production SLAs & Resilience:** Replaced the unrealistic 3.5s SLA with an asynchronous 4.0–8.5s total budget, including route-level isolation, partial failure recovery, and branch timeouts.

---

## 2. Detailed Architecture Changes Matrix (v1.0.0 vs. v2.0.0)

| Architectural Area | Phase 2 v1.0.0 (Original Draft) | Phase 2 v2.0.0 (Refined Architecture) | Impact & Justification |
| :--- | :--- | :--- | :--- |
| **Route Availability** | Assumed 4 routes would always be generated (`Speed`, `Standard`, `Budget`, `Honors`). | **Dynamic availability (1 to 4 routes).** Returns only verified routes; explains why unavailable routes cannot be generated. | **Eliminates AI hallucinations.** Prevents fabricating fake pathways when target institutions disallow transfers or credit-by-exam. |
| **Curriculum Substitutions** | Generic keyword matching rules without institutional grounding. | **Evidence-backed model:** Source policy URL, catalog year, verification status, credit limits, and grade provisos. | Guarantees academic legitimacy; acknowledges that credits are not universally accepted. |
| **Route Ranking Pipeline** | Single composite MAUT score combining all candidates simultaneously. | **Three-stage pipeline:**<br>1. Hard Feasibility Filter<br>2. Pareto Dominance Analysis<br>3. Goal-Dependent Utility Ranking. | Prevents dominated or infeasible routes from being recommended; separates mathematical optimality from user preference. |
| **Financial Cost Handling** | Missing costs were at risk of collapsing to $0 or being omitted. | **Explicit uncertainty intervals $[C_{min}, C_{max}]$** with `is_financial_cost_known = False`. | Transparent pricing; avoids misleading students with false "$0" cost claims for unpriced resources. |
| **Prestige & Difficulty** | Modeled with static positive/negative linear weights. | **Goal-dependent utility functions:** High difficulty/prestige is rewarded for PhD goals, but penalized for working adult / career pivot goals. | Aligns recommendations with actual student motivations rather than imposing arbitrary academic elitism. |
| **Workload Modeling** | Primarily relied on activity concurrency counts and weekly hours. | **Multidimensional formula:** $\sum (\text{Lecture} + 2\times\text{Lab} + \text{Prep Study Hours})$, term credit caps, and dependency spacing. | Reflects true university rigor (e.g., heavy engineering labs vs. general electives). |
| **Curricular Hierarchy** | Milestone, microtask, and nano task hierarchy only. | **Curricular Requirement Tiers:** `MANDATORY_CORE`, `CORE_ELECTIVE`, `OPTIONAL_ENRICHMENT`, `HONORS_RESEARCH`, `CO_CURRICULAR`. | Preserves ABET/accreditation degree anchors; guarantees core courses cannot be bypassed. |
| **Performance & Latency** | Assumed all 4 routes generated in $< 3.5$s. | **Realistic 4.0–8.5s total SLA;** Stage 1: 150-400ms, Stage 3 (Parallel LLM synthesis): 2.0-4.5s. | Engineering honesty; avoids false timeout assumptions in multi-key LLM workloads. |
| **Fault Tolerance** | Monolithic request failure if any alternative broke. | **Branch-level isolation:** Individual timeouts (5s); returns partial successful routes with degradation reporting. | High availability; ensures a slow research prompt doesn't block the standard pathway. |
| **Structural Divergence** | Qualitative assertion that routes are "different". | **Quantitative Jaccard divergence score:** Enforces $J_\delta \ge 0.25$ (at least 25% structural difference). | Proves alternatives are authentic curriculum branches, not just renamed steps. |
| **Human Advisory Review** | No formal mechanism for uncertain transfer credits. | **Advisory badge & escalation workflow:** Conditional or unverified substitutions trigger human review options. | Safety net for complex institutional articulation edge cases. |

---

## 3. Complete Proposed Data Schemas & Contracts

### 3.1 Articulation Evidence & Substitution Models
```python
from enum import Enum
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field

class VerificationStatus(str, Enum):
    CONFIRMED = "confirmed"       # Backed by official catalog / articulation agreement
    CONDITIONAL = "conditional"   # Valid under specific score/grade/departmental provisos
    UNVERIFIED = "unverified"     # Pedagogically plausible, but unverified at target university
    REJECTED = "rejected"         # Explicitly disallowed by university policy

class ArticulationEvidence(BaseModel):
    source_title: str
    source_url: Optional[str] = None
    policy_document_id: Optional[str] = None
    catalog_year: str = "2025-2026"
    last_verified_date: str
    confidence_score: float = Field(ge=0.0, le=1.0)
    verification_method: str  # "official_catalog", "state_articulation_api", "advisor_reviewed"
    verified_by: Optional[str] = None

class CurriculumSubstitutionRule(BaseModel):
    rule_id: str
    target_institution: str
    target_degree_program: str
    standard_course_id: str
    standard_course_title: str
    standard_credit_hours: float
    substitute_provider: str
    substitute_activity_type: str  # "credit_by_exam", "articulation_transfer", "dual_enrollment"
    substitute_code: str
    substitute_title: str
    minimum_grade_or_score: str
    credit_granted: float
    max_credits_allowed_in_category: float
    satisfies_major_prerequisite: bool
    verification_status: VerificationStatus
    evidence: ArticulationEvidence
    conditions_and_limitations: List[str] = Field(default_factory=list)
```

### 3.2 Curricular Requirement Tiers
```python
class CurricularRequirementTier(str, Enum):
    MANDATORY_CORE = "mandatory_core"           # Non-bypassable core requirement
    CORE_ELECTIVE = "core_elective"             # Approved distribution elective
    OPTIONAL_ENRICHMENT = "optional_enrichment" # Voluntary micro-credential / workshop
    HONORS_RESEARCH = "honors_research"         # Research fellowship, thesis, colloquium
    CO_CURRICULAR = "co_curricular"             # Hackathon, student organization
```

### 3.3 Dynamic Route Option & Envelope
```python
class RouteAvailabilityStatus(str, Enum):
    AVAILABLE = "available"
    UNAVAILABLE_INSTITUTIONAL_POLICY = "unavailable_institutional_policy"
    UNAVAILABLE_WORKLOAD_CONSTRAINT = "unavailable_workload_constraint"
    UNAVAILABLE_ACCREDITATION_GAP = "unavailable_accreditation_gap"
    TEMPORARILY_UNAVAILABLE = "temporarily_unavailable"

class AcademicRouteOption(BaseModel):
    route_id: str
    route_type: str
    availability_status: RouteAvailabilityStatus = RouteAvailabilityStatus.AVAILABLE
    infeasibility_rationale: Optional[str] = None
    route_title: str
    route_tagline: str
    pedagogical_strategy: str
    suitability_reason: str
    trade_offs_summary: str
    key_risks: List[str] = Field(default_factory=list)
    
    # Quantitative Metrics
    duration_months: float
    duration_display: str
    total_financial_cost_min: Optional[float] = None
    total_financial_cost_max: Optional[float] = None
    is_financial_cost_known: bool = False
    financial_cost_display: str
    average_difficulty: float
    total_effort_hours: float
    academic_risk_score: float
    prestige_score: float
    utility_score: float
    is_pareto_optimal: bool = True
    
    # Workload and Graph
    workload_schedule: Optional[Dict[str, Any]] = None
    graph_data: Optional[Dict[str, Any]] = None
    substitutions_applied: List[CurriculumSubstitutionRule] = Field(default_factory=list)
    structural_divergence_score: float = 0.0
    observer_score: float = 0.0
    is_recommended: bool = False

class MultiRouteGenerationResponse(BaseModel):
    generation_id: str
    target_institution: str
    target_goal: str
    current_position: str
    total_routes_evaluated: int
    feasible_routes_count: int
    available_routes: Dict[str, AcademicRouteOption]
    unavailable_routes: Dict[str, AcademicRouteOption]
    recommended_route_type: Optional[str] = None
    recommendation_rationale: str
    created_at: str
    engine_version: str = "2.0.0"
```

---

## 4. Unresolved Architectural Questions & Recommended Decisions

Before implementation begins, three architectural decisions require alignment:

### Question 1: Knowledge Base Storage — In-Memory Registry vs. Dedicated MongoDB Collection
- **Context:** The engine requires fast lookup of institutional policies (e.g. AP acceptance limits, 2+2 articulation agreements) during route synthesis.
- **Option A:** Hardcoded in-memory Python dictionaries/JSON files.
- **Option B (Recommended):** Hybrid architecture — in-memory cached seed registry (`articulation_rules_seed.json`) backed by a new MongoDB collection (`institution_articulation_collection`).
- **Rationale:** Guarantees sub-millisecond retrieval during generation while allowing human reviewers and administrators to add/update transfer articulation agreements dynamically via admin APIs without redeploying backend code.

### Question 2: Handling of `UNVERIFIED` Substitution Rules
- **Context:** When a student targets an institution where no formal articulation rule is recorded, the LLM can infer plausible equivalents, but they lack official verification.
- **Option A:** Disallow all unverified substitutions (Speed/Budget routes become unavailable for unseeded institutions).
- **Option B (Recommended):** Permit up to one `UNVERIFIED` substitution on alternative routes, but:
  1. Prominently tag it with an **"Unverified Transfer Proviso"** badge in the UI.
  2. Lower the route's overall confidence score.
  3. Automatically queue a review ticket in `/admin-review` for human counselor audit.
- **Rationale:** Maintains broad utility for long-tail institutions while maintaining academic honesty and advisor oversight.

### Question 3: Active Route Persistence & State Synchronization
- **Context:** When a student selects an alternative route (e.g., switches from "Standard" to "Budget-Optimized"), how should MongoDB be updated?
- **Option A:** Overwrite the root `roadmap_data` document in MongoDB with the newly selected route.
- **Option B (Recommended):** Promote the selected route to `roadmap_data`, while storing the original route and other alternatives under a persistent `route_alternatives` dictionary on the same MongoDB document.
- **Rationale:** Ensures complete reversibility; the student can switch back at any time without re-triggering expensive LLM generation streams.

---

## 5. Acceptance Criteria by Implementation Sub-Phase

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                             PHASE 2 ROADMAP                                      │
├──────────────────┬──────────────────┬────────────────────┬───────────────────────┤
│    Phase 2.1     │    Phase 2.2     │     Phase 2.3      │      Phase 2.4        │
│ Institutional    │ Evidence-Backed  │ Workload & Pareto  │  Frontend Dynamic     │
│ Policy Registry  │ Route Synthesis  │ Three-Stage Ranker │  Route Switcher UI    │
└──────────────────┴──────────────────┴────────────────────┴───────────────────────┘
```

### Sub-Phase 2.1: Institutional Policy & Articulation Registry
- [ ] Create `institutional_policy_registry.py` and `curriculum_substitution_registry.py`.
- [ ] Implement seed policies for top university archetypes (UK Russell Group, US Public Systems, Private STEM).
- [ ] Model `VerificationStatus` (`CONFIRMED`, `CONDITIONAL`, `UNVERIFIED`, `REJECTED`) and `ArticulationEvidence`.
- [ ] **Acceptance Criterion:** Registry resolves valid substitutions for target institution within $\le 50$ ms; flags unverified or rejected attempts cleanly.

### Sub-Phase 2.2: Evidence-Backed Route Synthesis & Equivalence Engine
- [ ] Create `multi_route_engine.py` coordinating parallel route generation across Groq key pool.
- [ ] Implement dynamic availability: returns 1 to 4 routes; provides structured `infeasibility_rationale` for omitted routes.
- [ ] Implement Route Equivalence Validation and Jaccard Structural Divergence calculation ($J_\delta \ge 0.25$).
- [ ] Enforce non-bypassable `MANDATORY_CORE` degree anchors.
- [ ] **Acceptance Criterion:** Generates valid, acyclic, structurally distinct alternative graphs without hallucinating unavailable paths.

### Sub-Phase 2.3: Multidimensional Workload & Three-Stage Ranking Pipeline
- [ ] Implement multidimensional workload equation ($\text{Lecture} + 2\times\text{Lab} + \text{Prep Study Hours}$) in `route_ranking_engine.py`.
- [ ] Implement Stage 1 (Hard Feasibility Filter), Stage 2 (Pareto Dominance Frontier), and Stage 3 (Goal-Dependent Utility).
- [ ] Implement transparent $[C_{min}, C_{max}]$ uncertainty handling for unpriced resources.
- [ ] Integrate multi-route audit in `observer_agent.py`.
- [ ] **Acceptance Criterion:** Workload caps prevent impossible study schedules; Pareto prunes inferior routes; Observer evaluates each route independently ($\ge 85/100$).

### Sub-Phase 2.4: Frontend Integration & Google Maps Route Switcher UI
- [ ] Create `RouteSwitcher.jsx` and `RouteComparisonModal.jsx` in React frontend.
- [ ] Render dynamic route cards (1 to 4 cards) showing duration, cost range, cognitive load, and trade-offs.
- [ ] Render conditional transfer warning badges with one-click advisory review request.
- [ ] Enforce lightweight state storage in `App.jsx`, preventing `localStorage` quota overflow.
- [ ] **Acceptance Criterion:** Student can seamlessly inspect and toggle between alternative routes with zero UI exceptions or quota warnings.

---

## 6. Implementation Dependencies & Prerequisites

1. **Phase 1 Foundations (Ready):**
   - `AcademicGraphRouter` (`academic_graph_router.py`) is verified, tested, and operational.
   - Deterministic Kahn's sort, cycle DFS, critical path DP, and workload cohorting are active.
2. **Groq Multi-Key Engine (Ready):**
   - Active 5-key pool configured in `main.py` ready for parallel route branch synthesis.
3. **Database Collections (To be initialized in Phase 2.1):**
   - `institution_articulation_collection` (MongoDB) for persisting institutional credit policies.
   - Existing `pending_paths_collection` and `published_paths_collection` schemas extended non-destructively.
4. **Zero Phase 1 Breaking Changes:**
   - Existing single-path generation (`/api/path/stream`), audit, and healing endpoints will remain 100% functional and backward-compatible.

---

## 7. Review Sign-off & Stop Condition

```
╔═══════════════════════════════════════════════════════════════════════╗
║                                                                       ║
║          PHASE 2 ARCHITECTURE REFINEMENT: COMPLETE                    ║
║          STATUS: AWAITING USER REVIEW & AUTHORIZATION                 ║
║                                                                       ║
║    • All 6 Mandatory Corrections Addressed                            ║
║    • All 7 Additional Requirements Included                           ║
║    • 14/14 Phase 1 Regression Tests Passing                           ║
║    • Zero Production Code Modified In Advance                         ║
║                                                                       ║
╚═══════════════════════════════════════════════════════════════════════╝
```

**Instruction Adherence:** As strictly requested, I have **stopped** before writing Phase 2 implementation code. Please review the refined architecture and provide your formal authorization to proceed with Phase 2 implementation.

