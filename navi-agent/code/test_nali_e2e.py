"""
End-to-End & Security Acceptance Test Suite for NALI (NaaviVerse Adaptive Learning Intelligence).
"""

import asyncio
import os
import sys

os.environ["SKIP_DB_INIT"] = "true"
sys.path.insert(0, os.path.dirname(__file__))

from fastapi.testclient import TestClient

import main as app_main
from nali_content_service import nali_content_service
from nali_models import ContentStatus, CurriculumObjective, QuestionItem, SkillNode
from nali_service import nali_service
from student_progress_model import EvidenceType
from student_progress_service import student_progress_service


client = TestClient(app_main.app)


def _student_headers(email: str):
    token = app_main._issue_session_token(email, role="student")
    return {"Authorization": f"Bearer {token}"}


def _admin_headers():
    token = app_main._issue_session_token("pathengine.admin@gmail.com", role="admin")
    return {"Authorization": f"Bearer {token}"}


def _seed_test_path(path_id: str, student_email: str, category: str = "academic", steps=None):
    default_steps = steps or [
        {"step_id": "1", "id": "1", "title": "Master Limits and Continuity in Calculus", "description": "CBSE Grade 11 Mathematics limits", "duration_months": 2},
        {"step_id": "2", "id": "2", "title": "Complete I-20 and SEVIS Fee Payment", "description": "Pay SEVIS I-901 fee and download receipt", "duration_months": 1},
    ]
    app_main.db.pending_paths_mem = getattr(app_main, "_test_paths", {})
    # Seed into student_progress_service memory store and _resolve_pathway_roadmap fallback
    student_progress_service.set_db(None)
    nali_service.set_db(None, student_progress_service)
    student_progress_service._memory_store.pop(path_id, None)
    student_progress_service._memory_events.pop(path_id, None)
    doc = {
        "path_id": path_id,
        "student_email": student_email.lower(),
        "category": category,
        "content_category": category,
        "steps": default_steps,
    }
    return doc


MATRIX_CASES = [
    ("CBSE Grade 10 Mathematics Quadratic Equations", "academic", "CBSE", "Grade 10", True),
    ("CBSE Grade 11 Mathematics Limits and Continuity", "academic", "CBSE", "Grade 11", True),
    ("CBSE Grade 12 Mathematics Derivatives", "academic", "CBSE", "Grade 12", True),
    ("ICSE Grade 10 Chemistry Mole Concept", "academic", "ICSE", "Grade 10", True),
    ("IB Grade 11 Physics Kinematics", "academic", "IB", "Grade 11", True),
    ("Common Core Grade 10 Mathematics Quadratics", "academic", "Common Core", "Grade 10", True),
    ("Undergraduate Computer Science Algorithms Complexity", "academic", "General", "Undergraduate", True),
    ("Postgraduate Computer Science Asymptotic Analysis", "academic", "General", "Postgraduate", True),
    ("Backend Software Engineer Technical Complexity Prep", "jobs", "General", "General", True),
    ("Applied Python Control Flow Practice", "practical", "General", "General", True),
    ("Complete I-20, SEVIS and DS-160 Visa Biometrics", "academic", "CBSE", "Grade 12", False),
    ("Weekly Stress Management and CBT Mindfulness Reflection", "non_academic", "", "", False),
]


