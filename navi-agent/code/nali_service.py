"""
=============================================================================
NAAVIVERSE ADAPTIVE LEARNING INTELLIGENCE (NALI) – CORE ENGINE
=============================================================================
Implements:
- Tier 0 Cold-Start Bayesian Knowledge Tracing (BKT) & Difficulty Staircase
- Beta Credibility Confidence & FSRS-inspired Spaced Retention
- Prerequisite DAG Root-Cause Gap Diagnosis
- Personalized Intervention Planning + Node Marketplace naliContext Bridge
- Idempotent SJTE Evidence Synchronization (preserving SJTE invariants)
- Auditable Agent Reflection Outcome Tracking
=============================================================================
"""

import math
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from nali_content_service import nali_content_service
from nali_models import (
    AssessmentAnswerRequest,
    AssessmentMode,
    AssessmentStartRequest,
    AssessmentStatus,
    DifficultyTier,
    InterventionCompleteRequest,
    InterventionGenerateRequest,
    InterventionStatus,
    MasteryStatus,
    NALIAssessmentSession,
    NALIAttemptRecord,
    NALIInterventionRecord,
    NALIPolicyConfig,
    QuestionItem,
    SkillMasteryRecord,
    StepClassifyRequest,
    StepClassifyResponse,
)
from nali_reflection_service import nali_reflection_service
from step_intelligence_classifier import (
    extract_path_context,
    infer_curriculum,
    infer_grade,
    step_intelligence_classifier,
)
from student_progress_model import (
    ActivityEvidenceReference,
    ActivityStatus,
    EvidenceType,
    VerificationState,
)


def _bkt_update(
    p_known: float,
    is_correct: bool,
    p_transit: float,
    p_slip: float,
    p_guess: float,
    q_weight: float = 1.0,
) -> float:
    """Deterministic Bayesian Knowledge Tracing posterior + learning transition with optional q_matrix weight."""
    p_slip_c = min(0.45, max(0.01, p_slip))
    p_guess_c = min(0.48, max(0.01, p_guess))
    if is_correct:
        num = p_known * (1.0 - p_slip_c)
        den = num + (1.0 - p_known) * p_guess_c
    else:
        num = p_known * p_slip_c
        den = num + (1.0 - p_known) * (1.0 - p_guess_c)
    p_obs = num / den if den > 1e-9 else p_known
    p_next = p_obs + (1.0 - p_obs) * max(0.0, min(0.5, p_transit))
    w = min(1.0, max(0.25, q_weight))
    p_weighted = p_known + w * (p_next - p_known)
    return round(min(0.99, max(0.01, p_weighted)), 4)


def _compute_confidence(evidence_count: int) -> float:
    """Deterministic Beta credibility factor C = 1 - exp(-0.25 * n); requires >=3 items for >=0.50."""
    return round(1.0 - math.exp(-0.25 * max(0, evidence_count)), 4)


