"""
=============================================================================
NAAVI ACADEMIC GRAPH ROUTER & TOPOLOGY ENGINE
=============================================================================
Module: academic_graph_router.py
Phase 1: Academic Graph Engine & Topology Modeling

This module models academic pathways as structured, navigable Directed Acyclic
Graphs (DAGs). It provides:
- Structured Graph Node & Edge representations preserving step IDs and hierarchy.
- Deterministic topological ordering and multiple valid execution sequences.
- DFS-based exact cycle path detection and invalid/missing prerequisite audit.
- Topological tiering and parallel activity identification.
- Route cost, academic difficulty, and student effort estimation metadata.
- Seamless compatibility with existing generation pipelines, uniqueness agents,
  and the Naavi Observer Agent.

MATHEMATICAL GRAPH THEORY & ALGORITHM SPECIFICATION:
-----------------------------------------------------------------------------
1. IN-DEGREE DEFINITION & PREREQUISITE EDGES:
   in_degree(v) = |{ u in V | (u, v) in E_prereq }|
   Where:
     V = Set of academic activity nodes in the roadmap (|V| >= 200 in production).
     E_prereq = Directed prerequisite dependency edges (u must precede v).

2. KAHN'S TOPOLOGICAL ORDERING ALGORITHM:
   Q = { v in V | in_degree(v) == 0 }, sorted deterministically by step_id.
   Result = []
   WHILE Q is not empty:
       u = Q.pop_min_step_id()
       Result.append(u)
       FOR each successor w in adj[u]:
           in_degree(w) = in_degree(w) - 1
           IF in_degree(w) == 0:
               Q.insert(w)
   ACYCLICITY THEOREM:
     |Result| == |V| <==> G is a valid Directed Acyclic Graph (DAG).
     IF |Result| < |V| <==> G contains at least one directed cycle (rejected by Observer).

3. TOPOLOGICAL DEPTH & BFS LEVELING:
   depth(v) = 1 + max_{ (u, v) in E_prereq } (depth(u)), with depth(root) = 1.
   Tiers = Group nodes by depth(v). All nodes in Tier_k can be executed in parallel.

4. CONCURRENCY INDEX:
   Concurrency_Index = |V| / max_{v in V}(depth(v))
   Measures student parallel learning bandwidth across stages.

5. COMPOSITE ROUTE COST METRIC:
   Cost(v) = (0.35 * norm_duration) + (0.35 * norm_difficulty) +
             (0.20 * norm_effort)   + (0.10 * norm_risk)
   Where:
     norm_duration   = min(1.0, duration_months / 12.0)
     norm_difficulty = min(1.0, difficulty_score / 10.0)
     norm_effort     = min(1.0, student_effort_hours / 100.0)
     norm_risk       = min(1.0, academic_risk)
=============================================================================
"""

import re
import uuid
from collections import defaultdict, deque
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional, Set, Tuple, Union
from pydantic import BaseModel, Field

# Gracefully import duration parsing from duration_service if available
try:
    from duration_service import parse_duration_to_months
except ImportError:
    def parse_duration_to_months(dur_str: str, title_desc: str = "") -> float:
        s = str(dur_str).lower().strip()
        m_yr = re.search(r'([\d\.]+)\s*(?:year|yr)', s)
        if m_yr:
            return float(m_yr.group(1)) * 12.0
        m_mo = re.search(r'([\d\.]+)\s*(?:month|mo)', s)
        if m_mo:
            return float(m_mo.group(1))
        m_wk = re.search(r'([\d\.]+)\s*(?:week|wk)', s)
        if m_wk:
            return float(m_wk.group(1)) / 4.0
        m_dy = re.search(r'([\d\.]+)\s*(?:day)', s)
        if m_dy:
            return float(m_dy.group(1)) / 30.0
        return 1.0


# ─── ENUMS & CLASSIFICATIONS ──────────────────────────────────────────────────

class AcademicNodeType(str, Enum):
    """Categorizes the pedagogical role of an activity node in the graph."""
    MILESTONE = "milestone"
    STEP = "step"
    MICRO_TASK = "micro_task"
    NANO_SUBTASK = "nano_subtask"
    ASSESSMENT = "assessment"
    EXAM_PREP = "exam_prep"
    RESEARCH_PROJECT = "research_project"
    APPLICATION = "application"
    CAPSTONE = "capstone"
    PRACTICE_LAB = "practice_lab"


class AcademicEdgeType(str, Enum):
    """Semantic classification of dependency relationships between nodes."""
    PREREQUISITE = "prerequisite"              # Strict: Node A must finish before Node B can begin
    ACADEMIC_PROGRESSION = "academic_progression"  # Stage-to-stage pedagogical flow
    HIERARCHICAL_PARENT = "hierarchical_parent"    # Parent milestone grouping child subtasks
    PARALLEL_COREQUISITE = "parallel_corequisite"  # Activities recommended to be done concurrently


class CompletionStatus(str, Enum):
    """Tracks state-machine progress of an activity for future dynamic navigation."""
    NOT_STARTED = "not_started"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    BLOCKED = "blocked"
    SKIPPED = "skipped"


# ─── COST, EFFORT & ROUTE METADATA ────────────────────────────────────────────

