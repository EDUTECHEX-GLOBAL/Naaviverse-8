# NAAVI — PHASE 2 ARCHITECTURE DESIGN (REFINED)
## Intelligent Academic Multi-Route Alternative Engine (Google Maps for Academic Pathways)

**Document Version:** 2.0.0  
**Status:** REFINED ARCHITECTURE (Awaiting Final Review & Authorization)  
**Target Phase:** Phase 2 (Multi-Route Alternative Engine)  
**Author:** Senior AI Systems Architect & Python/FastAPI Engineer  
**Prerequisites:** Phase 1 (Academic Graph Engine & Topology Modeling) — Fully Verified & Closed  

---

## 1. Existing Architecture Assessment

### 1.1 What Phase 1 Has Built & Verified
Phase 1 established the foundational graph modeling layer on top of Naavi's generation pipeline:
1. **Academic Graph Representation (`academic_graph_router.py`):**
   - Maps flat sequential academic milestone and step lists into a formal Directed Acyclic Graph (DAG) with nodes (`AcademicGraphNode`), directed edges (`AcademicGraphEdge`), and cost metadata (`RouteCostMetadata`).
   - Fully backward-compatible: preserves original step IDs, hierarchical views (macro, micro, nano), and raw generation fields.
2. **Deterministic Kahn's Topological Sorting:**
   - Linearizes curriculum activities while strictly preserving prerequisite dependencies and breaking ties deterministically by integer `step_id`.
3. **Three-Color DFS Cycle Detection:**
   - Formally verifies graph acyclicity and extracts exact cycle loops (e.g. `['step_1', 'step_2', 'step_3', 'step_1']`).
4. **Critical Path Calculation (Bottleneck DP):**
   - Uses dynamic programming over topological sort to compute the unconstrained critical bottleneck path and distinguish it from total sum duration.
5. **Student Workload & Concurrency Capping (Phase 1 Follow-up):**
   - Implemented `StudentWorkloadConstraints` (`max_concurrent_activities`, `max_weekly_hours`, `student_availability_mode`) and cohort scheduling (`compute_workload_constrained_schedule`), preventing unrealistic scheduling of 10+ simultaneous courses.
6. **API Security & Payload Protection (Phase 1 Follow-up):**
   - Enforced maximum request limits (1,500 activities per graph), tenant-level authorization checks, and defensive input validation.
7. **Observer Integration:**
   - Seamlessly integrates graph validation and critical path metrics into `observer_agent.py` without mutating 9-dimension scoring weights.

### 1.2 Limitations of the Current Generation Pipeline
While the underlying graph router can evaluate any DAG, the upstream generator (`main.py` and `academic_generator.py`) produces alternatives across **broad domain categories** (e.g. Option 1: "Academic & Research", Option 2: "Applied Industry Track", Option 3: "Standardized Exam Mastery"), rather than **pedagogically authentic alternatives to achieve the same specific academic destination**:
- **Lack of Intra-Goal Academic Alternatives:** A student targeting *B.S. in Computer Science at University of Manchester* cannot currently choose between an accelerated testing-out route, an open-source budget-conscious transfer route, or an honors research route.
- **Flat Sequential LLM Generation:** Current routes are generated as linear lists and then post-processed into graphs, rather than being synthesized as topological curriculum branches with credit articulation rules.
- **Fixed-Count Assumption Risk:** Previous designs assumed four routes would always be returned. In reality, academic transfer policies, accreditation standards, and student workloads often restrict feasible alternatives to 1, 2, or 3 routes.

Phase 2 introduces the **Multi-Route Alternative Engine** with dynamic availability and evidence-based curriculum substitution to solve these limitations.

---

## 2. Proposed System Architecture