def _parse_utc_dt(ts: Optional[str]) -> Optional[datetime]:
    """Safely parses ISO timestamps (aware or naive) into UTC datetime."""
    if not ts or not isinstance(ts, str):
        return None
    try:
        dt = datetime.fromisoformat(ts.strip().replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _compute_effective_mastery(
    rec_dict: Dict[str, Any],
    policy: Any,
    now_dt: Optional[datetime] = None,
) -> Tuple[float, Optional[float], bool]:
    """
    Non-mutating exponential forgetting decay:
      P(t) = P_0 + (P_last - P_0) * exp(-dt / S)
    Returns (effective_mastery, days_since_last_assessment, decay_applied).
    Unassessed skills (evidence_count == 0) and missing/invalid timestamps never decay.
    """
    p_last_raw = rec_dict.get("last_assessed_mastery")
    p_last = float(p_last_raw if p_last_raw is not None else rec_dict.get("mastery_prob", 0.30))
    ev_cnt = int(rec_dict.get("evidence_count", 0))
    if ev_cnt <= 0:
        return round(min(0.99, max(0.01, p_last)), 4), None, False

    dt_last = _parse_utc_dt(rec_dict.get("last_assessed_at"))
    if dt_last is None:
        return round(min(0.99, max(0.01, p_last)), 4), None, False

    ref_now = now_dt or datetime.now(timezone.utc)
    elapsed_days = max(0.0, (ref_now - dt_last).total_seconds() / 86400.0)
    grace_days = float(getattr(policy, "retention_grace_days", 1.0))
    if elapsed_days <= grace_days:
        return round(min(0.99, max(0.01, p_last)), 4), round(elapsed_days, 2), False

    stability = max(1.0, float(rec_dict.get("stability_days", 14.0)))
    p0 = float(getattr(policy, "retention_baseline_prob", 0.30))
    decayed = p0 + (p_last - p0) * math.exp(-elapsed_days / stability)
    return round(min(0.99, max(0.01, decayed)), 4), round(elapsed_days, 2), True


def _next_difficulty(cur: DifficultyTier, is_correct: bool) -> DifficultyTier:
    order = [DifficultyTier.EASY, DifficultyTier.MEDIUM, DifficultyTier.HARD]
    idx = order.index(cur)
    if is_correct and idx < len(order) - 1:
        return order[idx + 1]
    if not is_correct and idx > 0:
        return order[idx - 1]
    return cur


class NALIService:
    def __init__(self, db=None, progress_service=None):
        self.db = db
        self.progress_service = progress_service
        self._assessments: Dict[str, NALIAssessmentSession] = {}
        self._assessment_idem: Dict[Tuple[str, str], str] = {}
        self._attempt_idem: Dict[Tuple[str, str], Dict[str, Any]] = {}
        self._attempts: List[NALIAttemptRecord] = []
        self._mastery: Dict[Tuple[str, str], SkillMasteryRecord] = {}
        self._interventions: Dict[str, NALIInterventionRecord] = {}
        self._intervention_idem: Dict[Tuple[str, str], str] = {}
        self._holistic_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._roadmap_meta_cache: Dict[str, Tuple[float, Tuple[Any, Any]]] = {}

    def set_db(self, db, progress_service=None) -> None:
        self.db = db
        if progress_service is not None:
            self.progress_service = progress_service
        nali_content_service.set_db(db)
        nali_reflection_service.set_db(db)

    def classify_step(self, req: StepClassifyRequest) -> StepClassifyResponse:
        # Infer subject/curriculum/grade first so objective lookup matches
        prelim = step_intelligence_classifier.classify(
            title=req.title,
            description=req.description,
            category=req.category,
            sub_segment=req.sub_segment,
            curriculum=req.curriculum,
            grade=req.grade,
            subject=req.subject,
        )
        objectives = nali_content_service.find_matching_objectives(
            curriculum=prelim.resolved_curriculum,
            grade=prelim.resolved_grade,
            subject=prelim.resolved_subject,
            domain=req.category,
            step_text=f"{req.title} {req.description}",
        )
        return step_intelligence_classifier.classify(
            title=req.title,
            description=req.description,
            category=req.category,
            sub_segment=req.sub_segment,
            curriculum=prelim.resolved_curriculum,
            grade=prelim.resolved_grade,
            subject=prelim.resolved_subject,
            objectives=objectives,
        )

    async def _get_or_init_mastery(
        self,
        student_email: str,
        skill_id: str,
        curriculum: str = "General",
        grade: str = "General",
        subject: str = "General",
        domain: str = "academic",
    ) -> SkillMasteryRecord:
        key = (student_email.lower(), skill_id)
        if key in self._mastery:
            return self._mastery[key]
        if self.db is not None:
            try:
                doc = await self.db.nali_skill_mastery.find_one({"student_email": student_email.lower(), "skill_id": skill_id})
                if doc:
                    doc.pop("_id", None)
                    rec = SkillMasteryRecord(**doc)
                    self._mastery[key] = rec
                    return rec
            except Exception:
                pass
        sk = nali_content_service._skills.get(skill_id)
        # Prerequisite-informed BKT prior initialization (never marks dependent skill mastered)
        policy = await nali_content_service.get_active_policy()
        base_prior = float(policy.bkt_defaults.get("p_init", 0.30))
        init_prior = base_prior
        if sk and sk.prerequisite_skill_ids:
            prereq_probs: List[float] = []
            seen_pre: Set[str] = {skill_id}
            for pre_id in sk.prerequisite_skill_ids:
                if pre_id in seen_pre:
                    continue
                seen_pre.add(pre_id)
                pre_doc = self._mastery.get((student_email.lower(), pre_id))
                if pre_doc is None and self.db is not None:
                    try:
                        raw_pre = await self.db.nali_skill_mastery.find_one(
                            {"student_email": student_email.lower(), "skill_id": pre_id},
                            {"_id": 0},
                        )
                        if raw_pre:
                            pre_doc = SkillMasteryRecord(**raw_pre)
                            self._mastery[(student_email.lower(), pre_id)] = pre_doc
                    except Exception:
                        pass
                if pre_doc is not None and pre_doc.evidence_count > 0:
                    prereq_probs.append(float(pre_doc.mastery_prob))
            if prereq_probs:
                avg_pre = sum(prereq_probs) / len(prereq_probs)
                w_pre = min(0.6, max(0.0, float(policy.prereq_prior_weight)))
                init_prior = round(min(0.65, max(0.15, (1.0 - w_pre) * base_prior + w_pre * avg_pre)), 4)

        rec = SkillMasteryRecord(
            student_email=student_email.lower(),
            skill_id=skill_id,
            skill_name=sk.name if sk else skill_id,
            curriculum=curriculum,
            grade=grade,
            subject=subject,
            domain=domain,
            mastery_prob=init_prior,
        )
        self._mastery[key] = rec
        return rec

    async def _detect_skill_misconceptions(
        self,
        student_email: str,
        skill_id: str,
        min_occurrences: int = 2,
    ) -> Dict[str, Any]:
        """
        Aggregates recent error_code records for (student_email, skill_id),
        distinguishes single-error tentative signals from recurring confirmed
        misconceptions, ranks by frequency/recency/relevance, and tracks resolution.
        """
        s_email = student_email.lower().strip()
        attempts: List[Dict[str, Any]] = [
            a.model_dump()
            for a in self._attempts
            if a.student_email == s_email and skill_id in (a.skill_ids or [])
        ]
        if self.db is not None:
            try:
                seen_ids = {a["attempt_id"] for a in attempts}
                cursor = (
                    self.db.nali_attempt_history.find(
                        {"student_email": s_email, "skill_ids": skill_id},
                        {"_id": 0},
                    )
                    .sort("created_at", 1)
                    .limit(40)
                )
                for d in await cursor.to_list(length=40):
                    if d.get("attempt_id") not in seen_ids:
                        attempts.append(d)
            except Exception:
                pass

        attempts.sort(key=lambda x: x.get("created_at") or "")
        total = len(attempts)
        if not total:
            return {"active": [], "resolved": []}

        err_stats: Dict[str, Dict[str, Any]] = {}
        for idx, att in enumerate(attempts):
            if att.get("is_correct"):
                continue
            ecode = (att.get("error_code") or "").strip()
            if not ecode:
                continue
            recency_rank = total - 1 - idx  # 0 = most recent
            recency_w = 0.85 ** recency_rank
            relevance_w = 0.6 if ecode == "conceptual_gap" else 1.0
            st = err_stats.setdefault(
                ecode,
                {
                    "error_code": ecode,
                    "occurrences": 0,
                    "score": 0.0,
                    "last_idx": idx,
                    "last_seen_at": att.get("created_at"),
                },
            )
            st["occurrences"] += 1
            st["score"] += recency_w * relevance_w
            st["last_idx"] = idx
            st["last_seen_at"] = att.get("created_at")

        active: List[Dict[str, Any]] = []
        resolved: List[str] = []
        for ecode, st in err_stats.items():
            subsequent_correct = sum(
                1 for a in attempts[st["last_idx"] + 1 :] if a.get("is_correct")
            )
            is_resolved = subsequent_correct >= 2
            if is_resolved:
                resolved.append(ecode)
                continue
            confirmed = st["occurrences"] >= min_occurrences
            active.append({
                "error_code": ecode,
                "occurrences": st["occurrences"],
                "confirmed": confirmed,
                "status": "confirmed" if confirmed else "tentative_single_error",
                "score": round(st["score"], 3),
                "last_seen_at": st["last_seen_at"],
                "resolved": False,
            })

        active.sort(key=lambda x: (1 if x["confirmed"] else 0, x["score"], x["occurrences"]), reverse=True)
        return {"active": active, "resolved": sorted(set(resolved))}

    async def _save_mastery(self, rec: SkillMasteryRecord) -> None:
        self._mastery[(rec.student_email.lower(), rec.skill_id)] = rec
        if self.db is not None:
            try:
                await self.db.nali_skill_mastery.update_one(
                    {"student_email": rec.student_email.lower(), "skill_id": rec.skill_id},
                    {"$set": rec.model_dump()},
                    upsert=True,
                )
            except Exception as e:
                print(f"[NALIService DB Error] _save_mastery: {e}")

    def _pick_next_question(
        self,
        skill_ids: List[str],
        curriculum: str,
        grade: str,
        difficulty: DifficultyTier,
        exclude_ids: Set[str],
        active_misconceptions: Optional[Set[str]] = None,
        theta_est: Optional[float] = None,
        reason_out: Optional[Dict[str, Any]] = None,
    ) -> Optional[QuestionItem]:
        candidates = nali_content_service.get_questions_for_skills(
            skill_ids=skill_ids,
            curriculum=curriculum,
            grade=grade,
            exclude_ids=exclude_ids,
        )
        if not candidates:
            return None

        tier_order = {DifficultyTier.EASY: 0, DifficultyTier.MEDIUM: 1, DifficultyTier.HARD: 2}
        target_idx = tier_order.get(difficulty, 1)
        mis_set = active_misconceptions or set()

        def _score(q: QuestionItem) -> Tuple[float, str]:
            score = 0.0
            reasons: List[str] = []
            q_idx = tier_order.get(q.difficulty_tier, 1)
            dist = abs(q_idx - target_idx)
            if dist == 0:
                score += 3.0
                reasons.append(f"matches target difficulty ({difficulty.value})")
            elif dist == 1:
                score += 1.0
                reasons.append(f"adjacent difficulty ({q.difficulty_tier.value})")

            # Exposure balancing so high-exposure items rotate cleanly
            exp_cnt = int(getattr(q, "exposure_count", 0) or 0)
            score -= min(2.0, exp_cnt * 0.05)

            # Misconception-targeted selection when student has active error codes
            if mis_set and any(ec in mis_set for ec in (q.distractor_error_codes or {}).values()):
                score += 2.0
                reasons.append("targets active misconception")

            # IRT Fisher information ONLY when item is verified calibrated and theta_est exists
            if (
                getattr(q, "calibration_status", "uncalibrated") == "calibrated"
                and q.irt_a is not None
                and q.irt_b is not None
                and theta_est is not None
            ):
                z = max(-10.0, min(10.0, float(q.irt_a) * (float(theta_est) - float(q.irt_b))))
                p = 1.0 / (1.0 + math.exp(-z))
                fisher_info = (float(q.irt_a) ** 2) * p * (1.0 - p)
                score += fisher_info
                reasons.append(f"IRT info={round(fisher_info, 3)}")

            return score, "; ".join(reasons) or "BKT/rule-based selection"

        scored = [(q, *_score(q)) for q in candidates]
        scored.sort(key=lambda item: item[1], reverse=True)
        chosen, chosen_score, chosen_reason = scored[0]
        if reason_out is not None:
            reason_out.update({
                "question_id": chosen.question_id,
                "difficulty_tier": chosen.difficulty_tier.value,
                "selection_mode": (
                    "irt_informed"
                    if getattr(chosen, "calibration_status", "uncalibrated") == "calibrated" and theta_est is not None
                    else "bkt_adaptive"
                ),
                "score": round(chosen_score, 3),
                "reason": chosen_reason,
            })
        return chosen

    @staticmethod
    def _public_question(
        q: Optional[QuestionItem],
        selection_info: Optional[Dict[str, Any]] = None,
    ) -> Optional[Dict[str, Any]]:
        if not q:
            return None
        payload: Dict[str, Any] = {
            "question_id": q.question_id,
            "prompt": q.prompt,
            "options": q.options,
            "difficulty_tier": q.difficulty_tier.value,
            "skill_ids": q.skill_ids,
            "question_type": q.question_type.value,
        }
        if selection_info:
            reason_txt = str(selection_info.get("reason") or "")
            payload["selection_explanation"] = {
                "reason": reason_txt,
                "difficulty_tier": q.difficulty_tier.value,
                "selection_mode": selection_info.get("selection_mode", "bkt_adaptive"),
                "skill_names": [
                    nali_content_service._skills[s].name
                    if s in nali_content_service._skills
                    else s
                    for s in q.skill_ids
                ],
                "objective_titles": [
                    obj.title
                    for obj in nali_content_service._objectives.values()
                    if any(s in obj.skill_ids for s in q.skill_ids)
                ][:2],
                "misconception_aligned": "targets active misconception" in reason_txt,
            }
        return payload

    async def _persist_question_exposure(self, question_id: str) -> None:
        if self.db is None:
            return
        try:
            await self.db.nali_question_bank.update_one(
                {"question_id": question_id},
                {"$inc": {"exposure_count": 1}},
            )
        except Exception as e:
            print(f"[NALIService DB Error] question exposure update: {e}")

    async def _persist_question_response(self, question_id: str) -> None:
        if self.db is None:
            return
        try:
            await self.db.nali_question_bank.update_one(
                {"question_id": question_id},
                {"$inc": {"response_count": 1}},
            )
        except Exception as e:
            print(f"[NALIService DB Error] question response update: {e}")

    async def _persist_question_calibration(self, q: QuestionItem) -> None:
        if self.db is None:
            return
        try:
            await self.db.nali_question_bank.update_one(
                {"question_id": q.question_id},
                {
                    "$set": {
                        "irt_a": q.irt_a,
                        "irt_b": q.irt_b,
                        "calibration_status": q.calibration_status,
                        "quality_status": q.quality_status,
                        "difficulty_estimate": q.difficulty_estimate,
                        "discrimination_estimate": q.discrimination_estimate,
                        "last_calibrated_at": q.last_calibrated_at,
                        "calibration_version": q.calibration_version,
                    }
                },
            )
        except Exception as e:
            print(f"[NALIService DB Error] question calibration update: {e}")

    async def start_assessment(
        self,
        student_email: str,
        req: AssessmentStartRequest,
        step_title: str,
        step_description: str = "",
        category: str = "academic",
        sub_segment: str = "",
        current_path_version: int = 1,
    ) -> Dict[str, Any]:
        s_email = student_email.lower().strip()
        idem_tuple = (s_email, req.idempotency_key)
        if idem_tuple in self._assessment_idem:
            existing_id = self._assessment_idem[idem_tuple]
            sess = self._assessments[existing_id]
            first_q = nali_content_service._questions.get(sess.selected_question_ids[0]) if sess.selected_question_ids else None
            return {
                "assessment_id": sess.assessment_id,
                "expires_at": sess.expires_at,
                "total_estimated_items": sess.max_items,
                "first_question": self._public_question(first_q),
                "step_intelligence_type": "subject_learning",
                "duplicate": True,
            }

        # Check stale path version
        if req.path_version != current_path_version:
            raise ValueError(f"STALE_PATH_VERSION: requested {req.path_version}, current {current_path_version}")

        classification = self.classify_step(
            StepClassifyRequest(
                path_id=req.path_id,
                step_id=req.activity_id,
                title=step_title,
                description=step_description,
                category=category,
                sub_segment=sub_segment,
                curriculum=req.curriculum or "",
                grade=req.grade or "",
                subject=req.subject or "",
            )
        )
        if not classification.assessment_enabled:
            raise PermissionError(
                classification.assessment_unavailable_reason
                or f"Assessments disabled for step type '{classification.step_intelligence_type.value}'"
            )

        policy = await nali_content_service.get_active_policy()
        target_skills = list(classification.skill_ids)
        if req.intervention_id and req.intervention_id in self._interventions:
            target_skills = list(self._interventions[req.intervention_id].target_skill_ids) or target_skills

        seen_prior_qids: Set[str] = set()
        if req.mode == AssessmentMode.REASSESSMENT:
            step_key = req.canonical_step_id or req.activity_id
            for prev_sess in self._assessments.values():
                if (
                    prev_sess.student_email == s_email
                    and prev_sess.path_id == req.path_id
                    and prev_sess.canonical_step_id == step_key
                ):
                    seen_prior_qids.update(prev_sess.selected_question_ids)
            if self.db is not None:
                try:
                    async for att in self.db.nali_attempt_history.find(
                        {"student_email": s_email, "skill_ids": {"$in": target_skills}},
                        {"_id": 0, "question_id": 1},
                    ):
                        if att.get("question_id"):
                            seen_prior_qids.add(att["question_id"])
                except Exception:
                    pass

        active_mis_codes: Set[str] = set()
        for sid in target_skills:
            m_rec = self._mastery.get((s_email, sid))
            if m_rec:
                for am in (m_rec.active_misconceptions or []):
                    if am.get("error_code"):
                        active_mis_codes.add(am["error_code"])

        first_sel_info: Dict[str, Any] = {}
        first_q = self._pick_next_question(
            skill_ids=target_skills,
            curriculum=classification.resolved_curriculum,
            grade=classification.resolved_grade,
            difficulty=DifficultyTier.EASY,
            exclude_ids=seen_prior_qids,
            active_misconceptions=active_mis_codes,
            reason_out=first_sel_info,
        )
        if not first_q and seen_prior_qids:
            # Fallback to full pool only if every item for these skills was already seen
            first_q = self._pick_next_question(
                skill_ids=target_skills,
                curriculum=classification.resolved_curriculum,
                grade=classification.resolved_grade,
                difficulty=DifficultyTier.EASY,
                exclude_ids=set(),
                active_misconceptions=active_mis_codes,
                reason_out=first_sel_info,
            )
        if not first_q:
            raise LookupError("No approved diagnostic questions available for this step's skills")
        first_q.exposure_count = int(getattr(first_q, "exposure_count", 0) or 0) + 1

        avail_count = len(
            nali_content_service.get_questions_for_skills(
                skill_ids=target_skills,
                curriculum=classification.resolved_curriculum,
                grade=classification.resolved_grade,
            )
        )
        if req.mode == AssessmentMode.DIAGNOSTIC and avail_count < 12 and classification.resolved_subject not in ("General", "Wellbeing"):
            # Include sibling skills from objectives in the same subject so students get a fuller multi-topic check
            for obj in nali_content_service._objectives.values():
                if getattr(obj, "domain", "academic") != "non_academic" and getattr(obj, "subject", "") == classification.resolved_subject:
                    for sid in getattr(obj, "skill_ids", []) or []:
                        if sid not in target_skills:
                            target_skills.append(sid)
            avail_count = len(
                nali_content_service.get_questions_for_skills(
                    skill_ids=target_skills,
                    curriculum=classification.resolved_curriculum,
                    grade=classification.resolved_grade,
                )
            )
        if req.mode == AssessmentMode.DIAGNOSTIC and avail_count >= 4:
            # Target up to 10 questions while reserving at least 2 unseen items for post-study reassessment
            max_items = min(10, max(2, avail_count - 2))
        elif req.mode == AssessmentMode.REASSESSMENT:
            unseen_count = max(1, avail_count - len(seen_prior_qids))
            max_items = min(5, unseen_count)
        else:
            max_items = min(10, max(1, avail_count))
        expires_at = (datetime.now(timezone.utc) + timedelta(minutes=45)).isoformat()
        sess = NALIAssessmentSession(
            student_email=s_email,
            path_id=req.path_id,
            path_version=req.path_version,
            activity_id=req.activity_id,
            canonical_step_id=req.canonical_step_id or req.activity_id,
            curriculum=classification.resolved_curriculum,
            grade=classification.resolved_grade,
            subject=classification.resolved_subject,
            domain=category,
            mode=req.mode,
            expires_at=expires_at,
            target_skill_ids=target_skills or list(first_q.skill_ids),
            selected_question_ids=[first_q.question_id],
            selection_log=[first_sel_info] if first_sel_info else [],
            max_items=max_items,
            intervention_id=req.intervention_id,
            policy_version=policy.policy_version,
            idempotency_key=req.idempotency_key,
        )
        self._assessments[sess.assessment_id] = sess
        self._assessment_idem[idem_tuple] = sess.assessment_id
        if self.db is not None:
            try:
                await self.db.nali_assessments.insert_one(sess.model_dump())
            except Exception as e:
                print(f"[NALIService DB Error] start_assessment: {e}")
        await self._persist_question_exposure(first_q.question_id)

        return {
            "assessment_id": sess.assessment_id,
            "expires_at": sess.expires_at,
            "total_estimated_items": sess.max_items,
            "first_question": self._public_question(first_q, first_sel_info),
            "step_intelligence_type": classification.step_intelligence_type.value,
            "curriculum": sess.curriculum,
            "grade": sess.grade,
            "subject": sess.subject,
        }

    async def submit_answer(
        self,
        assessment_id: str,
        student_email: str,
        req: AssessmentAnswerRequest,
    ) -> Dict[str, Any]:
        s_email = student_email.lower().strip()
        idem_key = (assessment_id, req.idempotency_key)
        if idem_key in self._attempt_idem:
            cached = dict(self._attempt_idem[idem_key])
            cached["duplicate"] = True
            return cached

        sess = self._assessments.get(assessment_id)
        if not sess and self.db is not None:
            doc = await self.db.nali_assessments.find_one({"assessment_id": assessment_id})
            if doc:
                doc.pop("_id", None)
                sess = NALIAssessmentSession(**doc)
                self._assessments[assessment_id] = sess
        if not sess:
            raise KeyError("Assessment session not found")
        if sess.student_email != s_email:
            raise PermissionError("Cannot submit answer for another student's assessment")
        if sess.status != AssessmentStatus.IN_PROGRESS:
            raise RuntimeError(f"Assessment is already {sess.status.value}")
        if datetime.fromisoformat(sess.expires_at) < datetime.now(timezone.utc):
            sess.status = AssessmentStatus.EXPIRED
            raise RuntimeError("Assessment session has expired")

        q = nali_content_service._questions.get(req.question_id)
        if not q:
            raise KeyError("Question not found")

        raw_opt = (req.selected_option or "").strip()
        val_flags: List[str] = []
        raw_lat = int(req.latency_ms or 0)
        if raw_lat < 0:
            val_flags.append("negative_latency_clamped")
        elif raw_lat > 600_000:
            val_flags.append("latency_outlier")
        clean_latency = max(0, min(raw_lat, 3_600_000))
        if not raw_opt:
            val_flags.append("empty_option")
        elif q.options and raw_opt not in [o.strip() for o in q.options]:
            val_flags.append("unlisted_option")
        is_valid_attempt = not bool(set(val_flags) - {"latency_outlier"})

        is_correct = raw_opt == q.correct_answer.strip()
        error_code = None if is_correct else q.distractor_error_codes.get(raw_opt, "conceptual_gap")
        obj_ids = [
            oid for oid, obj in nali_content_service._objectives.items()
            if any(s in obj.skill_ids for s in q.skill_ids)
        ]
        attempt = NALIAttemptRecord(
            assessment_id=assessment_id,
            student_email=s_email,
            question_id=q.question_id,
            skill_ids=q.skill_ids,
            objective_ids=obj_ids,
            selected_option=raw_opt,
            is_correct=is_correct,
            difficulty_tier=q.difficulty_tier.value if hasattr(q.difficulty_tier, "value") else str(q.difficulty_tier or "medium"),
            distractor_selected=raw_opt if not is_correct else None,
            latency_ms=clean_latency,
            hint_used=req.hint_used,
            error_code=error_code,
            attempt_number=len(sess.answered_question_ids) + 1,
            assessment_mode=sess.mode.value,
            curriculum=sess.curriculum,
            grade=sess.grade,
            assessment_version=sess.path_version,
            question_version=int(getattr(q, "content_version", 1) or 1),
            is_valid_attempt=is_valid_attempt,
            validation_flags=val_flags,
            idempotency_key=req.idempotency_key,
        )
        self._attempts.append(attempt)
        if is_valid_attempt:
            q.response_count = int(getattr(q, "response_count", 0) or 0) + 1
            await self._persist_question_response(q.question_id)
        if self.db is not None:
            try:
                await self.db.nali_attempt_history.insert_one(attempt.model_dump())
            except Exception as e:
                print(f"[NALIService DB Error] attempt insert: {e}")

        policy = await nali_content_service.get_active_policy()
        bkt = policy.bkt_defaults
        tier_key = q.difficulty_tier.value if hasattr(q.difficulty_tier, "value") else str(q.difficulty_tier or "medium")
        diff_mod = (policy.difficulty_bkt_modifiers or {}).get(tier_key, {})
        eff_slip = float(bkt.get("p_slip", 0.10)) + float(diff_mod.get("slip_delta", 0.0))
        eff_guess = float(bkt.get("p_guess", 0.20)) + float(diff_mod.get("guess_delta", 0.0))
        eff_transit = float(bkt.get("p_transit", 0.15)) * float(diff_mod.get("transit_mult", 1.0))
        if req.hint_used:
            eff_slip += float(policy.hint_slip_penalty)
            eff_guess += float(policy.hint_guess_boost)
            eff_transit *= 0.5

        pre_mastery: Dict[str, float] = {}
        post_mastery: Dict[str, float] = {}
        mastery_snapshots: List[Dict[str, Any]] = []
        gap_reappeared_any = False
        now_dt = datetime.now(timezone.utc)

        for sid in q.skill_ids:
            m_rec = await self._get_or_init_mastery(
                s_email, sid, sess.curriculum, sess.grade, sess.subject, sess.domain
            )
            eff_before, _, _ = _compute_effective_mastery(m_rec.model_dump(), policy, now_dt)
            start_p = eff_before if m_rec.evidence_count > 0 else m_rec.mastery_prob
            pre_mastery[sid] = start_p
            prev_status = m_rec.status
            q_w = float((q.q_matrix or {}).get(sid, 1.0))
            new_p = _bkt_update(
                start_p,
                is_correct,
                eff_transit,
                eff_slip,
                eff_guess,
                q_weight=q_w,
            )
            m_rec.mastery_prob = new_p
            m_rec.last_assessed_mastery = new_p
            m_rec.evidence_count += 1
            m_rec.confidence = _compute_confidence(m_rec.evidence_count)
            m_rec.stability_days = min(90.0, m_rec.stability_days * (1.5 if is_correct else 0.6))
            m_rec.last_assessed_at = now_dt.isoformat()
            m_rec.retention_due_at = (
                now_dt + timedelta(days=m_rec.stability_days)
            ).isoformat()
            mis_info = await self._detect_skill_misconceptions(
                s_email, sid, min_occurrences=int(policy.misconception_min_occurrences)
            )
            m_rec.active_misconceptions = mis_info["active"]
            m_rec.resolved_misconceptions = mis_info["resolved"]
            if new_p >= policy.readiness_mastery_threshold and m_rec.confidence >= policy.readiness_confidence_threshold:
                m_rec.status = MasteryStatus.MASTERED
            elif new_p < 0.55:
                m_rec.status = MasteryStatus.GAP
            else:
                m_rec.status = MasteryStatus.DEVELOPING

            # Track state transitions & genuine gap reappearance (MASTERED -> DEVELOPING/GAP)
            if m_rec.evidence_count > 1 and prev_status != m_rec.status:
                m_rec.state_history = (m_rec.state_history + [{
                    "from_status": prev_status.value,
                    "to_status": m_rec.status.value,
                    "mastery_prob": new_p,
                    "evidence_count": m_rec.evidence_count,
                    "assessment_id": sess.assessment_id,
                    "timestamp": now_dt.isoformat(),
                }])[-20:]
                if prev_status == MasteryStatus.MASTERED and m_rec.status in (MasteryStatus.GAP, MasteryStatus.DEVELOPING):
                    m_rec.gap_reappearance_count += 1
                    gap_reappeared_any = True

            m_rec.updated_at = now_dt.isoformat()
            await self._save_mastery(m_rec)
            post_mastery[sid] = new_p
            mastery_snapshots.append(m_rec.model_dump())

        if q.question_id not in sess.answered_question_ids:
            sess.answered_question_ids.append(q.question_id)
        if is_correct:
            sess.correct_count += 1
        sess.current_difficulty = _next_difficulty(sess.current_difficulty, is_correct)

        # Update theta_est ONLY when item is verified calibrated (never fabricate IRT ability)
        if getattr(q, "calibration_status", "uncalibrated") == "calibrated" and q.irt_a is not None and q.irt_b is not None:
            cur_theta = float(sess.theta_est if sess.theta_est is not None else 0.0)
            z = max(-10.0, min(10.0, float(q.irt_a) * (cur_theta - float(q.irt_b))))
            p_th = 1.0 / (1.0 + math.exp(-z))
            step_delta = (1.0 if is_correct else 0.0) - p_th
            sess.theta_est = round(max(-3.5, min(3.5, cur_theta + 0.5 * float(q.irt_a) * step_delta)), 4)

        active_mis_codes_next: Set[str] = set()
        for sid in sess.target_skill_ids:
            m_cur = self._mastery.get((s_email, sid))
            if m_cur:
                for am in (m_cur.active_misconceptions or []):
                    if am.get("error_code"):
                        active_mis_codes_next.add(am["error_code"])

        next_q: Optional[QuestionItem] = None
        next_sel_info: Dict[str, Any] = {}
        if len(sess.answered_question_ids) < sess.max_items:
            excl_ids = set(sess.selected_question_ids)
            if sess.mode == AssessmentMode.REASSESSMENT:
                for prev_sess in self._assessments.values():
                    if (
                        prev_sess.assessment_id != sess.assessment_id
                        and prev_sess.student_email == sess.student_email
                        and prev_sess.path_id == sess.path_id
                        and prev_sess.canonical_step_id == sess.canonical_step_id
                    ):
                        excl_ids.update(prev_sess.selected_question_ids)
            next_q = self._pick_next_question(
                skill_ids=sess.target_skill_ids,
                curriculum=sess.curriculum,
                grade=sess.grade,
                difficulty=sess.current_difficulty,
                exclude_ids=excl_ids,
                active_misconceptions=active_mis_codes_next,
                theta_est=sess.theta_est,
                reason_out=next_sel_info,
            )
            if next_q:
                next_q.exposure_count = int(getattr(next_q, "exposure_count", 0) or 0) + 1
                await self._persist_question_exposure(next_q.question_id)
                sess.selected_question_ids.append(next_q.question_id)
                if next_sel_info:
                    sess.selection_log.append(next_sel_info)

        completed = next_q is None
        readiness_passed: Optional[bool] = None
        sjte_sync_result: Optional[Dict[str, Any]] = None

        if completed:
            sess.status = AssessmentStatus.COMPLETED
            sess.completed_at = datetime.now(timezone.utc).isoformat()
            avg_mastery = sum(post_mastery.values()) / max(1, len(post_mastery))
            target_confs = [
                self._mastery[(s_email, sid)].confidence
                for sid in sess.target_skill_ids
                if (s_email, sid) in self._mastery
            ]
            min_conf = min(target_confs) if target_confs else 0.0
            readiness_passed = (
                avg_mastery >= policy.readiness_mastery_threshold
                and min_conf >= policy.readiness_confidence_threshold
            )
            sess.readiness_passed = readiness_passed

            # Record Reflection outcome
            intv_pre = pre_mastery
            rec_res_ids: List[str] = []
            if sess.intervention_id and sess.intervention_id in self._interventions:
                intv = self._interventions[sess.intervention_id]
                intv.post_mastery = post_mastery
                intv_pre = intv.pre_mastery or pre_mastery
                rec_res_ids = intv.recommended_resource_ids

            ret_delta: Optional[float] = None
            ret_outcome: Optional[str] = None
            if sess.mode == AssessmentMode.REASSESSMENT:
                pre_avg = sum(intv_pre.values()) / max(1, len(intv_pre)) if intv_pre else avg_mastery
                ret_delta = round(avg_mastery - pre_avg, 4)
                if avg_mastery >= policy.readiness_mastery_threshold:
                    ret_outcome = "recovered"
                elif avg_mastery > pre_avg:
                    ret_outcome = "partially_recovered"
                else:
                    ret_outcome = "below_threshold"

            gap_reappeared_in_assessment = gap_reappeared_any or any(
                h.get("assessment_id") == sess.assessment_id
                and h.get("from_status") == MasteryStatus.MASTERED.value
                and h.get("to_status") in (MasteryStatus.GAP.value, MasteryStatus.DEVELOPING.value)
                for sid in sess.target_skill_ids
                for h in (self._mastery.get((s_email, sid)).state_history if self._mastery.get((s_email, sid)) else [])
            )

            diff_prog = [
                (
                    nali_content_service._questions[qid].difficulty_tier.value
                    if qid in nali_content_service._questions
                    else "medium"
                )
                for qid in sess.answered_question_ids
            ]
            res_mis_cnt = sum(
                len(self._mastery[(s_email, sid)].resolved_misconceptions or [])
                for sid in sess.target_skill_ids
                if (s_email, sid) in self._mastery
            )
            q_qual_flags = [
                f"{qid}:{nali_content_service._questions[qid].quality_status}"
                for qid in sess.answered_question_ids
                if qid in nali_content_service._questions
                and getattr(nali_content_service._questions[qid], "quality_status", "verified") != "verified"
            ]

            await nali_reflection_service.record_assessment_outcome(
                assessment_id=sess.assessment_id,
                student_email=s_email,
                curriculum=sess.curriculum,
                grade=sess.grade,
                subject=sess.subject,
                domain=sess.domain,
                pre_mastery=intv_pre,
                post_mastery=post_mastery,
                intervention_id=sess.intervention_id,
                recommended_resource_ids=rec_res_ids,
                evidence_count=len(sess.answered_question_ids),
                model_version=sess.model_version,
                policy_version=sess.policy_version,
                assessment_mode=sess.mode.value,
                retention_delta=ret_delta,
                retention_outcome=ret_outcome,
                gap_reappeared=gap_reappeared_in_assessment,
                initial_mastery=pre_mastery,
                difficulty_progression=diff_prog,
                misconceptions_resolved_count=res_mis_cnt,
                assessment_confidence=round(min_conf, 4),
                question_quality_flags=q_qual_flags,
            )

            # Sync evidence to SJTE (preserving SJTE invariants)
            sjte_sync_result = await self._sync_to_sjte(
                sess=sess,
                mastery_snapshots=mastery_snapshots,
                readiness_passed=readiness_passed,
            )

        if self.db is not None:
            try:
                await self.db.nali_assessments.update_one(
                    {"assessment_id": sess.assessment_id},
                    {"$set": sess.model_dump()},
                    upsert=True,
                )
            except Exception:
                pass

        resp = {
            "is_correct": is_correct,
            "error_code": error_code,
            "explanation_summary": q.explanation,
            "next_question": self._public_question(next_q, next_sel_info),
            "completed": completed,
            "mastery_snapshot": mastery_snapshots,
            "readiness_passed": readiness_passed,
            "sjte_sync": sjte_sync_result,
        }
        self._attempt_idem[idem_key] = resp
        return resp

    async def _sync_to_sjte(
        self,
        sess: NALIAssessmentSession,
        mastery_snapshots: List[Dict[str, Any]],
        readiness_passed: bool,
    ) -> Dict[str, Any]:
        if self.progress_service is None:
            return {"synced": False, "reason": "progress_service_unavailable"}
        try:
            avg_m = round(
                sum(m["mastery_prob"] for m in mastery_snapshots) / max(1, len(mastery_snapshots)),
                3,
            )
            ev_type_name = "LEARNING_READINESS_VERIFIED" if readiness_passed else "LEARNING_GAP_DETECTED"
            ev_ref = ActivityEvidenceReference(
                evidence_type=EvidenceType.ASSESSMENT_REPORT,
                title=f"NALI {sess.mode.value.title()} ({sess.subject}): {round(avg_m * 100)}%",
                url_or_hash=f"nali://{sess.assessment_id}",
                verified_by_counselor=False,
                source="nali",
                metadata={
                    "assessment_id": sess.assessment_id,
                    "path_version": sess.path_version,
                    "canonical_step_id": sess.canonical_step_id,
                    "mastery_score": avg_m,
                    "readiness_passed": readiness_passed,
                    "model_version": sess.model_version,
                    "policy_version": sess.policy_version,
                    "topic_breakdown": [
                        {"skill_id": m["skill_id"], "mastery_prob": m["mastery_prob"], "status": m["status"]}
                        for m in mastery_snapshots
                    ],
                },
            )
            doc = await self.progress_service.get_or_initialize_progress(
                sess.path_id, student_email=sess.student_email
            )
            # Stale path_version guard: record unapplied event for reconciliation
            if doc.current_version_number != sess.path_version:
                ev, _ = await self.progress_service.record_journey_event(
                    path_id=sess.path_id,
                    student_email=sess.student_email,
                    path_version=sess.path_version,
                    activity_id=sess.activity_id,
                    event_type=ev_type_name,
                    source="nali",
                    evidence_ref=ev_ref.evidence_id,
                    idempotency_key=f"nali:{sess.path_version}:{sess.canonical_step_id}:{sess.assessment_id}:{ev_type_name}",
                    payload=ev_ref.metadata,
                    applied_to_progress=False,
                )
                return {"synced": True, "applied_to_progress": False, "stale_version": True, "event_id": ev.event_id}

            # Record evidence & assessment_scores["nali"] without overriding SJTE completion or ETA
            act = doc.activities_progress.get(sess.activity_id)
            if act is not None:
                act.assessment_scores = dict(act.assessment_scores or {})
                act.assessment_scores["nali"] = ev_ref.metadata
                if not any(e.url_or_hash == ev_ref.url_or_hash for e in act.uploaded_evidence):
                    act.uploaded_evidence.append(ev_ref)
                if readiness_passed and act.status == ActivityStatus.NOT_STARTED:
                    act.status = ActivityStatus.NEEDS_REVIEW
                    act.verification_state = VerificationState.SYSTEM_GENERATED
                if self.db is not None:
                    await self.db.student_progress.update_one(
                        {"path_id": sess.path_id},
                        {"$set": doc.model_dump()},
                        upsert=True,
                    )

            ev, _ = await self.progress_service.record_journey_event(
                path_id=sess.path_id,
                student_email=sess.student_email,
                path_version=sess.path_version,
                activity_id=sess.activity_id,
                event_type=ev_type_name,
                source="nali",
                evidence_ref=ev_ref.evidence_id,
                idempotency_key=f"nali:{sess.path_version}:{sess.canonical_step_id}:{sess.assessment_id}:{ev_type_name}",
                payload=ev_ref.metadata,
                applied_to_progress=True,
            )
            return {"synced": True, "applied_to_progress": True, "event_id": ev.event_id}
        except Exception as e:
            print(f"[NALIService SJTE Sync Error] {e}")
            return {"synced": False, "reason": str(e)}

    async def get_mastery_summary(self, student_email: str, path_id: str) -> Dict[str, Any]:
        s_email = student_email.lower().strip()
        skills: List[Dict[str, Any]] = []
        for (em, _), rec in self._mastery.items():
            if em == s_email:
                skills.append(rec.model_dump())
        if not skills and self.db is not None:
            try:
                cursor = self.db.nali_skill_mastery.find({"student_email": s_email})
                docs = await cursor.to_list(length=200)
                for d in docs:
                    d.pop("_id", None)
                    skills.append(d)
            except Exception:
                pass

        policy = await nali_content_service.get_active_policy()
        now_dt = datetime.now(timezone.utc)
        now_iso = now_dt.isoformat()

        # Check active, non-expired in-progress reassessments (memory + DB fallback)
        active_reassess_skills: Set[str] = set()
        sess_candidates = [
            a for a in self._assessments.values()
            if a.student_email == s_email and a.path_id == path_id
        ]
        if not sess_candidates and self.db is not None:
            try:
                cursor = self.db.nali_assessments.find(
                    {"student_email": s_email, "path_id": path_id, "mode": AssessmentMode.REASSESSMENT.value}
                )
                for d in await cursor.to_list(length=50):
                    d.pop("_id", None)
                    sess_candidates.append(NALIAssessmentSession(**d))
            except Exception:
                pass
        for a in sess_candidates:
            exp_dt = _parse_utc_dt(getattr(a, "expires_at", None))
            if (
                a.mode == AssessmentMode.REASSESSMENT
                and a.status == AssessmentStatus.IN_PROGRESS
                and (exp_dt is None or exp_dt > now_dt)
            ):
                active_reassess_skills.update(a.target_skill_ids)

        gaps = []
        retention_due = []
        retention_recs = []
        enriched_skills: List[Dict[str, Any]] = []
        for s in skills:
            s_copy = dict(s)
            eff_m, days_elapsed, decay_applied = _compute_effective_mastery(s_copy, policy, now_dt)
            p_last = float(s_copy.get("last_assessed_mastery") if s_copy.get("last_assessed_mastery") is not None else s_copy.get("mastery_prob", 0.30))
            s_copy["last_assessed_mastery"] = p_last
            s_copy["effective_mastery"] = eff_m
            s_copy["mastery_prob"] = eff_m
            s_copy["days_since_last_assessment"] = days_elapsed
            s_copy["retention_decay_applied"] = decay_applied
            enriched_skills.append(s_copy)

            is_due = bool(s_copy.get("retention_due_at") and s_copy["retention_due_at"] <= now_iso)
            below_thresh = int(s_copy.get("evidence_count", 0)) > 0 and eff_m < policy.readiness_mastery_threshold
            if s_copy.get("status") == MasteryStatus.GAP.value or eff_m < 0.65:
                ancestors = nali_content_service.get_prerequisite_ancestors(s_copy["skill_id"])
                s_copy["root_cause_prerequisites"] = ancestors
                gaps.append(s_copy)
            if is_due or (decay_applied and below_thresh):
                retention_due.append(s_copy)
                dep_count = sum(
                    1 for sk in nali_content_service._skills.values()
                    if s_copy["skill_id"] in (sk.prerequisite_skill_ids or [])
                )
                stab = max(1.0, float(s_copy.get("stability_days", 14.0)))
                overdue_ratio = (days_elapsed or 0.0) / stab
                deficit = max(0.0, policy.readiness_mastery_threshold - eff_m)
                priority_score = round(overdue_ratio + dep_count * 0.5 + deficit * 2.0, 3)
                retention_recs.append({
                    "skill_id": s_copy["skill_id"],
                    "skill_name": s_copy.get("skill_name") or s_copy["skill_id"],
                    "last_assessed_mastery": p_last,
                    "effective_mastery": eff_m,
                    "days_since_last_assessment": days_elapsed,
                    "stability_days": stab,
                    "retention_due": is_due,
                    "priority_score": priority_score,
                    "pending_reassessment_exists": s_copy["skill_id"] in active_reassess_skills,
                    "reason": (
                        f"Estimated retention decayed from {round(p_last * 100)}% to {round(eff_m * 100)}% "
                        f"over {days_elapsed or 0} day(s); unseen reassessment recommended to confirm retention."
                    ),
                })

        retention_recs.sort(key=lambda r: r["priority_score"], reverse=True)
        avg_m = round(sum(s["effective_mastery"] for s in enriched_skills) / max(1, len(enriched_skills)), 3) if enriched_skills else 0.0
        return {
            "path_id": path_id,
            "student_email": s_email,
            "overall_readiness_summary": {
                "tracked_skills": len(enriched_skills),
                "average_mastery": avg_m,
                "gap_count": len(gaps),
                "retention_due_count": len(retention_due),
            },
            "skills": enriched_skills,
            "gaps": gaps,
            "retention_due": retention_due,
            "retention_recommendations": retention_recs,
        }

    async def generate_intervention(
        self,
        student_email: str,
        req: InterventionGenerateRequest,
        step_title: str = "Academic Practice",
        curriculum: str = "General",
        grade: str = "General",
        subject: str = "General",
    ) -> Dict[str, Any]:
        s_email = student_email.lower().strip()
        idem = (s_email, req.idempotency_key)
        if idem in self._intervention_idem:
            return self._interventions[self._intervention_idem[idem]].model_dump()

        pre_m: Dict[str, float] = {}
        root_causes: List[str] = []
        for sid in req.gap_skill_ids:
            m = await self._get_or_init_mastery(s_email, sid, curriculum, grade, subject)
            pre_m[sid] = m.mastery_prob
            for anc in nali_content_service.get_prerequisite_ancestors(sid):
                if anc not in root_causes:
                    root_causes.append(anc)

        # Call Node Marketplace bridge with naliContext if configured
        mkt_recs: List[Dict[str, Any]] = []
        internal_secret = os.environ.get("INTERNAL_SERVICE_SECRET", "").strip()
        if internal_secret:
            node_base = os.environ.get("NODE_MARKETPLACE_URL", "http://localhost:4545").rstrip("/")
            try:
                import httpx
                async with httpx.AsyncClient(timeout=2.5) as client:
                    resp = await client.post(
                        f"{node_base}/api/marketplace/recommendations/internal-step",
                        json={
                            "pathId": req.path_id,
                            "stepId": req.canonical_step_id,
                            "stepTitle": step_title,
                            "curriculum": curriculum,
                            "grade": grade,
                            "subject": subject,
                            "budgetTier": req.budget_tier,
                            "view": "macro" if req.budget_tier == "free" else ("nano" if req.budget_tier == "premium" else "micro"),
                            "limit": 4,
                            "naliContext": {
                                "skillGaps": req.gap_skill_ids,
                                "rootCauseSkills": root_causes,
                                "interventionType": "concept_remediation",
                                "preferredFormat": req.preferred_format,
                                "curriculum": curriculum,
                                "grade": grade,
                                "subject": subject,
                            },
                        },
                        headers={"x-internal-service-secret": internal_secret},
                    )
                    if resp.status_code == 200:
                        mkt_recs = (resp.json() or {}).get("recommendations") or []
            except Exception as e:
                print(f"[NALIService Marketplace Notice] {e}")

        plan_steps = []
        policy = await nali_content_service.get_active_policy()
        ordered_skills = root_causes + [s for s in req.gap_skill_ids if s not in root_causes]
        for idx, sid in enumerate(ordered_skills):
            sk_node = nali_content_service._skills.get(sid)
            mis_info = await self._detect_skill_misconceptions(
                s_email, sid, min_occurrences=int(policy.misconception_min_occurrences)
            )
            confirmed_errs = [m for m in mis_info["active"] if m.get("confirmed")]
            if sk_node and sk_node.remediation_steps:
                # Prioritize remediation steps whose keywords match detected misconception codes
                rem_steps = list(sk_node.remediation_steps)
                if confirmed_errs:
                    err_tokens = {tok for m in confirmed_errs for tok in m["error_code"].lower().split("_") if len(tok) > 2}
                    rem_steps.sort(
                        key=lambda st_txt: sum(1 for t in err_tokens if t in st_txt.lower()),
                        reverse=True,
                    )
                action_text = " -> ".join(rem_steps)
                skill_label = sk_node.name
            else:
                skill_label = sk_node.name if sk_node else sid
                action_text = f"Review prerequisite concepts and worked examples for {skill_label}"
            if confirmed_errs:
                top_err = ", ".join(f"{m['error_code'].replace('_', ' ')} ({m['occurrences']}x)" for m in confirmed_errs[:2])
                action_text = f"[Targeted misconception: {top_err}] {action_text}"
            plan_steps.append({
                "order": idx + 1,
                "skill_id": sid,
                "skill_name": skill_label,
                "action": action_text,
                "misconception_targets": confirmed_errs,
                "estimated_mins": 25,
            })
        rec = NALIInterventionRecord(
            student_email=s_email,
            path_id=req.path_id,
            canonical_step_id=req.canonical_step_id,
            target_skill_ids=req.gap_skill_ids,
            root_cause_skill_ids=root_causes,
            preferred_format=req.preferred_format,
            budget_tier=req.budget_tier,
            plan_steps=plan_steps,
            recommended_resource_ids=[str(r.get("resourceId") or r.get("id")) for r in mkt_recs if r.get("resourceId") or r.get("id")],
            marketplace_recommendations=mkt_recs,
            pre_mastery=pre_m,
            idempotency_key=req.idempotency_key,
        )
        self._interventions[rec.intervention_id] = rec
        self._intervention_idem[idem] = rec.intervention_id
        if self.db is not None:
            try:
                await self.db.nali_interventions.insert_one(rec.model_dump())
            except Exception:
                pass
        return rec.model_dump()

    async def complete_intervention(
        self,
        intervention_id: str,
        student_email: str,
        req: InterventionCompleteRequest,
    ) -> Dict[str, Any]:
        rec = self._interventions.get(intervention_id)
        if not rec and self.db is not None:
            doc = await self.db.nali_interventions.find_one({"intervention_id": intervention_id})
            if doc:
                doc.pop("_id", None)
                rec = NALIInterventionRecord(**doc)
                self._interventions[intervention_id] = rec
        if not rec:
            raise KeyError("Intervention not found")
        if rec.student_email != student_email.lower().strip():
            raise PermissionError("Cannot complete another student's intervention")

        rec.status = InterventionStatus.COMPLETED
        rec.time_spent_mins = req.time_spent_mins
        if req.completed_resource_ids:
            for rid in req.completed_resource_ids:
                if rid not in rec.recommended_resource_ids:
                    rec.recommended_resource_ids.append(rid)
        rec.completed_at = datetime.now(timezone.utc).isoformat()
        if self.db is not None:
            try:
                await self.db.nali_interventions.update_one(
                    {"intervention_id": intervention_id},
                    {"$set": rec.model_dump()},
                    upsert=True,
                )
            except Exception:
                pass
        return {
            "intervention_id": rec.intervention_id,
            "status": rec.status.value,
            "reassessment_recommended": True,
            "target_skill_ids": rec.target_skill_ids,
        }

    # ─── SHARED STUDENT LEARNING CONTEXT & AGENT GUIDANCE ────────────────────

    async def build_shared_learning_context(
        self,
        student_email: str,
        path_id: str,
        step_id: Optional[str] = None,
        roadmap_data: Optional[Dict[str, Any]] = None,
        doc: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Single authenticated, path-version-aware Student Learning Context
        shared across Student Flow, NALI, SJTE, and Naavi Agent Flow.
        """
        s_email = student_email.lower().strip()
        policy = await nali_content_service.get_active_policy()
        now_dt = datetime.now(timezone.utc)
        now_iso = now_dt.isoformat()

        # 1. SJTE official progress (read-only)
        sjte_doc = None
        if self.progress_service is not None:
            sjte_doc = await self.progress_service.get_or_initialize_progress(
                path_id, roadmap_data=roadmap_data, student_email=s_email
            )
        path_version = sjte_doc.current_version_number if sjte_doc else 1
        steps = (roadmap_data or {}).get("steps") or []

        # Resolve target step (explicit step_id -> SJTE active/next step -> first step)
        clean_target = str(step_id).replace("step_", "").strip() if step_id else ""
        if not clean_target and sjte_doc:
            active_act = sjte_doc.navigation_state.current_position.active_activity
            if active_act and isinstance(active_act, dict):
                clean_target = str(active_act.get("activity_id") or "").replace("step_", "").strip()
            if not clean_target and sjte_doc.navigation_state.current_position.activities_ready_to_start:
                first_ready = sjte_doc.navigation_state.current_position.activities_ready_to_start[0]
                if isinstance(first_ready, dict):
                    clean_target = str(first_ready.get("activity_id") or "").replace("step_", "").strip()
        step_obj = next(
            (s for s in steps if str(s.get("step_id") or s.get("id")).replace("step_", "").strip() == clean_target),
            steps[0] if steps else {},
        )
        resolved_step_id = str(step_obj.get("step_id") or step_obj.get("id") or clean_target or "1").replace("step_", "").strip()
        canonical_step_id = str(step_obj.get("canonical_step_id") or resolved_step_id)
        step_title = step_obj.get("title") or f"Step {resolved_step_id}"
        step_desc = step_obj.get("description") or ""
        category = (doc or {}).get("category") or (doc or {}).get("content_category") or "academic"
        sub_segment = (doc or {}).get("sub_segment") or ""
        prof = (doc or {}).get("profile") or {}
        path_ctx = extract_path_context(doc)
        step_combined = f"{step_title} {step_desc}".strip()
        step_curr = str(step_obj.get("curriculum") or "").strip()
        if not step_curr or step_curr.lower() == "general":
            step_curr = (
                infer_curriculum(step_combined)
                if infer_curriculum(step_combined) != "General"
                else path_ctx["curriculum"]
            )
        step_grade = str(step_obj.get("grade") or "").strip()
        if not step_grade or step_grade.lower() == "general":
            step_grade = (
                infer_grade(step_combined)
                if infer_grade(step_combined) != "General"
                else path_ctx["grade"]
            )
        step_subj = str(step_obj.get("subject") or path_ctx["subject"] or "").strip()

        classification = self.classify_step(
            StepClassifyRequest(
                path_id=path_id,
                step_id=resolved_step_id,
                title=step_title,
                description=step_desc,
                category=category,
                sub_segment=sub_segment,
                curriculum=step_curr,
                grade=step_grade,
                subject=step_subj,
            )
        )

        # 2. Load student's mastery records (memory + DB)
        mastery_by_skill: Dict[str, Dict[str, Any]] = {}
        for (em, sid), rec in self._mastery.items():
            if em == s_email:
                mastery_by_skill[sid] = rec.model_dump()
        if self.db is not None:
            try:
                cursor = self.db.nali_skill_mastery.find({"student_email": s_email})
                for d in await cursor.to_list(length=200):
                    d.pop("_id", None)
                    mastery_by_skill.setdefault(d["skill_id"], d)
            except Exception:
                pass

        # 3. Load assessment & intervention history
        assessments: List[Dict[str, Any]] = [
            a.model_dump() for a in self._assessments.values()
            if a.student_email == s_email and a.path_id == path_id
        ]
        if not assessments and self.db is not None:
            try:
                cursor = self.db.nali_assessments.find({"student_email": s_email, "path_id": path_id}).sort("created_at", -1).limit(30)
                for d in await cursor.to_list(length=30):
                    d.pop("_id", None)
                    assessments.append(d)
            except Exception:
                pass

        interventions: List[Dict[str, Any]] = [
            i.model_dump() for i in self._interventions.values()
            if i.student_email == s_email and i.path_id == path_id
        ]
        if not interventions and self.db is not None:
            try:
                cursor = self.db.nali_interventions.find({"student_email": s_email, "path_id": path_id}).sort("created_at", -1).limit(30)
                for d in await cursor.to_list(length=30):
                    d.pop("_id", None)
                    interventions.append(d)
            except Exception:
                pass

        # 4. Classify every required skill + tracked skills into exact 6 states
        required_skills = list(classification.skill_ids)
        prereq_skills: List[str] = []
        for sid in required_skills:
            for anc in nali_content_service.get_prerequisite_ancestors(sid):
                if anc not in prereq_skills:
                    prereq_skills.append(anc)

        skill_states: List[Dict[str, Any]] = []
        identified_gaps: List[Dict[str, Any]] = []
        stale_evidence = False
        latest_assessed_at: Optional[str] = None

        all_relevant_sids = list(dict.fromkeys(required_skills + list(mastery_by_skill.keys())))
        for sid in all_relevant_sids:
            sk_node = nali_content_service._skills.get(sid)
            sk_name = sk_node.name if sk_node else sid
            m = mastery_by_skill.get(sid)
            if not m or m.get("evidence_count", 0) == 0:
                skill_states.append({
                    "skill_id": sid,
                    "skill_name": sk_name,
                    "state": "not_assessed",
                    "mastery_prob": None,
                    "confidence": 0.0,
                    "evidence_count": 0,
                    "required_threshold": policy.readiness_mastery_threshold,
                    "prerequisite_gaps": [],
                    "is_required_for_step": sid in required_skills,
                })
                continue

            ev_cnt = int(m.get("evidence_count", 0))
            p_last = float(m.get("last_assessed_mastery") if m.get("last_assessed_mastery") is not None else m.get("mastery_prob", 0.3))
            m_prob, days_elapsed, decay_applied = _compute_effective_mastery(m, policy, now_dt)
            conf = float(m.get("confidence", 0.0))
            last_at = m.get("last_assessed_at")
            ret_due = m.get("retention_due_at")
            if last_at and (latest_assessed_at is None or last_at > latest_assessed_at):
                latest_assessed_at = last_at

            is_stale_item = False
            if last_at:
                try:
                    dt_last = datetime.fromisoformat(last_at.replace("Z", "+00:00"))
                    if (now_dt - dt_last).days >= 14:
                        is_stale_item = True
                        stale_evidence = True
                except Exception:
                    pass

            if ret_due and ret_due <= now_iso and (p_last >= policy.readiness_mastery_threshold or m_prob < policy.readiness_mastery_threshold):
                state_lbl = "retention_needs_reinforcement"
            elif m_prob >= policy.readiness_mastery_threshold and conf >= policy.readiness_confidence_threshold:
                state_lbl = "mastered"
            elif ev_cnt < 2 and m_prob >= 0.55:
                state_lbl = "insufficient_evidence"
            elif m_prob < 0.65:
                state_lbl = "needs_improvement"
            else:
                state_lbl = "in_progress"

            anc_gaps = [
                anc for anc in nali_content_service.get_prerequisite_ancestors(sid)
                if mastery_by_skill.get(anc, {}).get("mastery_prob", 1.0) < 0.65
            ]
            active_mis = list(m.get("active_misconceptions") or [])
            resolved_mis = list(m.get("resolved_misconceptions") or [])
            entry = {
                "skill_id": sid,
                "skill_name": sk_name,
                "state": state_lbl,
                "mastery_prob": m_prob,
                "effective_mastery": m_prob,
                "last_assessed_mastery": p_last,
                "days_since_last_assessment": days_elapsed,
                "retention_decay_applied": decay_applied,
                "confidence": conf,
                "evidence_count": ev_cnt,
                "required_threshold": policy.readiness_mastery_threshold,
                "prerequisite_gaps": anc_gaps,
                "active_misconceptions": active_mis,
                "resolved_misconceptions": resolved_mis,
                "gap_reappearance_count": int(m.get("gap_reappearance_count", 0)),
                "state_history": list(m.get("state_history") or []),
                "last_assessed_at": last_at,
                "retention_due_at": ret_due,
                "stale_evidence": is_stale_item,
                "is_required_for_step": sid in required_skills,
            }
            skill_states.append(entry)
            if state_lbl in ("needs_improvement", "retention_needs_reinforcement"):
                identified_gaps.append({
                    "skill_id": sid,
                    "skill_name": sk_name,
                    "current_mastery": m_prob,
                    "required_threshold": policy.readiness_mastery_threshold,
                    "gap_status": state_lbl,
                    "evidence_supporting": f"{ev_cnt} attempt(s), confidence {round(conf * 100)}%",
                    "prerequisite_gaps": anc_gaps,
                    "active_misconceptions": [x for x in active_mis if x.get("confirmed")],
                    "stale_evidence": is_stale_item,
                })

        # Check stale path version in assessments
        if any(a.get("path_version") != path_version for a in assessments):
            stale_evidence = True

        # 5. Latest SJTE evidence for this step
        latest_evidence: List[Dict[str, Any]] = []
        if sjte_doc and resolved_step_id in sjte_doc.activities_progress:
            act_rec = sjte_doc.activities_progress[resolved_step_id]
            latest_evidence = [e.model_dump() for e in (act_rec.uploaded_evidence or [])[-5:]]

        # 6. Build SJTE & NALI progress summaries
        nav = sjte_doc.navigation_state if sjte_doc else None
        sjte_official = {
            "overall_progress_percentage": nav.current_position.overall_progress_percentage if nav else 0.0,
            "verified_progress_percentage": nav.current_position.verified_progress_percentage if nav else 0.0,
            "schedule_health_status": nav.current_position.schedule_health_status if nav else "ON_TRACK",
            "eta_status": nav.future_position.eta_status if nav else "unavailable",
            "current_academic_phase": nav.current_position.current_academic_phase if nav else "",
        }

        assessed_vals = [s["mastery_prob"] for s in skill_states if s["mastery_prob"] is not None]
        nali_progress = {
            "tracked_skills": len(assessed_vals),
            "average_mastery": round(sum(assessed_vals) / len(assessed_vals), 3) if assessed_vals else None,
            "mastered_count": sum(1 for s in skill_states if s["state"] == "mastered"),
            "in_progress_count": sum(1 for s in skill_states if s["state"] == "in_progress"),
            "needs_improvement_count": sum(1 for s in skill_states if s["state"] == "needs_improvement"),
            "insufficient_evidence_count": sum(1 for s in skill_states if s["state"] == "insufficient_evidence"),
            "not_assessed_count": sum(1 for s in skill_states if s["state"] == "not_assessed"),
            "retention_due_count": sum(1 for s in skill_states if s["state"] == "retention_needs_reinforcement"),
        }

        completed_intvs = [i for i in interventions if i.get("status") == InterventionStatus.COMPLETED.value]
        incomplete_intvs = [i for i in interventions if i.get("status") != InterventionStatus.COMPLETED.value]
        reassessments = [a for a in assessments if a.get("mode") == AssessmentMode.REASSESSMENT.value and a.get("status") == AssessmentStatus.COMPLETED.value]

        # Reassessment required if there is a completed intervention with no subsequent completed reassessment
        reassessment_required = False
        if completed_intvs:
            latest_intv_at = max((i.get("completed_at") or i.get("created_at") or "") for i in completed_intvs)
            latest_re_at = max(((r.get("completed_at") or r.get("created_at") or "") for r in reassessments), default="")
            if latest_intv_at > latest_re_at:
                reassessment_required = True

        active_reassess_sids = {
            sid
            for a in assessments
            if a.get("mode") == AssessmentMode.REASSESSMENT.value
            and a.get("status") == AssessmentStatus.IN_PROGRESS.value
            and (_parse_utc_dt(a.get("expires_at")) is None or _parse_utc_dt(a.get("expires_at")) > now_dt)
            for sid in (a.get("target_skill_ids") or [])
        }
        retention_recommendations = []
        for s in skill_states:
            if s["state"] == "retention_needs_reinforcement" or (
                s.get("retention_decay_applied") and (s.get("effective_mastery") or 0.0) < policy.readiness_mastery_threshold
            ):
                dep_cnt = sum(
                    1 for sk in nali_content_service._skills.values()
                    if s["skill_id"] in (sk.prerequisite_skill_ids or [])
                )
                stab = max(1.0, float((mastery_by_skill.get(s["skill_id"]) or {}).get("stability_days", 14.0)))
                overdue_ratio = (s.get("days_since_last_assessment") or 0.0) / stab
                deficit = max(0.0, policy.readiness_mastery_threshold - (s.get("effective_mastery") or 0.0))
                prio = round((2.0 if s.get("is_required_for_step") else 0.0) + dep_cnt * 0.5 + overdue_ratio + deficit * 2.0, 3)
                retention_recommendations.append({
                    "skill_id": s["skill_id"],
                    "skill_name": s["skill_name"],
                    "effective_mastery": s.get("effective_mastery"),
                    "last_assessed_mastery": s.get("last_assessed_mastery"),
                    "days_since_last_assessment": s.get("days_since_last_assessment"),
                    "priority_score": prio,
                    "pending_reassessment_exists": s["skill_id"] in active_reassess_sids,
                })
        retention_recommendations.sort(key=lambda r: r["priority_score"], reverse=True)
        gap_reappearance_history = [
            {
                "skill_id": s["skill_id"],
                "skill_name": s["skill_name"],
                "gap_reappearance_count": s.get("gap_reappearance_count", 0),
                "state_history": s.get("state_history", []),
            }
            for s in skill_states
            if (s.get("gap_reappearance_count") or 0) > 0 or s.get("state_history")
        ]

        return {
            "student_email": s_email,
            "path_id": path_id,
            "path_version": path_version,
            "canonical_step_id": canonical_step_id,
            "retention_recommendations": retention_recommendations,
            "gap_reappearance_history": gap_reappearance_history,
            "current_step": {
                "step_id": resolved_step_id,
                "title": step_title,
                "description": step_desc,
                "step_intelligence_type": classification.step_intelligence_type.value,
                "assessment_enabled": classification.assessment_enabled,
                "mastery_scoring_enabled": classification.mastery_scoring_enabled,
                "curriculum": classification.resolved_curriculum,
                "grade": classification.resolved_grade,
                "subject": classification.resolved_subject,
                "learning_objectives": classification.learning_objective_ids,
                "required_skills": required_skills,
                "prerequisite_skills": prereq_skills,
            },
            "skill_states": skill_states,
            "identified_skill_gaps": identified_gaps,
            "assessment_history": assessments[:10],
            "interventions": {
                "assigned_count": len(interventions),
                "completed_count": len(completed_intvs),
                "incomplete_count": len(incomplete_intvs),
                "incomplete": incomplete_intvs[:5],
                "completed": completed_intvs[:5],
                "reassessment_required": reassessment_required,
                "reassessment_results": reassessments[:5],
            },
            "latest_learning_evidence": latest_evidence,
            "sjte_official_progress": sjte_official,
            "nali_learning_progress": nali_progress,
            "last_updated_at": now_iso,
            "data_freshness": "stale" if stale_evidence else ("no_history" if not assessed_vals else "fresh"),
        }

    async def generate_agent_guidance(
        self,
        student_email: str,
        path_id: str,
        step_id: Optional[str] = None,
        question: str = "",
        roadmap_data: Optional[Dict[str, Any]] = None,
        doc: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Retrieves the latest Shared Student Learning Context and synthesizes
        evidence-grounded Naavi Agent Guidance without inventing mastery scores.
        """
        ctx = await self.build_shared_learning_context(
            student_email=student_email,
            path_id=path_id,
            step_id=step_id,
            roadmap_data=roadmap_data,
            doc=doc,
        )
        cur_step = ctx["current_step"]
        step_type = cur_step["step_intelligence_type"]
        gaps = ctx["identified_skill_gaps"]
        intv_info = ctx["interventions"]
        skill_states = ctx["skill_states"]
        unassessed = [s for s in skill_states if s["state"] == "not_assessed" and s["is_required_for_step"]]
        insufficient = [s for s in skill_states if s["state"] == "insufficient_evidence"]

        marketplace_recs: List[Dict[str, Any]] = []
        if not cur_step["assessment_enabled"]:
            if step_type == "non_academic_counselling":
                next_action_type = "wellbeing_support"
                recommended_action = f"Continue personal reflection & counsellor guidance for '{cur_step['title']}'"
                why = "This is a non-academic counselling milestone. Academic mastery scoring and quizzes are disabled to protect privacy."
                practice_action = "Log private reflection or schedule counsellor check-in"
                expected_evidence = "Student self-attestation or counsellor check-in"
            else:
                next_action_type = "milestone_evidence"
                recommended_action = f"Complete & upload official documentation for '{cur_step['title']}'"
                why = f"Classified as '{step_type.replace('_', ' ')}'. Verified via document/admin review rather than an academic quiz."
                practice_action = "Upload supporting document in SJTE"
                expected_evidence = "Official document or receipt verified by Admin"
        elif intv_info["reassessment_required"]:
            next_action_type = "reassessment"
            recommended_action = f"Complete NALI Reassessment for '{cur_step['title']}'"
            why = "You completed a remediation intervention. Reassessment is required to measure actual mastery improvement and update SJTE evidence."
            practice_action = "Start NALI Reassessment"
            expected_evidence = "Post-intervention reassessment score >= 75% mastery"
        elif intv_info["incomplete_count"] > 0:
            top_intv = intv_info["incomplete"][0]
            next_action_type = "complete_intervention"
            recommended_action = f"Finish active remediation plan ({len(top_intv.get('plan_steps', []))} steps) for {', '.join(top_intv.get('target_skill_ids', []))}"
            why = "An intervention is already assigned for your diagnosed skill gaps. Completing it prepares you for reassessment."
            marketplace_recs = top_intv.get("marketplace_recommendations") or []
            practice_action = "Resume Personalized Intervention"
            expected_evidence = "Intervention completion followed by reassessment"
        elif gaps:
            top_gap = gaps[0]
            prereq_note = (
                f" Underlying prerequisite gap(s): {', '.join(top_gap['prerequisite_gaps'])}."
                if top_gap.get("prerequisite_gaps")
                else ""
            )
            next_action_type = "remediate_gap"
            recommended_action = f"Remediate '{top_gap['skill_name']}' (current mastery: {round(top_gap['current_mastery'] * 100)}%)"
            why = f"Diagnostic evidence ({top_gap['evidence_supporting']}) shows mastery below {round(top_gap['required_threshold'] * 100)}%.{prereq_note}"
            practice_action = "Generate Personalized Intervention & Practice"
            expected_evidence = "Targeted practice + reassessment raising mastery >= 75%"
            # Fetch fresh gap-matched Marketplace resources
            if intv_info["incomplete_count"] == 0:
                intv_preview = await self.generate_intervention(
                    student_email=ctx["student_email"],
                    req=InterventionGenerateRequest(
                        path_id=path_id,
                        canonical_step_id=cur_step["step_id"],
                        gap_skill_ids=[g["skill_id"] for g in gaps[:3]],
                        budget_tier="free",
                        preferred_format="interactive_practice",
                        idempotency_key=f"agent_auto_{path_id}_{cur_step['step_id']}_{len(ctx['assessment_history'])}",
                    ),
                    step_title=cur_step["title"],
                    curriculum=cur_step["curriculum"],
                    grade=cur_step["grade"],
                    subject=cur_step["subject"],
                )
                marketplace_recs = intv_preview.get("marketplace_recommendations") or []
        elif ctx["data_freshness"] == "stale":
            next_action_type = "refresh_diagnostic"
            recommended_action = f"Refresh NALI diagnostic for '{cur_step['title']}'"
            why = "Existing assessment evidence is stale (>14 days old or from an earlier path version)."
            practice_action = "Start Fresh Diagnostic"
            expected_evidence = "Updated diagnostic assessment synced to SJTE"
        elif unassessed or insufficient:
            target_names = ", ".join(s["skill_name"] for s in (unassessed + insufficient)[:2])
            next_action_type = "start_diagnostic"
            recommended_action = f"Take NALI Diagnostic for '{target_names}'"
            why = "No prior failure was detected; these required skills simply have not been assessed with enough evidence yet."
            practice_action = "Start Diagnostic Assessment"
            expected_evidence = "Completed diagnostic updating BKT mastery & SJTE evidence"
        else:
            next_action_type = "advance_step"
            recommended_action = f"All required skills for '{cur_step['title']}' are mastered — submit/advance in SJTE"
            why = "NALI readiness is verified across all step skills. Proceed to mark milestone or await Admin verification in SJTE."
            practice_action = "Optional Spaced Retention Check"
            expected_evidence = "SJTE step completion & Admin verification"

        return {
            "A_current_learning_context": {
                "path_id": ctx["path_id"],
                "path_version": ctx["path_version"],
                "current_step": cur_step,
                "sjte_official_progress": ctx["sjte_official_progress"],
                "data_freshness": ctx["data_freshness"],
                "last_updated_at": ctx["last_updated_at"],
            },
            "B_skill_gap_analysis": gaps,
            "C_learning_progress": {
                **ctx["nali_learning_progress"],
                "skills_by_state": skill_states,
                "interventions": intv_info,
                "latest_learning_evidence": ctx["latest_learning_evidence"],
            },
            "D_agent_guidance": {
                "question_asked": question or "What should I improve next?",
                "next_action_type": next_action_type,
                "recommended_action": recommended_action,
                "why_recommended": why,
                "marketplace_resources": marketplace_recs,
                "practice_or_reassessment_action": practice_action,
                "expected_evidence_of_improvement": expected_evidence,
            },
        }

    # ─── P7-C: IRT / DINA CALIBRATION READINESS & QUESTION QUALITY ───────────

    async def _collect_valid_attempts(self) -> List[Dict[str, Any]]:
        seen_ids: Set[str] = set()
        rows: List[Dict[str, Any]] = []
        for a in self._attempts:
            if a.attempt_id not in seen_ids:
                seen_ids.add(a.attempt_id)
                rows.append(a.model_dump())
        if self.db is not None:
            try:
                cursor = self.db.nali_attempt_history.find({}).limit(5000)
                for d in await cursor.to_list(length=5000):
                    d.pop("_id", None)
                    aid = d.get("attempt_id")
                    if aid and aid not in seen_ids:
                        seen_ids.add(aid)
                        rows.append(d)
            except Exception:
                pass
        return [r for r in rows if r.get("is_valid_attempt", True)]

    async def evaluate_question_calibration(
        self,
        question_id: str,
        policy: Optional[NALIPolicyConfig] = None,
        all_attempts: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        q = nali_content_service._questions.get(question_id)
        if not q:
            raise KeyError(f"Question '{question_id}' not found")
        pol = policy or await nali_content_service.get_active_policy()
        valid_all = all_attempts if all_attempts is not None else await self._collect_valid_attempts()

        # Deduplicate per (student_email, assessment_id, question_id) to prevent repeat inflation
        seen_keys: Set[Tuple[str, str, str]] = set()
        item_atts: List[Dict[str, Any]] = []
        student_scores: Dict[str, List[float]] = {}
        for att in valid_all:
            em = (att.get("student_email") or "").lower().strip()
            student_scores.setdefault(em, []).append(1.0 if att.get("is_correct") else 0.0)
            if att.get("question_id") == question_id:
                k = (em, att.get("assessment_id", ""), question_id)
                if k not in seen_keys:
                    seen_keys.add(k)
                    item_atts.append(att)

        resp_cnt = len(item_atts)
        distinct_students = len({(a.get("student_email") or "").lower().strip() for a in item_atts})
        distractor_counts: Dict[str, int] = {}
        for a in item_atts:
            if not a.get("is_correct"):
                opt = (a.get("distractor_selected") or a.get("selected_option") or "").strip()
                if opt:
                    distractor_counts[opt] = distractor_counts.get(opt, 0) + 1

        p_val: Optional[float] = None
        diff_est: Optional[float] = None
        disc_est: Optional[float] = None
        if resp_cnt > 0:
            p_val = round(sum(1.0 for a in item_atts if a.get("is_correct")) / resp_cnt, 4)
            diff_est = round(1.0 - p_val, 4)
            q.difficulty_estimate = diff_est

        # Empirical point-biserial discrimination when >= 2 responses and variance exists
        if resp_cnt >= 2 and p_val is not None and 0.0 < p_val < 1.0:
            xs = [1.0 if a.get("is_correct") else 0.0 for a in item_atts]
            ys = [
                sum(student_scores[(a.get("student_email") or "").lower().strip()])
                / max(1, len(student_scores[(a.get("student_email") or "").lower().strip()]))
                for a in item_atts
            ]
            mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
            cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
            vx = sum((x - mx) ** 2 for x in xs)
            vy = sum((y - my) ** 2 for y in ys)
            if vx > 0 and vy > 0:
                disc_est = round(max(-1.0, min(1.0, cov / math.sqrt(vx * vy))), 4)
                q.discrimination_estimate = disc_est

        # Strict calibration eligibility safeguards
        reasons: List[str] = []
        min_resp = int(getattr(pol, "irt_min_responses_per_item", 100))
        min_stud = int(getattr(pol, "irt_min_distinct_students", 30))
        min_p = float(getattr(pol, "irt_min_p_value", 0.05))
        max_p = float(getattr(pol, "irt_max_p_value", 0.95))

        if resp_cnt < min_resp:
            reasons.append(f"insufficient_responses ({resp_cnt} < {min_resp})")
        if distinct_students < min_stud:
            reasons.append(f"narrow_cohort_diversity ({distinct_students} < {min_stud} distinct students)")
        if p_val is None or p_val < min_p or p_val > max_p:
            reasons.append(f"extreme_p_value ({p_val} outside [{min_p}, {max_p}])")
        if disc_est is None or disc_est < 0.15:
            reasons.append(f"low_or_unverified_discrimination ({disc_est} < 0.15)")

        prev_cal_sig = (
            q.calibration_status,
            q.quality_status,
            q.irt_a,
            q.irt_b,
            q.difficulty_estimate,
            q.discrimination_estimate,
        )
        eligible = len(reasons) == 0
        if eligible and p_val is not None and disc_est is not None:
            q.irt_b = round(max(-3.5, min(3.5, math.log((1.0 - p_val) / p_val))), 4)
            q.irt_a = round(max(0.25, min(2.5, 0.5 + disc_est * 2.0)), 4)
            q.calibration_status = "calibrated"
            q.calibration_version = "2pl_empirical_v1"
            q.last_calibrated_at = datetime.now(timezone.utc).isoformat()
        else:
            q.irt_a = None
            q.irt_b = None
            q.calibration_status = (
                "unstable"
                if (resp_cnt >= min_resp and distinct_students >= min_stud)
                else ("insufficient_data" if resp_cnt > 0 else "uncalibrated")
            )

        if resp_cnt >= 20 and disc_est is not None and disc_est < 0.0:
            q.quality_status = "flagged_low_quality"

        new_cal_sig = (
            q.calibration_status,
            q.quality_status,
            q.irt_a,
            q.irt_b,
            q.difficulty_estimate,
            q.discrimination_estimate,
        )
        if resp_cnt > 0 and new_cal_sig != prev_cal_sig:
            await self._persist_question_calibration(q)
        dina_eligible = len(q.skill_ids) > 1 and eligible
        return {
            "question_id": question_id,
            "valid_response_count": resp_cnt,
            "distinct_students": distinct_students,
            "p_value": p_val,
            "difficulty_estimate": diff_est,
            "discrimination_estimate": disc_est,
            "distractor_effectiveness": distractor_counts,
            "irt_eligible": eligible,
            "calibration_status": q.calibration_status,
            "irt_a": q.irt_a,
            "irt_b": q.irt_b,
            "calibration_version": q.calibration_version,
            "last_calibrated_at": q.last_calibrated_at,
            "ineligibility_reasons": reasons,
            "fallback_model": "bkt_staircase_v1" if not eligible else "2pl_empirical_v1",
            "dina_active": dina_eligible,
            "dina_reason": "multi_skill_calibrated" if dina_eligible else "single_skill_q_matrix_or_insufficient_data",
            "quality_status": q.quality_status,
            "exposure_count": int(getattr(q, "exposure_count", 0) or 0),
        }

    async def run_calibration_audit(
        self,
        curriculum: Optional[str] = None,
        subject: Optional[str] = None,
    ) -> Dict[str, Any]:
        pol = await nali_content_service.get_active_policy()
        all_atts = await self._collect_valid_attempts()
        items = []
        for qid, q in nali_content_service._questions.items():
            if curriculum and q.curriculum.lower() != curriculum.lower():
                continue
            if subject and q.subject.lower() != subject.lower():
                continue
            items.append(await self.evaluate_question_calibration(qid, policy=pol, all_attempts=all_atts))

        calibrated = [i for i in items if i["irt_eligible"]]
        return {
            "total_evaluated": len(items),
            "irt_calibrated_count": len(calibrated),
            "irt_active": len(calibrated) > 0,
            "dina_active": any(i["dina_active"] for i in items),
            "uncalibrated_fallback": "bkt_staircase_v1",
            "thresholds": {
                "min_responses": pol.irt_min_responses_per_item,
                "min_distinct_students": pol.irt_min_distinct_students,
                "p_value_range": [pol.irt_min_p_value, pol.irt_max_p_value],
                "min_discrimination": 0.15,
            },
            "items": items,
        }

    async def audit_question_bank_quality(self) -> Dict[str, Any]:
        pol = await nali_content_service.get_active_policy()
        soft_cap = int(getattr(pol, "irt_max_exposure_soft_cap", 50))
        qs = list(nali_content_service._questions.values())
        diff_dist = {"easy": 0, "medium": 0, "hard": 0}
        prompt_map: Dict[str, List[str]] = {}
        overexposed: List[str] = []
        low_quality: List[str] = []
        missing_explanations: List[str] = []
        missing_distractors: List[str] = []

        for q in qs:
            t = q.difficulty_tier.value if hasattr(q.difficulty_tier, "value") else str(q.difficulty_tier)
            diff_dist[t] = diff_dist.get(t, 0) + 1
            norm_p = " ".join((q.prompt or "").lower().split())
            prompt_map.setdefault(norm_p, []).append(q.question_id)
            if int(getattr(q, "exposure_count", 0) or 0) > soft_cap:
                overexposed.append(q.question_id)
            if getattr(q, "quality_status", "verified") == "flagged_low_quality":
                low_quality.append(q.question_id)
            if not (q.explanation or "").strip():
                missing_explanations.append(q.question_id)
            if not q.distractor_error_codes:
                missing_distractors.append(q.question_id)

        duplicates = [qids for qids in prompt_map.values() if len(qids) > 1]
        return {
            "total_questions": len(qs),
            "difficulty_distribution": diff_dist,
            "duplicate_prompt_groups": duplicates,
            "overexposed_questions": overexposed,
            "flagged_low_quality": low_quality,
            "missing_explanations": missing_explanations,
            "missing_distractor_error_codes": missing_distractors,
        }

    async def get_student_holistic_gaps(
        self,
        student_email: str,
        resolve_roadmap_fn=None,
    ) -> Dict[str, Any]:
        """
        Combines NALI mastery/gaps/misconceptions with the student's actual
        SJTE completed/active steps, journey events, and Marketplace resources.
        Strictly excludes non_academic paths/records.
        """
        import asyncio, time
        s_email = student_email.lower().strip()
        cached = self._holistic_cache.get(s_email)
        if cached and (time.monotonic() - cached[0]) < 15.0:
            return cached[1]

        progs: List[Dict[str, Any]] = []
        events: List[Dict[str, Any]] = []
        interventions: List[Dict[str, Any]] = []
        assessments: List[Dict[str, Any]] = []

        attempts: List[Dict[str, Any]] = []
        reflections: List[Dict[str, Any]] = []

        if self.db is not None:
            async def _q_progs():
                try:
                    proj = {"_id": 0, "path_id": 1, "student_email": 1, "navigation_state.current_position": 1, "activities_progress": 1}
                    return await self.db.student_progress.find({"student_email": s_email}, proj).to_list(length=10)
                except Exception:
                    return []

            async def _q_events():
                try:
                    proj = {"_id": 0, "event_type": 1, "activity_id": 1, "created_at": 1}
                    return await self.db.journey_events.find({"student_email": s_email}, proj).sort("created_at", -1).limit(10).to_list(length=10)
                except Exception:
                    return []

            async def _q_intvs():
                try:
                    return await self.db.nali_interventions.find({"student_email": s_email}, {"_id": 0}).sort("created_at", -1).limit(30).to_list(length=30)
                except Exception:
                    return []

            async def _q_assess():
                try:
                    proj = {
                        "_id": 0, "assessment_id": 1, "path_id": 1, "activity_id": 1,
                        "canonical_step_id": 1, "mode": 1, "status": 1, "curriculum": 1,
                        "grade": 1, "subject": 1, "answered_question_ids": 1,
                        "started_at": 1, "completed_at": 1,
                    }
                    return await self.db.nali_assessments.find({"student_email": s_email}, proj).sort("started_at", -1).limit(50).to_list(length=50)
                except Exception:
                    return []

            async def _q_attempts():
                try:
                    proj = {"_id": 0, "assessment_id": 1, "is_correct": 1}
                    return await self.db.nali_attempt_history.find({"student_email": s_email}, proj).limit(200).to_list(length=200)
                except Exception:
                    return []

            async def _q_reflections():
                try:
                    proj = {"_id": 0, "canonical_step_id": 1, "learning_delta": 1, "outcome_classification": 1, "created_at": 1}
                    return await self.db.nali_reflection_records.find({"student_email": s_email}, proj).sort("created_at", -1).limit(30).to_list(length=30)
                except Exception:
                    return []

            summary, progs, events, interventions, assessments, attempts, reflections = await asyncio.gather(
                self.get_mastery_summary(s_email, "mentor_view"),
                _q_progs(), _q_events(), _q_intvs(), _q_assess(), _q_attempts(), _q_reflections(),
            )
        else:
            summary = await self.get_mastery_summary(s_email, "mentor_view")
            if self.progress_service is not None:
                for doc in self.progress_service._memory_store.values():
                    if (doc.student_email or "").lower().strip() == s_email:
                        progs.append(doc.model_dump())
                for ev_list in self.progress_service._memory_events.values():
                    for ev in ev_list:
                        if (ev.student_email or "").lower().strip() == s_email:
                            events.append(ev.model_dump())
            interventions = [i.model_dump() for i in self._interventions.values() if i.student_email == s_email]
            assessments = [a.model_dump() for a in self._assessments.values() if a.student_email == s_email]

        assessed_skill_map = {s["skill_id"]: s for s in (summary.get("skills") or [])}

        assigned_paths: List[Dict[str, Any]] = []
        completed_steps: List[Dict[str, Any]] = []
        active_steps: List[Dict[str, Any]] = []
        unassessed_step_skills: Dict[str, Dict[str, Any]] = {}
        marketplace_used: List[Dict[str, Any]] = []
        seen_mp_names: Set[str] = set()

        for intv in interventions:
            for mr in (intv.get("marketplace_recommendations") or []):
                nm = str(mr.get("name") or mr.get("title") or "").strip()
                if nm and nm.lower() not in seen_mp_names:
                    seen_mp_names.add(nm.lower())
                    marketplace_used.append({
                        "name": nm,
                        "source": "NALI Intervention",
                        "tier": mr.get("view") or "free",
                    })

        for prog in progs:
            pid = str(prog.get("path_id") or "")
            base_pid = pid.split("::")[0]
            doc, roadmap = (None, None)
            if base_pid:
                rm_cached = self._roadmap_meta_cache.get(base_pid)
                if rm_cached and (time.monotonic() - rm_cached[0]) < 60.0:
                    doc, roadmap = rm_cached[1]
                elif self.db is not None:
                    try:
                        from bson import ObjectId
                        q_filter = {"_id": ObjectId(base_pid)} if ObjectId.is_valid(base_pid) else {"path_id": base_pid}
                        light_proj = {
                            "_id": 0, "path_id": 1, "target_goal": 1, "category": 1, "content_category": 1,
                            "current_position": 1, "profile": 1,
                            "roadmap_data.path_title": 1,
                            "roadmap_data.steps.step_id": 1, "roadmap_data.steps.id": 1,
                            "roadmap_data.steps.title": 1, "roadmap_data.steps.curriculum": 1,
                            "roadmap_data.steps.grade": 1, "roadmap_data.steps.subject": 1,
                            "roadmap_data.steps.macro_view.marketplace": 1,
                        }
                        d_raw = await self.db.published_paths.find_one(q_filter, light_proj)
                        if d_raw:
                            doc, roadmap = d_raw, d_raw.get("roadmap_data")
                            self._roadmap_meta_cache[base_pid] = (time.monotonic(), (doc, roadmap))
                    except Exception:
                        pass
                if doc is None and resolve_roadmap_fn:
                    try:
                        doc, roadmap = await resolve_roadmap_fn(base_pid)
                        self._roadmap_meta_cache[base_pid] = (time.monotonic(), (doc, roadmap))
                    except Exception:
                        doc, roadmap = (None, None)
            cat = str((doc or {}).get("category") or (doc or {}).get("content_category") or "academic").lower()
            if cat == "non_academic":
                continue

            nav = (prog.get("navigation_state") or {}).get("current_position") or {}
            path_title = (roadmap or {}).get("path_title") or (doc or {}).get("target_goal") or base_pid
            path_ctx = extract_path_context(doc)
            steps = (roadmap or {}).get("steps") or []
            step_by_id = {
                str(s.get("step_id") or s.get("id") or "").replace("step_", "").strip(): s
                for s in steps
            }

            acts = prog.get("activities_progress") or {}
            comp_cnt = 0
            ver_cnt = 0
            inp_cnt = 0
            ev_cnt = 0
            candidate_steps: List[Tuple[str, Dict[str, Any], Dict[str, Any]]] = []

            for act_id, act in acts.items():
                st_val = str(act.get("status") or "").upper()
                ev_list = act.get("uploaded_evidence") or []
                ev_cnt += len(ev_list)
                if st_val in ("COMPLETED", "VERIFIED"):
                    comp_cnt += 1
                    if act.get("verified_by_counselor") or st_val == "VERIFIED":
                        ver_cnt += 1
                elif st_val == "IN_PROGRESS":
                    inp_cnt += 1

                clean_id = str(act.get("activity_id") or act_id).replace("step_", "").strip()
                step_meta = step_by_id.get(clean_id) or {}
                if st_val in ("COMPLETED", "VERIFIED", "IN_PROGRESS", "READY_TO_START"):
                    candidate_steps.append((st_val, act, step_meta))

            assigned_paths.append({
                "path_id": pid,
                "path_title": path_title,
                "curriculum": path_ctx.get("curriculum") or "General",
                "grade": path_ctx.get("grade") or "General",
                "overall_progress_percentage": round(float(nav.get("overall_progress_percentage") or 0.0), 1),
                "verified_progress_percentage": round(float(nav.get("verified_progress_percentage") or 0.0), 1),
                "schedule_health_status": nav.get("schedule_health_status") or "ON_TRACK",
                "completed_steps_count": comp_cnt,
                "verified_steps_count": ver_cnt,
                "in_progress_steps_count": inp_cnt,
                "evidence_uploaded_count": ev_cnt,
            })

            # Prioritize completed & in-progress steps first, up to 30 per path for full Admin visibility
            candidate_steps.sort(key=lambda x: 0 if x[0] in ("COMPLETED", "VERIFIED") else (1 if x[0] == "IN_PROGRESS" else 2))
            for st_val, act, step_meta in candidate_steps[:30]:
                clean_id = str(act.get("activity_id") or "").replace("step_", "").strip()
                s_title = step_meta.get("title") or act.get("title") or f"Step {clean_id}"
                s_desc = step_meta.get("description") or ""
                cls = self.classify_step(
                    StepClassifyRequest(
                        path_id=base_pid,
                        step_id=clean_id or "1",
                        title=s_title,
                        description=s_desc,
                        category=cat,
                        curriculum=str(step_meta.get("curriculum") or path_ctx.get("curriculum") or ""),
                        grade=str(step_meta.get("grade") or path_ctx.get("grade") or ""),
                        subject=str(step_meta.get("subject") or path_ctx.get("subject") or ""),
                    )
                )
                step_entry = {
                    "step_id": clean_id,
                    "title": s_title,
                    "status": st_val,
                    "step_type": cls.step_intelligence_type.value,
                    "skill_ids": cls.skill_ids,
                    "verified": bool(act.get("verified_by_counselor") or st_val == "VERIFIED"),
                    "evidence_count": len(act.get("uploaded_evidence") or []),
                }
                if st_val in ("COMPLETED", "VERIFIED"):
                    completed_steps.append(step_entry)
                else:
                    active_steps.append(step_entry)

                if cls.assessment_enabled and cls.skill_ids:
                    for sid in cls.skill_ids:
                        if sid not in assessed_skill_map and sid not in unassessed_step_skills:
                            sk_node = nali_content_service._skills.get(sid)
                            unassessed_step_skills[sid] = {
                                "skill_id": sid,
                                "skill_name": sk_node.name if sk_node else sid,
                                "from_step_id": clean_id,
                                "from_step_title": s_title,
                                "step_status": st_val,
                                "curriculum": cls.resolved_curriculum,
                                "grade": cls.resolved_grade,
                                "subject": cls.resolved_subject,
                                "reason": (
                                    "Step completed in SJTE without NALI diagnostic verification"
                                    if st_val in ("COMPLETED", "VERIFIED")
                                    else "Active/upcoming step skill pending NALI diagnostic"
                                ),
                            }

                # Extract Marketplace resources attached to completed/active step
                if st_val in ("COMPLETED", "VERIFIED", "IN_PROGRESS"):
                    for view_k in ("macro_view", "micro_view", "nano_view"):
                        vmp = (step_meta.get(view_k) or {}).get("marketplace")
                        if isinstance(vmp, list):
                            for mr in vmp[:3]:
                                nm = str(mr.get("name") or mr.get("title") or "").strip()
                                if nm and nm.lower() not in seen_mp_names:
                                    seen_mp_names.add(nm.lower())
                                    marketplace_used.append({"name": nm, "source": f"Step {clean_id} ({view_k})", "tier": view_k.split("_")[0]})
                        elif isinstance(vmp, dict):
                            for cat_arr in vmp.values():
                                if isinstance(cat_arr, list):
                                    for mr in cat_arr[:2]:
                                        nm = str(mr.get("name") or mr.get("title") or "").strip()
                                        if nm and nm.lower() not in seen_mp_names:
                                            seen_mp_names.add(nm.lower())
                                            marketplace_used.append({"name": nm, "source": f"Step {clean_id} ({view_k})", "tier": view_k.split("_")[0]})

        # Build per-step diagnostics from ACTUAL student assessments, study plans, and reflections
        all_step_titles: Dict[str, str] = {}
        for p_item in progs:
            base_p = str(p_item.get("path_id") or "").split("::", 1)[0].strip()
            cached_rm = self._roadmap_meta_cache.get(base_p)
            rm_data = cached_rm[1][1] if cached_rm and cached_rm[1] else None
            for s in ((rm_data or {}).get("steps") or []):
                for k_fld in (s.get("step_id"), s.get("id"), s.get("_id")):
                    if k_fld:
                        k_str = str(k_fld).replace("step_", "").strip()
                        all_step_titles[k_str] = s.get("title") or all_step_titles.get(k_str, "")

        # Also resolve step titles for any assessed path_id not in progs
        for a in assessments:
            base_p = str(a.get("path_id") or "").split("::", 1)[0].strip()
            sid_raw = str(a.get("canonical_step_id") or a.get("activity_id") or "").replace("step_", "").strip()
            if base_p and sid_raw and sid_raw not in all_step_titles:
                cached_rm = self._roadmap_meta_cache.get(base_p)
                if not cached_rm and self.db is not None and ObjectId.is_valid(base_p):
                    try:
                        d_raw = await self.db.published_paths.find_one(
                            {"_id": ObjectId(base_p)},
                            {"_id": 0, "roadmap_data.steps.step_id": 1, "roadmap_data.steps.id": 1, "roadmap_data.steps._id": 1, "roadmap_data.steps.title": 1},
                        )
                        if d_raw:
                            self._roadmap_meta_cache[base_p] = (time.monotonic(), (d_raw, d_raw.get("roadmap_data")))
                            cached_rm = self._roadmap_meta_cache[base_p]
                    except Exception:
                        pass
                rm_data = cached_rm[1][1] if cached_rm and cached_rm[1] else None
                for idx_s, s in enumerate(((rm_data or {}).get("steps") or []), 1):
                    t_s = s.get("title") or ""
                    for k_fld in (s.get("step_id"), s.get("id"), s.get("_id"), str(idx_s)):
                        if k_fld and t_s:
                            all_step_titles[str(k_fld).replace("step_", "").strip()] = t_s

        # Resolve any Node step ObjectIds (e.g. 6b1ecbe8...) from db.steps collection
        from bson import ObjectId as _BsonObjectId
        unresolved_oids = [
            _BsonObjectId(sid_k)
            for sid_k in (
                [str(a.get("canonical_step_id") or a.get("activity_id") or "").replace("step_", "").strip() for a in assessments]
                + [str(iv.get("canonical_step_id") or "").replace("step_", "").strip() for iv in interventions]
            )
            if sid_k and sid_k not in all_step_titles and _BsonObjectId.is_valid(sid_k)
        ]
        if unresolved_oids and self.db is not None:
            try:
                async for st_doc in self.db.steps.find(
                    {"_id": {"$in": list(set(unresolved_oids))}},
                    {"_id": 1, "name": 1, "title": 1, "step_number": 1},
                ):
                    st_name = (st_doc.get("name") or st_doc.get("title") or "").strip()
                    if st_name:
                        st_num = st_doc.get("step_number")
                        all_step_titles[str(st_doc["_id"])] = f"Step {st_num}: {st_name}" if st_num else st_name
            except Exception:
                pass

        att_by_aid: Dict[str, Tuple[int, int]] = {}
        for att in attempts:
            aid = att.get("assessment_id")
            if aid:
                c, t = att_by_aid.get(aid, (0, 0))
                att_by_aid[aid] = (c + (1 if att.get("is_correct") else 0), t + 1)

        step_diag_map: Dict[str, Dict[str, Any]] = {}
        for a in assessments:
            sid_key = str(a.get("canonical_step_id") or a.get("activity_id") or "1").replace("step_", "").strip()
            entry = step_diag_map.setdefault(sid_key, {
                "step_id": sid_key,
                "step_title": all_step_titles.get(sid_key) or f"Step {sid_key}",
                "subject": a.get("subject") or "General",
                "curriculum": a.get("curriculum") or "General",
                "grade": a.get("grade") or "General",
                "assessments_count": 0,
                "completed_assessments_count": 0,
                "latest_mode": a.get("mode") or "diagnostic",
                "latest_status": a.get("status") or "in_progress",
                "score_correct": 0,
                "score_total": 0,
                "study_plans_count": 0,
                "study_plans_completed": 0,
                "learning_delta_pct": None,
                "last_activity_at": a.get("completed_at") or a.get("started_at") or "",
            })
            entry["assessments_count"] += 1
            if str(a.get("status") or "").lower() == "completed":
                entry["completed_assessments_count"] += 1
            c_cnt, t_cnt = att_by_aid.get(a.get("assessment_id"), (0, 0))
            entry["score_correct"] += c_cnt
            entry["score_total"] += t_cnt

        for iv in interventions:
            sid_key = str(iv.get("canonical_step_id") or "1").replace("step_", "").strip()
            entry = step_diag_map.setdefault(sid_key, {
                "step_id": sid_key,
                "step_title": all_step_titles.get(sid_key) or f"Step {sid_key}",
                "subject": "General",
                "curriculum": "General",
                "grade": "General",
                "assessments_count": 0,
                "completed_assessments_count": 0,
                "latest_mode": "diagnostic",
                "latest_status": "in_progress",
                "score_correct": 0,
                "score_total": 0,
                "study_plans_count": 0,
                "study_plans_completed": 0,
                "learning_delta_pct": None,
                "last_activity_at": iv.get("completed_at") or iv.get("created_at") or "",
            })
            entry["study_plans_count"] += 1
            if str(iv.get("status") or "").lower() == "completed":
                entry["study_plans_completed"] += 1

        for rf in reflections:
            sid_key = str(rf.get("canonical_step_id") or "").replace("step_", "").strip()
            if sid_key in step_diag_map and step_diag_map[sid_key]["learning_delta_pct"] is None:
                step_diag_map[sid_key]["learning_delta_pct"] = round(float(rf.get("learning_delta") or 0.0) * 100.0, 1)

        step_diagnostics: List[Dict[str, Any]] = []
        for entry in step_diag_map.values():
            delta = entry.get("learning_delta_pct")
            if delta is not None and delta > 0:
                entry["progress_status"] = "Improving"
            elif entry["completed_assessments_count"] > 0 and len(summary.get("gaps") or []) == 0:
                entry["progress_status"] = "Ready"
            elif len(summary.get("gaps") or []) > 0:
                entry["progress_status"] = "Needs Practice"
            else:
                entry["progress_status"] = "In Progress"
            step_diagnostics.append(entry)

        summary["journey_summary"] = {
            "assigned_paths": assigned_paths,
            "completed_steps": completed_steps[:12],
            "active_steps": active_steps[:8],
            "step_diagnostics": step_diagnostics,
            "unassessed_step_skills": list(unassessed_step_skills.values()),
            "recent_events": [
                {
                    "event_type": e.get("event_type"),
                    "activity_id": e.get("activity_id"),
                    "created_at": e.get("created_at"),
                }
                for e in events[:10]
            ],
            "marketplace_resources": marketplace_used[:12],
            "assessments_count": len(assessments),
            "interventions_count": len(interventions),
            "events_count": len(events),
        }
        self._holistic_cache[s_email] = (time.monotonic(), summary)
        return summary


nali_service = NALIService()
