"""
=============================================================================
NAAVI MULTI-ROUTE OPTIMIZATION & THREE-STAGE RANKING ENGINE
=============================================================================
Evaluates academic routes through a decoupled, mathematically rigorous pipeline:
1. Stage 1: Hard Feasibility Filtering (Workload, DAG Acyclicity, Mandatory Core)
2. Stage 2: Pareto Dominance Frontier (prunes strictly dominated routes)
3. Stage 3: Personalized Goal-Dependent Utility Ranking (MAUT)

Guiding Principles:
1. Transparently handles unknown costs as intervals [C_min, C_max]; never assumes $0.
2. Prestige and difficulty utility depend on student goals (PhD vs Career Pivot).
3. Structural divergence (Jaccard distance) is tracked as a diagnostic metric.

MATHEMATICAL PARETO OPTIMIZATION & MULTI-ATTRIBUTE UTILITY THEORY (MAUT):
-----------------------------------------------------------------------------
1. STAGE 1: HARD FEASIBILITY FILTER:
   Feasible(R) = (Is_DAG(R) == True) AND (Missing_Core(R) == 0) AND
                 (Peak_Weekly_Hours(R) <= 1.25 * Available_Weekly_Hours) AND
                 (Duration_Months(R) <= 1.10 * Requested_Deadline_Months)

2. STAGE 2: PARETO DOMINANCE RELATION:
   Route A dominates Route B (A >_P B) iff:
     Duration(A) <= Duration(B) AND Cost(A) <= Cost(B) AND
     Effort(A)   <= Effort(B)   AND Risk(A) <= Risk(B) AND
     Prestige(A) >= Prestige(B) AND (Strict inequality on at least one dimension)
   Pareto Frontier = { R in Feasible | not exists R' in Feasible such that R' >_P R }

3. STAGE 3: MULTI-ATTRIBUTE UTILITY THEORY (MAUT):
   U(R) = w_t * (1 - norm_T) + w_c * (1 - norm_C) + w_e * (1 - norm_E) +
          w_r * (1 - norm_R) + w_k * norm_K       - w_d * norm_D
   Where normalized metrics are in [0.0, 1.0]:
     norm_X = (X - min(X)) / (max(X) - min(X))
   Default Weights:
     w_t = 0.25 (Duration), w_c = 0.20 (Cost), w_e = 0.15 (Effort),
     w_r = 0.20 (Risk),     w_k = 0.10 (Prestige), w_d = 0.10 (Difficulty)
   Dynamically shifted for Budget-Constrained (w_c += 0.30), Early-Action (w_t += 0.25),
   or STEM Honors/Research (w_k += 0.35, w_d = 0.00).
=============================================================================
"""

import math
from typing import Any, Dict, List, Optional, Set, Tuple
from pydantic import BaseModel, Field

from institutional_policy_registry import RouteType, RouteAvailabilityStatus


class RouteMetricsSummary(BaseModel):
    """Normalized metrics vector used for Pareto optimization and ranking."""
    duration_months: float
    financial_cost_min: float = 0.0
    financial_cost_max: float = 0.0
    financial_cost_expected: float = 0.0
    is_cost_known: bool = False
    total_effort_hours: float
    average_difficulty: float
    academic_risk: float                   # 0.0 to 1.0 (failure/transfer risk)
    prestige_score: float                  # 1.0 to 10.0 (research/honors depth)
    max_weekly_hours: float                # Peak term study workload
    is_workload_feasible: bool = True
    is_pareto_optimal: bool = True
    utility_score: float = 0.0


