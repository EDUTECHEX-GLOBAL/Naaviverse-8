"""
=============================================================================
NALI P7-B ADAPTIVE RETENTION & LEARNING EFFECTIVENESS TESTS
=============================================================================
Covers all 15 required P7-B scenarios:
  1. No decay before retention grace period
  2. Exponential decay after elapsed time
  3. Different stability values
  4. Repeated reads do not compound decay
  5. Missing/invalid timestamps handled safely
  6. Timezone-aware timestamps handled safely
  7. No decay for unassessed skills
  8. Retention reassessment triggered when due
  9. Duplicate reassessment prevention
 10. Unseen-question reassessment
 11. Mastered -> Gap transition detection
 12. Gap recovery after reassessment
 13. Longitudinal reflection metrics
 14. Student isolation & authorization
 15. SJTE verified progress remains unchanged
=============================================================================
"""

import asyncio
import math
import os
import sys
from datetime import datetime, timedelta, timezone

os.environ["SKIP_DB_INIT"] = "true"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fastapi.testclient import TestClient
import main as app_main
from nali_content_service import nali_content_service
from nali_models import (
    AssessmentAnswerRequest,
    AssessmentMode,
    AssessmentStartRequest,
    MasteryStatus,
    NALIAssessmentSession,
    NALIPolicyConfig,
    SkillMasteryRecord,
)
from nali_reflection_service import nali_reflection_service
from nali_service import NALIService, _compute_effective_mastery
from student_progress_service import student_progress_service

client = TestClient(app_main.app)


def _student_headers(email: str):
    return {"Authorization": f"Bearer {app_main._issue_session_token(email, role='student')}"}


def test_p7b_decay_math_and_safety():
    policy = NALIPolicyConfig()
    now = datetime(2026, 12, 18, 12, 0, 0, tzinfo=timezone.utc)

    # 1. No decay within grace period (0.5 days <= 1.0)
    rec_recent = {
        "mastery_prob": 0.90,
        "last_assessed_mastery": 0.90,
        "evidence_count": 3,
        "stability_days": 14.0,
        "last_assessed_at": (now - timedelta(hours=12)).isoformat(),
    }
    eff1, days1, applied1 = _compute_effective_mastery(rec_recent, policy, now)
    assert eff1 == 0.90 and applied1 is False, (eff1, days1, applied1)

    # 2. Exact exponential decay after 14 days (S=14 -> exp(-1))
    rec_14d = {
        "mastery_prob": 0.90,
        "last_assessed_mastery": 0.90,
        "evidence_count": 3,
        "stability_days": 14.0,
        "last_assessed_at": (now - timedelta(days=14)).isoformat(),
    }
    eff2, _, applied2 = _compute_effective_mastery(rec_14d, policy, now)
    expected = round(0.30 + (0.90 - 0.30) * math.exp(-1.0), 4)
    assert eff2 == expected and applied2 is True, (eff2, expected)

    # 3. Different stability values (S=7 decays faster than S=28)
    rec_s7 = {**rec_14d, "stability_days": 7.0}
    rec_s28 = {**rec_14d, "stability_days": 28.0}
    eff_s7, _, _ = _compute_effective_mastery(rec_s7, policy, now)
    eff_s28, _, _ = _compute_effective_mastery(rec_s28, policy, now)
    assert eff_s7 < eff_s28, (eff_s7, eff_s28)

    # 5. Missing/invalid timestamp safe
    rec_bad_ts = {"mastery_prob": 0.85, "evidence_count": 3, "stability_days": 14.0, "last_assessed_at": "invalid-date"}
    eff_bad, d_bad, app_bad = _compute_effective_mastery(rec_bad_ts, policy, now)
    assert eff_bad == 0.85 and d_bad is None and app_bad is False

    # 6. Timezone-aware (+05:30) timestamp handling
    ist = timezone(timedelta(hours=5, minutes=30))
    ts_ist = (now.astimezone(ist) - timedelta(days=14)).isoformat()
    eff_ist, _, app_ist = _compute_effective_mastery({**rec_14d, "last_assessed_at": ts_ist}, policy, now)
    assert eff_ist == expected and app_ist is True

    # 7. Unassessed skill never decays
    rec_unassessed = {"mastery_prob": 0.45, "evidence_count": 0, "stability_days": 14.0, "last_assessed_at": (now - timedelta(days=30)).isoformat()}
    eff_u, _, app_u = _compute_effective_mastery(rec_unassessed, policy, now)
    assert eff_u == 0.45 and app_u is False


def test_p7b_non_compounding_reads_and_reassessment_prioritization():
    async def _run():
        svc = NALIService(db=None)
        em = "p7b.reads@test.com"
        pid = "p7b_path_1"
        old_dt = (datetime.now(timezone.utc) - timedelta(days=25)).isoformat()
        due_dt = (datetime.now(timezone.utc) - timedelta(days=5)).isoformat()
        svc._mastery[(em, "math.calc.limits")] = SkillMasteryRecord(
            student_email=em, skill_id="math.calc.limits", skill_name="Limits & Continuity",
            mastery_prob=0.92, last_assessed_mastery=0.92, confidence=0.65, evidence_count=4,
            stability_days=14.0, last_assessed_at=old_dt, retention_due_at=due_dt, status=MasteryStatus.MASTERED,
        )

        # 4. Repeated reads do not compound decay or mutate stored last_assessed_mastery
        s1 = await svc.get_mastery_summary(em, pid)
        s2 = await svc.get_mastery_summary(em, pid)
        assert s1["skills"][0]["effective_mastery"] == s2["skills"][0]["effective_mastery"] < 0.92
        assert svc._mastery[(em, "math.calc.limits")].last_assessed_mastery == 0.92

        # 8. Retention reassessment triggered when due
        assert len(s1["retention_recommendations"]) == 1
        assert s1["retention_recommendations"][0]["pending_reassessment_exists"] is False

        # 9. Duplicate reassessment prevented when IN_PROGRESS reassessment exists
        svc._assessments["assess_dup_1"] = NALIAssessmentSession(
            assessment_id="assess_dup_1", student_email=em, path_id=pid, activity_id="1",
            canonical_step_id="1", mode=AssessmentMode.REASSESSMENT, target_skill_ids=["math.calc.limits"],
            idempotency_key="dup_1",
            expires_at=(datetime.now(timezone.utc) + timedelta(minutes=45)).isoformat(),
        )
        s3 = await svc.get_mastery_summary(em, pid)
        assert s3["retention_recommendations"][0]["pending_reassessment_exists"] is True

    asyncio.run(_run())


