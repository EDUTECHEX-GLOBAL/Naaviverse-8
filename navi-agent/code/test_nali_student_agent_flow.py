"""
Integration Test Suite: NALI Student Flow <-> SJTE <-> Naavi Agent Flow
Covers all 10 required Phase 7 scenarios + /api/path/{path_id}/next-actions.
"""

import os
import sys
from datetime import datetime, timedelta, timezone

os.environ["SKIP_DB_INIT"] = "true"
sys.path.insert(0, os.path.dirname(__file__))

from fastapi import HTTPException
from fastapi.testclient import TestClient

import main as app_main
from nali_content_service import nali_content_service
from nali_models import MasteryStatus, SkillMasteryRecord
from nali_reflection_service import nali_reflection_service
from nali_service import nali_service
from student_progress_service import student_progress_service

client = TestClient(app_main.app)


def _stu_hdrs(email: str):
    return {"Authorization": f"Bearer {app_main._issue_session_token(email, role='student')}"}


def _setup_path(path_id: str, student_email: str, category: str = "academic"):
    student_progress_service.set_db(None)
    nali_service.set_db(None, student_progress_service)
    student_progress_service._memory_store.pop(path_id, None)
    student_progress_service._memory_events.pop(path_id, None)
    nali_service._assessments.clear()
    nali_service._assessment_idem.clear()
    nali_service._attempt_idem.clear()
    nali_service._mastery.clear()
    nali_service._interventions.clear()
    nali_service._intervention_idem.clear()
    nali_reflection_service._records.clear()

    roadmap = {
        "path_id": path_id,
        "student_email": student_email.lower(),
        "category": category,
        "content_category": category,
        "steps": [
            {"step_id": "1", "title": "Master Limits and Continuity in Calculus", "description": "CBSE Grade 11 Mathematics limits", "duration_months": 2},
            {"step_id": "2", "title": "Complete I-20 and SEVIS Fee Payment", "description": "Pay SEVIS fee", "duration_months": 1},
            {"step_id": "3", "title": "Practice Quadratic Equations and Roots", "description": "CBSE Grade 10 Mathematics algebra", "duration_months": 2},
            {"step_id": "4", "title": "Weekly Stress Management Counselling Check-in", "description": "Mindfulness reflection", "duration_months": 1},
        ],
    }

    async def fake_resolve(pid):
        return (roadmap, roadmap) if pid == path_id else (None, None)

    async def fake_access(pid, sec):
        if sec.get("user_email") != student_email.lower() and not sec.get("is_admin"):
            raise HTTPException(status_code=403, detail="Forbidden")

    app_main._resolve_pathway_roadmap = fake_resolve
    app_main._assert_path_access = fake_access
    return roadmap


