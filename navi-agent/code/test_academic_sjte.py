import asyncio
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from student_progress_model import (
    ActivityProgressRecord,
    ActivityStatus,
    ReplanTriggerType,
    VerificationState,
)
from student_progress_service import StudentProgressService
from adaptive_replanning_engine import AdaptiveReplanningEngine


def _make_diamond_roadmap():
    return {
        "title": "Academic Diamond Path",
        "target_institution": "ETH Zurich",
        "authoritative_duration_months": 12.0,
        "steps": [
            {
                "step_id": 1,
                "id": 1,
                "canonical_step_id": "canon_diag",
                "title": "Diagnostic Baseline",
                "academic_stage": "Phase 1",
                "student_effort_hours": 10.0,
                "duration_months": 1.0,
                "prerequisites": [],
                "mandatory_or_optional": "mandatory",
            },
            {
                "step_id": 2,
                "id": 2,
                "canonical_step_id": "canon_math",
                "title": "Calculus Sprint",
                "academic_stage": "Phase 2",
                "student_effort_hours": 40.0,
                "duration_months": 3.0,
                "prerequisites": [1],
                "mandatory_or_optional": "mandatory",
            },
            {
                "step_id": 3,
                "id": 3,
                "canonical_step_id": "canon_sat",
                "title": "SAT Prep",
                "academic_stage": "Phase 2",
                "student_effort_hours": 0.0,
                "duration_months": 2.0,  # weight = 20.0 (duration_derived)
                "prerequisites": [1],
                "mandatory_or_optional": "mandatory",
            },
            {
                "step_id": 4,
                "id": 4,
                "canonical_step_id": "canon_app",
                "title": "Submit Application",
                "academic_stage": "Phase 3",
                "student_effort_hours": 0.0,
                "duration_months": 0.0,  # weight = 1.0 (immediate_milestone_min)
                "prerequisites": [2, 3],
                "mandatory_or_optional": "mandatory",
            },
        ],
    }