class RouteCostMetadata(BaseModel):
    """
    Route planning metadata modeling duration, cognitive load, student effort,
    and financial investment.
    """
    duration_months: float = 1.0
    duration_raw: str = "1 Month"
    difficulty_score: float = 5.0              # Normalized 1.0 (introductory) to 10.0 (mastery/capstone)
    student_effort_hours: float = 20.0         # Estimated hours required to complete activity
    financial_cost: Optional[float] = None     # Monetary cost in designated currency, or None if free/unspecified
    cost_currency: Optional[str] = None        # "USD", "INR", "GBP", etc.
    goal_importance: float = 4.0               # Criticality to target goal (1.0 = elective, 5.0 = mandatory core)
    academic_risk: float = 0.15                # Estimated risk of failure/delay (0.0 to 1.0)
    is_cost_known: bool = False                # Explicitly tracks if financial cost was known or omitted

    def composite_cost(self, weights: Optional[Dict[str, float]] = None) -> float:
        """
        Calculates normalized composite cost metric for future multi-route comparison.
        Weights default to: duration (0.35), difficulty (0.35), effort (0.20), risk (0.10).
        """
        w = weights or {
            "duration": 0.35,
            "difficulty": 0.35,
            "effort": 0.20,
            "risk": 0.10
        }
        # Calculate normalized component values (each scaled to [0.0, 1.0]) for fair comparison:
        # 1. Normalized Duration: caps at 12 months (1.0). E.g., 6 months -> 6.0 / 12.0 = 0.50
        norm_dur = min(1.0, self.duration_months / 12.0)
        # 2. Normalized Difficulty: scale 1.0-10.0 divided by 10.0. E.g., difficulty 7.0 -> 0.70
        norm_diff = min(1.0, self.difficulty_score / 10.0)
        # 3. Normalized Student Effort: scale 0-100 study hours divided by 100.0. E.g., 40 hrs -> 0.40
        norm_eff = min(1.0, self.student_effort_hours / 100.0)
        # 4. Normalized Risk: failure probability bounded in [0.0, 1.0]. E.g., risk 0.15 -> 0.15
        norm_risk = min(1.0, self.academic_risk)

        # Composite Cost Formula (Multi-Attribute Utility representation):
        # Cost(v) = (0.35 * norm_duration) + (0.35 * norm_difficulty) + (0.20 * norm_effort) + (0.10 * norm_risk)
        # Numerical example with above values:
        # Cost = (0.35 * 0.50) + (0.35 * 0.70) + (0.20 * 0.40) + (0.10 * 0.15)
        #      = 0.1750 + 0.2450 + 0.0800 + 0.0150 = 0.5150
        # This scalar score enables MultiRouteEngine and RouteRankingEngine to rank Pareto alternatives.
        return round(
            (w.get("duration", 0.35) * norm_dur) +
            (w.get("difficulty", 0.35) * norm_diff) +
            (w.get("effort", 0.20) * norm_eff) +
            (w.get("risk", 0.10) * norm_risk),
            4
        )


# ─── GRAPH NODE & EDGE SCHEMAS ────────────────────────────────────────────────

class AcademicGraphNode(BaseModel):
    """
    Represents an atomic or composite academic activity in the knowledge graph.
    Preserves all original roadmap fields for 100% backward compatibility.
    """
    node_id: str                               # Unique graph key: "step_{step_id}"
    step_id: int                               # Original integer identifier from roadmap
    parent_milestone_id: Optional[int] = None  # Parent milestone integer ID if hierarchical subtask
    parent_milestone_title: Optional[str] = None
    title: str
    description: str = ""
    activity_type: AcademicNodeType = AcademicNodeType.STEP
    academic_stage: Optional[str] = None       # e.g., "Grade 11", "Undergraduate Year 1"
    prerequisites: List[int] = Field(default_factory=list)  # Referenced predecessor step IDs
    learning_objectives: List[str] = Field(default_factory=list)
    expected_outcome: Optional[str] = None     # Verifiable completion criteria
    can_parallel: bool = False                 # Whether activity can run concurrently with others
    status: CompletionStatus = CompletionStatus.NOT_STARTED
    cost_metadata: RouteCostMetadata = Field(default_factory=RouteCostMetadata)
    marketplace_summary: Optional[Dict[str, int]] = None  # Count of available mentors, vendors, courses
    raw_data: Optional[Dict[str, Any]] = None  # Complete preserved original step dictionary


class AcademicGraphEdge(BaseModel):
    """
    Represents a directed relationship between two academic activities.
    Source must be completed or available before Target can proceed.
    """
    source_node_id: str                        # Origin activity node ID
    target_node_id: str                        # Dependent activity node ID
    relationship_type: AcademicEdgeType = AcademicEdgeType.PREREQUISITE
    weight: float = 1.0                        # Dependency weight or transfer cost
    is_critical_path: bool = False
    description: Optional[str] = None


# ─── STUDENT WORKLOAD & CONCURRENCY CONSTRAINTS ───────────────────────────────

class StudentWorkloadConstraints(BaseModel):
    """
    Constraints governing student cognitive capacity, weekly availability,
    and realistic course concurrency boundaries.
    """
    max_concurrent_activities: int = Field(
        default=3,
        ge=1,
        le=10,
        description="Maximum simultaneous active courses/activities allowed at any point in time."
    )
    max_weekly_hours: float = Field(
        default=25.0,
        ge=1.0,
        le=80.0,
        description="Maximum cumulative weekly study hours across all concurrent activities."
    )
    target_completion_weeks: Optional[float] = Field(
        default=None,
        description="Optional student deadline or milestone target in weeks."
    )
    student_availability_mode: str = Field(
        default="balanced",
        description="Availability profile: 'full_time' (35-40h), 'balanced' (20-25h), 'part_time' (10-15h)."
    )


class WorkloadCohort(BaseModel):
    """A realistic scheduling cohort/term respecting concurrency and weekly study hour caps."""
    cohort_index: int
    start_week: float
    end_week: float
    duration_weeks: float
    activity_ids: List[str]
    total_weekly_hours: float
    is_concurrency_capped: bool = False
    notes: str = ""


class WorkloadScheduleResult(BaseModel):
    """Result of scheduling an academic graph under student workload constraints."""
    total_scheduled_weeks: float = 0.0
    total_scheduled_months: float = 0.0
    unconstrained_critical_path_months: float = 0.0
    concurrency_delay_months: float = 0.0
    cohorts: List[WorkloadCohort] = Field(default_factory=list)
    exceeded_concurrency_count: int = 0
    student_constraints: StudentWorkloadConstraints = Field(default_factory=StudentWorkloadConstraints)
    is_deadline_feasible: bool = True


# ─── VALIDATION REPORT ────────────────────────────────────────────────────────

class GraphValidationReport(BaseModel):
    """
    Exhaustive validation report produced by the AcademicGraphRouter.
    Can be directly inspected by the Naavi Observer Agent.
    """
    is_valid_dag: bool = True
    total_nodes: int = 0
    total_edges: int = 0
    has_cycles: bool = False
    cycle_paths: List[List[str]] = Field(default_factory=list)
    missing_prerequisites: List[Dict[str, Any]] = Field(default_factory=list)
    self_dependencies: List[str] = Field(default_factory=list)
    prerequisite_inversions: List[Dict[str, Any]] = Field(default_factory=list)
    disconnected_nodes: List[str] = Field(default_factory=list)
    entry_nodes: List[str] = Field(default_factory=list)    # In-degree 0 in dependency graph
    exit_nodes: List[str] = Field(default_factory=list)     # Out-degree 0 in dependency graph
    parallel_groups: List[List[str]] = Field(default_factory=list)  # Topological tiers
    topological_depth: int = 0                 # Length of longest sequence tier
    validation_issues: List[Dict[str, Any]] = Field(default_factory=list)
    validation_score: float = 100.0            # 0.0 to 100.0 score based on graph integrity


