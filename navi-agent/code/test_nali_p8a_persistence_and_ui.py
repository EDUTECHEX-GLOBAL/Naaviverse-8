"""
=============================================================================
NALI P8-A TEST SUITE – QUESTION BANK PERSISTENCE & STUDENT UI PARITY
=============================================================================
Verifies:
  1. Atomic $inc/$set persistence on db.nali_question_bank (never overwrites content)
  2. Invalid and duplicate attempt exclusion from response_count
  3. Concurrent assessment submissions without lost telemetry updates
  4. Calibration persistence & simulated restart recovery via load_from_db()
  5. Student-safe selection_explanation in quiz API responses
  6. P7-A/B/C UI parity across navi-agent/frontend & naaviverse-frontend
=============================================================================
"""

import asyncio
import os
from copy import deepcopy
from nali_content_service import nali_content_service
from nali_models import AssessmentAnswerRequest, AssessmentMode, AssessmentStartRequest, NALIAttemptRecord
from nali_service import NALIService
from student_progress_service import student_progress_service


class _MockCursor:
    def __init__(self, docs):
        self._docs = docs

    def sort(self, *args, **kwargs):
        return self

    def limit(self, n):
        self._docs = self._docs[:n]
        return self

    async def to_list(self, length=1000):
        return [deepcopy(d) for d in self._docs[:length]]

    def __aiter__(self):
        self._idx = 0
        return self

    async def __anext__(self):
        if self._idx >= len(self._docs):
            raise StopAsyncIteration
        item = deepcopy(self._docs[self._idx])
        self._idx += 1
        return item


class _MockCollection:
    def __init__(self):
        self.docs = []

    async def find_one(self, query, projection=None):
        for d in self.docs:
            if all(d.get(k) == v for k, v in query.items()):
                return deepcopy(d)
        return None

    def find(self, query=None, projection=None):
        q = query or {}
        matched = [d for d in self.docs if all(d.get(k) == v for k, v in q.items())]
        return _MockCursor(matched)

    async def insert_one(self, doc):
        self.docs.append(deepcopy(doc))

    async def update_one(self, query, update, upsert=False):
        target = None
        for d in self.docs:
            if all(d.get(k) == v for k, v in query.items()):
                target = d
                break
        if target is None:
            if not upsert:
                return
            target = deepcopy(query)
            if "$setOnInsert" in update:
                target.update(deepcopy(update["$setOnInsert"]))
            self.docs.append(target)
        if "$inc" in update:
            for k, v in update["$inc"].items():
                target[k] = int(target.get(k, 0) or 0) + int(v)
        if "$set" in update:
            for k, v in update["$set"].items():
                target[k] = deepcopy(v)


class _MockDB:
    def __init__(self):
        self.nali_question_bank = _MockCollection()
        self.nali_skill_graph = _MockCollection()
        self.nali_curriculum_objectives = _MockCollection()
        self.nali_policy_configs = _MockCollection()
        self.nali_assessments = _MockCollection()
        self.nali_attempt_history = _MockCollection()
        self.nali_skill_mastery = _MockCollection()
        self.nali_interventions = _MockCollection()
        self.nali_reflection_records = _MockCollection()


def _reset_q(qid: str):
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