class RouteRankingEngine:
    """
    Decoupled optimization and ranking engine for alternative academic routes.
    """

    @classmethod
    def calculate_multidimensional_workload(
        cls,
        activities: List[Dict[str, Any]],
        duration_weeks: float
    ) -> Dict[str, float]:
        """
        Calculates realistic multidimensional student study workload:
        W = Sum(LectureHours + 2.0 * LabHours + PrepStudyHours)
        """
        if duration_weeks <= 0.0:
            duration_weeks = 4.33

        total_lecture_hours = 0.0
        total_lab_hours = 0.0
        total_prep_hours = 0.0

        for act in activities:
            cost_meta = act.get("cost_metadata") or {}
            diff = float(cost_meta.get("difficulty_score", 5.0))
            credits = float(act.get("credits", 3.0))
            title_low = str(act.get("title", "")).lower()

            # Identify laboratory components
            is_lab = any(k in title_low for k in ["lab", "laboratory", "practicum", "studio", "rotations"])
            lab_hours = 3.0 if is_lab else 0.0
            lecture_hours = max(1.0, credits)

            # Out-of-class study hours based on difficulty
            prep_study = credits * (1.5 + max(0.0, (diff - 5.0) / 5.0))

            total_lecture_hours += lecture_hours
            total_lab_hours += lab_hours
            total_prep_hours += prep_study

        # Multidimensional Weekly Study Workload Calculation:
        # W = (LectureHours + 2.0 * LabHours + PrepStudyHours) / DurationMonths
        # Variables:
        #   total_lecture_hours: direct didactic in-class instructional hours
        #   total_lab_hours: hands-on laboratory / practicum contact hours (weighted 2.0x for lab prep & write-ups)
        #   total_prep_hours: independent study time scaled by difficulty: credits * (1.5 + (diff - 5.0) / 5.0)
        # Numerical example:
        #   A 3-credit course at difficulty 8.0:
        #     prep_study = 3.0 * (1.5 + (8.0 - 5.0) / 5.0) = 3.0 * (1.5 + 0.6) = 6.3 hours/wk
        weekly_workload = (total_lecture_hours + (2.0 * total_lab_hours) + total_prep_hours) / max(1.0, duration_weeks / 4.0)

        return {
            "total_lecture_hours": round(total_lecture_hours, 1),
            "total_lab_hours": round(total_lab_hours, 1),
            "total_prep_hours": round(total_prep_hours, 1),
            "estimated_weekly_workload": round(weekly_workload, 1)
        }

    @classmethod
    def compute_structural_divergence(
        cls,
        base_activities: List[Dict[str, Any]],
        alt_activities: List[Dict[str, Any]]
    ) -> float:
        """
        Calculates the Jaccard distance between two route activity sets:
        J_delta(A, B) = 1 - (|A intersect B| / |A union B|)
        Returns a float between 0.0 (identical) and 1.0 (completely distinct).
        Used as a diagnostic metric to verify legitimate curriculum variation.
        """
        def normalize_title(t: str) -> str:
            return "".join(c for c in t.lower() if c.isalnum() or c.isspace()).strip()

        set_a = {normalize_title(a.get("title", "")) for a in base_activities if a.get("title")}
        set_b = {normalize_title(b.get("title", "")) for b in alt_activities if b.get("title")}

        if not set_a or not set_b:
            return 0.0

        intersection = len(set_a.intersection(set_b))
        union = len(set_a.union(set_b))

        if union == 0:
            return 0.0

        jaccard_similarity = intersection / union
        return round(1.0 - jaccard_similarity, 3)

    @classmethod
    def apply_stage1_feasibility_filter(
        cls,
        route_candidates: Dict[str, Dict[str, Any]],
        max_student_weekly_hours: float = 25.0,
        deadline_months: Optional[float] = None
    ) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, str]]:
        """
        Stage 1: Hard Feasibility Filtering.
        Filters out routes that violate hard prerequisites, graph acyclicity,
        or impossible weekly study workloads.
        Returns: (feasible_routes, rejection_reasons)
        """
        feasible: Dict[str, Dict[str, Any]] = {}
        rejections: Dict[str, str] = {}

        for r_key, r_data in route_candidates.items():
            # Gate 1: DAG Acyclicity & Prerequisite Validity
            # If the candidate route contains a directed cycle or missing prerequisite, it cannot be traversed.
            graph_val = r_data.get("graph_validation") or {}
            if not graph_val.get("is_valid_dag", True) or graph_val.get("has_cycles", False):
                rejections[r_key] = "Hard Feasibility Reject: Topological prerequisite cycle detected."
                continue

            # Gate 2: Mandatory Core Accreditation Preservation
            # Fundamental required courses (e.g., Senior Capstone, Core Calculus) cannot be substituted away.
            if r_data.get("missing_mandatory_core_count", 0) > 0:
                rejections[r_key] = "Hard Feasibility Reject: Mandatory degree accreditation anchor course omitted."
                continue

            # Gate 3: Peak Weekly Workload Ceiling
            # Peak weekly hours must not exceed student availability by more than 25% (sprint tolerance).
            # E.g., if student has 20 hrs/wk, peak workload cannot exceed 20 * 1.25 = 25.0 hrs/wk.
            sched = r_data.get("workload_schedule") or {}
            cohorts = sched.get("cohorts") or []
            peak_weekly = max([c.get("total_weekly_hours", 0.0) for c in cohorts], default=0.0)

            # Allow 25% crunch ceiling above student normal availability
            if peak_weekly > (max_student_weekly_hours * 1.25):
                rejections[r_key] = f"Hard Feasibility Reject: Peak weekly workload ({peak_weekly:.1f} hrs/wk) exceeds student availability limit ({max_student_weekly_hours:.1f} hrs/wk) by over 25%."
                continue

            # Gate 4: Deadline Constraint Check
            # Route duration must complete within 110% of requested target deadline (10% grace window).
            duration_m = float(r_data.get("duration_months", 0.0))
            if deadline_months and duration_m > (deadline_months * 1.1):
                rejections[r_key] = f"Hard Feasibility Reject: Route completion ({duration_m:.1f} months) exceeds requested deadline ({deadline_months:.1f} months)."
                continue

            feasible[r_key] = r_data

        return feasible, rejections

    @classmethod
    def apply_stage2_pareto_analysis(
        cls,
        feasible_routes: Dict[str, Dict[str, Any]]
    ) -> Set[str]:
        """
        Stage 2: Pareto Dominance Analysis.
        A route A dominates route B (A > B) if A is strictly better or equal on all
        5 objective dimensions (duration, cost, effort, risk, -prestige) and strictly
        better on at least one.
        Returns the set of non-dominated (Pareto-optimal) route keys.
        """
        # If only 0 or 1 feasible routes exist, none can dominate another.
        if len(feasible_routes) <= 1:
            return set(feasible_routes.keys())

        route_keys = list(feasible_routes.keys())
        dominated: Set[str] = set()

        # Compare every pair of routes (A vs. B) across all 5 optimization objectives.
        for i, key_a in enumerate(route_keys):
            ra = feasible_routes[key_a]
            dur_a = float(ra.get("duration_months", 0.0))
            cost_a = float(ra.get("financial_cost_expected", 0.0))
            eff_a = float(ra.get("total_effort_hours", 0.0))
            risk_a = float(ra.get("academic_risk_score", 0.5))
            pres_a = float(ra.get("prestige_score", 5.0))

            for j, key_b in enumerate(route_keys):
                if i == j or key_b in dominated:
                    continue
                rb = feasible_routes[key_b]
                dur_b = float(rb.get("duration_months", 0.0))
                cost_b = float(rb.get("financial_cost_expected", 0.0))
                eff_b = float(rb.get("total_effort_hours", 0.0))
                risk_b = float(rb.get("academic_risk_score", 0.5))
                pres_b = float(rb.get("prestige_score", 5.0))

                # Check if A dominates B: A is <= on cost, duration, effort, risk and >= on prestige
                a_beats_or_equals_b = (
                    dur_a <= dur_b and
                    cost_a <= cost_b and
                    eff_a <= eff_b and
                    risk_a <= risk_b and
                    pres_a >= pres_b
                )
                a_strictly_beats_b = (
                    dur_a < dur_b or
                    cost_a < cost_b or
                    eff_a < eff_b or
                    risk_a < risk_b or
                    pres_a > pres_b
                )

                if a_beats_or_equals_b and a_strictly_beats_b:
                    dominated.add(key_b)

        # Keep only routes that were not dominated by any other route (the Pareto frontier).
        non_dominated = set(route_keys) - dominated
        return non_dominated if non_dominated else set(route_keys)

    @classmethod
    def apply_stage3_goal_dependent_ranking(
        cls,
        feasible_routes: Dict[str, Dict[str, Any]],
        student_profile: Dict[str, Any],
        target_goal: str
    ) -> List[Tuple[str, float]]:
        """
        Stage 3: Multi-Attribute Utility Ranking (MAUT).
        Ranks candidate routes based on student signals and goal context.
        Prestige and difficulty utility are dynamic, not static.
        Returns sorted list of (route_key, utility_score) in descending order.
        """
        if not feasible_routes:
            return []

        # 1. Determine Dynamic Student Weights
        fin_status = str(
            student_profile.get("financial_constraint_tier") or
            student_profile.get("financialSituation") or
            student_profile.get("financial_status") or
            student_profile.get("budget_level") or ""
        ).lower()
        avail_hours = float(
            student_profile.get("weekly_study_availability_hours") or
            student_profile.get("weeklyAvailableHours") or
            student_profile.get("available_study_hours") or 20.0
        )
        app_timing = str(student_profile.get("application_timing") or "").lower()
        goal_lower = target_goal.lower()

        is_research_phd = any(k in goal_lower for k in ["phd", "research", "honors", "fellowship", "academic track", "master's by research"])
        is_career_pivot = any(k in goal_lower for k in ["job", "career pivot", "industry", "fast track", "working", "entry-level"])
        is_budget_constrained = any(k in fin_status for k in ["low", "need", "budget", "constrained", "scholarship", "low_cost"])
        is_early_action = "early" in app_timing or student_profile.get("is_early_action") is True
        is_stem_honors = (
            any(k in goal_lower for k in ["computer", "cs", "stem", "honors", "research"]) or
            student_profile.get("intended_major") == "Computer Science"
        ) and (avail_hours >= 18.0)

        # Base default weights: Duration, Cost, Effort, Risk, Prestige, Difficulty
        w_t = 0.25 # Duration weight
        w_c = 0.20 # Cost weight
        w_e = 0.15 # Effort hours weight
        w_r = 0.20 # Academic risk weight
        w_k = 0.10 # Prestige weight
        w_d = 0.10 # Difficulty penalty weight

        # Dynamically adjust based on student situation and target goal
        if is_budget_constrained:
            w_c += 0.30
            w_t -= 0.10
            w_k -= 0.10
            w_e -= 0.10
        elif is_early_action:
            w_t += 0.25
            w_c -= 0.05
            w_r -= 0.10
            w_e -= 0.05
            w_d -= 0.05
        elif avail_hours <= 15.0:
            w_e += 0.25
            w_r += 0.15
            w_t -= 0.20
            w_k -= 0.10
            w_d += 0.10
        elif is_research_phd or is_stem_honors:
            w_k += 0.35 # Rewarded for scholarly research and competitive CS depth
            w_c -= 0.05
            w_e -= 0.05
            w_t -= 0.15
            w_d = 0.00  # Academic rigor is welcomed, not penalized

        # 2. Extract metrics vectors for min-max normalization
        route_list = list(feasible_routes.items())
        durations = [float(r[1].get("duration_months", 1.0)) for r in route_list]
        costs = [float(r[1].get("financial_cost_expected", 0.0)) for r in route_list]
        efforts = [float(r[1].get("total_effort_hours", 1.0)) for r in route_list]
        risks = [float(r[1].get("academic_risk_score", 0.5)) for r in route_list]
        prestiges = [float(r[1].get("prestige_score", 5.0)) for r in route_list]
        difficulties = [float(r[1].get("average_difficulty", 5.0)) for r in route_list]

        # Normalize each metric to [0.0, 1.0] so duration, cost, hours, and prestige can be combined fairly.
        def normalize(val: float, min_v: float, max_v: float) -> float:
            # If all routes share the exact same value, return a neutral midpoint (0.5) to avoid division by zero.
            if max_v <= min_v:
                return 0.5
            return (val - min_v) / (max_v - min_v)

        min_d, max_d = min(durations), max(durations)
        min_c, max_c = min(costs), max(costs)
        min_e, max_e = min(efforts), max(efforts)
        min_r, max_r = min(risks), max(risks)
        min_k, max_k = min(prestiges), max(prestiges)
        min_diff, max_diff = min(difficulties), max(difficulties)

        scores: List[Tuple[str, float]] = []

        for r_key, r_data in route_list:
            norm_t = normalize(float(r_data.get("duration_months", 1.0)), min_d, max_d)
            norm_c = normalize(float(r_data.get("financial_cost_expected", 0.0)), min_c, max_c)
            norm_e = normalize(float(r_data.get("total_effort_hours", 1.0)), min_e, max_e)
            norm_r = normalize(float(r_data.get("academic_risk_score", 0.5)), min_r, max_r)
            norm_k = normalize(float(r_data.get("prestige_score", 5.0)), min_k, max_k)
            norm_diff = normalize(float(r_data.get("average_difficulty", 5.0)), min_diff, max_diff)

            # Goal-dependent prestige and difficulty utility components
            if is_research_phd:
                # High prestige is highly rewarded; high difficulty is not penalized
                prestige_utility = +norm_k * (w_k + 0.15)
                diff_penalty = 0.0
            elif is_career_pivot or avail_hours <= 15.0:
                # Avoid extreme difficulty to ensure completion; prestige has minor utility
                prestige_utility = +norm_k * 0.05
                diff_penalty = -norm_diff * (w_d + 0.10)
            else:
                prestige_utility = +norm_k * w_k
                diff_penalty = -norm_diff * w_d

            # Composite Multi-Attribute Utility: Higher is better
            utility = (
                w_t * (1.0 - norm_t) +
                w_c * (1.0 - norm_c) +
                w_e * (1.0 - norm_e) -
                w_r * norm_r +
                prestige_utility +
                diff_penalty
            )

            scores.append((r_key, round(utility, 4)))

        # Sort routes from highest utility score to lowest so index 0 is the top recommendation.
        scores.sort(key=lambda x: x[1], reverse=True)
        return scores


route_ranking_engine = RouteRankingEngine()
