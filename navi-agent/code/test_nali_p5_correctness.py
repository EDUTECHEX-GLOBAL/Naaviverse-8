"""
=============================================================================
NALI P5 ACADEMIC CORRECTNESS & INTELLIGENCE REGRESSION TESTS
=============================================================================
Verifies:
  1. Path-level context inheritance (CBSE 10, CBSE 11, ICSE 10, generic steps)
  2. AP and GP classification vs genuine Advanced Placement
  3. Unmapped meta-step assessment blocking with meaningful reason
  4. Readiness & Mastery alignment (2 correct answers != premature readiness)
=============================================================================
"""

import os
import sys

os.environ["SKIP_DB_INIT"] = "true"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fastapi.testclient import TestClient
import main as app_main
from nali_content_service import nali_content_service
from nali_service import nali_service
from student_progress_service import student_progress_service

client = TestClient(app_main.app)


def _student_headers(email: str):
    tok = app_main._issue_session_token(email, role="student")
    return {"Authorization": f"Bearer {tok}"}


def test_p5_path_context_inheritance():
    email = "p5.inherit@test.com"
    paths = {
        "p5_icse_10": {
            "path_id": "p5_icse_10",
            "current_position": "Grade 10 • ICSE • India",
            "target_goal": "Bachelor's • Economics • University of Toronto • Canada",
            "category": "academic",
            "steps": [
                {"step_id": "1", "title": "Curriculum & Stream Assessment - Phase 1", "description": "Economics foundation"},
                {"step_id": "2", "title": "IB Physics Kinematics Override", "curriculum": "IB", "grade": "Grade 11", "subject": "Physics"},
            ],
        },
        "p5_cbse_10": {
            "path_id": "p5_cbse_10",
            "current_position": "Grade 10 • General (K-10) Stream • CBSE",
            "category": "academic",
            "steps": [{"step_id": "1", "title": "Quadratic Equations Practice", "subject": "Mathematics"}],
        },
        "p5_cbse_11": {
            "path_id": "p5_cbse_11",
            "current_position": "Grade 11 CBSE",
            "category": "academic",
            "steps": [{"step_id": "1", "title": "Limits and Continuity Practice", "subject": "Mathematics"}],
        },
    }

    async def fake_resolve(pid):
        d = paths.get(pid)
        return d, d

    async def fake_access(pid, sec):
        return None

    orig_r, orig_a = app_main._resolve_pathway_roadmap, app_main._assert_path_access
    app_main._resolve_pathway_roadmap = fake_resolve
    app_main._assert_path_access = fake_access
    try:
        hdrs = _student_headers(email)
        # ICSE 10 generic step inherits ICSE & Grade 10
        r_icse = client.get("/api/nali/context/p5_icse_10?step_id=1", headers=hdrs)
        assert r_icse.status_code == 200, r_icse.text
        st1 = r_icse.json()["current_step"]
        assert st1["curriculum"] == "ICSE", st1
        assert st1["grade"] == "Grade 10", st1

        # Explicit step-level override still wins over path-level
        r_ovr = client.get("/api/nali/context/p5_icse_10?step_id=2", headers=hdrs)
        assert r_ovr.status_code == 200
        st2 = r_ovr.json()["current_step"]
        assert st2["curriculum"] == "IB" and st2["grade"] == "Grade 11", st2

        # CBSE 10 & CBSE 11 inherit correctly on /steps/classify
        for pid, exp_curr, exp_grade, title in (
            ("p5_cbse_10", "CBSE", "Grade 10", "Quadratic Equations Practice"),
            ("p5_cbse_11", "CBSE", "Grade 11", "Limits and Continuity Practice"),
        ):
            rc = client.post("/api/nali/steps/classify", json={"path_id": pid, "step_id": "1", "title": title}, headers=hdrs)
            assert rc.status_code == 200
            d = rc.json()
            assert d["resolved_curriculum"] == exp_curr and d["resolved_grade"] == exp_grade, d
            assert d["assessment_enabled"] is True, d
    finally:
        app_main._resolve_pathway_roadmap = orig_r
        app_main._assert_path_access = orig_a


def test_p5_ap_and_gp_vs_advanced_placement():
    hdrs = _student_headers("p5.apgp@test.com")
    # Arithmetic and Geometric Progressions (AP and GP) under CBSE 10 -> Mathematics, NOT AP
    r1 = client.post(
        "/api/nali/steps/classify",
        json={
            "path_id": "default",
            "step_id": "1",
            "title": "Derive Arithmetic and Geometric Progressions (AP and GP)",
            "description": "CBSE Grade 10 Mathematics sequences",
        },
        headers=hdrs,
    )
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["resolved_subject"] == "Mathematics", d1
    assert d1["resolved_curriculum"] == "CBSE", d1

    # Genuine Advanced Placement must still resolve to AP
    r2 = client.post(
        "/api/nali/steps/classify",
        json={
            "path_id": "default",
            "step_id": "2",
            "title": "AP Calculus AB Derivatives and Rates of Change",
            "description": "Advanced Placement exam preparation",
        },
        headers=hdrs,
    )
    assert r2.status_code == 200
    assert r2.json()["resolved_curriculum"] == "AP", r2.json()