class AcademicGraph(BaseModel):
    """Complete graph model containing nodes, edges, adjacency, and validation."""
    graph_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    path_title: str = "Academic Knowledge Graph"
    authoritative_duration_months: Optional[float] = None
    nodes: Dict[str, AcademicGraphNode] = Field(default_factory=dict)
    edges: List[AcademicGraphEdge] = Field(default_factory=list)
    adjacency_list: Dict[str, List[str]] = Field(default_factory=dict)
    reverse_adjacency_list: Dict[str, List[str]] = Field(default_factory=dict)
    topological_order: List[str] = Field(default_factory=list)
    validation_report: GraphValidationReport = Field(default_factory=GraphValidationReport)
    workload_schedule: Optional[WorkloadScheduleResult] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# ─── ROUTER ENGINE ────────────────────────────────────────────────────────────

class AcademicGraphRouter:
    """
    Academic Graph Engine & Topological Router for Naavi.
    Constructs, validates, and traverses Directed Acyclic Graphs of academic activities.
    """

    @classmethod
    def _make_node_id(cls, step_id: Union[int, str]) -> str:
        """Standardized string identifier for graph nodes."""
        return f"step_{step_id}"

    @classmethod
    def _infer_activity_type(cls, step_dict: Dict[str, Any]) -> AcademicNodeType:
        """Infers appropriate AcademicNodeType from step attributes and title keywords."""
        h_level = str(step_dict.get("hierarchy_level", "")).lower()
        if h_level == "milestone":
            return AcademicNodeType.MILESTONE
        elif h_level == "nano_subtask":
            return AcademicNodeType.NANO_SUBTASK
        elif h_level == "micro_task":
            return AcademicNodeType.MICRO_TASK

        title = str(step_dict.get("title", "")).lower()
        if any(k in title for k in ["exam", "test", "sat", "act", "gre", "gmat", "toefl", "ielts", "diagnostic"]):
            return AcademicNodeType.EXAM_PREP
        if any(k in title for k in ["assessment", "quiz", "evaluation", "benchmark", "diagnostic"]):
            return AcademicNodeType.ASSESSMENT
        if any(k in title for k in ["research", "thesis", "dissertation", "paper", "manuscript", "publish"]):
            return AcademicNodeType.RESEARCH_PROJECT
        if any(k in title for k in ["application", "admissions", "common app", "submit application", "visa"]):
            return AcademicNodeType.APPLICATION
        if any(k in title for k in ["capstone", "final project", "portfolio"]):
            return AcademicNodeType.CAPSTONE
        if any(k in title for k in ["lab", "workshop", "practicum", "experiment"]):
            return AcademicNodeType.PRACTICE_LAB

        return AcademicNodeType.STEP

    @classmethod
    def _extract_cost_metadata(cls, step_dict: Dict[str, Any]) -> RouteCostMetadata:
        """
        Extracts duration, effort, difficulty, and financial cost without inventing
        unsupported numbers.
        """
        dur_raw = str(step_dict.get("duration", "1 Month"))
        title = str(step_dict.get("title", ""))
        title_lower = title.lower()
        desc = str(step_dict.get("description", ""))

        # 1. Parse duration in months
        s_low = dur_raw.lower().strip()
        m_yr = re.search(r'([\d\.]+)\s*(?:year|yr)', s_low)
        if m_yr:
            dur_months = float(m_yr.group(1)) * 12.0
        else:
            dur_months = parse_duration_to_months(dur_raw, title + " " + desc)

        if dur_months <= 0.0 and "0" not in dur_raw:
            dur_months = 1.0

        # 2. Heuristic difficulty scoring (1.0 to 10.0) based on stage, keywords, and complexity
        diff = 5.0
        if "difficulty_score" in step_dict and step_dict["difficulty_score"] is not None:
            try: diff = float(step_dict["difficulty_score"])
            except (ValueError, TypeError): pass
        elif "difficulty" in step_dict and step_dict["difficulty"] is not None:
            try: diff = float(step_dict["difficulty"])
            except (ValueError, TypeError): pass
        else:
            title_lower = title.lower()
            if any(k in title_lower for k in ["foundational", "introduction", "basics", "orientation", "overview", "register"]):
                diff = 3.0
            elif any(k in title_lower for k in ["advanced", "mastery", "differential", "multivariable", "thesis", "capstone", "dissertation"]):
                diff = 8.5
            elif any(k in title_lower for k in ["standardized", "exam", "sat", "gre", "gmat", "olympiad"]):
                diff = 8.0
            elif any(k in title_lower for k in ["lab", "project", "implement", "analyze", "synthesize"]):
                diff = 6.5

        # 3. Student effort estimation (weekly study hours based on duration and difficulty)
        if "student_effort_hours" in step_dict and step_dict["student_effort_hours"] is not None:
            try:
                effort_hours = float(step_dict["student_effort_hours"])
            except (ValueError, TypeError):
                effort_hours = round(max(5.0, dur_months * 20.0 * (diff / 5.0)), 1)
        elif "effort_hours" in step_dict and step_dict["effort_hours"] is not None:
            try:
                effort_hours = float(step_dict["effort_hours"])
            except (ValueError, TypeError):
                effort_hours = round(max(5.0, dur_months * 20.0 * (diff / 5.0)), 1)
        else:
            effort_hours = round(max(5.0, dur_months * 20.0 * (diff / 5.0)), 1)

        # 4. Financial cost extraction: only populate if explicitly declared in marketplace or step
        fin_cost = None
        currency = None
        is_known = False

        mkt = step_dict.get("marketplace") or {}
        paid_items = []
        if isinstance(mkt, dict):
            for cat_list in [
                mkt.get("mentors", []),
                mkt.get("vendors", []),
                mkt.get("institutions", []),
                mkt.get("paid_resources", []),
                mkt.get("expert_resources", [])
            ]:
                if isinstance(cat_list, list):
                    paid_items.extend(cat_list)

        for p in paid_items:
            if isinstance(p, dict):
                c_str = p.get("cost") or p.get("price") or ""
                m_cost = re.search(r'[\$₹£€]\s*([\d,]+)', str(c_str))
                if m_cost:
                    try:
                        val = float(m_cost.group(1).replace(",", ""))
                        fin_cost = (fin_cost or 0.0) + val
                        is_known = True
                        if "$" in c_str: currency = "USD"
                        elif "₹" in c_str: currency = "INR"
                        elif "£" in c_str: currency = "GBP"
                    except ValueError:
                        pass

        # 5. Goal importance (1.0 to 5.0)
        importance = 4.0
        if any(k in title_lower for k in ["core", "mandatory", "required", "admissions", "degree", "diploma"]):
            importance = 5.0
        elif any(k in title_lower for k in ["optional", "elective", "extracurricular", "bonus"]):
            importance = 2.5

        return RouteCostMetadata(
            duration_months=round(dur_months, 2),
            duration_raw=dur_raw,
            difficulty_score=diff,
            student_effort_hours=effort_hours,
            financial_cost=fin_cost,
            cost_currency=currency,
            goal_importance=importance,
            academic_risk=round(min(0.8, 0.05 + (diff / 20.0)), 2),
            is_cost_known=is_known
        )

    @classmethod
    def build_graph_from_roadmap(
        cls,
        roadmap: Dict[str, Any],
        include_hierarchical_edges: bool = False,
        workload_constraints: Optional[Union[Dict[str, Any], StudentWorkloadConstraints]] = None
    ) -> AcademicGraph:
        """
        Builds a comprehensive AcademicGraph from a generated pathway dictionary.
        Preserves original step IDs and constructs directed edges strictly from
        prerequisite relationships.
        """
        if not roadmap or not isinstance(roadmap, dict):
            empty_rep = GraphValidationReport(
                is_valid_dag=True,
                validation_score=100.0,
                validation_issues=[{"severity": "info", "message": "Empty pathway received"}]
            )
            return AcademicGraph(
                path_title="Empty Pathway",
                validation_report=empty_rep
            )

        path_title = roadmap.get("path_title") or roadmap.get("title") or "Academic Pathway"
        raw_steps = roadmap.get("steps") or []

        nodes: Dict[str, AcademicGraphNode] = {}
        step_id_to_node_id: Dict[int, str] = {}
        original_step_indices: Dict[int, int] = {}

        # 1. Instantiate Nodes
        for idx, s in enumerate(raw_steps, start=1):
            if not isinstance(s, dict):
                continue

            sid = s.get("id")
            if sid is None:
                sid = idx
            else:
                try:
                    sid = int(sid)
                except (ValueError, TypeError):
                    sid = idx

            nid = cls._make_node_id(sid)
            step_id_to_node_id[sid] = nid
            original_step_indices[sid] = idx

            # Parse prerequisites (sanitize into integer list)
            raw_prereqs = s.get("prerequisites") or []
            clean_prereqs: List[int] = []
            if isinstance(raw_prereqs, list):
                for p in raw_prereqs:
                    try:
                        clean_prereqs.append(int(p))
                    except (ValueError, TypeError):
                        continue

            # Learning objectives
            lobjs = s.get("learning_objectives") or []
            if isinstance(lobjs, list):
                clean_lobjs = [str(x) for x in lobjs]
            else:
                clean_lobjs = [str(lobjs)]

            # Marketplace summary counts
            mkt = s.get("marketplace") or {}
            mkt_summary = {}
            if isinstance(mkt, dict):
                for k, v in mkt.items():
                    if isinstance(v, list):
                        mkt_summary[k] = len(v)

            cost_meta = cls._extract_cost_metadata(s)
            act_type = cls._infer_activity_type(s)

            node = AcademicGraphNode(
                node_id=nid,
                step_id=sid,
                parent_milestone_id=s.get("parent_id"),
                parent_milestone_title=s.get("parent_milestone"),
                title=s.get("title") or f"Step {sid}",
                description=s.get("description") or "",
                activity_type=act_type,
                academic_stage=s.get("academic_stage"),
                prerequisites=clean_prereqs,
                learning_objectives=clean_lobjs,
                expected_outcome=s.get("completion_criteria"),
                can_parallel=bool(s.get("can_parallel", False)),
                status=CompletionStatus.NOT_STARTED,
                cost_metadata=cost_meta,
                marketplace_summary=mkt_summary,
                raw_data=dict(s)
            )
            nodes[nid] = node

        # 2. Build Directed Edges & Adjacency Lists
        edges: List[AcademicGraphEdge] = []
        adj: Dict[str, List[str]] = {nid: [] for nid in nodes}
        rev_adj: Dict[str, List[str]] = {nid: [] for nid in nodes}

        seen_edges: Set[Tuple[str, str, str]] = set()

        for nid, node in nodes.items():
            for p_sid in node.prerequisites:
                p_nid = step_id_to_node_id.get(p_sid)
                if p_nid:
                    edge_key = (p_nid, nid, AcademicEdgeType.PREREQUISITE)
                    if edge_key not in seen_edges:
                        seen_edges.add(edge_key)
                        edges.append(AcademicGraphEdge(
                            source_node_id=p_nid,
                            target_node_id=nid,
                            relationship_type=AcademicEdgeType.PREREQUISITE,
                            weight=node.cost_metadata.difficulty_score,
                            description=f"Step {p_sid} is required before Step {node.step_id}"
                        ))
                        adj[p_nid].append(nid)
                        rev_adj[nid].append(p_nid)

            # Optional hierarchical edges (Parent milestone -> child subtask)
            if include_hierarchical_edges and node.parent_milestone_id:
                p_nid = step_id_to_node_id.get(node.parent_milestone_id)
                if p_nid and p_nid != nid:
                    edge_key = (p_nid, nid, AcademicEdgeType.HIERARCHICAL_PARENT)
                    if edge_key not in seen_edges:
                        seen_edges.add(edge_key)
                        edges.append(AcademicGraphEdge(
                            source_node_id=p_nid,
                            target_node_id=nid,
                            relationship_type=AcademicEdgeType.HIERARCHICAL_PARENT,
                            weight=1.0,
                            description=f"Parent milestone {node.parent_milestone_id} contains subtask {node.step_id}"
                        ))

        # 3. Perform Complete Graph Validation & Analysis
        val_report = cls.validate_graph(nodes, edges, step_id_to_node_id, original_step_indices)

        # 4. Compute Deterministic Topological Ordering
        if val_report.is_valid_dag and not val_report.has_cycles:
            top_order = cls.get_topological_sort_nodes(nodes, adj, rev_adj)
        else:
            top_order = list(nodes.keys())

        auth_dur_raw = roadmap.get("total_duration_months")
        auth_dur_val = None
        if auth_dur_raw is not None:
            try:
                auth_dur_val = float(auth_dur_raw)
            except (ValueError, TypeError):
                auth_dur_val = None

        graph = AcademicGraph(
            path_title=path_title,
            authoritative_duration_months=auth_dur_val,
            nodes=nodes,
            edges=edges,
            adjacency_list=adj,
            reverse_adjacency_list=rev_adj,
            topological_order=top_order,
            validation_report=val_report
        )

        # 5. Compute Realistic Student Workload Schedule
        if val_report.is_valid_dag and nodes:
            constraints_obj = None
            if isinstance(workload_constraints, StudentWorkloadConstraints):
                constraints_obj = workload_constraints
            elif isinstance(workload_constraints, dict):
                try:
                    constraints_obj = StudentWorkloadConstraints(**workload_constraints)
                except Exception:
                    constraints_obj = StudentWorkloadConstraints()
            else:
                constraints_obj = StudentWorkloadConstraints()
            graph.workload_schedule = cls.compute_workload_constrained_schedule(graph, constraints_obj)

        return graph

    @classmethod
    def detect_cycles(
        cls,
        nodes: Dict[str, AcademicGraphNode],
        adj: Dict[str, List[str]]
    ) -> Tuple[bool, List[List[str]]]:
        """
        Uses DFS with three-color recursion tracking (White, Gray, Black) to detect
        cycles and extract exact directed cycle paths (e.g., [A -> B -> C -> A]).
        """
        # Graph node coloring states for Cycle Detection (Tarjan / Cormen DFS algorithm):
        # - WHITE (0): Unvisited node. Has not been reached yet in any search tree.
        # - GRAY (1): Active on current recursion stack. An active ancestor in current DFS branch.
        # - BLACK (2): Fully explored. All reachable descendants have been visited; no back-edges found.
        WHITE = 0  # Unvisited
        GRAY = 1   # Currently on DFS recursion stack
        BLACK = 2  # Fully explored

        color = {nid: WHITE for nid in nodes}
        parent = {nid: None for nid in nodes}
        cycle_paths: List[List[str]] = []

        def dfs(u: str):
            # Mark current node as active on recursion stack
            color[u] = GRAY
            for v in adj.get(u, []):
                if v not in color:
                    continue
                # If neighbor v is already GRAY, a back-edge (u -> v) exists pointing to an ancestor.
                # In graph theory, any back-edge in a directed graph proves the existence of a directed cycle!
                if color[v] == GRAY:
                    # Reconstruct the exact cycle path by backtracking through parent pointers from u to v:
                    curr = u
                    path = [v, curr]
                    while curr != v and parent[curr] is not None:
                        curr = parent[curr]
                        path.append(curr)
                    path.reverse()
                    # e.g., ['step_12', 'step_14', 'step_18', 'step_12']
                    cycle_paths.append(path)
                elif color[v] == WHITE:
                    parent[v] = u
                    dfs(v)
            # Mark node as fully explored (safe; no cycle detected through this branch)
            color[u] = BLACK

        # Run DFS across all nodes to guarantee exploration of disconnected components
        for nid in sorted(nodes.keys()):
            if color[nid] == WHITE:
                dfs(nid)

        return (len(cycle_paths) > 0, cycle_paths)

    @classmethod
    def validate_graph(
        cls,
        nodes: Dict[str, AcademicGraphNode],
        edges: List[AcademicGraphEdge],
        step_id_to_node_id: Optional[Dict[int, str]] = None,
        original_step_indices: Optional[Dict[int, int]] = None
    ) -> GraphValidationReport:
        """
        Validates the DAG against academic graph integrity rules:
        - Cycles
        - Missing prerequisite references
        - Self-dependencies
        - Prerequisite timeline inversions
        - Disconnected activities
        - Parallel grouping
        """
        if step_id_to_node_id is None:
            step_id_to_node_id = {node.step_id: nid for nid, node in nodes.items()}
        if original_step_indices is None:
            original_step_indices = {node.step_id: idx for idx, (nid, node) in enumerate(nodes.items(), start=1)}

        issues: List[Dict[str, Any]] = []
        score = 100.0

        adj: Dict[str, List[str]] = {nid: [] for nid in nodes}
        in_degree: Dict[str, int] = {nid: 0 for nid in nodes}
        out_degree: Dict[str, int] = {nid: 0 for nid in nodes}

        # Build adjacency for PREREQUISITE edges only
        for edge in edges:
            if edge.relationship_type == AcademicEdgeType.PREREQUISITE:
                if edge.source_node_id in adj and edge.target_node_id in in_degree:
                    adj[edge.source_node_id].append(edge.target_node_id)
                    in_degree[edge.target_node_id] += 1
                    out_degree[edge.source_node_id] += 1

        # 1. Missing Prerequisites, Self-Dependencies & Chronological Inversions:
        # In Naavi's DAG theory, every activity node must have resolvable, forward-compatible dependencies.
        missing_prereqs = []
        self_deps = []
        inversions = []

        for nid, node in nodes.items():
            for p in node.prerequisites:
                # Defect 1: Self-dependency (p == node.step_id).
                # A step depending on itself is mathematically an immediate cycle of length 1.
                # Penalty: -25.0 points; severity: CRITICAL.
                if p == node.step_id:
                    self_deps.append(nid)
                    issues.append({
                        "type": "self_dependency",
                        "severity": "critical",
                        "node_id": nid,
                        "step_id": node.step_id,
                        "message": f"Step {node.step_id} lists itself as a prerequisite."
                    })
                    score -= 25.0

                # Defect 2: Dangling / Missing Prerequisite.
                # The activity references an ancestor step ID that does not exist in the roadmap.
                # Penalty: -10.0 points per missing prerequisite; severity: HIGH.
                elif p not in step_id_to_node_id:
                    missing_prereqs.append({
                        "node_id": nid,
                        "step_id": node.step_id,
                        "missing_prerequisite_id": p
                    })
                    issues.append({
                        "type": "missing_prerequisite",
                        "severity": "high",
                        "node_id": nid,
                        "step_id": node.step_id,
                        "missing_prerequisite_id": p,
                        "message": f"Step {node.step_id} requires Step {p}, which does not exist in the pathway."
                    })
                    score -= 10.0

                else:
                    # Defect 3: Prerequisite Inversion (Chronological Violation).
                    # Prerequisite p appears AFTER dependent step in the linear list (p_idx > cur_idx).
                    # A student reading sequentially would encounter the task before its prerequisite!
                    # Penalty: -5.0 points per inverted sequence; severity: MEDIUM.
                    p_idx = original_step_indices.get(p, 0)
                    cur_idx = original_step_indices.get(node.step_id, 0)
                    if p_idx > cur_idx:
                        inversions.append({
                            "dependent_node": nid,
                            "dependent_step_id": node.step_id,
                            "prerequisite_node": step_id_to_node_id[p],
                            "prerequisite_step_id": p,
                            "dependent_index": cur_idx,
                            "prerequisite_index": p_idx
                        })
                        issues.append({
                            "type": "prerequisite_inversion",
                            "severity": "medium",
                            "node_id": nid,
                            "step_id": node.step_id,
                            "prerequisite_id": p,
                            "message": f"Step {node.step_id} lists Step {p} as a prerequisite, but Step {p} appears later in the pathway."
                        })
                        score -= 5.0

        # 2. Cycle Detection:
        # A cycle locks the student in an impossible infinite loop (e.g., A needs B, B needs A).
        # Penalty: -40.0 points; severity: CRITICAL. Observer automatically triggers repair or rejection.
        has_cycles, cycle_paths = cls.detect_cycles(nodes, adj)
        if has_cycles:
            score -= 40.0
            for c_path in cycle_paths:
                issues.append({
                    "type": "circular_dependency",
                    "severity": "critical",
                    "cycle": c_path,
                    "message": f"Circular dependency detected: {' -> '.join(c_path)}"
                })

        # 3. Disconnected / Entry / Exit Nodes:
        # Entry nodes: in_degree == 0 (Starting activities with no prior requirements).
        # Exit nodes: out_degree == 0 (Terminal activities, e.g. Pre-departure readiness).
        # Disconnected nodes: isolated activities with 0 in-degree and 0 out-degree.
        entry_nodes = [nid for nid, deg in in_degree.items() if deg == 0]
        exit_nodes = [nid for nid, deg in out_degree.items() if deg == 0]
        disconnected_nodes = [nid for nid in nodes if in_degree[nid] == 0 and out_degree[nid] == 0]

        # 4. Topological Tiers & Parallel Groups (BFS Leveling):
        # We group activities by topological depth: all nodes in the same tier have all prerequisites
        # satisfied by preceding tiers and can therefore be studied concurrently by the student.
        parallel_groups: List[List[str]] = []
        if not has_cycles and nodes:
            cur_in_deg = dict(in_degree)
            cur_frontier = deque([nid for nid, deg in cur_in_deg.items() if deg == 0])

            while cur_frontier:
                tier_size = len(cur_frontier)
                tier_nodes = []
                for _ in range(tier_size):
                    u = cur_frontier.popleft()
                    tier_nodes.append(u)
                    for v in adj.get(u, []):
                        cur_in_deg[v] -= 1
                        if cur_in_deg[v] == 0:
                            cur_frontier.append(v)
                parallel_groups.append(sorted(tier_nodes, key=lambda x: nodes[x].step_id))

        topological_depth = len(parallel_groups)

        return GraphValidationReport(
            is_valid_dag=(not has_cycles and len(missing_prereqs) == 0 and len(self_deps) == 0),
            total_nodes=len(nodes),
            total_edges=len(edges),
            has_cycles=has_cycles,
            cycle_paths=cycle_paths,
            missing_prerequisites=missing_prereqs,
            self_dependencies=self_deps,
            prerequisite_inversions=inversions,
            disconnected_nodes=disconnected_nodes,
            entry_nodes=sorted(entry_nodes, key=lambda x: nodes[x].step_id),
            exit_nodes=sorted(exit_nodes, key=lambda x: nodes[x].step_id),
            parallel_groups=parallel_groups,
            topological_depth=topological_depth,
            validation_issues=issues,
            validation_score=max(0.0, round(score, 1))
        )

    @classmethod
    def get_topological_sort_nodes(
        cls,
        nodes: Dict[str, AcademicGraphNode],
        adj: Dict[str, List[str]],
        rev_adj: Optional[Dict[str, List[str]]] = None
    ) -> List[str]:
        """
        HOW WE IMPLEMENTED DETERMINISTIC TOPOLOGICAL SORTING (KAHN'S ALGORITHM):
        -----------------------------------------------------------------------------
        - Step 1: Calculate in-degree for every node v:
                  in_degree(v) = number of incoming prerequisite edges pointing to v.
        - Step 2: Initialize 'ready' queue with all nodes having in_degree == 0.
                  These are activities with zero unmet prerequisites (entry activities).
        - Step 3: Sort 'ready' list by step_id so tie-breaks are strictly deterministic and reproducible.
        - Step 4: While 'ready' queue has elements:
                  a) Pop the lowest step_id node u.
                  b) Append u to the final ordered sequence.
                  c) For every successor activity v that depends on u:
                     - Decrement in_degree[v] by 1.
                     - If in_degree[v] reaches 0 (all prerequisites satisfied), add v to 'ready'.
                  d) Re-sort 'ready' by step_id.
        - Step 5: If the result length == total nodes, graph is a valid DAG.
                  If result length < total nodes, an unmet cycle exists (detected and reported).
        """
        in_degree = {nid: 0 for nid in nodes}
        for u in nodes:
            for v in adj.get(u, []):
                if v in in_degree:
                    in_degree[v] += 1

        # Priority queue / sorted buffer of available tasks
        ready = [nid for nid, deg in in_degree.items() if deg == 0]
        ready.sort(key=lambda x: nodes[x].step_id)

        result: List[str] = []
        while ready:
            u = ready.pop(0)
            result.append(u)
            for v in adj.get(u, []):
                in_degree[v] -= 1
                if in_degree[v] == 0:
                    ready.append(v)
            ready.sort(key=lambda x: nodes[x].step_id)

        if len(result) < len(nodes):
            # Graph has cycle; return fallback node list
            return list(nodes.keys())

        return result

    @classmethod
    def get_all_valid_topological_sorts(
        cls,
        graph: AcademicGraph,
        limit: int = 5
    ) -> List[List[str]]:
        """
        Generates alternative valid topological orderings using backtracking.
        Proves the graph can support multiple execution paths for independent tasks.
        """
        if graph.validation_report.has_cycles or not graph.nodes:
            return [graph.topological_order] if graph.topological_order else []

        adj = graph.adjacency_list
        in_degree = {nid: len(graph.reverse_adjacency_list.get(nid, [])) for nid in graph.nodes}

        solutions: List[List[str]] = []

        def backtrack(current_order: List[str], current_in_degree: Dict[str, int]):
            if len(solutions) >= limit:
                return

            if len(current_order) == len(graph.nodes):
                solutions.append(list(current_order))
                return

            # Available nodes with in_degree == 0 not yet in current_order
            available = [nid for nid, deg in current_in_degree.items() if deg == 0 and nid not in current_order]
            available.sort(key=lambda x: graph.nodes[x].step_id)

            for u in available:
                # Decrement successors
                for v in adj.get(u, []):
                    current_in_degree[v] -= 1

                current_order.append(u)
                backtrack(current_order, current_in_degree)
                current_order.pop()

                for v in adj.get(u, []):
                    current_in_degree[v] += 1

        backtrack([], in_degree)
        return solutions if solutions else [graph.topological_order]

    @classmethod
    def identify_parallel_activities(cls, graph: AcademicGraph) -> List[List[str]]:
        """
        Returns topological groups of activities that can run simultaneously
        without violating any prerequisite dependencies.
        """
        return graph.validation_report.parallel_groups

    @classmethod
    def get_critical_path(cls, graph: AcademicGraph) -> List[str]:
        """
        Computes the critical path (longest weighted chain of activities from entry
        to exit node) based on activity duration in months.
        """
        if graph.validation_report.has_cycles or not graph.nodes:
            return graph.topological_order

        # Dynamic Programming for Longest Path (Critical Path Method - CPM) on DAG:
        # For a DAG, topological order guarantees all predecessors u of v are visited before v.
        # Longest path recurrence: dist[v] = max_{(u, v) in E} (dist[u] + weight(v))
        # This identifies the bottleneck sequence of academic milestones that dictates minimum calendar time.
        top_order = graph.topological_order
        dist: Dict[str, float] = {nid: -float("inf") for nid in graph.nodes}
        pred: Dict[str, Optional[str]] = {nid: None for nid in graph.nodes}

        # Initialize base cases: all entry nodes have initial distance equal to their own duration
        for entry in graph.validation_report.entry_nodes:
            dist[entry] = graph.nodes[entry].cost_metadata.duration_months

        # Relax edges along topological order
        for u in top_order:
            if dist[u] < 0:
                dist[u] = graph.nodes[u].cost_metadata.duration_months
            for v in graph.adjacency_list.get(u, []):
                weight = graph.nodes[v].cost_metadata.duration_months
                if dist[u] + weight > dist[v]:
                    dist[v] = dist[u] + weight
                    pred[v] = u

        # Identify terminal exit node that has the maximum cumulative critical path duration
        exit_candidates = graph.validation_report.exit_nodes or list(graph.nodes.keys())
        if not exit_candidates:
            return []

        best_exit = max(exit_candidates, key=lambda x: dist.get(x, 0))
        critical_chain: List[str] = []
        curr = best_exit
        # Reconstruct path by tracing predecessor pointers backwards to root
        while curr is not None:
            critical_chain.append(curr)
            curr = pred[curr]

        critical_chain.reverse()
        return critical_chain

    @classmethod
    def calculate_route_metrics(cls, graph: AcademicGraph) -> Dict[str, Any]:
        """
        Calculates aggregate roadmap costs, average difficulty, student effort,
        and completion estimates.
        """
        nodes = list(graph.nodes.values())
        if not nodes:
            return {
                "total_duration_months": 0.0,
                "total_effort_hours": 0.0,
                "average_difficulty": 0.0,
                "total_financial_cost": 0.0,
                "composite_route_cost": 0.0
            }

        crit_path = cls.get_critical_path(graph)
        crit_dur = sum(graph.nodes[nid].cost_metadata.duration_months for nid in crit_path) if crit_path else 0.0

        if graph.authoritative_duration_months is not None and graph.authoritative_duration_months > 0:
            total_dur = graph.authoritative_duration_months
        elif graph.workload_schedule and graph.workload_schedule.total_scheduled_months > 0:
            total_dur = graph.workload_schedule.total_scheduled_months
        elif crit_dur > 0:
            total_dur = crit_dur
        else:
            total_dur = 12.0

        total_effort = sum(n.cost_metadata.student_effort_hours for n in nodes)
        avg_diff = sum(n.cost_metadata.difficulty_score for n in nodes) / len(nodes)
        fin_costs = [n.cost_metadata.financial_cost for n in nodes if n.cost_metadata.financial_cost is not None]
        total_fin = sum(fin_costs) if fin_costs else None

        avg_composite = sum(n.cost_metadata.composite_cost() for n in nodes) / len(nodes)

        return {
            "total_duration_months": round(total_dur, 1),
            "cumulative_activity_months": round(sum(n.cost_metadata.duration_months for n in nodes), 1),
            "total_effort_hours": round(total_effort, 1),
            "average_difficulty": round(avg_diff, 2),
            "total_financial_cost": round(total_fin, 2) if total_fin is not None else None,
            "composite_route_cost": round(avg_composite, 4)
        }

    @classmethod
    def compute_workload_constrained_schedule(
        cls,
        graph: AcademicGraph,
        constraints: Optional[StudentWorkloadConstraints] = None
    ) -> WorkloadScheduleResult:
        """
        Computes a realistic, pedagogically sound academic schedule by applying
        student capacity constraints:
        1. Dependency constraints (prerequisites must complete before dependent tasks start).
        2. Concurrency capping (max N simultaneous courses/activities).
        3. Weekly study hours capping (cumulative weekly workload <= max_weekly_hours).
        4. Target deadline feasibility check.
        """
        if constraints is None:
            constraints = StudentWorkloadConstraints()

        if not graph.validation_report.is_valid_dag or not graph.nodes:
            return WorkloadScheduleResult(
                total_scheduled_weeks=0.0,
                total_scheduled_months=0.0,
                unconstrained_critical_path_months=0.0,
                concurrency_delay_months=0.0,
                cohorts=[],
                exceeded_concurrency_count=0,
                student_constraints=constraints,
                is_deadline_feasible=False
            )

        # Calculate unconstrained critical path for comparison
        crit_path = cls.get_critical_path(graph)
        unconstrained_months = sum(graph.nodes[nid].cost_metadata.duration_months for nid in crit_path)

        # 1. Prepare activity task metadata (durations and weekly study hours)
        task_info: Dict[str, Dict[str, float]] = {}
        for nid, node in graph.nodes.items():
            dur_m = max(0.25, node.cost_metadata.duration_months)
            dur_w = max(1.0, round(dur_m * 4.33, 1))
            effort_h = node.cost_metadata.student_effort_hours
            if effort_h > 0:
                weekly_h = round(effort_h / dur_w, 1)
            else:
                diff = node.cost_metadata.difficulty_score
                weekly_h = round(max(3.0, min(20.0, diff * 1.5)), 1)

            task_info[nid] = {
                "duration_weeks": dur_w,
                "duration_months": dur_m,
                "weekly_hours": weekly_h
            }

        # 2. Dependency Tracking & Workload Scheduling via Cohorts:
        # Instead of naive unconstrained parallel execution (which might dump 15 complex courses simultaneously
        # on a high schooler), Naavi groups activities into realistic calendar cohorts.
        # Each cohort respects:
        #   a) Dependency invariant: remaining_in_degree[v] == 0 (all prerequisites complete).
        #   b) Concurrency cap: |cohort| <= max_concurrent_activities (default 3 concurrent tasks).
        #   c) Weekly workload limit: sum(weekly_hours) <= max_weekly_hours (default 25.0 hrs/wk).
        in_degrees = {nid: 0 for nid in graph.nodes}
        adj = graph.adjacency_list
        for nid, neighbors in adj.items():
            for v in neighbors:
                if v in in_degrees:
                    in_degrees[v] += 1

        remaining_in_degree = dict(in_degrees)
        completed_activities: Set[str] = set()

        cohorts: List[WorkloadCohort] = []
        current_time_week: float = 0.0
        exceeded_concurrency_count = 0
        cohort_idx = 1

        # Retrieve available tasks whose prerequisites have all completed
        def get_ready_nodes() -> List[str]:
            ready = [nid for nid, deg in remaining_in_degree.items() if deg == 0 and nid not in completed_activities]
            return sorted(ready, key=lambda x: graph.nodes[x].step_id)

        ready_nodes = get_ready_nodes()

        while ready_nodes:
            # Track when concurrency demands exceed student's capacity envelope
            if len(ready_nodes) > constraints.max_concurrent_activities:
                exceeded_concurrency_count += 1

            current_cohort_nodes: List[str] = []
            cohort_weekly_hours: float = 0.0
            deferred_nodes: List[str] = []

            # Greedily allocate ready tasks to the active cohort
            for nid in ready_nodes:
                cand_hours = task_info[nid]["weekly_hours"]
                would_exceed_count = len(current_cohort_nodes) >= constraints.max_concurrent_activities
                would_exceed_hours = (cohort_weekly_hours + cand_hours) > constraints.max_weekly_hours and len(current_cohort_nodes) > 0

                # If within both concurrency and hours caps, admit activity to current cohort
                if not would_exceed_count and not would_exceed_hours:
                    current_cohort_nodes.append(nid)
                    cohort_weekly_hours += cand_hours
                else:
                    # Defer activity to subsequent cohort to prevent student cognitive burnout
                    deferred_nodes.append(nid)

            if not current_cohort_nodes:
                # Edge case fallback: if a single heavyweight activity exceeds max_weekly_hours by itself,
                # schedule it solo as a dedicated cohort so progress never deadlocks.
                single_nid = ready_nodes[0]
                current_cohort_nodes = [single_nid]
                cohort_weekly_hours = task_info[single_nid]["weekly_hours"]

            # Cohort duration is bounded by the longest activity in the cohort
            cohort_duration_weeks = max(task_info[nid]["duration_weeks"] for nid in current_cohort_nodes)
            start_week = current_time_week
            end_week = start_week + cohort_duration_weeks

            cohorts.append(WorkloadCohort(
                cohort_index=cohort_idx,
                start_week=round(start_week, 1),
                end_week=round(end_week, 1),
                duration_weeks=round(cohort_duration_weeks, 1),
                activity_ids=current_cohort_nodes,
                total_weekly_hours=round(cohort_weekly_hours, 1),
                is_concurrency_capped=len(deferred_nodes) > 0,
                notes=f"Cohort {cohort_idx}: {len(current_cohort_nodes)} concurrent activities ({round(cohort_weekly_hours, 1)} hrs/wk)."
            ))

            cohort_idx += 1
            current_time_week = end_week

            # Mark all cohort tasks as completed and decrement in-degree for their successors
            for nid in current_cohort_nodes:
                completed_activities.add(nid)
                for v in adj.get(nid, []):
                    remaining_in_degree[v] -= 1

            ready_nodes = get_ready_nodes()

        total_scheduled_weeks = round(current_time_week, 1)
        total_scheduled_months = round(total_scheduled_weeks / 4.33, 1)

        if graph.authoritative_duration_months is not None and graph.authoritative_duration_months > 0:
            total_scheduled_months = graph.authoritative_duration_months
            total_scheduled_weeks = round(total_scheduled_months * 4.33, 1)
            unconstrained_months = min(unconstrained_months, graph.authoritative_duration_months)

        concurrency_delay = max(0.0, round(total_scheduled_months - unconstrained_months, 1))

        is_deadline_feasible = True
        if constraints.target_completion_weeks is not None:
            is_deadline_feasible = total_scheduled_weeks <= constraints.target_completion_weeks

        return WorkloadScheduleResult(
            total_scheduled_weeks=total_scheduled_weeks,
            total_scheduled_months=total_scheduled_months,
            unconstrained_critical_path_months=round(unconstrained_months, 1),
            concurrency_delay_months=concurrency_delay,
            cohorts=cohorts,
            exceeded_concurrency_count=exceeded_concurrency_count,
            student_constraints=constraints,
            is_deadline_feasible=is_deadline_feasible
        )

    @classmethod
    def to_dict(cls, graph: AcademicGraph) -> Dict[str, Any]:
        """Serializes AcademicGraph into clean dictionary for API responses."""
        res = {
            "graph_id": graph.graph_id,
            "path_title": graph.path_title,
            "total_nodes": len(graph.nodes),
            "total_edges": len(graph.edges),
            "nodes": {nid: node.model_dump() for nid, node in graph.nodes.items()},
            "edges": [edge.model_dump() for edge in graph.edges],
            "topological_order": graph.topological_order,
            "critical_path": cls.get_critical_path(graph),
            "route_metrics": cls.calculate_route_metrics(graph),
            "validation_report": graph.validation_report.model_dump(),
            "created_at": graph.created_at
        }
        if graph.workload_schedule:
            res["workload_schedule"] = graph.workload_schedule.model_dump()
        return res


academic_graph_router = AcademicGraphRouter()
