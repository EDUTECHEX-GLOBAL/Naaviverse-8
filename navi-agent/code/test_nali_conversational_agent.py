"""
End-to-End Validation: Conversational Naavi Agent (/api/agent/chat) + NALI + SJTE + Reflection.
Covers the full 17-step student conversation scenario and all edge/security cases.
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
from nali_reflection_service import nali_reflection_service
from nali_service import nali_service
from student_progress_service import student_progress_service

client = TestClient(app_main.app)


def _stu_hdrs(email: str):
    return {"Authorization": f"Bearer {app_main._issue_session_token(email, role='student')}"}


def _setup(path_id: str, email: str, category: str = "academic"):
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
        "student_email": email.lower(),
        "category": category,
        "content_category": category,
        "steps": [
            {"step_id": "1", "title": "Master Limits and Continuity in Calculus", "description": "CBSE Grade 11 Mathematics limits", "duration_months": 2},
            {"step_id": "2", "title": "Complete I-20 and SEVIS Fee Payment", "description": "Visa logistics", "duration_months": 1},
            {"step_id": "3", "title": "Weekly Stress Management Counselling", "description": "Mindfulness check-in", "duration_months": 1},
        ],
    }

    async def fake_resolve(pid):
        return (roadmap, roadmap) if pid == path_id else (None, None)

    async def fake_access(pid, sec):
        if sec.get("user_email") != email.lower() and not sec.get("is_admin"):
            raise HTTPException(status_code=403, detail="Forbidden")

    app_main._resolve_pathway_roadmap = fake_resolve
    app_main._assert_path_access = fake_access


def test_17_step_conversational_loop_and_edge_cases():
    email = "conv_student@naavi.test"
    pid = "path_conv_1"
    _setup(pid, email)
    hdrs = _stu_hdrs(email)

    # New student without history: missing data is NOT treated as a failure
    r_new = client.post("/api/agent/chat", json={"path_id": pid, "step_id": "1", "message": "Which skills have I already mastered?"}, headers=hdrs)
    assert r_new.status_code == 200, r_new.text
    assert "not treated as a failure" in r_new.json()["reply"].lower()

    # Diagnostic with wrong answers -> creates skill gap
    r_st = client.post("/api/nali/assessments/start", json={
        "path_id": pid, "path_version": 1, "activity_id": "1", "mode": "diagnostic",
        "curriculum": "CBSE", "grade": "Grade 11", "subject": "Mathematics", "idempotency_key": "conv_diag_1",
    }, headers=hdrs)
    q = r_st.json()["first_question"]
    aid = r_st.json()["assessment_id"]
    while q is not None:
        wrong = next(o for o in q["options"] if o != nali_content_service._questions[q["question_id"]].correct_answer)
        r_a = client.post(f"/api/nali/assessments/{aid}/answer", json={
            "question_id": q["question_id"], "selected_option": wrong, "latency_ms": 2000, "idempotency_key": f"conv_a_{q['question_id']}",
        }, headers=hdrs)
        q = r_a.json().get("next_question")

    # Student asks: "What am I struggling with?"
    r_gap = client.post("/api/agent/chat", json={"path_id": pid, "step_id": "1", "message": "What am I struggling with?"}, headers=hdrs)
    assert r_gap.status_code == 200
    assert "Limits" in r_gap.json()["reply"] or "Derivatives" in r_gap.json()["reply"]

    # Student asks: "What should I learn next?" + confirms intervention creation via Agent action
    r_next = client.post("/api/agent/chat", json={"path_id": pid, "step_id": "1", "message": "What should I learn next?", "confirm_action": "create_intervention"}, headers=hdrs)
    assert r_next.status_code == 200
    assert r_next.json()["executed_action"]["status"] == "created"
    intv_id = r_next.json()["executed_action"]["intervention"]["intervention_id"]

    # Complete intervention + reassessment (answering all correctly)
    client.post(f"/api/nali/interventions/{intv_id}/complete", json={"completed_resource_ids": [], "time_spent_mins": 20, "idempotency_key": "conv_intv_comp"}, headers=hdrs)
    r_re = client.post("/api/nali/assessments/start", json={
        "path_id": pid, "path_version": 1, "activity_id": "1", "mode": "reassessment",
        "intervention_id": intv_id, "curriculum": "CBSE", "grade": "Grade 11", "subject": "Mathematics", "idempotency_key": "conv_re_1",
    }, headers=hdrs)
    q2 = r_re.json()["first_question"]
    aid2 = r_re.json()["assessment_id"]
    while q2 is not None:
        ans = nali_content_service._questions[q2["question_id"]].correct_answer
        r_a2 = client.post(f"/api/nali/assessments/{aid2}/answer", json={
            "question_id": q2["question_id"], "selected_option": ans, "latency_ms": 1500, "idempotency_key": f"conv_a2_{q2['question_id']}",
        }, headers=hdrs)
        q2 = r_a2.json().get("next_question")

    # Student asks: "Have I improved?" -> Agent cites actual positive delta from reflection
    r_imp = client.post("/api/agent/chat", json={"path_id": pid, "step_id": "1", "message": "Have I improved?"}, headers=hdrs)
    assert r_imp.status_code == 200
    assert "measured mastery change of +" in r_imp.json()["reply"]

    # Student asks: "How is my learning progress related to my overall academic journey?"
    r_sjte = client.post("/api/agent/chat", json={"path_id": pid, "step_id": "1", "message": "How is my learning progress related to my overall academic journey?"}, headers=hdrs)
    assert r_sjte.status_code == 200
    assert "SJTE" in r_sjte.json()["reply"]
    assert student_progress_service._memory_store[pid].navigation_state.current_position.overall_progress_percentage == 0.0

    # Stale evidence -> "Do I need another assessment?"
    for m in nali_service._mastery.values():
        m.last_assessed_at = (datetime.now(timezone.utc) - timedelta(days=20)).isoformat()
    r_stale = client.post("/api/agent/chat", json={"path_id": pid, "step_id": "1", "message": "Do I need another assessment?"}, headers=hdrs)
    assert r_stale.status_code == 200 and "stale" in r_stale.json()["reply"].lower()

    # Admin I-20/SEVIS step
    r_adm = client.post("/api/agent/chat", json={"path_id": pid, "step_id": "2", "message": "What am I struggling with?"}, headers=hdrs)
    assert r_adm.status_code == 200 and "disabled" in r_adm.json()["reply"].lower()

    # Non-academic counselling step
    _setup("path_conv_nonacad", email, category="non_academic")
    r_na = client.post("/api/agent/chat", json={"path_id": "path_conv_nonacad", "step_id": "3", "message": "What should I learn next?"}, headers=hdrs)
    assert r_na.status_code == 200 and "privacy" in r_na.json()["reply"].lower()

    # Unauthorized cross-student chat
    assert client.post("/api/agent/chat", json={"path_id": pid, "message": "Hi"}).status_code == 401
    assert client.post("/api/agent/chat", json={"path_id": pid, "message": "Hi"}, headers=_stu_hdrs("other@naavi.test")).status_code == 403

    print("[PASS] Conversational Naavi Agent 17-step loop + all edge/security checks passed!")


if __name__ == "__main__":
    test_17_step_conversational_loop_and_edge_cases()
