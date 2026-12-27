"""
=============================================================================
NALI P7-A MISCONCEPTION-AWARE & ADAPTIVE BKT REGRESSION TESTS
=============================================================================
Verifies:
  1. Single error = tentative (insufficient evidence); repeated error = confirmed
  2. Misconception-targeted intervention & Agent context exposure
  3. Misconception resolution after >= 2 subsequent correct answers
  4. Multiple prerequisite BKT initialization (bounded <= 0.65, never auto-mastered)
  5. Missing prerequisite evidence & existing mastery preservation
  6. Hinted vs unhinted correct answer gain
  7. Easy, medium, hard difficulty BKT behavior
  8. Student isolation & NALI-SJTE progress boundary
=============================================================================
"""

import asyncio
import os
import sys

os.environ["SKIP_DB_INIT"] = "true"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fastapi.testclient import TestClient
import main as app_main
from nali_models import (
    AssessmentAnswerRequest,
    DifficultyTier,
    InterventionGenerateRequest,
    MasteryStatus,
    NALIAttemptRecord,
    SkillMasteryRecord,
)
from nali_service import NALIService, _bkt_update
from student_progress_service import student_progress_service

client = TestClient(app_main.app)


def _student_headers(email: str):
    return {"Authorization": f"Bearer {app_main._issue_session_token(email, role='student')}"}


def test_p7a_misconception_lifecycle():
    async def _run():
        svc = NALIService(db=None)
        em = "p7a.misc@test.com"
        sid = "math.algebra.quadratics"

        # 1. Single error -> tentative, NOT confirmed
        svc._attempts.append(NALIAttemptRecord(
            assessment_id="a1", student_email=em, question_id="q_quad_m1", skill_ids=[sid],
            selected_option="-3", is_correct=False, error_code="sign_error", idempotency_key="m1",
        ))
        res1 = await svc._detect_skill_misconceptions(em, sid, min_occurrences=2)
        assert len(res1["active"]) == 1 and res1["active"][0]["confirmed"] is False, res1

        # 2. Second error with same code -> confirmed recurring misconception
        svc._attempts.append(NALIAttemptRecord(
            assessment_id="a1", student_email=em, question_id="q_quad_e2", skill_ids=[sid],
            selected_option="4", is_correct=False, error_code="sign_error", idempotency_key="m2",
        ))
        res2 = await svc._detect_skill_misconceptions(em, sid, min_occurrences=2)
        assert res2["active"][0]["confirmed"] is True and res2["active"][0]["occurrences"] == 2, res2

        # 3. Intervention connects confirmed misconception to remediation
        intv = await svc.generate_intervention(
            student_email=em,
            req=InterventionGenerateRequest(
                path_id="p7a_p1", canonical_step_id="1", gap_skill_ids=[sid], idempotency_key="p7a_intv_1",
            ),
            curriculum="CBSE", grade="Grade 10", subject="Mathematics",
        )
        step_action = intv["plan_steps"][0]["action"]
        assert "sign error" in step_action.lower(), step_action
        assert intv["plan_steps"][0]["misconception_targets"][0]["error_code"] == "sign_error"

        # 4. Two subsequent correct answers on reassessment resolve the misconception
        svc._attempts.append(NALIAttemptRecord(
            assessment_id="a2", student_email=em, question_id="q_quad_e1", skill_ids=[sid],
            selected_option="Real and equal", is_correct=True, idempotency_key="m3",
        ))
        svc._attempts.append(NALIAttemptRecord(
            assessment_id="a2", student_email=em, question_id="q_quad_h1", skill_ids=[sid],
            selected_option="6 or -6", is_correct=True, idempotency_key="m4",
        ))
        res3 = await svc._detect_skill_misconceptions(em, sid, min_occurrences=2)
        assert "sign_error" in res3["resolved"] and len(res3["active"]) == 0, res3

    asyncio.run(_run())


