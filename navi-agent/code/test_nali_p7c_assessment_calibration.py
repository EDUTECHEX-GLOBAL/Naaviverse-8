"""
=============================================================================
NALI P7-C TEST SUITE – CALIBRATION, TELEMETRY, QUALITY & ACADEMIC COVERAGE
=============================================================================
Covers all 20 P7-C scenarios without mutating production DB documents.
=============================================================================
"""

import asyncio
from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient

import main as app_main
from main import app
from nali_models import (
    AssessmentAnswerRequest,
    AssessmentMode,
    AssessmentStartRequest,
    AssessmentStatus,
    NALIAssessmentSession,
    NALIAttemptRecord,
    NALIPolicyConfig,
)
from nali_content_service import nali_content_service
from nali_service import NALIService
from nali_reflection_service import NALIReflectionService
from nali_agent_chat_service import nali_agent_chat_service
from student_progress_service import student_progress_service


def _reset_question_calibration(qid: str):
    q = nali_content_service._questions[qid]
    q.irt_a = None
    q.irt_b = None
    q.response_count = 0
    q.exposure_count = 0
    q.calibration_status = "uncalibrated"
    q.quality_status = "verified"
    q.difficulty_estimate = None
    q.discrimination_estimate = None
    q.last_calibrated_at = None
    q.calibration_version = None


