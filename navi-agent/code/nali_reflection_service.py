"""
=============================================================================
NALI AGENT REFLECTION & OUTCOME EVALUATION SERVICE
=============================================================================
Evaluates measured student learning outcomes (pre/post mastery delta,
retention, resource effectiveness, failed interventions) using structured
auditable records. Connects into Node MarketplaceIntelligenceService,
admin_feedbacks, and Phase 8 continuous_improvement_engine without creating
a competing reflection system.
=============================================================================
"""

import os
from typing import Any, Dict, List, Optional
from nali_models import NALIReflectionRecord


class NALIReflectionService:
    def __init__(self, db=None):
        self.db = db
        self._records: List[NALIReflectionRecord] = []

    def set_db(self, db) -> None:
        self.db = db

    async def record_assessment_outcome(
        self,
        assessment_id: str,
        student_email: str,
        curriculum: str,
        grade: str,
        subject: str,
        domain: str,
        pre_mastery: Dict[str, float],
        post_mastery: Dict[str, float],
        intervention_id: Optional[str] = None,
        recommended_resource_ids: Optional[List[str]] = None,
        evidence_count: int = 0,
        model_version: str = "bkt_staircase_v1",
        policy_version: str = "readiness_v1",
        assessment_mode: str = "diagnostic",
        retention_delta: Optional[float] = None,
        retention_outcome: Optional[str] = None,
        gap_reappeared: bool = False,
        initial_mastery: Optional[Dict[str, float]] = None,
        difficulty_progression: Optional[List[str]] = None,
        misconceptions_resolved_count: int = 0,
        assessment_confidence: Optional[float] = None,
        question_quality_flags: Optional[List[str]] = None,
    ) -> NALIReflectionRecord:
        deltas: List[float] = []
        for sid, after_val in post_mastery.items():
            before_val = pre_mastery.get(sid, after_val)
            deltas.append(after_val - before_val)
        avg_delta = round(sum(deltas) / max(1, len(deltas)), 4) if deltas else 0.0

        failed = bool(intervention_id and avg_delta <= 0.0)
        limitations: List[str] = []
        if evidence_count < 3:
            limitations.append("low_item_count")
        if not intervention_id:
            limitations.append("no_prior_intervention")

        rec = NALIReflectionRecord(
            intervention_id=intervention_id,
            assessment_id=assessment_id,
            student_email=student_email,
            curriculum=curriculum,
            grade=grade,
            subject=subject,
            domain=domain,
            diagnosis_quality=round(min(1.0, max(0.0, 0.5 + avg_delta * 2.0)), 3),
            learning_delta=avg_delta,
            retention_delta=retention_delta,
            retention_outcome=retention_outcome,
            assessment_mode=assessment_mode,
            gap_reappeared=gap_reappeared,
            initial_mastery=initial_mastery,
            resource_effectiveness=avg_delta if recommended_resource_ids else None,
            failed_intervention=failed,
            evidence_limitations=limitations,
            recommended_resource_ids=recommended_resource_ids or [],
            difficulty_progression=difficulty_progression or [],
            misconceptions_resolved_count=misconceptions_resolved_count,
            assessment_confidence=assessment_confidence,
            question_quality_flags=question_quality_flags or [],
            model_version=model_version,
            policy_version=policy_version,
        )
        self._records.append(rec)
        if self.db is not None:
            try:
                await self.db.nali_reflection_records.insert_one(rec.model_dump())
            except Exception as e:
                print(f"[NALIReflectionService DB Error] {e}")

        # Forward measured resource effectiveness back to Node Marketplace analytics
        if recommended_resource_ids and intervention_id:
            await self._emit_marketplace_effectiveness(
                resource_ids=recommended_resource_ids,
                intervention_id=intervention_id,
                learning_delta=avg_delta,
                student_email=student_email,
            )

        return rec

    async def _emit_marketplace_effectiveness(
        self,
        resource_ids: List[str],
        intervention_id: str,
        learning_delta: float,
        student_email: str,
    ) -> None:
        internal_secret = os.environ.get("INTERNAL_SERVICE_SECRET", "").strip()
        if not internal_secret:
            return
        node_base = os.environ.get("NODE_MARKETPLACE_URL", "http://localhost:4545").rstrip("/")
        try:
            import httpx
            async with httpx.AsyncClient(timeout=5.0) as client:
                for rid in resource_ids[:5]:
                    await client.post(
                        f"{node_base}/api/marketplace/analytics",
                        json={
                            "service_id": rid,
                            "action": "nali_effectiveness",
                            "value": round(learning_delta * 100.0, 2),
                            "actorId": student_email,
                            "idempotencyKey": f"nali_eff:{intervention_id}:{rid}",
                        },
                        headers={"x-internal-service-secret": internal_secret},
                    )
        except Exception as e:
            print(f"[NALIReflectionService Marketplace Callback Notice] {e}")

    async def get_analytics(
        self,
        curriculum: Optional[str] = None,
        grade: Optional[str] = None,
        student_email: Optional[str] = None,
        limit: int = 50,
    ) -> Dict[str, Any]:
        records = list(self._records)
        if self.db is not None:
            try:
                q: Dict[str, Any] = {}
                if curriculum:
                    q["curriculum"] = curriculum
                if grade:
                    q["grade"] = grade
                if student_email:
                    q["student_email"] = student_email.lower().strip()
                cursor = self.db.nali_reflection_records.find(q).sort("created_at", -1).limit(limit)
                docs = await cursor.to_list(length=limit)
                if docs:
                    for d in docs:
                        d.pop("_id", None)
                    records = [NALIReflectionRecord(**d) for d in docs]
            except Exception as e:
                print(f"[NALIReflectionService Query Error] {e}")

        s_norm = student_email.lower().strip() if student_email else None
        filtered = [
            r for r in records
            if (not curriculum or r.curriculum.lower() == curriculum.lower())
            and (not grade or r.grade.lower() == grade.lower())
            and (not s_norm or (r.student_email or "").lower().strip() == s_norm)
        ][-limit:]

        avg_delta = round(sum(r.learning_delta for r in filtered) / max(1, len(filtered)), 4) if filtered else 0.0
        ret_recs = [r for r in filtered if r.retention_delta is not None or r.assessment_mode == "reassessment"]
        ret_deltas = [r.retention_delta for r in filtered if r.retention_delta is not None]
        avg_ret_delta = round(sum(ret_deltas) / len(ret_deltas), 4) if ret_deltas else None
        gap_reappearances = sum(1 for r in filtered if r.gap_reappeared)
        recovered_cnt = sum(1 for r in filtered if r.retention_outcome == "recovered")
        failed_count = sum(1 for r in filtered if r.failed_intervention)
        confs = [r.assessment_confidence for r in filtered if r.assessment_confidence is not None]
        avg_conf = round(sum(confs) / len(confs), 4) if confs else None
        mis_resolved = sum(int(getattr(r, "misconceptions_resolved_count", 0) or 0) for r in filtered)
        q_flags = sum(len(getattr(r, "question_quality_flags", []) or []) for r in filtered)
        return {
            "total_records": len(filtered),
            "student_email": s_norm,
            "avg_learning_delta": avg_delta,
            "avg_retention_delta": avg_ret_delta,
            "retention_reassessments_count": len(ret_recs),
            "retention_recovered_count": recovered_cnt,
            "gap_reappearance_count": gap_reappearances,
            "failed_interventions_count": failed_count,
            "avg_assessment_confidence": avg_conf,
            "misconceptions_resolved_total": mis_resolved,
            "question_quality_flags_count": q_flags,
            "records": [r.model_dump() for r in filtered],
        }


nali_reflection_service = NALIReflectionService()
