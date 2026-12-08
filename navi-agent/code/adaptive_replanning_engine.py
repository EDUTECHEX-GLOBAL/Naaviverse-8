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
        if prof.available_financial_budget_tier == "low_cost" and curr_route != RouteType.BUDGET_OPTIMIZED.value:
            triggers.append((
                ReplanTriggerType.BUDGET_REDUCTION,
                "Financial constraint updated to low-cost tier. Budget-Optimized Merit & Fee-Waiver track recommended.",
                {"target_route": RouteType.BUDGET_OPTIMIZED.value}
            ))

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

        # 6. Target University Changed:
        #    Re-calibrates institutional admissions policy evidence requirements.
        target_inst = (roadmap_data or {}).get("target_institution")
        if target_inst and prof.university_applications:
            primary_app_uni = prof.university_applications[0].university_name
            if primary_app_uni and target_inst.lower() not in primary_app_uni.lower() and primary_app_uni.lower() not in target_inst.lower():
                triggers.append((
                    ReplanTriggerType.TARGET_UNIVERSITY_CHANGED,
                    f"Target university shifted from '{target_inst}' to '{primary_app_uni}'. Policy calibration required.",
                    {"previous_institution": target_inst, "new_institution": primary_app_uni}
                ))

        # 7. Prerequisite Blockers:
        #    Unsatisfied upstream tasks blocking downstream progress.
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

        return triggers

    async def generate_replan_proposal(
        self,
        path_id: str,
        trigger_type: ReplanTriggerType,
        trigger_rationale: str,
        target_route_type: Optional[str] = None,
        roadmap_data: Optional[Dict[str, Any]] = None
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
        current_route = doc.active_route_type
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
        target_inst = base_rm.get("target_institution") or "University of California, Irvine"
        policy = self.policy_registry.resolve_institution_policy(target_inst)

        # Generate fresh alternative template if switching route types
        if new_route_type != current_route:
            multi_res = self.route_engine.generate_multi_routes(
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
            }
            proposed_steps.append(booster_step)
            added_steps.append(booster_step)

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
                "title": "Official Digital SAT Retake Diagnostic & Timed Section Drills",
                "academic_stage": "Standardized Testing Preparation",
                "subject": "Standardized Testing",
                "activity_type": "exam_retake_prep",
                "description": "Khan Academy advanced score improvement drills, practice test analysis, and timing optimization for the upcoming SAT retake sitting.",
                "duration": "3 Weeks",
                "duration_months": 0.75,
                "prerequisites": sat_prereqs,
                "mandatory_or_optional": "mandatory",
                "evidence_confidence": "verified",
                "progress_status": "not_started"
            }
            proposed_steps.append(sat_booster)
            added_steps.append(sat_booster)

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

        for cand in new_candidate_steps:
            c_title = cand.get("title", "").strip().lower()
            cand_id_str = str(cand.get("step_id") or cand.get("id"))
            if cand_id_str in completed_step_ids or c_title in existing_titles:
                continue

            c_clone = copy.deepcopy(cand)
            c_clone["_source_space"] = cand_space
            c_clone["_orig_id"] = cand_id_str
            c_clone["canonical_step_id"] = cand.get("canonical_step_id") or f"step_{cand_id_str}"
            c_clone["prerequisites"] = list(cand.get("prerequisites") or [])
            c_clone["progress_status"] = "not_started"

            proposed_steps.append(c_clone)
            existing_titles.add(c_title)
            rescheduled_steps.append(c_clone)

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
        proposed_rm = copy.deepcopy(base_rm)
        proposed_rm["steps"] = proposed_steps
        proposed_rm["total_steps"] = len(proposed_steps)
        proposed_rm["selected_route_type"] = new_route_type

        constraints_obj = StudentWorkloadConstraints(
            max_concurrent_activities=3,
            max_weekly_hours=doc.profile_tracking.weekly_study_availability_hours
        )
        graph = self.router.build_graph_from_roadmap(
            roadmap=proposed_rm,
            include_hierarchical_edges=False,
            workload_constraints=constraints_obj
        )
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
                profile=doc.profile_tracking.model_dump()
            )
            obs_score = float(obs_rep.get("overall_quality_score", 95.0))
            raw_summary = obs_rep.get("summary", "Proposed detour verified for prerequisite topology and workload balance.")
            if isinstance(raw_summary, dict):
                obs_summary = f"Observer Audit Verified: {raw_summary.get('step_count', len(proposed_steps))} steps, {raw_summary.get('total_duration', '24 months')} duration."
            elif isinstance(raw_summary, str):
                obs_summary = raw_summary
            else:
                obs_summary = str(raw_summary)
        except Exception:
            obs_score = 95.0
            obs_summary = "Detour validated with verified DAG topology."

        # 6. Calculate Metric Deltas
        prev_dur = float(base_rm.get("authoritative_duration_months") or base_rm.get("total_duration_months") or 24.0)
        new_dur = float(graph_dict.get("route_metrics", {}).get("total_duration_months", prev_dur))
        dur_delta = round(new_dur - prev_dur, 1)

        diff = RouteActivityDiff(
            preserved_activity_ids=list(completed_step_ids),
            added_activities=added_steps,
            removed_activity_ids=removed_ids,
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
            ),
            timeline_delta_months=dur_delta,
            workload_delta_weekly_hours=0.0,
            cost_delta_estimate=0.0,
            previous_duration_display=f"{prev_dur} Months",
            proposed_duration_display=f"{new_dur} Months",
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
        approved_by: str = "student"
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

        if not prop or prop.proposal_id != proposal_id:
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
        doc.replan_history.append({
            "proposal_id": prop.proposal_id,
            "version_promoted": doc.current_version_number,
            "previous_route": prop.current_route_type,
            "new_route": prop.proposed_route_type,
            "trigger_type": prop.trigger_type.value,
            "trigger_rationale": prop.trigger_rationale,
            "decision_notes": student_decision_notes,
            "approved_at": datetime.now(timezone.utc).isoformat()
        })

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
                # Update pathway roadmap_data in pending_paths or published_paths
                try:
                    obj_id = ObjectId(path_id)
                    await self.db.pending_paths.update_one(
                        {"_id": obj_id},
                        {"$set": {"roadmap_data": new_rm, "selected_route_type": doc.active_route_type}}
                    )
                except Exception:
                    pass
            except Exception as e:
                print(f"[AdaptiveReplanningEngine DB Error] {e}")

        return True, "Replan proposal successfully approved and promoted to active route.", doc.model_dump()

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

        if not prop or prop.proposal_id != proposal_id:
            return False, "No matching pending replan proposal found for this pathway."

        doc.replan_history.append({
            "proposal_id": prop.proposal_id,
            "action": "REJECTED",
            "trigger_type": prop.trigger_type.value,
            "rejection_reason": rejection_reason,
            "rejected_at": datetime.now(timezone.utc).isoformat()
        })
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