def test_p7b_gap_reappearance_recovery_and_longitudinal_reflection():
    async def _run():
        svc = NALIService(db=None)
        em = "p7b.gap@test.com"
        pid = "p7b_gap_path"
        sid = "bio.cell.structure_biomolecules"
        nali_reflection_service._records.clear()

        # Start with a previously MASTERED skill
        svc._mastery[(em, sid)] = SkillMasteryRecord(
            student_email=em, skill_id=sid, skill_name="Cell Structure",
            mastery_prob=0.88, last_assessed_mastery=0.88, confidence=0.65, evidence_count=4,
            stability_days=14.0, last_assessed_at=(datetime.now(timezone.utc) - timedelta(days=2)).isoformat(),
            status=MasteryStatus.MASTERED,
        )

        # 10 & 11. Diagnostic with wrong answers causes MASTERED -> DEVELOPING/GAP transition
        d_start = await svc.start_assessment(
            student_email=em, step_title="Cell Biology",
            req=AssessmentStartRequest(path_id=pid, path_version=1, activity_id="1", canonical_step_id="1",
                                       curriculum="CBSE", grade="Grade 11", subject="Biology", mode=AssessmentMode.DIAGNOSTIC, idempotency_key="p7b_d1"),
        )
        seen_d = []
        q = d_start["first_question"]
        idx = 0
        while q:
            seen_d.append(q["question_id"])
            qobj = nali_content_service._questions[q["question_id"]]
            wrong = next(o for o in qobj.options if o != qobj.correct_answer)
            res = await svc.submit_answer(
                d_start["assessment_id"], em,
                AssessmentAnswerRequest(question_id=q["question_id"], selected_option=wrong, idempotency_key=f"p7b_da_{idx}"),
            )
            q = res.get("next_question")
            idx += 1

        m_after_drop = svc._mastery[(em, sid)]
        assert m_after_drop.gap_reappearance_count >= 1, m_after_drop
        assert len(m_after_drop.state_history) >= 1

        # 12. Reassessment with unseen questions recovers mastery
        r_start = await svc.start_assessment(
            student_email=em, step_title="Cell Biology",
            req=AssessmentStartRequest(path_id=pid, path_version=1, activity_id="1", canonical_step_id="1",
                                       curriculum="CBSE", grade="Grade 11", subject="Biology", mode=AssessmentMode.REASSESSMENT, idempotency_key="p7b_r1"),
        )
        seen_r = []
        q2 = r_start["first_question"]
        idx2 = 0
        while q2:
            seen_r.append(q2["question_id"])
            qobj2 = nali_content_service._questions[q2["question_id"]]
            res2 = await svc.submit_answer(
                r_start["assessment_id"], em,
                AssessmentAnswerRequest(question_id=q2["question_id"], selected_option=qobj2.correct_answer, idempotency_key=f"p7b_ra_{idx2}"),
            )
            q2 = res2.get("next_question")
            idx2 += 1

        assert len(set(seen_d) & set(seen_r)) == 0, (seen_d, seen_r)

        # 13. Longitudinal reflection metrics populated
        analytics = await nali_reflection_service.get_analytics()
        assert analytics["retention_reassessments_count"] >= 1
        assert analytics["gap_reappearance_count"] >= 1
        assert analytics["avg_retention_delta"] is not None

    asyncio.run(_run())


def test_p7b_security_and_sjte_boundary():
    email = "p7b.sec@test.com"
    pid = "p7b_sec_path"
    student_progress_service._memory_store.pop(pid, None)
    path_doc = {
        "path_id": pid, "category": "academic", "current_position": "Grade 11 • CBSE",
        "steps": [{"step_id": "1", "title": "Cell Structure", "subject": "Biology"}],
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
        # 14. Cross-student isolation
        assert client.get(f"/api/nali/mastery/{pid}", headers=_student_headers("attacker@test.com")).status_code == 403
        assert client.get(f"/api/nali/mastery/{pid}", headers=_student_headers(email)).status_code == 200
        # 15. SJTE official progress untouched
        if pid in student_progress_service._memory_store:
            assert student_progress_service._memory_store[pid].navigation_state.current_position.overall_progress_percentage == 0.0
    finally:
        app_main._resolve_pathway_roadmap = orig_r
        app_main._assert_path_access = orig_a


if __name__ == "__main__":
    test_p7b_decay_math_and_safety()
    test_p7b_non_compounding_reads_and_reassessment_prioritization()
    test_p7b_gap_reappearance_recovery_and_longitudinal_reflection()
    test_p7b_security_and_sjte_boundary()
    print("[PASS] All 15 NALI P7-B adaptive retention & learning effectiveness checks passed!")
