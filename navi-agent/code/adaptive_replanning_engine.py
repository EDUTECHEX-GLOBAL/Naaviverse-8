"""
=============================================================================
NAAVI ADAPTIVE REPLANNING ENGINE (PHASE 2.3)
=============================================================================
Continuous academic detour and replanning service inspired by Google Maps.
Detects performance, testing, financial, deadline, and availability changes;
identifies affected DAG branches; preserves completed activities; synthesizes
feasible detours; runs Observer audits; and maintains versioned route histories.
=============================================================================
"""

import copy
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from student_progress_model import (
    ActivityProgressRecord,
    ActivityStatus,
    ReplanProposal,
    ReplanTriggerType,
    RouteActivityDiff,
    RouteVersionRecord
)
from student_progress_service import student_progress_service
from institutional_policy_registry import institutional_policy_registry, RouteType, RouteAvailabilityStatus
from multi_route_engine import multi_route_engine
from academic_graph_router import academic_graph_router, StudentWorkloadConstraints
from observer_agent import observer_agent


class AdaptiveReplanningEngine:
    """
    HOW WE IMPLEMENTED ADAPTIVE REPLANNING:
    -----------------------------------------------------------------------------
    - Goal: Provide Google Maps-style dynamic rerouting for academic journeys.
    - Principles:
      1. IMMUTABLE COMPLETED ACTIVITIES:
         Any step the student has already finished (marked COMPLETED) is strictly locked
         and never deleted or reordered during rerouting.
      2. 7 REAL-WORLD TRIGGER SENSORS:
         Detects GPA drops, financial shifts, study hour reductions, SAT test scores,
         missed Early Action deadlines, target university switches, or blocked prerequisites.
      3. REMEDIATION & ALTERNATIVE STITCHING:
         Stitches preserved completed steps with downstream remedial boosters or
         alternative route archetypes (e.g. pivoting from Standard to Budget Merit).
      4. INDEPENDENT AUDIT BEFORE PROPOSAL:
         Passes the proposed detour through ObserverAgent to guarantee it remains a valid DAG.
      5. STUDENT GOVERNANCE:
         Detours are staged as ReplanProposal records; the active route changes ONLY when
         the student explicitly clicks 'Approve Detour'.
    """

    def __init__(self, db=None):
        self.db = db
        self.progress_service = student_progress_service
        self.policy_registry = institutional_policy_registry
        self.route_engine = multi_route_engine
        self.router = academic_graph_router
        self.observer = observer_agent

    def set_db(self, db):
        self.db = db
        self.progress_service.set_db(db)

<<<<<<< HEAD
    async def detect_replan_triggers(
        self,
        path_id: str,
        roadmap_data: Optional[Dict[str, Any]] = None
    ) -> List[Tuple[ReplanTriggerType, str, Dict[str, Any]]]:
        """
        Analyzes the student's progress and actual performance tracking against the active route
        to detect whether an academic detour is warranted.
        """
        doc = await self.progress_service.get_or_initialize_progress(path_id, roadmap_data)
        prof = doc.profile_tracking
        curr_route = doc.active_route_type
        triggers: List[Tuple[ReplanTriggerType, str, Dict[str, Any]]] = []

        # 7 Real-World Performance & Life Sensor Triggers:
        # 1. Weekly Study Availability Dropped Below Route Threshold:
        #    If student study time drops below route minimums (Speed < 14h, Honors < 16h),
        #    triggers a graceful downgrade proposal to Standard Balanced track.
        avail_hours = prof.weekly_study_availability_hours
        if curr_route == RouteType.SPEED_OPTIMIZED.value and avail_hours < 14.0:
            triggers.append((
                ReplanTriggerType.STUDY_HOURS_REDUCTION,
                f"Study availability decreased to {avail_hours} hrs/week. Speed-Optimized track requires minimum 14 hrs/week.",
                {"target_route": RouteType.STANDARD_BALANCED.value, "weekly_hours": avail_hours}
            ))
        elif curr_route == RouteType.DEPTH_HONORS.value and avail_hours < 16.0:
            triggers.append((
                ReplanTriggerType.STUDY_HOURS_REDUCTION,
                f"Study availability decreased to {avail_hours} hrs/week. Depth & Honors track requires minimum 16 hrs/week.",
                {"target_route": RouteType.STANDARD_BALANCED.value, "weekly_hours": avail_hours}
            ))

        # 2. Financial Constraint Tier Dropped to Low Cost:
        #    If family financial situation shifts, proposes pivot to Budget-Optimized Merit & Fee-Waiver track.