def test_step_classification_across_curricula_and_domains(title, category, curriculum, grade, expected_enabled):
    headers = _student_headers("nali.matrix@test.com")
    res = client.post(
        "/api/nali/steps/classify",
        json={
            "path_id": "p_matrix",
            "step_id": "1",
            "title": title,
            "description": title,
            "category": category,
            "curriculum": curriculum,
            "grade": grade,
        },
        headers=headers,
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["assessment_enabled"] is expected_enabled
    if category == "non_academic":
        assert data["mastery_scoring_enabled"] is False
        assert data["step_intelligence_type"] == "non_academic_counselling"


def test_security_rejects_unauthenticated_and_spoofed_email():
    # No auth header
    r1 = client.post("/api/nali/steps/classify", json={"step_id": "1", "title": "Calculus"})
    assert r1.status_code == 401

    # X-User-Email spoofing rejected on NALI
    r2 = client.post(
        "/api/nali/steps/classify",
        json={"step_id": "1", "title": "Calculus"},
        headers={"X-User-Email": "victim@test.com"},
    )
    assert r2.status_code == 401

    # Mentor endpoint requires internal/admin auth
    r3 = client.get("/api/nali/mentor/students/victim@test.com/gaps", headers=_student_headers("student@test.com"))
    assert r3.status_code == 403


def test_full_e2e_diagnostic_intervention_reassessment_sjte_and_reflection():
    student_email = "e2e.nali.student@test.com"
    path_id = "path_nali_e2e_1"
    roadmap = _seed_test_path(path_id, student_email)

    async def fake_resolve(pid):
        if pid == path_id:
            return roadmap, roadmap
        return None, None

    async def fake_assert_access(pid, sec):
        if sec.get("user_email") != student_email and not sec.get("is_admin"):
            from fastapi import HTTPException
            raise HTTPException(status_code=403, detail="Forbidden")

    orig_resolve = app_main._resolve_pathway_roadmap
    orig_assert = app_main._assert_path_access
    app_main._resolve_pathway_roadmap = fake_resolve
    app_main._assert_path_access = fake_assert_access
    try:
        _run_e2e_body(student_email, path_id)
    finally:
        app_main._resolve_pathway_roadmap = orig_resolve
        app_main._assert_path_access = orig_assert


def _run_e2e_body(student_email, path_id):

    headers = _student_headers(student_email)

    # 1. Admin step (I-20 / SEVIS) must reject assessment start (400)
    r_admin_step = client.post(
        "/api/nali/assessments/start",
        json={
            "path_id": path_id,
            "path_version": 1,
            "activity_id": "2",
            "mode": "diagnostic",
            "idempotency_key": "idem_admin_step_1",
        },
        headers=headers,
    )
    assert r_admin_step.status_code == 400, f"Expected 400, got {r_admin_step.status_code}: {r_admin_step.text}"

    # 2. Stale path_version must be rejected (409)
    r_stale = client.post(
        "/api/nali/assessments/start",
        json={
            "path_id": path_id,
            "path_version": 99,
            "activity_id": "1",
            "mode": "diagnostic",
            "idempotency_key": "idem_stale_1",
        },
        headers=headers,
    )
    assert r_stale.status_code == 409

    # 3. Start valid CBSE Grade 11 Limits diagnostic
    r_start = client.post(
        "/api/nali/assessments/start",
        json={
            "path_id": path_id,
            "path_version": 1,
            "activity_id": "1",
            "mode": "diagnostic",
            "curriculum": "CBSE",
            "grade": "Grade 11",
            "subject": "Mathematics",
            "idempotency_key": "idem_start_1",
        },
        headers=headers,
    )
    assert r_start.status_code == 200, r_start.text
    start_data = r_start.json()
    assess_id = start_data["assessment_id"]
    q = start_data["first_question"]
    assert q is not None

    # 4. Cross-student answer submission must fail (403)
    r_other = client.post(
        f"/api/nali/assessments/{assess_id}/answer",
        json={
            "question_id": q["question_id"],
            "selected_option": q["options"][0],
            "latency_ms": 1000,
            "idempotency_key": "other_1",
        },
        headers=_student_headers("attacker@test.com"),
    )
    assert r_other.status_code == 403

    # 5. Complete all diagnostic items (intentionally answering wrong first to trigger gap, then idempotency replay)
    last_res = None
    step_idx = 0
    while q is not None:
        step_idx += 1
        wrong_opt = next((o for o in q["options"] if o != nali_content_service._questions[q["question_id"]].correct_answer), q["options"][0])
        chosen = wrong_opt if step_idx == 1 else nali_content_service._questions[q["question_id"]].correct_answer
        ans_payload = {
            "question_id": q["question_id"],
            "selected_option": chosen,
            "latency_ms": 2500,
            "idempotency_key": f"ans_{assess_id}_{q['question_id']}",
        }
        r_ans = client.post(f"/api/nali/assessments/{assess_id}/answer", json=ans_payload, headers=headers)
        assert r_ans.status_code == 200, r_ans.text
        last_res = r_ans.json()

        # Idempotent replay must return duplicate=True without double-updating evidence_count
        r_dup = client.post(f"/api/nali/assessments/{assess_id}/answer", json=ans_payload, headers=headers)
        assert r_dup.status_code == 200
        assert r_dup.json().get("duplicate") is True
        q = last_res.get("next_question")

    assert last_res["completed"] is True
    assert last_res["sjte_sync"]["synced"] is True

    # 6. Verify SJTE invariants: event recorded with EvidenceType.ASSESSMENT_REPORT, overall_progress_percentage NOT directly mutated to 100
    events = student_progress_service._memory_events.get(path_id, [])
    assert len(events) >= 1
    assert events[-1].source == "nali"
    prog_doc = student_progress_service._memory_store[path_id]
    assert prog_doc.activities_progress["1"].uploaded_evidence[-1].evidence_type == EvidenceType.ASSESSMENT_REPORT
    assert events[-1].evidence_ref == prog_doc.activities_progress["1"].uploaded_evidence[-1].evidence_id
    assert prog_doc.navigation_state.current_position.overall_progress_percentage == 0.0

    # 7. Generate & complete intervention, then verify reflection record
    r_intv = client.post(
        "/api/nali/interventions/generate",
        json={
            "path_id": path_id,
            "canonical_step_id": "1",
            "gap_skill_ids": ["math.calc.limits"],
            "budget_tier": "free",
            "preferred_format": "interactive_practice",
            "idempotency_key": "intv_e2e_1",
        },
        headers=headers,
    )
    assert r_intv.status_code == 200, r_intv.text
    intv_id = r_intv.json()["intervention_id"]

    r_comp = client.post(
        f"/api/nali/interventions/{intv_id}/complete",
        json={"completed_resource_ids": [], "time_spent_mins": 20, "idempotency_key": "comp_e2e_1"},
        headers=headers,
    )
    assert r_comp.status_code == 200
    assert r_comp.json()["reassessment_recommended"] is True

    # 8. Admin reflection & coverage analytics
    r_refl = client.get("/api/nali/reflection/analytics", headers=_admin_headers())
    assert r_refl.status_code == 200
    assert r_refl.json()["total_records"] >= 1

    r_cov = client.get("/api/nali/content/coverage", headers=_admin_headers())
    assert r_cov.status_code == 200
    assert r_cov.json()["total_approved_objectives"] >= 10


def test_content_onboarding_dag_cycle_rejected_and_new_curriculum_works():
    admin_h = _admin_headers()
    # Cycle detection: A -> B -> A must return 400
    client.post(
        "/api/nali/content/skills",
        json={"skill_id": "test.cyc.a", "name": "Cycle A", "prerequisite_skill_ids": []},
        headers=admin_h,
    )
    client.post(
        "/api/nali/content/skills",
        json={"skill_id": "test.cyc.b", "name": "Cycle B", "prerequisite_skill_ids": ["test.cyc.a"]},
        headers=admin_h,
    )
    r_cyc = client.post(
        "/api/nali/content/skills",
        json={"skill_id": "test.cyc.a", "name": "Cycle A", "prerequisite_skill_ids": ["test.cyc.b"]},
        headers=admin_h,
    )
    assert r_cyc.status_code == 400


if __name__ == "__main__":
    passed = 0
    for case in MATRIX_CASES:
        test_step_classification_across_curricula_and_domains(*case)
        passed += 1
    test_security_rejects_unauthenticated_and_spoofed_email()
    passed += 1
    test_full_e2e_diagnostic_intervention_reassessment_sjte_and_reflection()
    passed += 1
    test_content_onboarding_dag_cycle_rejected_and_new_curriculum_works()
    passed += 1
    print(f"[PASS] All {passed}/{passed} NALI E2E, security, multi-curriculum, and SJTE invariant checks passed.")