async def run_all():
    # 1 & 2. Parallel & Diamond DAG preservation during replanning
    svc = StudentProgressService()
    engine = AdaptiveReplanningEngine()
    engine.progress_service = svc

    rm = _make_diamond_roadmap()
    await svc.get_or_initialize_progress("path_dag", rm)
    await svc.update_activity_progress("path_dag", "1", ActivityStatus.COMPLETED, roadmap_data=rm)

    prop = await engine.generate_replan_proposal(
        path_id="path_dag",
        trigger_type=ReplanTriggerType.MANUAL_STUDENT_REQUEST,
        trigger_rationale="Preserve parallel diamond DAG",
        roadmap_data=rm,
    )
    prop_steps = {s["title"]: s for s in prop.proposed_roadmap_data["steps"]}
    app_step = prop_steps["Submit Application"]
    math_id = prop_steps["Calculus Sprint"]["id"]
    sat_id = prop_steps["SAT Prep"]["id"]
    assert set(app_step["prerequisites"]) == {math_id, sat_id}, (
        f"Expected diamond prereqs {{{math_id}, {sat_id}}}, got {app_step['prerequisites']}"
    )

    # 3. Cycle rejection during replanning
    cyclic_rm = _make_diamond_roadmap()
    cyclic_rm["steps"][1]["prerequisites"] = [4]  # 2 -> 4 -> 2 cycle
    await svc.get_or_initialize_progress("path_cycle", cyclic_rm)
    cycle_rejected = False
    try:
        await engine.generate_replan_proposal(
            path_id="path_cycle",
            trigger_type=ReplanTriggerType.MANUAL_STUDENT_REQUEST,
            trigger_rationale="Cycle check",
            roadmap_data=cyclic_rm,
        )
    except ValueError as ve:
        if "cycle" in str(ve).lower():
            cycle_rejected = True
    assert cycle_rejected, "Expected ValueError for cyclic replan DAG"

    # 4. Weighted progress (10 / (10 + 40 + 20 + 1) = 10 / 71 = 14.1%, NOT 25.0%)
    summary = await svc.get_progress_summary("path_dag", rm)
    assert summary["total_weight"] == 71.0, f"Expected 71.0, got {summary['total_weight']}"
    assert summary["completed_weight"] == 10.0
    assert summary["progress_percentage"] == 14.1, f"Expected 14.1%, got {summary['progress_percentage']}"
    assert summary["target_destination"] == "ETH Zurich"
    assert summary["expected_admission_date"] == ""  # no hardcoded March 2027

    # 5. Waiver rule: unapproved skip does NOT count or unblock
    await svc.update_activity_progress(
        "path_dag", "2", ActivityStatus.SKIPPED_WITH_APPROVAL, roadmap_data=rm, waiver_approved=False
    )
    s_unapproved = await svc.get_progress_summary("path_dag", rm)
    assert s_unapproved["completed_activities"] == 1
    assert s_unapproved["completed_weight"] == 10.0

    await svc.update_activity_progress(
        "path_dag", "2", ActivityStatus.SKIPPED_WITH_APPROVAL, roadmap_data=rm, waiver_approved=True
    )
    s_approved = await svc.get_progress_summary("path_dag", rm)
    assert s_approved["completed_activities"] == 2
    assert s_approved["completed_weight"] == 50.0

    # 6. Reported vs Verified separation
    assert s_approved["verified_progress_percentage"] == 0.0
    assert s_approved["student_reported_completed_count"] == 2
    assert s_approved["verified_completed_count"] == 0

    await svc.verify_activity_evidence("path_dag", "1", verified_by="counselor", roadmap_data=rm)
    s_ver = await svc.get_progress_summary("path_dag", rm)
    assert s_ver["verified_completed_count"] == 1
    assert s_ver["verified_weight"] == 10.0
    assert s_ver["verified_progress_percentage"] == 14.1

    # 7. Regeneration preserves completed work, evidence, and version history
    regen_rm = {
        "title": "Academic Diamond Path v2",
        "target_institution": "ETH Zurich",
        "authoritative_duration_months": 12.0,
        "steps": [
            {
                "step_id": 10,
                "id": 10,
                "canonical_step_id": "canon_diag",
                "title": "Diagnostic Baseline",
                "academic_stage": "Phase 1",
                "student_effort_hours": 10.0,
                "prerequisites": [],
            },
            {
                "step_id": 20,
                "id": 20,
                "canonical_step_id": "canon_new",
                "title": "New Research Essay",
                "academic_stage": "Phase 2",
                "student_effort_hours": 15.0,
                "prerequisites": [10],
            },
        ],
    }
    regen_doc = await svc.sync_regenerated_roadmap_progress("path_dag", regen_rm, "Curriculum Updated")
    assert regen_doc.current_version_number == 2
    assert len(regen_doc.versions_history) == 1
    assert regen_doc.activities_progress["10"].status == ActivityStatus.COMPLETED
    assert regen_doc.activities_progress["10"].verification_state == VerificationState.VERIFIED_EVIDENCE

    # 8. Ambiguous multi-match flagged in pending_reconciliation
    svc_amb = StudentProgressService()
    amb_rm1 = {
        "steps": [
            {"step_id": 1, "id": 1, "canonical_step_id": "old_a", "title": "Mock Exam", "academic_stage": "Prep"},
            {"step_id": 2, "id": 2, "canonical_step_id": "old_b", "title": "Mock Exam", "academic_stage": "Prep"},
        ]
    }
    await svc_amb.get_or_initialize_progress("path_amb", amb_rm1)
    await svc_amb.update_activity_progress("path_amb", "1", ActivityStatus.COMPLETED, roadmap_data=amb_rm1)
    amb_rm2 = {
        "steps": [
            {"step_id": 99, "id": 99, "canonical_step_id": "brand_new", "title": "Mock Exam", "academic_stage": "Prep"},
        ]
    }
    amb_doc = await svc_amb.sync_regenerated_roadmap_progress("path_amb", amb_rm2)
    assert len(amb_doc.pending_reconciliation) == 1
    assert amb_doc.activities_progress["99"].status == ActivityStatus.NOT_STARTED

    # 9 & 10. Separated dynamic ETA (< 2 vs >= 2 timed completions) + 100% planned_remaining == 0.0 + SPI
    svc_eta = StudentProgressService()
    eta_rm = _make_diamond_roadmap()
    await svc_eta.get_or_initialize_progress("path_eta", eta_rm)
    await svc_eta.update_activity_progress("path_eta", "1", ActivityStatus.COMPLETED, roadmap_data=eta_rm)
    s_1 = await svc_eta.get_progress_summary("path_eta", eta_rm)
    assert s_1["eta_status"] == "unavailable"
    assert s_1["actual_pace_remaining_months"] is None

    # Complete step 2 with explicit earlier start_date so elapsed >= 2 weeks
    await svc_eta.update_activity_progress("path_eta", "2", ActivityStatus.COMPLETED, roadmap_data=eta_rm)
    doc_eta = svc_eta._memory_store["path_eta"]
    doc_eta.activities_progress["1"].start_date = (datetime.now(timezone.utc) - timedelta(days=28)).isoformat()
    doc_eta.activities_progress["1"].completion_date = (datetime.now(timezone.utc) - timedelta(days=21)).isoformat()
    doc_eta.navigation_state = svc_eta._calculate_navigation_state(
        "path_eta", eta_rm, doc_eta.activities_progress, created_at=doc_eta.activities_progress["1"].start_date
    )
    s_2 = await svc_eta.get_progress_summary("path_eta", eta_rm)
    assert s_2["eta_status"] in ["provisional", "available"]
    assert s_2["velocity_weight_per_week"] is not None and s_2["velocity_weight_per_week"] > 0
    assert s_2["actual_pace_remaining_months"] is not None

    # Complete remaining steps -> 100% -> planned_remaining_duration_months == 0.0
    await svc_eta.update_activity_progress("path_eta", "3", ActivityStatus.COMPLETED, roadmap_data=eta_rm)
    await svc_eta.update_activity_progress("path_eta", "4", ActivityStatus.COMPLETED, roadmap_data=eta_rm)
    s_full = await svc_eta.get_progress_summary("path_eta", eta_rm)
    assert s_full["progress_percentage"] == 100.0
    assert s_full["planned_remaining_duration_months"] == 0.0

    # 11. Two-phase event idempotency & crash recovery
    svc_idem = StudentProgressService()
    await svc_idem.get_or_initialize_progress("path_idem", eta_rm)
    await svc_idem.update_activity_progress(
        "path_idem", "1", ActivityStatus.IN_PROGRESS, time_spent_hours=3.5, roadmap_data=eta_rm, idempotency_key="k1"
    )
    await svc_idem.update_activity_progress(
        "path_idem", "1", ActivityStatus.IN_PROGRESS, time_spent_hours=3.5, roadmap_data=eta_rm, idempotency_key="k1"
    )
    assert svc_idem._memory_store["path_idem"].activities_progress["1"].actual_time_spent_hours == 3.5

    # Simulate crash-interrupted event (applied_to_progress=False)
    await svc_idem.record_journey_event(
        path_id="path_idem",
        student_email="test@naavi.com",
        activity_id="1",
        event_type="ACTIVITY_COMPLETED",
        idempotency_key="k_crash",
        payload={"status": "COMPLETED", "time_spent_hours": 1.5},
        applied_to_progress=False,
    )
    reconciled = await svc_idem.reconcile_unapplied_events("path_idem", roadmap_data=eta_rm)
    assert reconciled == 1
    assert svc_idem._memory_store["path_idem"].activities_progress["1"].status == ActivityStatus.COMPLETED
    assert svc_idem._memory_store["path_idem"].activities_progress["1"].actual_time_spent_hours == 5.0

    # 12. Empty roadmap
    svc_empty = StudentProgressService()
    empty_sum = await svc_empty.get_progress_summary("path_empty", {"steps": []})
    assert empty_sum["total_activities"] == 0
    assert empty_sum["progress_percentage"] == 0.0
    assert empty_sum["planned_remaining_duration_months"] == 0.0

    print("ALL 12 SJTE ACCEPTANCE TESTS PASSED")


if __name__ == "__main__":
    asyncio.run(run_all())