def test_p7c_telemetry_and_calibration_safeguards():
    async def _run():
        svc = NALIService(db=None, progress_service=student_progress_service)
        em = "p7c.tel@test.com"
        pid = "p7c_tel_path"
        _reset_question_calibration("q_quad_e1")
        _reset_question_calibration("q_quad_m1")

        # 3. Historical record compatibility (legacy minimal fields)
        legacy = NALIAttemptRecord(
            attempt_id="att_legacy", assessment_id="a_leg", student_email="leg@test.com",
            question_id="q_quad_e1", skill_ids=["math.algebra.quadratics"],
            selected_option="Real and equal", is_correct=True, idempotency_key="leg_1",
        )
        assert legacy.is_valid_attempt is True and legacy.attempt_number == 1

        # 1 & 2 & 10. Telemetry completeness, duplicate prevention, exposure tracking
        start = await svc.start_assessment(
            student_email=em, step_title="Quadratic Equations",
            req=AssessmentStartRequest(
                path_id=pid, path_version=1, activity_id="1", canonical_step_id="1",
                curriculum="CBSE", grade="Grade 10", subject="Mathematics",
                mode=AssessmentMode.DIAGNOSTIC, idempotency_key="p7c_d1",
            ),
        )
        q1 = start["first_question"]
        q1_id = q1["question_id"]
        assert nali_content_service._questions[q1_id].exposure_count >= 1
        wrong_opt = next(o for o in nali_content_service._questions[q1_id].options if o != nali_content_service._questions[q1_id].correct_answer)

        r1 = await svc.submit_answer(
            start["assessment_id"], em,
            AssessmentAnswerRequest(question_id=q1_id, selected_option=wrong_opt, latency_ms=-50, idempotency_key="p7c_a1"),
        )
        att1 = svc._attempts[-1]
        assert att1.latency_ms == 0 and "negative_latency_clamped" in att1.validation_flags
        assert att1.distractor_selected == wrong_opt
        assert att1.attempt_number == 1 and att1.assessment_mode == "diagnostic"
        assert att1.curriculum == "CBSE" and att1.grade == "Grade 10"
        assert len(att1.objective_ids) >= 1

        # Duplicate submission should not double-increment response_count
        rc_before = nali_content_service._questions[q1_id].response_count
        r1_dup = await svc.submit_answer(
            start["assessment_id"], em,
            AssessmentAnswerRequest(question_id=q1_id, selected_option=wrong_opt, latency_ms=100, idempotency_key="p7c_a1"),
        )
        assert r1_dup.get("duplicate") is True
        assert nali_content_service._questions[q1_id].response_count == rc_before

        # 20. Fallback when IRT unavailable: theta_est remains None
        assert svc._assessments[start["assessment_id"]].theta_est is None

        # 6. Insufficient calibration data
        cal_insuff = await svc.evaluate_question_calibration(q1_id)
        assert cal_insuff["irt_eligible"] is False
        assert cal_insuff["fallback_model"] == "bkt_staircase_v1"

        # 4 & 8. Narrow cohort diversity (100 responses from only 2 students) + invalid attempt excluded
        svc_cohort = NALIService(db=None)
        _reset_question_calibration("q_quad_m1")
        for i in range(100):
            s_em = f"narrow_{i % 2}@test.com"
            svc_cohort._attempts.append(NALIAttemptRecord(
                attempt_id=f"att_nar_{i}", assessment_id=f"an_{i}", student_email=s_em,
                question_id="q_quad_m1", skill_ids=["math.algebra.quadratics"],
                selected_option="3" if i % 2 == 0 else "-3", is_correct=(i % 2 == 0),
                idempotency_key=f"nk_{i}", is_valid_attempt=True,
            ))
        svc_cohort._attempts.append(NALIAttemptRecord(
            attempt_id="att_inv", assessment_id="a_inv", student_email="inv@test.com",
            question_id="q_quad_m1", skill_ids=["math.algebra.quadratics"],
            selected_option="", is_correct=False, idempotency_key="inv_k", is_valid_attempt=False,
        ))
        cal_nar = await svc_cohort.evaluate_question_calibration("q_quad_m1")
        assert cal_nar["valid_response_count"] == 100
        assert cal_nar["irt_eligible"] is False
        assert any("narrow_cohort_diversity" in r for r in cal_nar["ineligibility_reasons"])

        # 7. Unstable extreme p_value (> 0.95)
        svc_ext = NALIService(db=None)
        _reset_question_calibration("q_quad_m1")
        for i in range(105):
            svc_ext._attempts.append(NALIAttemptRecord(
                attempt_id=f"att_ext_{i}", assessment_id=f"ae_{i}", student_email=f"stud_{i}@test.com",
                question_id="q_quad_m1", skill_ids=["math.algebra.quadratics"],
                selected_option="3", is_correct=(i < 103), idempotency_key=f"ek_{i}",
            ))
        cal_ext = await svc_ext.evaluate_question_calibration("q_quad_m1")
        assert cal_ext["irt_eligible"] is False
        assert cal_ext["calibration_status"] == "unstable"
        assert cal_ext["irt_a"] is None and cal_ext["irt_b"] is None

        # 5 & 9. Valid IRT calibration across 40 distinct students with positive discrimination & bounded a, b
        svc_ok = NALIService(db=None)
        _reset_question_calibration("q_quad_m1")
        for i in range(120):
            stud = f"cohort_{i % 40}@test.com"
            high_ability = (i % 40) >= 20
            # Give high ability students higher overall & item accuracy so discrimination > 0.15
            correct = high_ability if (i % 5 != 0) else (not high_ability)
            svc_ok._attempts.append(NALIAttemptRecord(
                attempt_id=f"att_ok_{i}", assessment_id=f"ao_{i}", student_email=stud,
                question_id="q_quad_m1", skill_ids=["math.algebra.quadratics"],
                selected_option="3" if correct else "-3", is_correct=correct, idempotency_key=f"ok_{i}",
            ))
            # Add anchor attempts so student mean score correlates with ability
            svc_ok._attempts.append(NALIAttemptRecord(
                attempt_id=f"att_anc_{i}", assessment_id=f"ao_{i}", student_email=stud,
                question_id="q_quad_e1", skill_ids=["math.algebra.quadratics"],
                selected_option="Real and equal" if high_ability else "Undefined",
                is_correct=high_ability, idempotency_key=f"anc_{i}",
            ))
        cal_ok = await svc_ok.evaluate_question_calibration("q_quad_m1")
        assert cal_ok["irt_eligible"] is True
        assert cal_ok["calibration_status"] == "calibrated"
        assert -3.5 <= cal_ok["irt_b"] <= 3.5
        assert 0.25 <= cal_ok["irt_a"] <= 2.5

        _reset_question_calibration("q_quad_e1")
        _reset_question_calibration("q_quad_m1")

    asyncio.run(_run())