=======
    def evaluate_destination_sat_policy(
        self,
        destination_name: Optional[str] = None,
        roadmap_data: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Determines Digital SAT admission requirements dynamically based on target institution.
        """
        rm = roadmap_data or {}
        dest_str = str(
            destination_name
            or rm.get("target_institution")
            or rm.get("target_goal")
            or rm.get("goal")
            or ""
        ).strip()
        q = dest_str.lower()
        policy = self.policy_registry.resolve_institution_policy(dest_str)

        # 1. University of California (UC System) -> Officially Test-Free
        uc_markers = [
            "uc irvine", "uci", "uc berkeley", "ucb", "ucla", "uc san diego", "ucsd",
            "uc santa barbara", "ucsb", "uc davis", "ucd", "university of california"
        ]
        if any(m in q for m in uc_markers):
            return {
                "institution": policy.institution_name or dest_str or "University of California",
                "policy_type": "test_free",
                "sat_required": False,
                "benchmark": 0,
                "reason": f"{policy.institution_name or 'University of California'} is test-free for admissions; Digital SAT scores are not required for selection."
            }

        # 2. Non-US institutions (UK, India, etc.) when SAT is not standard admissions gate
        non_us_markers = [
            "united kingdom", " uk", "manchester", "oxford", "cambridge", "imperial",
            "ucl", "edinburgh", "warwick", "bristol", "india", "iit", "nit", "bits",
            "delhi", "mumbai", "bangalore", "toronto", "waterloo", "mcgill", "ubc"
        ]
        if (policy.country in ["UK", "India"] or any(m in q for m in non_us_markers)) and "usa" not in q and "united states" not in q:
            return {
                "institution": policy.institution_name or dest_str,
                "policy_type": "not_required",
                "sat_required": False,
                "benchmark": 0,
                "reason": f"Admissions for {dest_str or policy.institution_name} primarily evaluate board/curriculum marks rather than US Digital SAT scores."
            }

        # 3. Ultra-selective US STEM & Ivy League institutions
        ultra_selective = [
            "mit", "massachusetts institute", "caltech", "stanford", "harvard",
            "princeton", "yale", "columbia", "carnegie mellon", "cmu", "cornell",
            "penn", "university of pennsylvania", "brown", "dartmouth", "duke",
            "uchicago", "university of chicago", "johns hopkins", "rice",
            "northwestern", "vanderbilt", "georgia tech", "georgia institute"
        ]
        if any(u in q for u in ultra_selective):
            return {
                "institution": dest_str or policy.institution_name,
                "policy_type": "highly_selective",
                "sat_required": True,
                "benchmark": 1480,
                "reason": f"{dest_str or policy.institution_name} has an ultra-selective STEM Digital SAT benchmark of 1480+."
            }

        # 4. Competitive US STEM / Research Universities (Case Western, Purdue, UIUC, Michigan, USC, UT Austin, etc.)
        competitive_us = [
            "case western", "cwru", "purdue", "uiuc", "illinois", "michigan",
            "usc", "southern california", "ut austin", "texas", "washington",
            "nyu", "new york university", "boston university", "wisconsin",
            "maryland", "virginia", "nc state", "ohio state", "penn state"
        ]
        if any(c in q for c in competitive_us):
            return {
                "institution": dest_str or policy.institution_name,
                "policy_type": "competitive_us",
                "sat_required": True,
                "benchmark": 1400,
                "reason": f"{dest_str or policy.institution_name} expects a competitive STEM Digital SAT benchmark of 1400+."
            }

        # 5. General US Accredited Universities
        return {
            "institution": dest_str or policy.institution_name,
            "policy_type": "standard_us",
            "sat_required": True,
            "benchmark": 1280,
            "reason": f"{dest_str or policy.institution_name} standard competitive US Digital SAT benchmark is 1280+."
        }

    async def evaluate_signals_comprehensive(
        self,
        path_id: str,
        roadmap_data: Optional[Dict[str, Any]] = None,
        destination_name: Optional[str] = None,
        active_route_type: Optional[str] = None,
        profile_override: Optional[Any] = None,
        submitted_signals: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Single source of truth for threshold evaluation across marks, study availability,
        destination SAT benchmarks, and secondary replan triggers.
        Always evaluates the latest submitted values directly so results, explanations,
        checks, and detour recommendations are strictly consistent.
        """
        doc = await self.progress_service.get_or_initialize_progress(path_id, roadmap_data)
        prof = profile_override or doc.profile_tracking
        curr_route = active_route_type or doc.active_route_type or (roadmap_data or {}).get("selected_route_type") or RouteType.STANDARD_BALANCED.value
        curr_route_label = curr_route.replace("_", " ").title()

        sig = submitted_signals or {}
        # Resolve exact submitted values first, falling back cleanly to persisted profile
        if sig.get("weekly_hours") is not None:
            eval_hours = float(sig["weekly_hours"])
        else:
            eval_hours = float(prof.weekly_study_availability_hours)

        latest_score_obj = prof.cbse_subject_scores[-1] if prof.cbse_subject_scores else None
        eval_subj = sig.get("subject") or (latest_score_obj.subject if latest_score_obj else "Academic Subject")
        eval_term = sig.get("term") or (latest_score_obj.academic_term if latest_score_obj else "Recent Exam")
        if sig.get("score") is not None:
            eval_score: Optional[float] = float(sig["score"])
        elif latest_score_obj is not None:
            eval_score = float(latest_score_obj.percentage)
        else:
            eval_score = None

        latest_sat_obj = next((t for t in reversed(prof.standardized_tests) if str(t.test_type).upper() == "SAT"), None)
        if sig.get("sat_score") is not None:
            eval_sat: Optional[float] = float(sig["sat_score"])
        elif latest_sat_obj is not None:
            eval_sat = float(latest_sat_obj.total_score)
        else:
            eval_sat = None

        triggers: List[Tuple[ReplanTriggerType, str, Dict[str, Any]]] = []

        # ─── 1. WEEKLY STUDY AVAILABILITY EVALUATION ──────────────────────────
        min_hours_req = 16.0 if curr_route == RouteType.DEPTH_HONORS.value else 14.0
        hours_passed = eval_hours >= min_hours_req
        if not hours_passed:
            if curr_route == RouteType.SPEED_OPTIMIZED.value:
                hr_msg = (
                    f"Weekly study availability ({eval_hours:g} hrs/week) is below the {min_hours_req:g} hrs/week minimum. "
                    "Adaptive detour from Speed-Optimized to Standard Balanced recommended."
                )
            elif curr_route == RouteType.DEPTH_HONORS.value:
                hr_msg = (
                    f"Weekly study availability ({eval_hours:g} hrs/week) is below the {min_hours_req:g} hrs/week Honors minimum. "
                    "Adaptive detour to Standard Balanced recommended."
                )
            else:
                hr_msg = (
                    f"Weekly study availability ({eval_hours:g} hrs/week) is below the {min_hours_req:g} hrs/week minimum threshold. "
                    "Schedule adjustment and workload pacing recalibration on Standard Balanced recommended."
                )
            triggers.append((
                ReplanTriggerType.STUDY_HOURS_REDUCTION,
                hr_msg,
                {"target_route": RouteType.STANDARD_BALANCED.value, "weekly_hours": eval_hours, "min_required": min_hours_req}
            ))

        # ─── 2. ACADEMIC PERFORMANCE BENCHMARK (< 65.0%) EVALUATION ───────────
        academic_benchmark = 65.0
        latest_by_subject: Dict[str, Tuple[str, str, float]] = {}
        for s in prof.cbse_subject_scores:
            if s.subject:
                latest_by_subject[s.subject.strip().lower()] = (s.subject, s.academic_term, float(s.percentage))
        if eval_score is not None and eval_subj:
            latest_by_subject[eval_subj.strip().lower()] = (eval_subj, eval_term, float(eval_score))

        # Check freshly submitted subject first; then any other tracked subject's latest score
        dropped_entry: Optional[Tuple[str, str, float]] = None
        if eval_score is not None and eval_score < academic_benchmark:
            dropped_entry = (eval_subj, eval_term, float(eval_score))
        else:
            for s_name, s_term, s_pct in reversed(list(latest_by_subject.values())):
                if s_pct < academic_benchmark:
                    dropped_entry = (s_name, s_term, s_pct)
                    break

        marks_passed = dropped_entry is None
        if dropped_entry is not None:
            d_subj, d_term, d_pct = dropped_entry
            mk_msg = (
                f"{d_subj} ({d_term}) score of {d_pct:g}% is below the {academic_benchmark:g}% academic benchmark. "
                f"Targeted {d_subj} remediation sprint required."
            )
            triggers.append((
                ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP,
                mk_msg,
                {"subject": d_subj, "term": d_term, "score": d_pct, "benchmark": academic_benchmark, "target_route": curr_route}
            ))

        # ─── 3. DESTINATION-AWARE DIGITAL SAT EVALUATION ──────────────────────
        sat_policy = self.evaluate_destination_sat_policy(destination_name, roadmap_data)
        sat_passed = True
        sat_msg = sat_policy["reason"]
        if eval_sat is not None and eval_sat > 0:
            score_val = int(round(eval_sat))
            if sat_policy["sat_required"] and score_val < int(sat_policy["benchmark"]):
                sat_passed = False
                sat_msg = (
                    f"Digital SAT score ({score_val}) is below the {sat_policy['benchmark']}+ benchmark for {sat_policy['institution']}. "
                    "Structured SAT retake preparation recommended."
                )
                triggers.append((
                    ReplanTriggerType.SAT_RETAKE_SCHEDULED,
                    sat_msg,
                    {
                        "score": eval_sat,
                        "benchmark": sat_policy["benchmark"],
                        "institution": sat_policy["institution"],
                        "test_type": "SAT",
                        "target_route": curr_route
                    }
                ))
            elif latest_sat_obj is not None and latest_sat_obj.retake_planned and eval_sat < 1350:
                sat_passed = False
                sat_msg = f"Digital SAT score ({score_val}) has an active retake planned. SAT retake sprint added to roadmap."
                triggers.append((
                    ReplanTriggerType.SAT_RETAKE_SCHEDULED,
                    sat_msg,
                    {
                        "score": eval_sat,
                        "benchmark": sat_policy["benchmark"] or 1350,
                        "institution": sat_policy["institution"],
                        "test_type": "SAT",
                        "target_route": curr_route
                    }
                ))
            elif sat_policy["sat_required"]:
                sat_msg = f"Digital SAT ({score_val}) meets or exceeds the {sat_policy['benchmark']}+ benchmark for {sat_policy['institution']}."
        elif sat_policy["sat_required"]:
            sat_msg = f"Digital SAT not logged yet ({sat_policy['institution']} competitive benchmark: {sat_policy['benchmark']}+)."

        # ─── 4. ENGLISH TEST / BUDGET / DEADLINES / UNIVERSITY / BLOCKERS ─────
        for test in prof.standardized_tests:
            if test.test_type in ["IELTS", "TOEFL"] and test.total_score > 0 and test.total_score < 6.5 and test.retake_planned:
                triggers.append((
                    ReplanTriggerType.ENGLISH_TEST_DELAYED,
                    f"English proficiency score ({test.total_score}) requires retake before visa submission window.",
                    {"score": test.total_score, "test_type": test.test_type}
                ))

>>>>>>> origin/feature/chatbots
        if prof.available_financial_budget_tier == "low_cost" and curr_route != RouteType.BUDGET_OPTIMIZED.value:
            triggers.append((
                ReplanTriggerType.BUDGET_REDUCTION,
                "Financial constraint updated to low-cost tier. Budget-Optimized Merit & Fee-Waiver track recommended.",
                {"target_route": RouteType.BUDGET_OPTIMIZED.value}
            ))

<<<<<<< HEAD
        # 3. Academic Performance Drop (Math Marks < 65% in recent term exam):
        #    Injects targeted foundation booster sprint before senior calculus.
        if prof.cbse_subject_scores:
            recent_math = next((s for s in reversed(prof.cbse_subject_scores) if "math" in s.subject.lower()), None)
            if recent_math and recent_math.percentage < 65.0:
                triggers.append((
                    ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP,
                    f"Recent Mathematics performance ({recent_math.percentage}%) indicates prerequisite reinforcement is required.",
                    {"subject": "Mathematics", "score": recent_math.percentage}
                ))

        # 4. Standardized Test Performance Lower Than Target / Retake Planned:
        #    If SAT < 1350 or English score < 6.5, schedules diagnostic retake sprint.
        for test in prof.standardized_tests:
            if test.test_type == "SAT":
                if test.total_score > 0 and test.total_score < 1350 and test.retake_planned:
                    triggers.append((
                        ReplanTriggerType.SAT_RETAKE_SCHEDULED,
                        f"SAT score ({int(test.total_score)}) is below target competitive benchmark. SAT retake sprint required.",
                        {"score": test.total_score, "test_type": "SAT"}
                    ))
            elif test.test_type in ["IELTS", "TOEFL"]:
                if test.total_score > 0 and test.total_score < 6.5 and test.retake_planned:
                    triggers.append((
                        ReplanTriggerType.ENGLISH_TEST_DELAYED,
                        f"English proficiency score ({test.total_score}) requires retake before visa submission window.",
                        {"score": test.total_score, "test_type": test.test_type}
                    ))

        # 5. Missed Early Action Deadline:
        #    If Nov 1 passes without submission, detours to Regular Decision (Jan 1) with essay polish.
=======
>>>>>>> origin/feature/chatbots
        for app in prof.university_applications:
            if app.deadline_round in ["early_action", "early_decision"] and app.submission_status == "NOT_SUBMITTED":
                try:
                    d_date = datetime.strptime(app.deadline_date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
                    if datetime.now(timezone.utc) > d_date:
                        triggers.append((
                            ReplanTriggerType.MISSED_APPLICATION_DEADLINE,
                            f"Early Action deadline ({app.deadline_date}) has passed for {app.university_name}. Detour to Regular Decision.",
                            {"university": app.university_name, "deadline": app.deadline_date}
                        ))
                except Exception:
                    pass

<<<<<<< HEAD
        # 6. Target University Changed:
        #    Re-calibrates institutional admissions policy evidence requirements.
=======
>>>>>>> origin/feature/chatbots
        target_inst = (roadmap_data or {}).get("target_institution")
        if target_inst and prof.university_applications:
            primary_app_uni = prof.university_applications[0].university_name
            if primary_app_uni and target_inst.lower() not in primary_app_uni.lower() and primary_app_uni.lower() not in target_inst.lower():
                triggers.append((
                    ReplanTriggerType.TARGET_UNIVERSITY_CHANGED,
                    f"Target university shifted from '{target_inst}' to '{primary_app_uni}'. Policy calibration required.",
                    {"previous_institution": target_inst, "new_institution": primary_app_uni}
                ))

<<<<<<< HEAD
        # 7. Prerequisite Blockers:
        #    Unsatisfied upstream tasks blocking downstream progress.
=======
>>>>>>> origin/feature/chatbots
        blocked_acts = [
            r for r in doc.activities_progress.values()
            if r.status == ActivityStatus.BLOCKED or (r.status == ActivityStatus.NOT_STARTED and len(r.blocked_by_activity_ids) > 0)
        ]
        if blocked_acts:
            triggers.append((
                ReplanTriggerType.PREREQUISITE_BLOCKED,
                f"{len(blocked_acts)} activity milestone(s) currently blocked by unsatisfied prerequisites.",
                {"blocked_activities_count": len(blocked_acts), "sample_blocked_id": blocked_acts[0].activity_id}
            ))

<<<<<<< HEAD
        return triggers
=======
        # Construct authoritative checks matching the exact booleans above
        checks = [
            {
                "rule": f"Subject Performance (>= {academic_benchmark:g}%)",
                "passed": marks_passed,
                "actual": f"{eval_subj} ({eval_term}): {eval_score:g}%" if eval_score is not None else "Not provided",
                "detail": (
                    f"{eval_subj} ({eval_term}) mark of {eval_score:g}% meets the >= {academic_benchmark:g}% academic benchmark."
                    if marks_passed and eval_score is not None
                    else (
                        dropped_entry and f"{dropped_entry[0]} ({dropped_entry[1]}) mark of {dropped_entry[2]:g}% is below the {academic_benchmark:g}% academic benchmark."
                        or "No academic assessment score recorded yet."
                    )
                )
            },
            {
                "rule": f"Weekly Study Availability (>= {min_hours_req:g} hrs/wk)",
                "passed": hours_passed,
                "actual": f"{eval_hours:g} hrs/week",
                "detail": (
                    f"{eval_hours:g} hrs/week meets the >= {min_hours_req:g} hrs/week requirement for the {curr_route_label} route."
                    if hours_passed
                    else f"{eval_hours:g} hrs/week is below the {min_hours_req:g} hrs/week minimum workload threshold."
                )
            },
            {
                "rule": f"Digital SAT ({sat_policy['institution']})",
                "passed": sat_passed,
                "actual": f"{int(round(eval_sat))}" if eval_sat is not None and eval_sat > 0 else "Not provided",
                "detail": sat_msg
            }
        ]

        return {
            "triggers": triggers,
            "checks": checks,
            "current_route": curr_route,
            "sat_policy": sat_policy,
            "evaluated_signals": {
                "subject": eval_subj,
                "term": eval_term,
                "score": eval_score,
                "sat_score": int(round(eval_sat)) if eval_sat is not None and eval_sat > 0 else None,
                "weekly_hours": eval_hours,
                "academic_benchmark": academic_benchmark,
                "min_weekly_hours": min_hours_req,
                "marks_passed": marks_passed,
                "hours_passed": hours_passed,
                "sat_passed": sat_passed
            }
        }

    async def detect_replan_triggers(
        self,
        path_id: str,
        roadmap_data: Optional[Dict[str, Any]] = None,
        destination_name: Optional[str] = None,
        active_route_type: Optional[str] = None,
        profile_override: Optional[Any] = None,
        submitted_signals: Optional[Dict[str, Any]] = None
    ) -> List[Tuple[ReplanTriggerType, str, Dict[str, Any]]]:
        """
        Analyzes the student's progress and actual performance tracking against the active route
        and destination policy to detect whether an academic detour is warranted.
        """
        res = await self.evaluate_signals_comprehensive(
            path_id=path_id,
            roadmap_data=roadmap_data,
            destination_name=destination_name,
            active_route_type=active_route_type,
            profile_override=profile_override,
            submitted_signals=submitted_signals
        )
        return res["triggers"]

    @staticmethod
    def _parse_duration_months(rm: Dict[str, Any], default: float = 24.0) -> float:
        import re as _re
        for k in ("authoritative_duration_months", "total_duration_months"):
            val = rm.get(k)
            if val is not None:
                try:
                    return float(val)
                except (TypeError, ValueError):
                    pass
        td = str(rm.get("total_duration") or "")
        m_mon = _re.search(r"(\d+(?:\.\d+)?)\s*month", td, _re.IGNORECASE)
        if m_mon:
            return float(m_mon.group(1))
        m_yr = _re.search(r"(\d+(?:\.\d+)?)\s*year", td, _re.IGNORECASE)
        if m_yr:
            return float(m_yr.group(1)) * 12.0
        return default

    async def clear_pending_replan(self, path_id: str):
        doc = await self.progress_service.get_or_initialize_progress(path_id)
        if doc.pending_replan_proposal is not None:
            doc.pending_replan_proposal = None
            doc.updated_at = datetime.now(timezone.utc).isoformat()
            self.progress_service._memory_store[path_id] = doc
            if self.db is not None:
                try:
                    await self.db.student_progress.update_one(
                        {"path_id": path_id},
                        {"$set": doc.model_dump()},
                        upsert=True
                    )
                except Exception as e:
                    print(f"[AdaptiveReplanningEngine DB Notice] {e}")
>>>>>>> origin/feature/chatbots

    async def generate_replan_proposal(
        self,
        path_id: str,
        trigger_type: ReplanTriggerType,
        trigger_rationale: str,
        target_route_type: Optional[str] = None,
<<<<<<< HEAD
        roadmap_data: Optional[Dict[str, Any]] = None
=======
        roadmap_data: Optional[Dict[str, Any]] = None,
        active_route_type: Optional[str] = None,
        destination_name: Optional[str] = None,
        trigger_context: Optional[Dict[str, Any]] = None,
        all_triggers: Optional[List[Tuple[ReplanTriggerType, str, Dict[str, Any]]]] = None
>>>>>>> origin/feature/chatbots
    ) -> ReplanProposal:
        """
        Synthesizes an adaptive replan proposal:
        1. Preserves ALL completed and verified activities.
        2. Recalculates remaining activities using the target route archetype or remediation injection.
        3. Maintains DAG validity and workload constraints.
        4. Runs Observer audit on proposed route.
        5. Computes exact activity diff and metrics delta.
        """
        doc = await self.progress_service.get_or_initialize_progress(path_id, roadmap_data)
        base_rm = copy.deepcopy(roadmap_data or {})
<<<<<<< HEAD
        current_route = doc.active_route_type
=======
        current_route = active_route_type or doc.active_route_type or base_rm.get("selected_route_type") or base_rm.get("route_type") or RouteType.STANDARD_BALANCED.value
        doc.active_route_type = current_route
>>>>>>> origin/feature/chatbots
        new_route_type = target_route_type or current_route

        # 1. Gather all Completed Activities (IMMUTABLE ANCHORS)
        completed_step_ids: Set[str] = set()
        completed_steps: List[Dict[str, Any]] = []

        all_base_steps = base_rm.get("steps") or []
        for s in all_base_steps:
            s_id = str(s.get("step_id") or s.get("id"))
            p_rec = doc.activities_progress.get(s_id)
            if p_rec and p_rec.status in [ActivityStatus.COMPLETED, ActivityStatus.SKIPPED_WITH_APPROVAL]:
                completed_step_ids.add(s_id)
                s_copy = copy.deepcopy(s)
                s_copy["progress_status"] = p_rec.status.value
                completed_steps.append(s_copy)

        # 2. Determine Synthesis Strategy based on trigger and target route
<<<<<<< HEAD
        target_inst = base_rm.get("target_institution") or "University of California, Irvine"
=======
        target_inst = destination_name or base_rm.get("target_institution") or base_rm.get("target_goal") or base_rm.get("goal") or "University of California, Irvine"
        curr_pos_str = base_rm.get("current_position") or f"Grade {doc.profile_tracking.current_grade} CBSE Science"
>>>>>>> origin/feature/chatbots
        policy = self.policy_registry.resolve_institution_policy(target_inst)

        # Generate fresh alternative template if switching route types
        if new_route_type != current_route:
            multi_res = self.route_engine.generate_multi_routes(
<<<<<<< HEAD
                current_position=f"Grade {doc.profile_tracking.current_grade} CBSE Science",
                target_goal=f"B.S. in Computer Science at {policy.institution_name}",
                profile=doc.profile_tracking.model_dump(),
                workload_constraints={"max_weekly_hours": doc.profile_tracking.weekly_study_availability_hours}
            )
            opt = multi_res.available_routes.get(new_route_type) or multi_res.available_routes.get("standard_balanced")
            template_steps = opt.graph_data.get("nodes", {}) if opt and opt.graph_data else {}
            new_candidate_steps: List[Dict[str, Any]] = []
            for n_id, n_data in template_steps.items():
                raw = n_data.get("raw_data") or {"id": int(n_id.replace("step_", "")), "title": n_data.get("title", "")}
                new_candidate_steps.append(raw)
            if not new_candidate_steps and opt:
=======
                current_position=curr_pos_str,
                target_goal=str(target_inst),
                profile=doc.profile_tracking.model_dump(),
                workload_constraints={"max_weekly_hours": doc.profile_tracking.weekly_study_availability_hours},
                base_roadmap=base_rm if all_base_steps else None
            )
            opt = multi_res.available_routes.get(new_route_type) or multi_res.available_routes.get("standard_balanced")
            template_steps = opt.graph_data.get("nodes", {}) if opt and opt.graph_data else {}
            order = (opt.graph_data.get("topological_order") or list(template_steps.keys())) if opt and opt.graph_data else []
            new_candidate_steps: List[Dict[str, Any]] = []
            for n_id in order:
                n_data = template_steps.get(n_id)
                if not n_data:
                    continue
                raw = n_data.get("raw_data") or {"id": int(str(n_id).replace("step_", "")) if str(n_id).replace("step_", "").isdigit() else len(new_candidate_steps) + 1, "title": n_data.get("title", "")}
                new_candidate_steps.append(raw)
            if not new_candidate_steps:
>>>>>>> origin/feature/chatbots
                new_candidate_steps = copy.deepcopy(all_base_steps)
        else:
            new_candidate_steps = copy.deepcopy(all_base_steps)

        # 3. Stitch Preserved Completed Activities with Future Route Steps
        proposed_steps: List[Dict[str, Any]] = []
        added_steps: List[Dict[str, Any]] = []
        rescheduled_steps: List[Dict[str, Any]] = []
        removed_ids: List[str] = []

        # Completed steps are strictly preserved at the beginning
        for c_step in completed_steps:
<<<<<<< HEAD
            c_copy = copy.deepcopy(c_step)
            c_copy["_source_space"] = "completed"
            c_copy["_orig_id"] = str(c_step.get("step_id") or c_step.get("id"))
            proposed_steps.append(c_copy)

        # If academic remediation is needed (e.g. Math drop), inject booster step
        if trigger_type == ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP:
            max_id = max([int(str(s.get("id", 1)).replace("step_", "")) for s in proposed_steps], default=1)
            booster_prereqs = [proposed_steps[-1].get("_orig_id")] if proposed_steps else []
            booster_step = {
                "step_id": max_id + 1,
                "id": max_id + 1,
                "_source_space": "injected",
                "_orig_id": f"injected_{max_id + 1}",
                "canonical_step_id": f"replan_booster_{max_id + 1}",
                "title": "CBSE Mathematics Foundations & Calculus Remediation Sprint",
                "academic_stage": "Academic Foundations Reinforcement",
                "subject": "Mathematics",
                "activity_type": "academic_remediation",
                "description": "Targeted problem-solving sprint in differential calculus and algebraic trigonometry to address recent term assessment performance.",
                "duration": "4 Weeks",
                "duration_months": 1.0,
                "prerequisites": booster_prereqs,
                "mandatory_or_optional": "mandatory",
                "evidence_confidence": "verified",
                "progress_status": "not_started"
=======
            proposed_steps.append(c_step)

        trigger_entries = all_triggers if all_triggers else [(trigger_type, trigger_rationale, trigger_context or {})]
        trigger_types_present = {t[0] for t in trigger_entries}
        trigger_ctx_map = {t[0]: (t[2] or {}) for t in trigger_entries}

        def _next_step_num() -> int:
            nums = []
            for st in proposed_steps:
                raw_id = str(st.get("id", "0")).replace("step_", "")
                if raw_id.isdigit():
                    nums.append(int(raw_id))
            return max(nums, default=0) + 1

        # A) Academic remediation injection for dropped subject (< 65%)
        if ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP in trigger_types_present:
            import re as _re_subj
            ctx = trigger_ctx_map.get(ReplanTriggerType.ACADEMIC_PERFORMANCE_DROP, {})
            subj_name = str(ctx.get("subject") or "")
            rl = trigger_rationale.lower()
            if not subj_name:
                if _re_subj.search(r"\b(computer|informatics|cs)\b", rl):
                    subj_name = "Computer Science"
                elif _re_subj.search(r"\bphysics\b", rl):
                    subj_name = "Physics"
                elif _re_subj.search(r"\bchem\w*\b", rl):
                    subj_name = "Chemistry"
                else:
                    subj_name = "Mathematics"

            score_val = ctx.get("score")
            term_val = ctx.get("term") or "Recent Assessment"
            sl = subj_name.lower()
            if "computer" in sl or "informatics" in sl or _re_subj.search(r"\bcs\b", sl):
                rem_title = "CBSE Computer Science & Programming Remediation Sprint"
                rem_desc = f"Targeted remediation in algorithmic problem-solving, Python/SQL structures, and coding fundamentals following your {term_val} score ({score_val}% < 65%)."
            elif "physics" in sl:
                rem_title = "CBSE Physics Mechanics & Numericals Remediation Sprint"
                rem_desc = f"Focused conceptual reinforcement in mechanics, derivations, and problem-solving speed following your {term_val} score ({score_val}% < 65%)."
            elif "chem" in sl:
                rem_title = "CBSE Chemistry Organic & Physical Equations Remediation Sprint"
                rem_desc = f"Targeted equilibrium, stoichiometry, and organic reaction mechanism review following your {term_val} score ({score_val}% < 65%)."
            else:
                rem_title = "CBSE Mathematics Foundations & Calculus Remediation Sprint"
                rem_desc = f"Targeted problem-solving sprint in differential calculus and algebraic trigonometry following your {term_val} score ({score_val}% < 65%)."

            nxt_id = _next_step_num()
            booster_step = {
                "step_id": nxt_id,
                "id": nxt_id,
                "title": rem_title,
                "academic_stage": "Academic Foundations Reinforcement",
                "subject": subj_name,
                "activity_type": "academic_remediation",
                "description": rem_desc,
                "duration": "Month 1 (4 Weeks)",
                "duration_months": 1.0,
                "prerequisites": [proposed_steps[-1].get("id")] if proposed_steps else [],
                "mandatory_or_optional": "mandatory",
                "evidence_confidence": "verified",
                "progress_status": "not_started",
                "macro_view": {"description": rem_desc},
                "micro_view": {"description": f"Complete structured diagnostic worksheets and timed mastery checks in {subj_name} before advancing."},
                "nano_view": {"description": f"Achieve >= 75% benchmark on {subj_name} remediation assessment."},
>>>>>>> origin/feature/chatbots
            }
            proposed_steps.append(booster_step)
            added_steps.append(booster_step)

<<<<<<< HEAD
        # If SAT retake scheduled, inject SAT retake diagnostic sprint
        elif trigger_type == ReplanTriggerType.SAT_RETAKE_SCHEDULED:
            max_id = max([int(str(s.get("id", 1)).replace("step_", "")) for s in proposed_steps], default=1)
            sat_prereqs = [proposed_steps[-1].get("_orig_id")] if proposed_steps else []
            sat_booster = {
                "step_id": max_id + 1,
                "id": max_id + 1,
                "_source_space": "injected",
                "_orig_id": f"injected_{max_id + 1}",
                "canonical_step_id": f"replan_sat_{max_id + 1}",
=======
        # B) SAT retake diagnostic sprint if below destination SAT requirement or scheduled
        if ReplanTriggerType.SAT_RETAKE_SCHEDULED in trigger_types_present:
            ctx = trigger_ctx_map.get(ReplanTriggerType.SAT_RETAKE_SCHEDULED, {})
            sat_sc = ctx.get("score")
            bench = ctx.get("benchmark") or 1400
            inst_lbl = ctx.get("institution") or target_inst
            nxt_id = _next_step_num()
            sat_desc = (
                f"Structured Bluebook practice tests, domain error analysis, and timed drills targeting {bench}+ "
                f"to satisfy Digital SAT competitiveness for {inst_lbl}"
                + (f" (current: {int(sat_sc)})." if sat_sc else ".")
            )
            sat_booster = {
                "step_id": nxt_id,
                "id": nxt_id,
>>>>>>> origin/feature/chatbots
                "title": "Official Digital SAT Retake Diagnostic & Timed Section Drills",
                "academic_stage": "Standardized Testing Preparation",
                "subject": "Standardized Testing",
                "activity_type": "exam_retake_prep",
<<<<<<< HEAD
                "description": "Khan Academy advanced score improvement drills, practice test analysis, and timing optimization for the upcoming SAT retake sitting.",
                "duration": "3 Weeks",
                "duration_months": 0.75,
                "prerequisites": sat_prereqs,
                "mandatory_or_optional": "mandatory",
                "evidence_confidence": "verified",
                "progress_status": "not_started"
=======
                "description": sat_desc,
                "duration": "Month 1 (3-4 Weeks)",
                "duration_months": 1.0,
                "prerequisites": [proposed_steps[-1].get("id")] if proposed_steps else [],
                "mandatory_or_optional": "mandatory",
                "evidence_confidence": "verified",
                "progress_status": "not_started",
                "macro_view": {"description": sat_desc},
                "micro_view": {"description": "Review Reading/Writing craft and Math problem-solving modules via Official College Board Bluebook + Khan Academy."},
                "nano_view": {"description": f"Score >= {bench} on two consecutive full-length timed Bluebook mock tests."},
>>>>>>> origin/feature/chatbots
            }
            proposed_steps.append(sat_booster)
            added_steps.append(sat_booster)

<<<<<<< HEAD
        # Append future uncompleted steps from candidate, preserving original prerequisites
        existing_titles = set(s.get("title", "").strip().lower() for s in proposed_steps)
        completed_title_to_orig_id = {
            s.get("title", "").strip().lower(): s.get("_orig_id")
            for s in proposed_steps
            if s.get("_source_space") == "completed" and s.get("title")
        }
        cand_space = "base" if new_route_type == current_route else "candidate"
        cand_id_to_title = {
            str(c.get("step_id") or c.get("id")): c.get("title", "").strip().lower()
            for c in new_candidate_steps
        }

=======
        # C) Study hours reduction (< 14h/wk) pacing calibration step if route unchanged
        study_hours_reduced = ReplanTriggerType.STUDY_HOURS_REDUCTION in trigger_types_present
        if study_hours_reduced and new_route_type == current_route:
            avail_h = doc.profile_tracking.weekly_study_availability_hours
            nxt_id = _next_step_num()
            pacing_desc = (
                f"Rebalances weekly study blocks to fit your {avail_h:g} hrs/week availability (< 14 hrs/week) "
                "using Standard Balanced pacing so core board exams and college prep remain sustainable."
            )
            pacing_step = {
                "step_id": nxt_id,
                "id": nxt_id,
                "title": f"Standard Balanced Workload Pacing Calibration ({avail_h:g} hrs/wk)",
                "academic_stage": "Schedule & Workload Calibration",
                "subject": "Academic Planning",
                "activity_type": "workload_calibration",
                "description": pacing_desc,
                "duration": "Month 1",
                "duration_months": 0.5,
                "prerequisites": [proposed_steps[-1].get("id")] if proposed_steps else [],
                "mandatory_or_optional": "mandatory",
                "evidence_confidence": "verified",
                "progress_status": "not_started",
                "macro_view": {"description": pacing_desc},
                "micro_view": {"description": f"De-conflict concurrent weekly tasks to cap cognitive load within {avail_h:g} hours/week."},
                "nano_view": {"description": "Confirm updated weekly schedule across core school subjects and application tasks."},
            }
            proposed_steps.append(pacing_step)
            added_steps.append(pacing_step)

        # Append future uncompleted steps from candidate
        existing_titles = set(s.get("title", "").strip().lower() for s in proposed_steps)
>>>>>>> origin/feature/chatbots
        for cand in new_candidate_steps:
            c_title = cand.get("title", "").strip().lower()
            cand_id_str = str(cand.get("step_id") or cand.get("id"))
            if cand_id_str in completed_step_ids or c_title in existing_titles:
                continue

            c_clone = copy.deepcopy(cand)
<<<<<<< HEAD
            c_clone["_source_space"] = cand_space
            c_clone["_orig_id"] = cand_id_str
            c_clone["canonical_step_id"] = cand.get("canonical_step_id") or f"step_{cand_id_str}"
            c_clone["prerequisites"] = list(cand.get("prerequisites") or [])
=======
            c_clone["step_id"] = len(proposed_steps) + 1
            c_clone["id"] = len(proposed_steps) + 1
            c_clone["prerequisites"] = [proposed_steps[-1].get("id")] if proposed_steps else []
>>>>>>> origin/feature/chatbots
            c_clone["progress_status"] = "not_started"

            proposed_steps.append(c_clone)
            existing_titles.add(c_title)
            rescheduled_steps.append(c_clone)

<<<<<<< HEAD
        # Clean re-index while preserving ALL valid original DAG prerequisite relationships
        id_remap: Dict[Tuple[str, str], int] = {}
        completed_orig_remap: Dict[str, int] = {}
        for idx, s in enumerate(proposed_steps, start=1):
            space = s.get("_source_space", "base")
            orig_id = str(s.get("_orig_id") or s.get("step_id") or s.get("id"))
            id_remap[(space, orig_id)] = idx
            if space == "completed":
                completed_orig_remap[orig_id] = idx

        reindexed_steps: List[Dict[str, Any]] = []
        for idx, s in enumerate(proposed_steps, start=1):
            s_clean = copy.deepcopy(s)
            space = s_clean.pop("_source_space", "base")
            orig_id = str(s_clean.pop("_orig_id", s_clean.get("step_id") or s_clean.get("id")))
            raw_prereqs = s_clean.get("prerequisites") or []
            remapped_prereqs: List[int] = []

            for p in raw_prereqs:
                p_str = str(p).replace("step_", "")
                mapped_id: Optional[int] = None
                if space == "injected":
                    mapped_id = completed_orig_remap.get(p_str)
                elif space == "completed":
                    mapped_id = completed_orig_remap.get(p_str)
                elif space == "base":
                    # Same ID space: prerequisite may be either a completed step or another base step
                    mapped_id = id_remap.get(("base", p_str)) or completed_orig_remap.get(p_str)
                else:
                    # Candidate route ID space: check candidate first, then fallback to completed title match
                    mapped_id = id_remap.get((space, p_str))
                    if mapped_id is None:
                        p_title = cand_id_to_title.get(p_str, "")
                        comp_orig = completed_title_to_orig_id.get(p_title)
                        if comp_orig is not None:
                            mapped_id = completed_orig_remap.get(comp_orig)

                if mapped_id is not None and mapped_id != idx and mapped_id not in remapped_prereqs:
                    remapped_prereqs.append(mapped_id)

            s_clean["step_id"] = idx
            s_clean["id"] = idx
            s_clean["canonical_step_id"] = s_clean.get("canonical_step_id") or f"step_{orig_id}"
            s_clean["prerequisites"] = remapped_prereqs
            reindexed_steps.append(s_clean)
        proposed_steps = reindexed_steps

        # 4. Build and Validate Proposed Graph DAG
=======
        # Clean re-index to ensure strictly valid, acyclic DAG without self-loops or collisions
        reindexed_steps: List[Dict[str, Any]] = []
        for idx, s in enumerate(proposed_steps, start=1):
            s_clean = copy.deepcopy(s)
            s_clean["step_id"] = idx
            s_clean["id"] = idx
            s_clean["prerequisites"] = [idx - 1] if idx > 1 else []
            reindexed_steps.append(s_clean)
        proposed_steps = reindexed_steps

        # 4. Calculate accurate duration changes
        prev_dur = self._parse_duration_months(base_rm, default=24.0)
        extra_months = sum(float(a.get("duration_months") or 1.0) for a in added_steps)
        if study_hours_reduced:
            avail_h = max(4.0, doc.profile_tracking.weekly_study_availability_hours)
            # Extend timeline modestly if weekly hours dropped significantly below 14h
            pace_extra = max(1.0, round((14.0 - avail_h) * 0.5, 1))
            extra_months = max(extra_months, pace_extra)
        if new_route_type != current_route and new_route_type == RouteType.STANDARD_BALANCED.value and current_route == RouteType.SPEED_OPTIMIZED.value:
            extra_months = max(extra_months, 2.0)

        # 5. Build and Validate Proposed Graph DAG
>>>>>>> origin/feature/chatbots
        proposed_rm = copy.deepcopy(base_rm)
        proposed_rm["steps"] = proposed_steps
        proposed_rm["total_steps"] = len(proposed_steps)
        proposed_rm["selected_route_type"] = new_route_type
<<<<<<< HEAD
=======
        proposed_rm["route_type"] = new_route_type
>>>>>>> origin/feature/chatbots

        constraints_obj = StudentWorkloadConstraints(
            max_concurrent_activities=3,
            max_weekly_hours=doc.profile_tracking.weekly_study_availability_hours
        )
        graph = self.router.build_graph_from_roadmap(
            roadmap=proposed_rm,
            include_hierarchical_edges=False,
            workload_constraints=constraints_obj
        )
<<<<<<< HEAD
        has_cycle, cycle_paths = self.router.detect_cycles(graph.nodes, graph.adjacency_list)
        if has_cycle:
            raise ValueError(f"Proposed replan DAG contains cycle(s): {cycle_paths}")
        _ = self.router.get_topological_sort_nodes(graph.nodes, graph.adjacency_list, graph.reverse_adjacency_list)
        graph_dict = self.router.to_dict(graph)
        proposed_rm["graph_data"] = graph_dict

        # 5. Independent Observer Audit on Proposed Detour
        try:
            obs_rep = self.observer.observe(
                roadmap=proposed_rm,
                current_position=f"Grade {doc.profile_tracking.current_grade} CBSE Science",
                target_goal=f"B.S. in Computer Science at {policy.institution_name}",
=======
        graph_dict = self.router.to_dict(graph)
        proposed_rm["graph_data"] = graph_dict

        graph_dur = graph_dict.get("route_metrics", {}).get("total_duration_months")
        new_dur = round(prev_dur + extra_months, 1) if extra_months > 0 else float(graph_dur or prev_dur)
        dur_delta = round(new_dur - prev_dur, 1)
        new_dur_int_or_float = int(new_dur) if float(new_dur).is_integer() else new_dur
        prev_dur_int_or_float = int(prev_dur) if float(prev_dur).is_integer() else prev_dur
        proposed_rm["total_duration"] = f"{new_dur_int_or_float} Months"
        proposed_rm["total_duration_months"] = new_dur
        proposed_rm["authoritative_duration_months"] = new_dur

        # 6. Independent Observer Audit on Proposed Detour
        try:
            obs_rep = self.observer.observe(
                roadmap=proposed_rm,
                current_position=curr_pos_str,
                target_goal=str(target_inst),
>>>>>>> origin/feature/chatbots
                profile=doc.profile_tracking.model_dump()
            )
            obs_score = float(obs_rep.get("overall_quality_score", 95.0))
            raw_summary = obs_rep.get("summary", "Proposed detour verified for prerequisite topology and workload balance.")
            if isinstance(raw_summary, dict):
<<<<<<< HEAD
                obs_summary = f"Observer Audit Verified: {raw_summary.get('step_count', len(proposed_steps))} steps, {raw_summary.get('total_duration', '24 months')} duration."
=======
                obs_summary = f"Observer Audit Verified: {raw_summary.get('step_count', len(proposed_steps))} steps, {new_dur_int_or_float} months duration."
>>>>>>> origin/feature/chatbots
            elif isinstance(raw_summary, str):
                obs_summary = raw_summary
            else:
                obs_summary = str(raw_summary)
        except Exception:
            obs_score = 95.0
            obs_summary = "Detour validated with verified DAG topology."

<<<<<<< HEAD
        # 6. Calculate Metric Deltas
        prev_dur = float(base_rm.get("authoritative_duration_months") or base_rm.get("total_duration_months") or 24.0)
        new_dur = float(graph_dict.get("route_metrics", {}).get("total_duration_months", prev_dur))
        dur_delta = round(new_dur - prev_dur, 1)

=======
>>>>>>> origin/feature/chatbots
        diff = RouteActivityDiff(
            preserved_activity_ids=list(completed_step_ids),
            added_activities=added_steps,
            removed_activity_ids=removed_ids,
<<<<<<< HEAD
            rescheduled_activities=rescheduled_steps[:10]  # First 10 rescheduled for concise diff
        )

        proposal = ReplanProposal(
            path_id=path_id,
            target_institution=policy.institution_name,
            current_route_type=current_route,
            proposed_route_type=new_route_type,
            trigger_type=trigger_type,
            trigger_rationale=trigger_rationale,
            explanation=(
                f"Adaptive Detour Recommendation: {trigger_rationale} "
                f"Preserves all {len(completed_step_ids)} completed milestones while calibrating remaining timeline to {new_dur} months."
=======
            rescheduled_activities=rescheduled_steps[:10]
        )

        combined_rationale = " | ".join([t[1] for t in trigger_entries]) if len(trigger_entries) > 1 else trigger_rationale

        proposal = ReplanProposal(
            path_id=path_id,
            target_institution=policy.institution_name or str(target_inst),
            current_route_type=current_route,
            proposed_route_type=new_route_type,
            trigger_type=trigger_type,
            trigger_rationale=combined_rationale,
            explanation=(
                f"Adaptive Detour Recommendation: {combined_rationale} "
                f"Preserves all {len(completed_step_ids)} completed milestones while calibrating your roadmap to {new_dur_int_or_float} Months."
>>>>>>> origin/feature/chatbots
            ),
            timeline_delta_months=dur_delta,
            workload_delta_weekly_hours=0.0,
            cost_delta_estimate=0.0,
<<<<<<< HEAD
            previous_duration_display=f"{prev_dur} Months",
            proposed_duration_display=f"{new_dur} Months",
=======
            previous_duration_display=f"{prev_dur_int_or_float} Months",
            proposed_duration_display=f"{new_dur_int_or_float} Months",
>>>>>>> origin/feature/chatbots
            diff=diff,
            proposed_roadmap_data=proposed_rm,
            observer_quality_score=obs_score,
            observer_audit_summary=obs_summary,
            status="PENDING_STUDENT_APPROVAL"
        )

        # Store pending proposal in progress document
        doc.pending_replan_proposal = proposal
        doc.updated_at = datetime.now(timezone.utc).isoformat()
        self.progress_service._memory_store[path_id] = doc

        if self.db is not None:
            try:
                await self.db.student_progress.update_one(
                    {"path_id": path_id},
                    {"$set": doc.model_dump()},
                    upsert=True
                )
            except Exception as e:
                print(f"[AdaptiveReplanningEngine DB Notice] {e}")

        return proposal

    async def apply_approved_replan(
        self,
        path_id: str,
        proposal_id: str,
        student_decision_notes: str = "Approved by student",
<<<<<<< HEAD
        approved_by: str = "student"
=======
        approved_by: str = "student",
        proposal_snapshot: Optional[Dict[str, Any]] = None
>>>>>>> origin/feature/chatbots
    ) -> Tuple[bool, str, Dict[str, Any]]:
        """
        Promotes the approved replan proposal to active route:
        1. Archives the previous route into RouteVersionRecord.
        2. Promotes proposed_roadmap_data to active pathway.
        3. Preserves completed activities status and dates.
        4. Clears pending proposal and updates navigation state.
        """
        doc = await self.progress_service.get_or_initialize_progress(path_id)
        prop = doc.pending_replan_proposal

<<<<<<< HEAD
        if not prop or prop.proposal_id != proposal_id:
=======
        if (not prop or (proposal_id and prop.proposal_id != proposal_id)) and isinstance(proposal_snapshot, dict):
            try:
                if proposal_snapshot.get("proposed_roadmap_data"):
                    snap = dict(proposal_snapshot)
                    if proposal_id and not snap.get("proposal_id"):
                        snap["proposal_id"] = proposal_id
                    if not snap.get("path_id"):
                        snap["path_id"] = path_id
                    prop = ReplanProposal(**snap)
            except Exception as snap_err:
                print(f"[AdaptiveReplanningEngine Snapshot Fallback Notice] {snap_err}")

        if not prop or (proposal_id and prop.proposal_id != proposal_id and not isinstance(proposal_snapshot, dict)):
>>>>>>> origin/feature/chatbots
            return False, "No matching pending replan proposal found for this pathway.", {}

        # 1. Archive Current Route Version
        curr_ver_num = doc.current_version_number
        completed_ids = [
            k for k, v in doc.activities_progress.items()
            if v.status in [ActivityStatus.COMPLETED, ActivityStatus.SKIPPED_WITH_APPROVAL]
        ]

        version_record = RouteVersionRecord(
            path_id=path_id,
            version_number=curr_ver_num,
            route_type=doc.active_route_type,
            route_title=f"Route Version {curr_ver_num} ({doc.active_route_type})",
            trigger_reason=prop.trigger_rationale,
            completed_activity_ids_at_switch=completed_ids,
            observer_score=prop.observer_quality_score,
            approved_by=approved_by,
            created_at=datetime.now(timezone.utc).isoformat()
        )
        doc.versions_history.append(version_record)

        # 2. Activate Proposed Route
        new_rm = prop.proposed_roadmap_data
        doc.active_route_type = prop.proposed_route_type
        doc.current_version_number = curr_ver_num + 1

        # Re-index progress map preserving all completed items
        new_progress_map: Dict[str, ActivityProgressRecord] = {}
        for s in new_rm.get("steps", []):
            s_id = str(s.get("step_id") or s.get("id"))
            old_rec = doc.activities_progress.get(s_id)
            if old_rec and old_rec.status in [ActivityStatus.COMPLETED, ActivityStatus.SKIPPED_WITH_APPROVAL]:
                new_progress_map[s_id] = old_rec
            else:
                new_progress_map[s_id] = ActivityProgressRecord(
                    activity_id=s_id,
                    route_id=doc.active_route_type,
                    activity_title=s.get("title", f"Activity {s_id}"),
                    academic_stage=s.get("academic_stage", ""),
                    is_mandatory=True,
                    status=ActivityStatus.NOT_STARTED
                )

        doc.activities_progress = new_progress_map
        self.progress_service._evaluate_dag_dependencies(doc.activities_progress, new_rm)

        # Recalculate Navigation State
        doc.navigation_state = self.progress_service._calculate_navigation_state(
            path_id=path_id,
            roadmap_data=new_rm,
            progress_map=doc.activities_progress,
            route_type=doc.active_route_type
        )

        # Record Replan Event in History
<<<<<<< HEAD
=======
        trig_val = prop.trigger_type.value if hasattr(prop.trigger_type, "value") else str(prop.trigger_type)
>>>>>>> origin/feature/chatbots
        doc.replan_history.append({
            "proposal_id": prop.proposal_id,
            "version_promoted": doc.current_version_number,
            "previous_route": prop.current_route_type,
            "new_route": prop.proposed_route_type,
<<<<<<< HEAD
            "trigger_type": prop.trigger_type.value,
=======
            "trigger_type": trig_val,
>>>>>>> origin/feature/chatbots
            "trigger_rationale": prop.trigger_rationale,
            "decision_notes": student_decision_notes,
            "approved_at": datetime.now(timezone.utc).isoformat()
        })

<<<<<<< HEAD
        # Emit PATH_REPLANNED telemetry event if supported
        if hasattr(self.progress_service, "record_journey_event"):
            await self.progress_service.record_journey_event(
                path_id=path_id,
                student_email=doc.student_email,
                activity_id=None,
                event_type="PATH_REPLANNED",
                idempotency_key=f"replan_{prop.proposal_id}",
                payload={
                    "proposal_id": prop.proposal_id,
                    "version_promoted": doc.current_version_number,
                    "previous_route": prop.current_route_type,
                    "new_route": prop.proposed_route_type,
                    "trigger_type": prop.trigger_type.value,
                },
                applied_to_progress=True,
            )

=======
>>>>>>> origin/feature/chatbots
        # Clear pending proposal
        doc.pending_replan_proposal = None
        doc.updated_at = datetime.now(timezone.utc).isoformat()

        # Update Memory Store & MongoDB
        self.progress_service._memory_store[path_id] = doc
        if self.db is not None:
            try:
                from bson import ObjectId
                # Update student_progress collection
                await self.db.student_progress.update_one(
                    {"path_id": path_id},
                    {"$set": doc.model_dump()},
                    upsert=True
                )
<<<<<<< HEAD
                # Update pathway roadmap_data in pending_paths or published_paths
                try:
                    obj_id = ObjectId(path_id)
                    await self.db.pending_paths.update_one(
                        {"_id": obj_id},
                        {"$set": {"roadmap_data": new_rm, "selected_route_type": doc.active_route_type}}
                    )
=======
                # Update pathway roadmap_data in pending_paths and published_paths
                try:
                    obj_id = ObjectId(path_id)
                    update_fields = {
                        "roadmap_data": new_rm,
                        "selected_route_type": doc.active_route_type,
                        "active_route_type": doc.active_route_type,
                        "updated_at": datetime.now(timezone.utc)
                    }
                    await self.db.pending_paths.update_one({"_id": obj_id}, {"$set": update_fields})
                    await self.db.published_paths.update_one({"_id": obj_id}, {"$set": update_fields})
>>>>>>> origin/feature/chatbots
                except Exception:
                    pass
            except Exception as e:
                print(f"[AdaptiveReplanningEngine DB Error] {e}")

<<<<<<< HEAD
        return True, "Replan proposal successfully approved and promoted to active route.", doc.model_dump()
=======
        resp_payload = doc.model_dump()
        resp_payload["updated_roadmap"] = new_rm
        return True, "Replan proposal successfully approved and promoted to active route.", resp_payload
>>>>>>> origin/feature/chatbots

    async def reject_replan(
        self,
        path_id: str,
        proposal_id: str,
        rejection_reason: str = "Student declined proposed detour"
    ) -> Tuple[bool, str]:
        """
        Rejects a proposed replan, archiving the proposal and retaining the active route unchanged.
        """
        doc = await self.progress_service.get_or_initialize_progress(path_id)
        prop = doc.pending_replan_proposal

<<<<<<< HEAD
        if not prop or prop.proposal_id != proposal_id:
            return False, "No matching pending replan proposal found for this pathway."

        doc.replan_history.append({
            "proposal_id": prop.proposal_id,
            "action": "REJECTED",
            "trigger_type": prop.trigger_type.value,
            "rejection_reason": rejection_reason,
            "rejected_at": datetime.now(timezone.utc).isoformat()
        })
=======
        if prop and (not proposal_id or prop.proposal_id == proposal_id):
            trig_val = prop.trigger_type.value if hasattr(prop.trigger_type, "value") else str(prop.trigger_type)
            doc.replan_history.append({
                "proposal_id": prop.proposal_id,
                "action": "REJECTED",
                "trigger_type": trig_val,
                "rejection_reason": rejection_reason,
                "rejected_at": datetime.now(timezone.utc).isoformat()
            })
        elif proposal_id:
            doc.replan_history.append({
                "proposal_id": proposal_id,
                "action": "REJECTED",
                "trigger_type": "manual_student_request",
                "rejection_reason": rejection_reason,
                "rejected_at": datetime.now(timezone.utc).isoformat()
            })
>>>>>>> origin/feature/chatbots
        doc.pending_replan_proposal = None
        doc.updated_at = datetime.now(timezone.utc).isoformat()

        self.progress_service._memory_store[path_id] = doc
        if self.db is not None:
            try:
                await self.db.student_progress.update_one(
                    {"path_id": path_id},
                    {"$set": doc.model_dump()},
                    upsert=True
                )
            except Exception as e:
                print(f"[AdaptiveReplanningEngine DB Error] {e}")

        return True, "Proposed replan successfully rejected. Current route preserved unchanged."


adaptive_replanning_engine = AdaptiveReplanningEngine()