def test_all_10_scenarios():
    email = "flow_student@naavi.test"
    pid = "path_flow_10"
    _setup_path(pid, email)
    hdrs = _stu_hdrs(email)

    # 1. New student with no assessment history -> not_assessed, NOT treated as failure
    r1 = client.post("/api/nali/agent/guidance", json={"path_id": pid, "step_id": "1", "question": "What should I improve next?"}, headers=hdrs)
    assert r1.status_code == 200, r1.text
    g1 = r1.json()
    assert g1["A_current_learning_context"]["data_freshness"] == "no_history"
    assert g1["B_skill_gap_analysis"] == []
    assert g1["D_agent_guidance"]["next_action_type"] == "start_diagnostic"
    assert g1["C_learning_progress"]["not_assessed_count"] >= 1

    # Also verify /api/path/{path_id}/next-actions includes nali_agent_guidance
    r_na = client.get(f"/api/path/{pid}/next-actions", headers=hdrs)
    assert r_na.status_code == 200 and r_na.json()["nali_agent_guidance"] is not None

    # 2. Partially mastered skills
    nali_service._mastery[(email, "math.calc.limits")] = SkillMasteryRecord(
        student_email=email, skill_id="math.calc.limits", skill_name="Limits & Continuity",
        mastery_prob=0.70, confidence=0.65, evidence_count=3, status=MasteryStatus.DEVELOPING,
    )
    r2 = client.get(f"/api/nali/context/{pid}?step_id=1", headers=hdrs)
    assert r2.status_code == 200
    assert r2.json()["nali_learning_progress"]["in_progress_count"] >= 1

    # 3. Multiple prerequisite gaps
    nali_service._mastery[(email, "math.algebra.quadratics")] = SkillMasteryRecord(
        student_email=email, skill_id="math.algebra.quadratics", skill_name="Quadratic Equations & Roots",
        mastery_prob=0.35, confidence=0.70, evidence_count=3, status=MasteryStatus.GAP,
    )
    nali_service._mastery[(email, "math.calc.limits")] = SkillMasteryRecord(
        student_email=email, skill_id="math.calc.limits", skill_name="Limits & Continuity",
        mastery_prob=0.40, confidence=0.70, evidence_count=3, status=MasteryStatus.GAP,
    )
    r3 = client.post("/api/nali/agent/guidance", json={"path_id": pid, "step_id": "1"}, headers=hdrs)
    assert r3.status_code == 200
    g3 = r3.json()
    assert len(g3["B_skill_gap_analysis"]) >= 2
    assert g3["D_agent_guidance"]["next_action_type"] == "remediate_gap"

    # 4. Student completes intervention and improves on reassessment
    r_intv = client.post("/api/nali/interventions/generate", json={
        "path_id": pid, "canonical_step_id": "1", "gap_skill_ids": ["math.calc.limits"],
        "budget_tier": "free", "preferred_format": "interactive_practice", "idempotency_key": "sc4_intv",
    }, headers=hdrs)
    intv_id = r_intv.json()["intervention_id"]
    client.post(f"/api/nali/interventions/{intv_id}/complete", json={"completed_resource_ids": [], "time_spent_mins": 20, "idempotency_key": "sc4_comp"}, headers=hdrs)

    # Agent sees reassessment is required
    r4_pre = client.post("/api/nali/agent/guidance", json={"path_id": pid, "step_id": "1"}, headers=hdrs)
    assert r4_pre.json()["D_agent_guidance"]["next_action_type"] == "reassessment"

    # Complete reassessment answering all correctly -> mastery rises
    r_st = client.post("/api/nali/assessments/start", json={
        "path_id": pid, "path_version": 1, "activity_id": "1", "mode": "reassessment",
        "intervention_id": intv_id, "curriculum": "CBSE", "grade": "Grade 11", "subject": "Mathematics",
        "idempotency_key": "sc4_reassess",
    }, headers=hdrs)
    q = r_st.json()["first_question"]
    aid = r_st.json()["assessment_id"]
    while q is not None:
        ans = nali_content_service._questions[q["question_id"]].correct_answer
        r_a = client.post(f"/api/nali/assessments/{aid}/answer", json={
            "question_id": q["question_id"], "selected_option": ans, "latency_ms": 1500, "idempotency_key": f"sc4_a_{q['question_id']}",
        }, headers=hdrs)
        q = r_a.json().get("next_question")
    assert len(nali_reflection_service._records) >= 1
    assert nali_reflection_service._records[-1].learning_delta > 0

    # 5. Student completes intervention but does NOT improve -> failed_intervention=True
    r_intv5 = client.post("/api/nali/interventions/generate", json={
        "path_id": pid, "canonical_step_id": "3", "gap_skill_ids": ["math.algebra.quadratics"],
        "budget_tier": "free", "preferred_format": "interactive_practice", "idempotency_key": "sc5_intv",
    }, headers=hdrs)
    intv5 = r_intv5.json()["intervention_id"]
    client.post(f"/api/nali/interventions/{intv5}/complete", json={"completed_resource_ids": [], "time_spent_mins": 15, "idempotency_key": "sc5_comp"}, headers=hdrs)
    r_st5 = client.post("/api/nali/assessments/start", json={
        "path_id": pid, "path_version": 1, "activity_id": "3", "mode": "reassessment",
        "intervention_id": intv5, "curriculum": "CBSE", "grade": "Grade 10", "subject": "Mathematics",
        "idempotency_key": "sc5_reassess",
    }, headers=hdrs)
    q5 = r_st5.json()["first_question"]
    aid5 = r_st5.json()["assessment_id"]
    while q5 is not None:
        wrong = next(o for o in q5["options"] if o != nali_content_service._questions[q5["question_id"]].correct_answer)
        r_a5 = client.post(f"/api/nali/assessments/{aid5}/answer", json={
            "question_id": q5["question_id"], "selected_option": wrong, "latency_ms": 1500, "idempotency_key": f"sc5_a_{q5['question_id']}",
        }, headers=hdrs)
        q5 = r_a5.json().get("next_question")
    assert nali_reflection_service._records[-1].failed_intervention is True

    # 6. Stale evidence (>14 days old)
    nali_service._mastery[(email, "math.calc.limits")].last_assessed_at = (datetime.now(timezone.utc) - timedelta(days=20)).isoformat()
    r6 = client.get(f"/api/nali/context/{pid}?step_id=1", headers=hdrs)
    assert r6.status_code == 200 and r6.json()["data_freshness"] == "stale"

    # 7. Moving to another path step (Step 3)
    r7 = client.post("/api/nali/agent/guidance", json={"path_id": pid, "step_id": "3"}, headers=hdrs)
    assert r7.status_code == 200
    assert r7.json()["A_current_learning_context"]["current_step"]["step_id"] == "3"

    # 8. Administrative step (I-20 / SEVIS)
    r8 = client.post("/api/nali/agent/guidance", json={"path_id": pid, "step_id": "2"}, headers=hdrs)
    assert r8.status_code == 200
    assert r8.json()["D_agent_guidance"]["next_action_type"] == "milestone_evidence"
    assert r8.json()["A_current_learning_context"]["current_step"]["assessment_enabled"] is False

    # 9. Non-academic counselling step
    _setup_path("path_non_acad", email, category="non_academic")
    r9 = client.post("/api/nali/agent/guidance", json={"path_id": "path_non_acad", "step_id": "4"}, headers=hdrs)
    assert r9.status_code == 200
    assert r9.json()["D_agent_guidance"]["next_action_type"] == "wellbeing_support"
    assert r9.json()["A_current_learning_context"]["current_step"]["mastery_scoring_enabled"] is False

    # 10. Unauthorized user attempting to access another student's context
    r10_unauth = client.get(f"/api/nali/context/{pid}")
    assert r10_unauth.status_code == 401
    r10_other = client.post("/api/nali/agent/guidance", json={"path_id": pid, "step_id": "1"}, headers=_stu_hdrs("intruder@naavi.test"))
    assert r10_other.status_code == 403

    print("[PASS] All 10 Student-to-NALI-to-SJTE-to-Agent integration scenarios passed!")


if __name__ == "__main__":
    test_all_10_scenarios()