def test_p7c_adaptive_coverage_hardening_and_boundaries():
    async def _run():
        # 13. Curriculum & Exam coverage expansion (IGCSE, ISC, Common Core, ACT, JEE, NEET, GRE, GMAT, UG Eng/Biz)
        cov = nali_content_service.get_coverage_report()
        assert cov["total_approved_objectives"] >= 52
        assert cov["total_approved_skills"] >= 38
        assert cov["total_approved_questions"] >= 228
        for cur in ("IGCSE", "ISC", "Common Core", "ACT", "JEE", "NEET", "GRE", "GMAT"):
            qs = [q for q in nali_content_service._questions.values() if q.curriculum == cur]
            assert len(qs) >= 6, f"Expected >=6 questions for {cur}, got {len(qs)}"

        # 11 & 12 & 14. Adaptive selection (misconception targeting + exposure balancing) & unseen reassessment
        svc = NALIService(db=None, progress_service=student_progress_service)
        em = "p7c.adapt@test.com"
        pid = "p7c_adapt_path"
        student_progress_service._memory_store.pop(pid, None)
        path_doc = {
            "path_id": pid, "category": "academic", "current_position": "Grade 10 • IGCSE",
            "steps": [{"step_id": "1", "title": "IGCSE Straight Lines & Quadratics", "subject": "Mathematics"}],
        }
        await student_progress_service.get_or_initialize_progress(pid, roadmap_data=path_doc, student_email=em)

        # Pick with active misconception
        q_mis = svc._pick_next_question(
            skill_ids=["igcse.math.coordinate_quadratics"], curriculum="IGCSE", grade="Grade 10",
            difficulty=nali_content_service._questions["q_igcse_e1"].difficulty_tier,
            exclude_ids=set(), active_misconceptions={"inverted_slope_dx_over_dy"},
        )
        assert q_mis is not None and q_mis.question_id == "q_igcse_e1"

        # Diagnostic -> Reassessment unseen check + SJTE boundary
        d1 = await svc.start_assessment(
            student_email=em, step_title="IGCSE Straight Lines & Quadratics",
            req=AssessmentStartRequest(path_id=pid, path_version=1, activity_id="1", canonical_step_id="1",
                                       curriculum="IGCSE", grade="Grade 10", subject="Mathematics",
                                       mode=AssessmentMode.DIAGNOSTIC, idempotency_key="p7c_ad_d1"),
        )
        seen_d = []
        q = d1["first_question"]
        idx = 0
        while q:
            seen_d.append(q["question_id"])
            qobj = nali_content_service._questions[q["question_id"]]
            res = await svc.submit_answer(
                d1["assessment_id"], em,
                AssessmentAnswerRequest(question_id=q["question_id"], selected_option=qobj.correct_answer, idempotency_key=f"p7c_ada_{idx}"),
            )
            q = res.get("next_question")
            idx += 1

        # 17. SJTE official progress never overwritten by NALI
        sjte_doc = student_progress_service._memory_store[pid]
        assert sjte_doc.navigation_state.current_position.overall_progress_percentage == 0.0
        assert sjte_doc.navigation_state.current_position.verified_progress_percentage == 0.0

        r1 = await svc.start_assessment(
            student_email=em, step_title="IGCSE Straight Lines & Quadratics",
            req=AssessmentStartRequest(path_id=pid, path_version=1, activity_id="1", canonical_step_id="1",
                                       curriculum="IGCSE", grade="Grade 10", subject="Mathematics",
                                       mode=AssessmentMode.REASSESSMENT, idempotency_key="p7c_ad_r1"),
        )
        assert r1["first_question"]["question_id"] not in seen_d
        svc._assessments[r1["assessment_id"]].status = AssessmentStatus.COMPLETED

        # 18. P7-B hardening: expired reassessment is NOT reported as pending_reassessment_exists
        svc._assessments["assess_exp_re"] = NALIAssessmentSession(
            assessment_id="assess_exp_re", student_email=em, path_id=pid, activity_id="1",
            canonical_step_id="1", mode=AssessmentMode.REASSESSMENT,
            target_skill_ids=["igcse.math.coordinate_quadratics"],
            idempotency_key="exp_re_1",
            expires_at=(datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat(),
        )
        m_rec = svc._mastery[(em, "igcse.math.coordinate_quadratics")]
        m_rec.retention_due_at = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        summ = await svc.get_mastery_summary(em, pid)
        assert summ["retention_recommendations"]
        assert summ["retention_recommendations"][0]["pending_reassessment_exists"] is False

        # 15. Reflection analytics student-level filtering
        refl = NALIReflectionService(db=None)
        await refl.record_assessment_outcome(
            "a1", "s1@test.com", "IGCSE", "Grade 10", "Mathematics", "academic",
            {"k": 0.4}, {"k": 0.8}, difficulty_progression=["easy", "medium"], assessment_confidence=0.63,
        )
        await refl.record_assessment_outcome(
            "a2", "s2@test.com", "IGCSE", "Grade 10", "Mathematics", "academic",
            {"k": 0.5}, {"k": 0.6}, difficulty_progression=["easy"], assessment_confidence=0.40,
        )
        s1_an = await refl.get_analytics(student_email="s1@test.com")
        assert s1_an["total_records"] == 1 and s1_an["avg_assessment_confidence"] == 0.63

        # 19. Student isolation check
        try:
            await svc.submit_answer(
                d1["assessment_id"], "other@test.com",
                AssessmentAnswerRequest(question_id=seen_d[0], selected_option="x", idempotency_key="iso_1"),
            )
            assert False, "Expected PermissionError for cross-student submission"
        except PermissionError:
            pass

    asyncio.run(_run())


def test_p7c_agent_and_router_integration():
    # 16. Agent explains selection & never claims calibrated confidence when uncalibrated
    client = TestClient(app)
    em = "p7c.agent@test.com"
    tok = app_main._issue_session_token(em, role="student")
    adm_tok = app_main._issue_session_token("pathengine.admin@gmail.com", role="admin")
    pid = "p7c_agent_path"
    student_progress_service.set_db(None)
    student_progress_service._memory_store.pop(pid, None)
    path_doc = {
        "path_id": pid, "student_email": em, "category": "academic", "content_category": "academic",
        "current_position": "Grade 11 • Common Core",
        "steps": [{"step_id": "1", "title": "Common Core Functions & Trigonometric Modeling", "subject": "Mathematics"}],
    }
    orig_resolve = app_main._resolve_pathway_roadmap

    async def _fake_resolve(p):
        if p == pid:
            return (path_doc, path_doc)
        return await orig_resolve(p)

    app_main._resolve_pathway_roadmap = _fake_resolve
    try:
        asyncio.run(student_progress_service.get_or_initialize_progress(pid, roadmap_data=path_doc, student_email=em))

        # Start & answer 1 question so selection_log exists
        r_st = client.post(
            "/api/nali/assessments/start",
            json={"path_id": pid, "path_version": 1, "activity_id": "1", "canonical_step_id": "1",
                  "curriculum": "Common Core", "grade": "Grade 11", "subject": "Mathematics",
                  "mode": "diagnostic", "idempotency_key": "p7c_ag_s1"},
            headers={"Authorization": f"Bearer {tok}"},
        )
        assert r_st.status_code == 200, (r_st.status_code, r_st.text)
        r_chat = client.post(
            "/api/nali/agent/chat",
            json={"path_id": pid, "step_id": "1", "message": "Why was this question and difficulty selected, and is it calibrated?"},
            headers={"Authorization": f"Bearer {tok}"},
        )
        assert r_chat.status_code == 200, (r_chat.status_code, r_chat.text)
        rep = r_chat.json()["reply"].lower()
        assert "uncalibrated" in rep or "unavailable" in rep

        # Admin calibration & quality endpoints
        r_cal = client.get("/api/nali/calibration/audit?curriculum=IGCSE", headers={"Authorization": f"Bearer {adm_tok}"})
        assert r_cal.status_code == 200 and r_cal.json()["total_evaluated"] >= 6
        r_qual = client.get("/api/nali/content/quality", headers={"Authorization": f"Bearer {adm_tok}"})
        assert r_qual.status_code == 200 and r_qual.json()["total_questions"] >= 228
    finally:
        app_main._resolve_pathway_roadmap = orig_resolve


if __name__ == "__main__":
    test_p7c_telemetry_and_calibration_safeguards()
    test_p7c_adaptive_coverage_hardening_and_boundaries()
    test_p7c_agent_and_router_integration()
    print("[PASS] All 20 NALI P7-C calibration, telemetry, coverage, hardening & security checks passed!")