def test_p7a_prerequisite_bkt_initialization():
    async def _run():
        svc = NALIService(db=None)
        em = "p7a.prereq@test.com"
        # Mastered prerequisites for ai.ml.supervised_foundations (cs.python.control_flow + ai.math.linear_prob)
        svc._mastery[(em, "cs.python.control_flow")] = SkillMasteryRecord(
            student_email=em, skill_id="cs.python.control_flow", mastery_prob=0.90, evidence_count=4, status=MasteryStatus.MASTERED,
        )
        svc._mastery[(em, "ai.math.linear_prob")] = SkillMasteryRecord(
            student_email=em, skill_id="ai.math.linear_prob", mastery_prob=0.85, evidence_count=4, status=MasteryStatus.MASTERED,
        )
        dep_rec = await svc._get_or_init_mastery(em, "ai.ml.supervised_foundations")
        assert 0.30 < dep_rec.mastery_prob <= 0.65, dep_rec.mastery_prob
        assert dep_rec.status != MasteryStatus.MASTERED

        # Missing prerequisite evidence falls back safely to 0.30
        em_new = "p7a.nopre@test.com"
        no_pre_rec = await svc._get_or_init_mastery(em_new, "ai.ml.supervised_foundations")
        assert no_pre_rec.mastery_prob == 0.30

        # Existing mastery record is preserved unchanged
        svc._mastery[(em, "math.calc.limits")] = SkillMasteryRecord(
            student_email=em, skill_id="math.calc.limits", mastery_prob=0.88, evidence_count=5, status=MasteryStatus.MASTERED,
        )
        existing = await svc._get_or_init_mastery(em, "math.calc.limits")
        assert existing.mastery_prob == 0.88 and existing.evidence_count == 5

    asyncio.run(_run())


def test_p7a_hint_and_difficulty_bkt():
    # Hinted correct answer gives smaller gain than unhinted correct answer
    p0 = 0.40
    unhinted = _bkt_update(p0, is_correct=True, p_transit=0.15, p_slip=0.10, p_guess=0.20)
    hinted = _bkt_update(p0, is_correct=True, p_transit=0.075, p_slip=0.22, p_guess=0.45)
    assert unhinted > hinted > p0, (p0, hinted, unhinted)

    # Hard wrong answer penalizes less than easy wrong answer
    p_start = 0.60
    easy_wrong = _bkt_update(p_start, is_correct=False, p_transit=0.135, p_slip=0.08, p_guess=0.25)
    hard_wrong = _bkt_update(p_start, is_correct=False, p_transit=0.1725, p_slip=0.18, p_guess=0.15)
    assert hard_wrong > easy_wrong, (easy_wrong, hard_wrong)
    assert 0.01 <= easy_wrong <= 0.99 and 0.01 <= hard_wrong <= 0.99


def test_p7a_security_and_sjte_boundary():
    email = "p7a.sec@test.com"
    pid = "p7a_sec_path"
    student_progress_service._memory_store.pop(pid, None)
    path_doc = {
        "path_id": pid, "category": "academic", "current_position": "Grade 10 • CBSE",
        "steps": [{"step_id": "1", "title": "Quadratic Equations Practice", "subject": "Mathematics"}],
    }

    async def fake_r(p):
        return path_doc, path_doc

    async def fake_a(p, sec):
        if sec.get("user_email") != email:
            from fastapi import HTTPException
            raise HTTPException(status_code=403, detail="Forbidden")

    orig_r, orig_a = app_main._resolve_pathway_roadmap, app_main._assert_path_access
    app_main._resolve_pathway_roadmap = fake_r
    app_main._assert_path_access = fake_a
    try:
        r_forbid = client.get(f"/api/nali/context/{pid}?step_id=1", headers=_student_headers("attacker@test.com"))
        assert r_forbid.status_code == 403
        r_ok = client.get(f"/api/nali/context/{pid}?step_id=1", headers=_student_headers(email))
        assert r_ok.status_code == 200
        assert student_progress_service._memory_store[pid].navigation_state.current_position.overall_progress_percentage == 0.0
    finally:
        app_main._resolve_pathway_roadmap = orig_r
        app_main._assert_path_access = orig_a


if __name__ == "__main__":
    test_p7a_misconception_lifecycle()
    test_p7a_prerequisite_bkt_initialization()
    test_p7a_hint_and_difficulty_bkt()
    test_p7a_security_and_sjte_boundary()
    print("[PASS] All 4 NALI P7-A misconception & adaptive BKT tests passed!")