def test_p8a_persistence_concurrency_and_restart_recovery():
    async def _run():
        mock_db = _MockDB()
        for qid in ("q_quad_e1", "q_quad_m1"):
            _reset_q(qid)
        # Seed mock DB with full question bank
        for sk in nali_content_service._skills.values():
            await mock_db.nali_skill_graph.insert_one(sk.model_dump())
        for obj in nali_content_service._objectives.values():
            await mock_db.nali_curriculum_objectives.insert_one(obj.model_dump())
        for q in nali_content_service._questions.values():
            await mock_db.nali_question_bank.insert_one(q.model_dump())

        svc = NALIService(db=mock_db, progress_service=student_progress_service)
        orig_prompt = nali_content_service._questions["q_quad_e1"].prompt

        # 1. Start assessment -> exposure_count persisted atomically, selection_explanation included & safe
        st = await svc.start_assessment(
            student_email="p8a.stud@test.com",
            step_title="Quadratic Equations",
            req=AssessmentStartRequest(
                path_id="p8a_path_1", path_version=1, activity_id="1", canonical_step_id="1",
                curriculum="CBSE", grade="Grade 10", subject="Mathematics",
                mode=AssessmentMode.DIAGNOSTIC, idempotency_key="p8a_s1",
            ),
        )
        fq = st["first_question"]
        qid = fq["question_id"]
        assert "selection_explanation" in fq
        assert "score" not in fq["selection_explanation"]
        assert fq["selection_explanation"]["selection_mode"] == "bkt_adaptive"
        assert fq["selection_explanation"]["skill_names"]

        db_q = await mock_db.nali_question_bank.find_one({"question_id": qid})
        assert db_q["exposure_count"] == 1
        assert db_q["prompt"] == nali_content_service._questions[qid].prompt

        # 2. Invalid attempt excluded from response_count; duplicate excluded
        ans = nali_content_service._questions[qid].correct_answer
        await svc.submit_answer(
            st["assessment_id"], "p8a.stud@test.com",
            AssessmentAnswerRequest(question_id=qid, selected_option="", idempotency_key="p8a_inv"),
        )
        db_q_after_inv = await mock_db.nali_question_bank.find_one({"question_id": qid})
        assert db_q_after_inv["response_count"] == 0

        # Start fresh session for valid + duplicate + concurrent test
        st2 = await svc.start_assessment(
            student_email="p8a.stud2@test.com",
            step_title="Quadratic Equations",
            req=AssessmentStartRequest(
                path_id="p8a_path_2", path_version=1, activity_id="1", canonical_step_id="1",
                curriculum="CBSE", grade="Grade 10", subject="Mathematics",
                mode=AssessmentMode.DIAGNOSTIC, idempotency_key="p8a_s2",
            ),
        )
        await svc.submit_answer(
            st2["assessment_id"], "p8a.stud2@test.com",
            AssessmentAnswerRequest(question_id=qid, selected_option=ans, idempotency_key="p8a_ok1"),
        )
        await svc.submit_answer(
            st2["assessment_id"], "p8a.stud2@test.com",
            AssessmentAnswerRequest(question_id=qid, selected_option=ans, idempotency_key="p8a_ok1"),
        )
        db_q_after_dup = await mock_db.nali_question_bank.find_one({"question_id": qid})
        assert db_q_after_dup["response_count"] == 1

        # 3. Concurrent submissions across 8 students -> no lost increments
        sessions = []
        for i in range(8):
            s = await svc.start_assessment(
                student_email=f"conc_{i}@test.com",
                step_title="Quadratic Equations",
                req=AssessmentStartRequest(
                    path_id=f"p8a_conc_{i}", path_version=1, activity_id="1", canonical_step_id="1",
                    curriculum="CBSE", grade="Grade 10", subject="Mathematics",
                    mode=AssessmentMode.DIAGNOSTIC, idempotency_key=f"p8a_cs_{i}",
                ),
            )
            sessions.append((f"conc_{i}@test.com", s["assessment_id"], s["first_question"]["question_id"]))

        await asyncio.gather(*(
            svc.submit_answer(
                aid, em,
                AssessmentAnswerRequest(
                    question_id=qqid,
                    selected_option=nali_content_service._questions[qqid].correct_answer,
                    idempotency_key=f"p8a_ca_{em}",
                ),
            )
            for em, aid, qqid in sessions
        ))
        total_resp = sum(int(d.get("response_count", 0) or 0) for d in mock_db.nali_question_bank.docs)
        total_exp = sum(int(d.get("exposure_count", 0) or 0) for d in mock_db.nali_question_bank.docs)
        assert total_resp >= 9, f"Expected >= 9 total responses, got {total_resp}"
        assert total_exp >= 10, f"Expected >= 10 total exposures, got {total_exp}"

        # 4. Calibration persistence (with 40 distinct students)
        for i in range(120):
            stud = f"p8a_cal_{i % 40}@test.com"
            hi = (i % 40) >= 20
            corr = hi if (i % 5 != 0) else (not hi)
            svc._attempts.append(NALIAttemptRecord(
                attempt_id=f"p8a_cal_{i}", assessment_id=f"p8a_ca_{i}", student_email=stud,
                question_id="q_quad_m1", skill_ids=["math.algebra.quadratics"],
                selected_option="3" if corr else "-3", is_correct=corr, idempotency_key=f"p8ack_{i}",
            ))
            svc._attempts.append(NALIAttemptRecord(
                attempt_id=f"p8a_anc_{i}", assessment_id=f"p8a_ca_{i}", student_email=stud,
                question_id="q_quad_e1", skill_ids=["math.algebra.quadratics"],
                selected_option="Real and equal" if hi else "Undefined",
                is_correct=hi, idempotency_key=f"p8aak_{i}",
            ))
        cal = await svc.evaluate_question_calibration("q_quad_m1")
        assert cal["irt_eligible"] is True
        db_qm = await mock_db.nali_question_bank.find_one({"question_id": "q_quad_m1"})
        assert db_qm["calibration_status"] == "calibrated"
        assert db_qm["irt_a"] is not None and db_qm["irt_b"] is not None

        # 5. Simulated restart recovery via load_from_db()
        _reset_q(qid)
        _reset_q("q_quad_m1")
        nali_content_service.set_db(mock_db)
        await nali_content_service.load_from_db()
        assert nali_content_service._questions[qid].exposure_count >= 2
        assert sum(int(q.exposure_count or 0) for q in nali_content_service._questions.values()) >= 10
        assert sum(int(q.response_count or 0) for q in nali_content_service._questions.values()) >= 9
        assert nali_content_service._questions["q_quad_m1"].calibration_status == "calibrated"
        assert nali_content_service._questions["q_quad_e1"].prompt == orig_prompt

        nali_content_service.set_db(None)
        _reset_q(qid)
        _reset_q("q_quad_m1")

    asyncio.run(_run())


def test_p8a_both_frontends_ui_parity():
    base = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    checks = {
        os.path.join(base, "navi-agent", "frontend", "src", "components", "nali", "SkillMasteryDrawer.jsx"): [
            "active_misconceptions",
            "resolved_misconceptions",
            "retention_decay_applied",
            "gap_reappearance_count",
            "retention_recommendations",
            "pending_reassessment_exists",
            "onStartRetentionReassessment",
        ],
        os.path.join(base, "navi-agent", "frontend", "src", "components", "nali", "DiagnosticQuizModal.jsx"): [
            "selection_explanation",
            "misconception_aligned",
        ],
        os.path.join(base, "naaviverse-frontend", "src", "components", "NaliCurrentStepWidget.jsx"): [
            "active_misconceptions",
            "resolved_misconceptions",
            "retention_decay_applied",
            "gap_reappearance_count",
            "retention_recommendations",
            "pending_reassessment_exists",
            "selection_explanation",
        ],
    }
    for path, tokens in checks.items():
        with open(path, "r", encoding="utf-8") as f:
            txt = f.read()
        for tok in tokens:
            assert tok in txt, f"Missing '{tok}' in {path}"


if __name__ == "__main__":
    test_p8a_persistence_concurrency_and_restart_recovery()
    test_p8a_both_frontends_ui_parity()
    print("[PASS] All P8-A question-bank persistence, concurrency, restart recovery & student UI parity checks passed!")