def test_p5_unmapped_meta_steps_non_assessable():
    email = "p5.meta@test.com"
    hdrs = _student_headers(email)
    meta_titles = [
        "Optimize Systematic Study Habits and Deliberate Practice Protocol for Board Distinction",
        "Benchmark Campus Culture, Student Organizations, and Technical Clubs",
        "School Selection & Academic Targets",
        "Diagnostic Test",
    ]
    for idx, t in enumerate(meta_titles, 1):
        rc = client.post("/api/nali/steps/classify", json={"path_id": "default", "step_id": str(idx), "title": t}, headers=hdrs)
        assert rc.status_code == 200
        d = rc.json()
        assert d["assessment_enabled"] is False, (t, d)
        assert d["mastery_scoring_enabled"] is False, (t, d)
        assert d["assessment_unavailable_reason"], (t, d)

    # Attempting to start assessment on a meta-step returns HTTP 400 with meaningful detail
    path_doc = {
        "path_id": "p5_meta_path",
        "category": "academic",
        "current_position": "Grade 10 • CBSE",
        "steps": [{"step_id": "1", "title": meta_titles[0]}],
    }

    async def fake_resolve(pid):
        return path_doc, path_doc

    async def fake_access(pid, sec):
        return None

    orig_r, orig_a = app_main._resolve_pathway_roadmap, app_main._assert_path_access
    app_main._resolve_pathway_roadmap = fake_resolve
    app_main._assert_path_access = fake_access
    try:
        rs = client.post(
            "/api/nali/assessments/start",
            json={"path_id": "p5_meta_path", "path_version": 1, "activity_id": "1", "idempotency_key": "p5_meta_1"},
            headers=hdrs,
        )
        assert rs.status_code == 400, rs.text
        assert "study-planning" in rs.json()["detail"].lower() or "no mapped" in rs.json()["detail"].lower()
    finally:
        app_main._resolve_pathway_roadmap = orig_r
        app_main._assert_path_access = orig_a


def test_p5_readiness_requires_confidence_threshold():
    email = "p5.ready@test.com"
    pid = "p5_ready_path"
    hdrs = _student_headers(email)
    path_doc = {
        "path_id": pid,
        "category": "academic",
        "current_position": "Grade 11 • CBSE",
        "steps": [{"step_id": "1", "title": "Cell Organelles and Enzyme Kinetics", "subject": "Biology"}],
    }
    student_progress_service._memory_store.pop(pid, None)
    student_progress_service._memory_events.pop(pid, None)

    async def fake_resolve(p):
        return path_doc, path_doc

    async def fake_access(p, sec):
        return None

    orig_r, orig_a = app_main._resolve_pathway_roadmap, app_main._assert_path_access
    app_main._resolve_pathway_roadmap = fake_resolve
    app_main._assert_path_access = fake_access
    try:
        # Diagnostic serves 2 items; answering both correctly yields confidence 0.3935 < 0.50 -> readiness_passed MUST be False
        rs = client.post(
            "/api/nali/assessments/start",
            json={"path_id": pid, "path_version": 1, "activity_id": "1", "mode": "diagnostic", "idempotency_key": "p5_r_d1"},
            headers=hdrs,
        )
        assert rs.status_code == 200, rs.text
        sess = rs.json()
        q = sess["first_question"]
        last = None
        i = 0
        while q:
            i += 1
            ans = nali_content_service._questions[q["question_id"]].correct_answer
            ra = client.post(
                f"/api/nali/assessments/{sess['assessment_id']}/answer",
                json={"question_id": q["question_id"], "selected_option": ans, "idempotency_key": f"p5_r_a{i}"},
                headers=hdrs,
            )
            assert ra.status_code == 200
            last = ra.json()
            q = last.get("next_question")
        assert last["completed"] is True
        assert last["readiness_passed"] is False, f"2 items should NOT pass readiness: {last}"

        # 3rd unseen item via reassessment pushes confidence >= 0.50 -> readiness_passed MUST become True
        rr = client.post(
            "/api/nali/assessments/start",
            json={"path_id": pid, "path_version": 1, "activity_id": "1", "mode": "reassessment", "idempotency_key": "p5_r_r1"},
            headers=hdrs,
        )
        assert rr.status_code == 200
        sess2 = rr.json()
        q2 = sess2["first_question"]
        j = 0
        last2 = None
        while q2:
            j += 1
            ans2 = nali_content_service._questions[q2["question_id"]].correct_answer
            ra2 = client.post(
                f"/api/nali/assessments/{sess2['assessment_id']}/answer",
                json={"question_id": q2["question_id"], "selected_option": ans2, "idempotency_key": f"p5_r2_a{j}"},
                headers=hdrs,
            )
            assert ra2.status_code == 200
            last2 = ra2.json()
            q2 = last2.get("next_question")
        assert last2["completed"] is True
        assert last2["readiness_passed"] is True, last2
        # SJTE official verified progress must remain unmutated by NALI
        assert student_progress_service._memory_store[pid].navigation_state.current_position.overall_progress_percentage == 0.0
    finally:
        app_main._resolve_pathway_roadmap = orig_r
        app_main._assert_path_access = orig_a


if __name__ == "__main__":
    test_p5_path_context_inheritance()
    test_p5_ap_and_gp_vs_advanced_placement()
    test_p5_unmapped_meta_steps_non_assessable()
    test_p5_readiness_requires_confidence_threshold()
    print("[PASS] All 4 NALI P5 correctness & intelligence regression tests passed!")