### 2.1 Conceptual Overview & Dynamic Route Availability
The Multi-Route Alternative Engine acts as an intelligent academic navigation system, mirroring Google Maps:
- **Destination:** Target Academic Degree / Qualification (e.g., Bachelor's in Computer Science).
- **Origin:** Current Academic Standing (e.g., Grade 11 CBSE, Hyderabad).
- **Dynamic Route Availability (1 to 4 Feasible Routes):**
  The engine **never fabricates fictitious routes** to meet an arbitrary quota of four. It evaluates up to four candidate academic archetypes, but returns **only those routes that are academically feasible and institutionally verified**:
  1. **Speed-Optimized Route (Accelerated):** Testing out via AP/CLEP/dual-enrollment, accelerated terms, heavy summer modules within student workload caps.
  2. **Standard Route (Balanced):** Traditional institutional progression, standard prerequisite cadence, balanced cognitive load. Always generated as the accredited baseline.
  3. **Budget-Optimized Route (Low-Cost):** Community college articulation (2+2 transfer), Zero-Textbook-Cost (ZTC) courses, accredited MOOC transfer credits, Open Educational Resources (OER).
  4. **Depth / Honors Route (High-Prestige):** Undergraduate research thesis, REU fellowships, peer-reviewed paper publication, graduate-level coursework, honors colloquia.

If a route archetype cannot be verified (e.g., the target institution does not accept credit-by-exam, or a 2+2 articulation agreement does not exist), the engine explicitly marks that route archetype as `UNAVAILABLE` and supplies an evidence-based explanation.

### 2.2 System Architecture Diagram

```mermaid
flowchart TD
    User["Student Profile, Academic History & Goal"] --> PolicyLookup["Institutional Policy & Articulation Registry"]
    PolicyLookup --> FeasibilityGate{"Feasibility & Articulation Gate\n(Determines Available Archetypes)"}
    
    FeasibilityGate -- "Feasible Archetypes (1 to 4)" --> RouteSynthesizer["Evidence-Backed Route Synthesizer\n(Curriculum Substitutions)"]
    FeasibilityGate -- "Infeasible Archetypes" --> InfeasibilityLogger["Infeasibility Rationale Engine\n(Explains why route cannot be generated)"]
    
    RouteSynthesizer --> WorkloadScheduler["Multidimensional Workload Scheduler\n(Credits, Labs, Study Hours, Pacing)"]
    WorkloadScheduler --> GraphEngine["Academic Graph Engine (Phase 1)\n(DAG Validation, Kahn Sort, Critical Path)"]
    GraphEngine --> EquivalenceValidator["Curriculum Equivalence &\nStructural Divergence Audit"]
    
    EquivalenceValidator --> RankingPipeline["Three-Stage Ranking Pipeline\n1. Hard Feasibility Filter\n2. Pareto Dominance Analysis\n3. Personalized Goal Utility"]
    
    RankingPipeline --> Observer["Observer Evaluation Agent\n(Independent Pedagogical Audit)"]
    Observer --> Storage["MongoDB Storage (Canonical Source of Truth)"]
    InfeasibilityLogger --> Storage
    Storage --> Frontend["React Frontend (Dynamic Route Switcher UI)"]
```

### 2.3 Component Interaction Table

| Component | Status | Responsibilities in Phase 2 |
| :--- | :--- | :--- |
| `academic_graph_router.py` | **EXISTING (Phase 1)** | Builds DAG, validates acyclicity, computes critical paths, models node costs, and enforces workload concurrency limits. |
| `multi_route_engine.py` | **PROPOSED (Phase 2)** | Coordinates dynamic route generation, institutional policy checks, and partial availability handling. |
| `curriculum_substitution_registry.py`| **PROPOSED (Phase 2)** | Stores and validates evidence-backed substitution records with institutional articulation terms and verification states. |
| `institutional_policy_registry.py` | **PROPOSED (Phase 2)** | Database of university credit-by-exam policies, transfer limits, residency requirements, and accreditation standards. |
| `route_ranking_engine.py` | **PROPOSED (Phase 2)** | Implements Pareto dominance filtering and goal-dependent multi-attribute utility ranking. |
| `observer_agent.py` | **EXISTING (Updated)** | Audits each generated route independently; validates pedagogical equivalence and terminal learning outcomes. |
| `main.py` | **EXISTING (Updated)** | Exposes multi-route endpoints (`/api/path/routes/generate`, `/api/path/routes/compare`). |
| `Dashboard.jsx` & `RouteSwitcher.jsx`| **PROPOSED (Phase 2)** | Google Maps-style route switcher cards, trade-off matrix, and interactive route comparison. |

---

## 3. Evidence-Based Curriculum Substitution Model

### 3.1 Strict Evidence-Based Articulation
A major defect of naive LLM planners is assuming that credits from exams (AP, CLEP, IB) or external providers (Coursera, StraighterLine, community colleges) are universally accepted by all universities. In reality:
- Highly selective institutions (e.g. Oxford, Cambridge, MIT, Stanford) rarely accept CLEP or community college credits for core STEM majors.
- Public university systems (e.g. University of California, SUNY, Texas A&M) maintain formal statewide transfer articulation databases (e.g. ASSIST.org).
- Most universities enforce strict **credit caps** (e.g. max 30 credits via exam, max 60 credits via 2-year transfer) and **residency requirements** (minimum 50% of major coursework completed at the degree-granting institution).

Therefore, every curriculum substitution applied by Naavi must be grounded in an explicit, verified institutional rule.

### 3.2 Verification Status Classification
Every substitution rule is assigned one of four verification states:
1. `CONFIRMED`: Backed by a verified institutional policy, current course catalog, or formal articulation agreement (e.g. ASSIST.org agreement, official university AP credit matrix).
2. `CONDITIONAL`: Accepted only under strict provisos (e.g., minimum score of 4 or 5 on AP, grade $\ge$ B, subject to departmental chair approval, or credit counted as general elective rather than major requirement).
3. `UNVERIFIED`: Reasonable pedagogical equivalent proposed by LLM or third party, but lacking verified institutional policy. Must be flagged with an uncertainty warning and escalated for human advisory review.
4. `REJECTED`: Explicitly prohibited by the target institution (e.g., "University does not accept credit-by-exam for upper-division engineering requirements").

### 3.3 Evidence-Backed Curriculum Substitution Schema

```python
class VerificationStatus(str, Enum):
    CONFIRMED = "confirmed"
    CONDITIONAL = "conditional"
    UNVERIFIED = "unverified"
    REJECTED = "rejected"

class ArticulationEvidence(BaseModel):
    source_title: str                      # e.g., "University of Manchester Undergrad Admissions Policy 2026"
    source_url: Optional[str] = None       # Official policy link
    policy_document_id: Optional[str] = None # Internal policy registry ID
    catalog_year: str = "2025-2026"
    last_verified_date: str                # ISO 8601 date (e.g., "2026-08-15")
    confidence_score: float = Field(ge=0.0, le=1.0) # 1.0 = official API/catalog, 0.5 = secondary source
    verification_method: str               # "official_catalog", "state_articulation_api", "advisor_reviewed"
    verified_by: Optional[str] = None      # Reviewer email or registry bot

class CurriculumSubstitutionRule(BaseModel):
    rule_id: str = Field(default_factory=lambda: f"sub_{uuid.uuid4().hex[:8]}")
    target_institution: str                # e.g., "University of Manchester", "UC Berkeley", "General Accredited"
    target_degree_program: str             # e.g., "B.Sc. Computer Science", "All STEM"
    
    # Original curriculum element being replaced
    standard_course_id: str                # e.g., "CS-101", "MATH-1151"
    standard_course_title: str             # e.g., "Calculus I: Differential & Integral Calculus"
    standard_credit_hours: float           # e.g., 4.0
    
    # Substitute activity or examination
    substitute_provider: str               # e.g., "College Board AP", "CLEP", "Saylor Academy", "Foothill College"
    substitute_activity_type: str          # "credit_by_exam", "articulation_transfer", "dual_enrollment"
    substitute_code: str                   # e.g., "AP-CALC-BC", "CLEP-COLLEGE-MATH"
    substitute_title: str                  # e.g., "AP Calculus BC Examination"
    
    # Articulation parameters & limits
    minimum_grade_or_score: str            # e.g., "Score >= 4", "Grade >= B (3.0)"
    credit_granted: float                  # e.g., 4.0
    max_credits_allowed_in_category: float # e.g., 30.0 total exam credits
    satisfies_major_prerequisite: bool     # True if accepted as prerequisite for downstream courses
    
    # Verification & Evidence
    verification_status: VerificationStatus
    evidence: ArticulationEvidence
    conditions_and_limitations: List[str] = Field(default_factory=list)
```

---

## 4. Mandatory vs. Optional Academic Activities

To protect degree integrity and accreditation standards (e.g., ABET, regional university charters), every node in an academic pathway must be categorized by its curricular requirement tier:

```python
class CurricularRequirementTier(str, Enum):
    MANDATORY_CORE = "mandatory_core"           # Non-bypassable degree requirement (e.g., Senior Capstone, Core Algorithms)
    CORE_ELECTIVE = "core_elective"             # Must select from an approved distribution bucket (e.g., Systems Elective)
    OPTIONAL_ENRICHMENT = "optional_enrichment" # Voluntary micro-credential, summer boot camp, or workshop
    HONORS_RESEARCH = "honors_research"         # Research fellowship, undergraduate thesis, honors seminar
    CO_CURRICULAR = "co_curricular"             # Hackathon, conference attendance, professional association
```

### 4.1 Substitution Invariants by Requirement Tier
1. **`MANDATORY_CORE` Activities:**
   - Can **only** be substituted if the substitution rule has `verification_status = CONFIRMED` and `satisfies_major_prerequisite = True`.
   - Cannot be bypassed or removed.
   - Core anchor courses (e.g. Senior Capstone Project, University Residency Core) are flagged `is_mandatory_anchor = True` and can never be replaced by exam or transfer.
2. **`CORE_ELECTIVE` Activities:**
   - Can be substituted by accredited domain-equivalent electives from accredited partner institutions or verified MOOC credit suites.
3. **`HONORS_RESEARCH` Activities:**
   - Active only on the **Depth / Honors Route**.
   - Must include verifiable scholarly milestones (REU fellowship, lab rotation, draft manuscript, conference poster, thesis defense).
4. **`OPTIONAL_ENRICHMENT` & `CO_CURRICULAR`:**
   - Explicitly labeled in the UI as non-credit value-add activities so students understand they do not count toward degree completion credits.

---

## 5. Realistic Multidimensional Workload Scheduling

Phase 1 established basic concurrency and weekly hour capping. Phase 2 deepens this into a comprehensive academic workload model that reflects real university rigor:

### 5.1 Multidimensional Workload Equation
Academic workload cannot be measured by activity count alone. A 4-credit Organic Chemistry course with a 6-hour weekly laboratory and pre-lab preparation imposes vastly higher cognitive demand than a 1-credit seminar.

For any academic term / cohort $k$, total weekly workload $W_k$ is calculated as:
$$W_k = \sum_{i \in \text{Cohort}_k} \left( \text{LectureHours}_i + 2.0 \times \text{LabHours}_i + \text{PrepStudyHours}_i \right)$$
Where:
- $\text{LectureHours}_i = \text{CreditHours}_i \times 1.0$ (standard Carnegie unit).
- $\text{LabHours}_i$: Hands-on laboratory contact hours (weighted at $2.0 \times$ due to combined in-lab and reporting time).
- $\text{PrepStudyHours}_i$: Out-of-class study hours, modeled as:
  $$\text{PrepStudyHours}_i = \text{CreditHours}_i \times \left(1.5 + \frac{\text{DifficultyScore}_i - 5.0}{5.0}\right)$$

### 5.2 Workload Constraints & Feasibility Gate
A candidate route is deemed feasible under student constraints if and only if:
1. **Weekly Hours Ceiling:** For all terms $k$, $W_k \le \text{max\_weekly\_hours}$ (e.g., $\le 25.0$ hrs/wk for balanced students, $\le 15.0$ hrs/wk for part-time/working students).
2. **Maximum Credit Cap:** Total term credits $\le \text{max\_term\_credits}$ (e.g., standard 18.0 credits for full-time, 9.0 credits for part-time).
3. **Course Concurrency Limit:** Number of active courses $\le \text{max\_concurrent\_activities}$ (default 3 to 4).
4. **Prerequisite Separation:** No course is scheduled in the same term as its prerequisites unless formally designated as a corequisite (`PARALLEL_COREQUISITE`).

If a route archetype (e.g. Speed-Optimized) requires $38$ hours/week to complete within the student's target timeframe, but the student only has $20$ hours/week available, the route is **not fabricated with truncated steps**. Instead, the scheduler either:
- Extends the calendar duration to fit within $20$ hrs/week, OR
- Flags the Speed-Optimized route as **Infeasible under current availability** with a clear trade-off advisory.

---

## 6. Three-Stage Route Filtering, Pareto Analysis & Ranking

Previous designs conflated feasibility checking, Pareto optimization, and preference ranking into a single formula. Phase 2 formally decouples them into three sequential stages:

```
┌────────────────────────────────────────────────────────────────────────┐
│ STAGE 1: HARD FEASIBILITY FILTERING                                    │
│ Filters out routes that violate:                                       │
│ • Institutional articulation rules • Mandatory core accreditation     │
│ • Maximum transfer credit limits   • Hard student weekly hour ceilings │
└──────────────────────────────────┬─────────────────────────────────────┘
                                   │ Feasible Candidate Set (1 to 4 routes)
                                   ▼
┌────────────────────────────────────────────────────────────────────────┐
│ STAGE 2: PARETO DOMINANCE ANALYSIS                                     │
│ Identifies non-dominated routes across 5 objective dimensions:        │
│ • Duration (months)                • Financial Cost ($)                │
│ • Total Student Effort (hours)     • Academic Risk (failure/transfer)  │
│ • Terminal Academic Prestige                                           │
└──────────────────────────────────┬─────────────────────────────────────┘
                                   │ Pareto-Optimal Frontier
                                   ▼
┌────────────────────────────────────────────────────────────────────────┐
│ STAGE 3: PERSONALIZED GOAL-DEPENDENT UTILITY RANKING                   │
│ Evaluates multi-attribute utility function tailored to student goals:  │
│ • Cost-sensitive: prioritizes lowest cost                              │
│ • Career-pivot / Part-time: prioritizes lowest risk & manageable load  │
│ • PhD / Research: prioritizes high difficulty & research prestige      │
└────────────────────────────────────────────────────────────────────────┘
```

### 6.1 Stage 1: Hard Feasibility Filtering
A generated route $R$ passes into the candidate pool if and only if:
- $\text{is\_dag}(R) = \text{True}$ (No cyclical dependencies).
- $\text{missing\_mandatory\_core}(R) = \emptyset$.
- $\text{unverified\_substitutions}(R) \le \text{threshold}$ (no more than 1 unverified substitution, flagged for human review).
- $\text{max\_term\_workload}(R) \le \text{student\_max\_weekly\_hours} \times 1.15$ (allowing max 15% temporary crunch in examination weeks).

### 6.2 Stage 2: Pareto Dominance Analysis
Let $\mathbf{x} = (T, C, E, \rho, -\kappa)$ be the objective vector to minimize (where $\kappa$ is prestige, so $-\kappa$ is minimized).  
Route $A$ dominates Route $B$ ($A \succ B$) if and only if:
$$\forall j \in \{1,\dots,5\}, x_j(A) \le x_j(B) \quad \text{and} \quad \exists j \in \{1,\dots,5\}, x_j(A) < x_j(B)$$
All dominated routes are excluded from primary recommendation. Only Pareto-optimal frontier routes are presented.

### 6.3 Stage 3: Goal-Dependent Utility Function & Missing Data Handling
For each Pareto-optimal route, personalized utility is calculated:
$$U(R) = w_t \cdot (1 - \hat{T}) + w_c \cdot (1 - \hat{C}) + w_e \cdot (1 - \hat{E}) - w_r \cdot \hat{\rho} + w_k \cdot \phi(\kappa, \text{Goal}) - w_d \cdot \psi(D, \text{Goal})$$

#### Transparent Handling of Unknown Financial Costs:
- If a route contains unpriced components, `is_cost_known = False`.
- Cost is evaluated as an uncertainty interval: $[C_{min}, C_{max}]$.
- In the utility function, $\hat{C}$ uses the conservative expected midpoint: $\hat{C}_{mid} = \frac{C_{min} + C_{max}}{2}$.
- The UI explicitly renders: **"Estimated $6,200 – $8,500 (Subject to institutional fee schedule)"**, never misleading the student with `$0`.

#### Goal-Dependent Prestige & Difficulty Preferences:
Unlike duration or financial cost, prestige ($\kappa$) and difficulty ($D$) are **not universally positive or negative**:
- **Target Goal = Top-Tier Research / Graduate School:**
  $$\phi(\kappa, \text{Goal}) = +\kappa, \quad \psi(D, \text{Goal}) = 0.0$$
  High academic rigor and undergraduate research directly advance graduate school admissions; difficulty is not penalized.
- **Target Goal = Career Pivot / Working Adult / First-Generation Student:**
  $$\phi(\kappa, \text{Goal}) = 0.0, \quad \psi(D, \text{Goal}) = +D$$
  The primary goal is degree completion with minimal burnout risk. Extreme difficulty is penalized to protect GPA and graduation probability.

---

## 7. Route Equivalence & Structural Divergence Verification

To guarantee that alternative routes are legitimate curriculum options rather than trivial cosmetic re-orderings, the engine executes two mathematical verifications:

### 7.1 Route Equivalence Verification
The engine verifies that all generated routes satisfy the identical terminal educational outcomes:
1. **Total Terminal Credits:** Total degree credits across all routes must match the target program requirement ($\pm 3$ credits).
2. **Accredited Subject Area Distribution:** The set of completed subject domains (e.g. Discrete Math, Computer Systems, Data Structures, Software Engineering, Humanities Electives) must satisfy the degree program distribution matrix.
3. **Capstone Outcome:** All routes must culminate in the verified degree capstone or recognized graduation evaluation.

### 7.2 Structural Divergence Scoring (Jaccard Distance)
To prevent generating near-duplicate routes with cosmetic name changes, the engine computes the Jaccard distance between the activity node sets of any pair of routes $(R_a, R_b)$:
$$J_{\delta}(R_a, R_b) = 1 - \frac{|\mathcal{V}_a \cap \mathcal{V}_b|}{|\mathcal{V}_a \cup \mathcal{V}_b|}$$
Where $\mathcal{V}_a \cap \mathcal{V}_b$ represents activities sharing identical learning objectives and accreditation codes.
- **Acceptance Criterion:** $J_{\delta}(R_a, R_b) \ge 0.25$ (At least 25% of the curriculum activities in alternative routes must be structurally distinct via transfer articulation, credit-by-exam, or honors research).
- If $J_{\delta} < 0.25$, the candidate alternative is deemed non-distinct and merged or dropped.

---

## 8. Performance, SLA, and Fault Tolerance

### 8.1 Realistic Multi-Stage Latency Budget
Previous Phase 2 drafts unrealistically assumed all four routes could be generated within 3.5 seconds. Because multi-route generation involves institutional articulation checks, LLM curriculum synthesis across 5 Groq keys, workload cohorting, and Observer auditing, realistic production SLAs are established below:

| Stage | Operation | Latency Budget | Execution Mode |
| :--- | :--- | :---: | :--- |
| **Stage 1** | Target Institutional Policy & Articulation Lookup | 150 – 400 ms | In-memory / MongoDB Index |
| **Stage 2** | Feasibility Gate & Archetype Pruning | 50 – 100 ms | Deterministic Rule Evaluation |
| **Stage 3** | Parallel Route Graph Synthesis | 2,000 – 4,500 ms | Concurrently across Groq 5-Key Pool |
| **Stage 4** | Multidimensional Workload Scheduling | 100 – 250 ms | Deterministic DP Cohorting |
| **Stage 5** | DAG Cycle DFS & Critical Path DP | 15 – 35 ms | Phase 1 Graph Router |
| **Stage 6** | Equivalence & Structural Divergence Audit | 50 – 100 ms | Set Difference & Invariant Check |
| **Stage 7** | Pareto Frontier & Goal Utility Ranking | 20 – 50 ms | Vectorized Optimization |
| **Stage 8** | Observer Agent Parallel Auditing | 1,500 – 3,000 ms | Async Observer Evaluation |
| **TOTAL** | **Complete Multi-Route Generation & Audit** | **4.0 – 8.5 s** | **Fully Asynchronous Stream** |

### 8.2 Partial Failure Handling & Resilience
In production distributed systems, LLM rate limits or external network hiccups can cause individual route branches to fail. The engine implements robust fault isolation:
1. **Branch Isolation:** Each route archetype is generated in an independent asynchronous task with a strict 5.0-second timeout.
2. **Graceful Partial Availability:** If 3 out of 4 routes succeed and 1 times out or encounters a rate limit, the engine **does not fail the request**. It returns the 3 verified routes, marking the 4th route with:
   ```json
   {
     "route_type": "depth_honors",
     "availability_status": "TEMPORARILY_UNAVAILABLE",
     "infeasibility_rationale": "Research synthesis timed out; retry available."
   }
   ```
3. **Key Failover:** Utilizes Naavi's active 5-key Groq pool with exponential backoff and jitter on HTTP 429.

---

## 9. Data Models & API Specifications

### 9.1 Refined Route Model
```python
class RouteAvailabilityStatus(str, Enum):
    AVAILABLE = "available"
    UNAVAILABLE_INSTITUTIONAL_POLICY = "unavailable_institutional_policy"
    UNAVAILABLE_WORKLOAD_CONSTRAINT = "unavailable_workload_constraint"
    UNAVAILABLE_ACCREDITATION_GAP = "unavailable_accreditation_gap"
    TEMPORARILY_UNAVAILABLE = "temporarily_unavailable"

class AcademicRouteOption(BaseModel):
    route_id: str = Field(default_factory=lambda: f"route_{uuid.uuid4().hex[:8]}")
    route_type: RouteType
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
    workload_schedule: Optional[WorkloadScheduleResult] = None
    graph_data: Optional[Dict[str, Any]] = None
    substitutions_applied: List[CurriculumSubstitutionRule] = Field(default_factory=list)
    structural_divergence_score: float = 0.0
    observer_score: float = 0.0
    is_recommended: bool = False
```

### 9.2 Refined Multi-Route Response Envelope
```python
class MultiRouteGenerationResponse(BaseModel):
    generation_id: str = Field(default_factory=lambda: f"mgen_{uuid.uuid4().hex[:8]}")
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

## 10. Human Review Workflow for Uncertain Equivalencies

When a generated pathway incorporates curriculum substitutions with `verification_status = CONDITIONAL` or `verification_status = UNVERIFIED`:
1. **Advisory Warning Badge in UI:** The route card displays:  
   `⚠️ Conditional Transfer Credit: Requires Departmental Approval at University of Manchester.`
2. **One-Click Human Review Request:**  
   Clicking the badge opens an advisory review request dialog, submitting the specific substitution rule and syllabus comparison to the human reviewer portal (`/admin-review`).
3. **Audit Trail Persistence:** Decisions by academic reviewers are recorded in `curriculum_substitution_registry`, upgrading the rule status to `CONFIRMED` or `REJECTED` for future students.

---

## 11. Test Strategy & Detailed Edge Test Cases

Phase 2 will be validated with an exhaustive suite of deterministic unit, integration, and scenario tests (`test_multi_route_engine.py`):

### 11.1 Dynamic Availability Test Cases
1. **`test_full_four_routes_available_standard_state_university`:**
   - Input: Student targeting UC Berkeley with 35 hrs/week availability.
   - Expected: All 4 routes feasible (`speed_optimized`, `standard_balanced`, `budget_optimized`, `depth_honors`).
2. **`test_partial_two_routes_available_selective_uk_university`:**
   - Input: Student targeting University of Cambridge (no CLEP, no 2+2 transfer articulation).
   - Expected: `speed_optimized` and `budget_optimized` flagged `UNAVAILABLE_INSTITUTIONAL_POLICY`. Only `standard_balanced` and `depth_honors` returned.
3. **`test_workload_infeasible_speed_route_part_time_student`:**
   - Input: Working student with 10 hrs/week availability targeting accelerated 2-year degree.
   - Expected: `speed_optimized` flagged `UNAVAILABLE_WORKLOAD_CONSTRAINT`. Returns pedagogical explanation of minimum required study hours.
4. **`test_zero_fabrication_guarantee`:**
   - Input: Institution with strict non-transfer policy.
   - Expected: Total feasible routes count is strictly 1 (`standard_balanced`). Zero hallucinated alternatives generated.

### 11.2 Evidence, Substitution & Pareto Ranking Test Cases
5. **`test_evidence_model_requires_verification_and_date`:** Validates that substitutions without `ArticulationEvidence` fail schema validation.
6. **`test_unknown_financial_cost_preserves_is_known_false`:** Validates unpriced resources render uncertainty ranges and do not collapse to $0.
7. **`test_pareto_dominance_excludes_strictly_inferior_routes`:** Validates that a route that is slower, more expensive, higher risk, and lower prestige than another route is pruned from recommendations.
8. **`test_structural_divergence_enforces_minimum_25_percent_jaccard`:** Validates that alternative routes must differ structurally by $\ge 25\%$.
9. **`test_mandatory_core_courses_are_unbypassable`:** Validates that courses tagged `MANDATORY_CORE` cannot be removed by substitution rules.

---

## 12. Implementation Roadmap & Acceptance Criteria

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                        PHASE 2 REFINED ROADMAP                                   │
├──────────────────┬──────────────────┬────────────────────┬───────────────────────┤
│    Phase 2.1     │    Phase 2.2     │     Phase 2.3      │      Phase 2.4        │
│ Institutional    │ Evidence-Backed  │ Workload & Pareto  │ Frontend Dynamic      │
│ Policy Registry  │ Route Synthesis  │ Three-Stage Ranker │ Route Switcher UI     │
└──────────────────┴──────────────────┴────────────────────┴───────────────────────┘
```

### Acceptance Criteria:
- **Phase 2.1:** Institutional policy registry models and substitution rules implemented with verification states and evidence tracking.
- **Phase 2.2:** Engine dynamically generates between 1 and 4 routes; explains unavailable routes; satisfies $\ge 25\%$ structural divergence.
- **Phase 2.3:** Realistic multidimensional workload scheduling implemented; Pareto dominance and goal-dependent utility ranking verified across 10+ test scenarios.
- **Phase 2.4:** Frontend route switcher UI renders dynamic route cards, trade-off comparisons, and conditional credit warnings with lightweight MongoDB hydration.

---

## 13. Architecture Sign-off & Stop Condition

This document defines the refined, evidence-based, pedagogically sound architecture for **Naavi Phase 2: Multi-Route Alternative Engine**.

**Current Step:** Refined Architecture Design completed.  
**Required Action:** STOP. Awaiting final review and user authorization before writing Phase 2 implementation code.
