"""
=============================================================================
NALI FASTAPI ROUTER (/api/nali/*)
=============================================================================
Exposes authenticated NALI endpoints for step classification, adaptive
assessments, skill mastery, interventions, content onboarding, and reflection.
=============================================================================
"""

from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, Header, HTTPException

from nali_content_service import nali_content_service
from nali_models import (
    AssessmentAnswerRequest,
    AssessmentStartRequest,
    CurriculumObjective,
    InterventionCompleteRequest,
    InterventionGenerateRequest,
    NALIPolicyConfig,
    QuestionItem,
    SkillNode,
    StepClassifyRequest,
)
from nali_reflection_service import nali_reflection_service
from nali_service import nali_service
from step_intelligence_classifier import extract_path_context, infer_curriculum, infer_grade


def create_nali_router(
    verify_student_dep,
    verify_admin_dep,
    assert_path_access_fn,
    resolve_roadmap_fn,
    progress_service,
) -> APIRouter:
    router = APIRouter(prefix="/api/nali", tags=["NALI"])

    def _require_verified_student(sec: Dict[str, Any]) -> str:
        # Strict: reject unauthenticated / dev_bypass / unverified X-User-Email spoofing on NALI
        if not sec or sec.get("auth_type") not in ("bearer", "token", "internal"):
            raise HTTPException(status_code=401, detail="Verified Bearer JWT or internal service authentication required for NALI")
        email = (sec.get("user_email") or sec.get("email") or "").strip().lower()
        if not email:
            raise HTTPException(status_code=401, detail="Authenticated student email missing")
        return email

    @router.post("/steps/classify")
    async def classify_step(req: StepClassifyRequest, sec=Depends(verify_student_dep)):
        _require_verified_student(sec)
        # Inherit path-level curriculum/grade when step request omits them
        if req.path_id and req.path_id != "default":
            need_curr = not (req.curriculum and req.curriculum.strip() and req.curriculum.strip().lower() != "general")
            need_grade = not (req.grade and str(req.grade).strip() and str(req.grade).strip().lower() != "general")
            if need_curr or need_grade:
                try:
                    doc, _ = await resolve_roadmap_fn(req.path_id)
                    path_ctx = extract_path_context(doc)
                    step_combined = f"{req.title} {req.description}".strip()
                    if need_curr and infer_curriculum(step_combined) == "General" and path_ctx["curriculum"]:
                        req.curriculum = path_ctx["curriculum"]
                    if need_grade and infer_grade(step_combined) == "General" and path_ctx["grade"]:
                        req.grade = path_ctx["grade"]
                except Exception:
                    pass
        return nali_service.classify_step(req).model_dump()

    @router.post("/assessments/start")
    async def start_assessment(req: AssessmentStartRequest, sec=Depends(verify_student_dep)):
        student_email = _require_verified_student(sec)
        await assert_path_access_fn(req.path_id, sec)
        doc, roadmap = await resolve_roadmap_fn(req.path_id)
        steps = (roadmap or {}).get("steps") or []
        clean_id = str(req.activity_id).replace("step_", "").strip()
        step_obj = next(
            (s for s in steps if str(s.get("step_id") or s.get("id")).replace("step_", "").strip() == clean_id),
            {},
        )
        step_title = step_obj.get("title") or f"Step {clean_id}"
        step_desc = step_obj.get("description") or ""
        step_combined = f"{step_title} {step_desc}".strip()
        path_ctx = extract_path_context(doc)

        # Explicit request/step context wins; fall back to path-level context only when missing/generic
        if not (req.curriculum and req.curriculum.strip() and req.curriculum.strip().lower() != "general"):
            step_curr = str(step_obj.get("curriculum") or "").strip()
            if step_curr and step_curr.lower() != "general":
                req.curriculum = step_curr
            elif infer_curriculum(step_combined) == "General" and path_ctx["curriculum"]:
                req.curriculum = path_ctx["curriculum"]
        if not (req.grade and str(req.grade).strip() and str(req.grade).strip().lower() != "general"):
            step_grade = str(step_obj.get("grade") or "").strip()
            if step_grade and step_grade.lower() != "general":
                req.grade = step_grade
            elif infer_grade(step_combined) == "General" and path_ctx["grade"]:
                req.grade = path_ctx["grade"]
        if not (req.subject and req.subject.strip() and req.subject.strip().lower() != "general"):
            step_subj = str(step_obj.get("subject") or "").strip()
            if step_subj and step_subj.lower() != "general":
                req.subject = step_subj
            elif path_ctx["subject"]:
                req.subject = path_ctx["subject"]
        if not req.canonical_step_id and step_obj.get("canonical_step_id"):
            req.canonical_step_id = str(step_obj["canonical_step_id"])

        progress_doc = await progress_service.get_or_initialize_progress(req.path_id, roadmap, student_email=student_email)
        try:
            return await nali_service.start_assessment(
                student_email=student_email,
                req=req,
                step_title=step_title,
                step_description=step_desc,
                category=(doc or {}).get("category") or (doc or {}).get("content_category") or "academic",
                sub_segment=(doc or {}).get("sub_segment") or "",
                current_path_version=progress_doc.current_version_number,
            )
        except PermissionError as pe:
            raise HTTPException(status_code=400, detail=str(pe))
        except ValueError as ve:
            raise HTTPException(status_code=409, detail=str(ve))
        except LookupError as le:
            raise HTTPException(status_code=404, detail=str(le))

    @router.post("/assessments/{assessment_id}/answer")
    async def submit_answer(assessment_id: str, req: AssessmentAnswerRequest, sec=Depends(verify_student_dep)):
        student_email = _require_verified_student(sec)
        try:
            return await nali_service.submit_answer(assessment_id, student_email, req)
        except KeyError as ke:
            raise HTTPException(status_code=404, detail=str(ke))
        except PermissionError as pe:
            raise HTTPException(status_code=403, detail=str(pe))
        except RuntimeError as re_err:
            raise HTTPException(status_code=409, detail=str(re_err))

    @router.get("/mastery/{path_id}")
    async def get_mastery(path_id: str, sec=Depends(verify_student_dep)):
        student_email = _require_verified_student(sec)
        await assert_path_access_fn(path_id, sec)
        return await nali_service.get_mastery_summary(student_email, path_id)

    @router.get("/context/{path_id}")
    async def get_shared_context(path_id: str, step_id: Optional[str] = None, sec=Depends(verify_student_dep)):
        student_email = _require_verified_student(sec)
        await assert_path_access_fn(path_id, sec)
        doc, roadmap = await resolve_roadmap_fn(path_id)
        return await nali_service.build_shared_learning_context(
            student_email=student_email,
            path_id=path_id,
            step_id=step_id,
            roadmap_data=roadmap,
            doc=doc,
        )

    @router.post("/agent/guidance")
    async def get_agent_guidance(payload: Dict[str, Any], sec=Depends(verify_student_dep)):
        student_email = _require_verified_student(sec)
        path_id = str(payload.get("path_id") or "").strip()
        if not path_id:
            raise HTTPException(status_code=400, detail="path_id is required")
        await assert_path_access_fn(path_id, sec)
        doc, roadmap = await resolve_roadmap_fn(path_id)
        return await nali_service.generate_agent_guidance(
            student_email=student_email,
            path_id=path_id,
            step_id=payload.get("step_id"),
            question=str(payload.get("question") or ""),
            roadmap_data=roadmap,
            doc=doc,
        )

    @router.post("/agent/chat")
    async def chat_with_agent(payload: Dict[str, Any], sec=Depends(verify_student_dep)):
        student_email = _require_verified_student(sec)
        path_id = str(payload.get("path_id") or "").strip()
        if not path_id:
            raise HTTPException(status_code=400, detail="path_id is required")
        await assert_path_access_fn(path_id, sec)
        doc, roadmap = await resolve_roadmap_fn(path_id)
        from nali_agent_chat_service import nali_agent_chat_service
        return await nali_agent_chat_service.handle_chat(
            student_email=student_email,
            path_id=path_id,
            message=str(payload.get("message") or ""),
            step_id=payload.get("step_id"),
            confirm_action=payload.get("confirm_action"),
            roadmap_data=roadmap,
            doc=doc,
        )

    @router.post("/interventions/generate")
    async def generate_intervention(req: InterventionGenerateRequest, sec=Depends(verify_student_dep)):
        student_email = _require_verified_student(sec)
        await assert_path_access_fn(req.path_id, sec)
        doc, roadmap = await resolve_roadmap_fn(req.path_id)
        prof = (doc or {}).get("profile") or {}
        steps = (roadmap or {}).get("steps") or []
        clean_id = str(req.canonical_step_id).replace("step_", "").strip()
        step_obj = next(
            (s for s in steps if str(s.get("step_id") or s.get("id")).replace("step_", "").strip() == clean_id),
            {},
        )
        return await nali_service.generate_intervention(
            student_email=student_email,
            req=req,
            step_title=step_obj.get("title") or f"Step {req.canonical_step_id}",
            curriculum=prof.get("curriculum") or "General",
            grade=str(prof.get("grade") or "General"),
            subject=prof.get("subject") or "General",
        )

    @router.post("/interventions/{intervention_id}/complete")
    async def complete_intervention(intervention_id: str, req: InterventionCompleteRequest, sec=Depends(verify_student_dep)):
        student_email = _require_verified_student(sec)
        try:
            return await nali_service.complete_intervention(intervention_id, student_email, req)
        except KeyError as ke:
            raise HTTPException(status_code=404, detail=str(ke))
        except PermissionError as pe:
            raise HTTPException(status_code=403, detail=str(pe))

    @router.get("/mentor/students/{student_email}/gaps")
    async def get_mentor_student_gaps(
        student_email: str,
        x_internal_service_secret: Optional[str] = Header(default=None),
        sec=Depends(verify_student_dep),
    ):
        # Accessible via Node verified partner proxy (internal secret) or Admin
        if not (sec.get("is_admin") or sec.get("auth_type") == "internal"):
            raise HTTPException(status_code=403, detail="Partner/Admin authorization required")
        summary = await nali_service.get_student_holistic_gaps(student_email.lower(), resolve_roadmap_fn=resolve_roadmap_fn)
        # Strictly exclude any non_academic records from mentor view
        summary["skills"] = [s for s in summary["skills"] if s.get("domain") != "non_academic"]
        summary["gaps"] = [g for g in summary["gaps"] if g.get("domain") != "non_academic"]
        return summary

    # ─── ADMIN CONTENT ONBOARDING, COVERAGE & REFLECTION ────────────────────

    @router.get("/content/coverage")
    async def get_content_coverage(admin_sec=Depends(verify_admin_dep)):
        return nali_content_service.get_coverage_report()

    @router.post("/content/skills")
    async def create_skill(skill: SkillNode, admin_sec=Depends(verify_admin_dep)):
        try:
            return (await nali_content_service.upsert_skill(skill)).model_dump()
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))

    @router.post("/content/objectives")
    async def create_objective(obj: CurriculumObjective, admin_sec=Depends(verify_admin_dep)):
        return (await nali_content_service.upsert_objective(obj)).model_dump()

    @router.post("/content/questions")
    async def create_question(q: QuestionItem, admin_sec=Depends(verify_admin_dep)):
        try:
            return (await nali_content_service.upsert_question(q)).model_dump()
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))

    @router.post("/content/{kind}/{item_id}/approve")
    async def approve_content(kind: str, item_id: str, admin_sec=Depends(verify_admin_dep)):
        try:
            return await nali_content_service.approve_content(kind, item_id, admin_sec.get("email", "admin"))
        except KeyError as ke:
            raise HTTPException(status_code=404, detail=str(ke))

    @router.get("/policy")
    async def get_policy(admin_sec=Depends(verify_admin_dep)):
        return (await nali_content_service.get_active_policy()).model_dump()

    @router.post("/policy")
    async def update_policy(policy: NALIPolicyConfig, admin_sec=Depends(verify_admin_dep)):
        policy.approved_by = admin_sec.get("email", "admin")
        return (await nali_content_service.save_policy(policy)).model_dump()

    @router.get("/reflection/analytics")
    async def get_reflection_analytics(
        curriculum: Optional[str] = None,
        grade: Optional[str] = None,
        student_email: Optional[str] = None,
        admin_sec=Depends(verify_admin_dep),
    ):
        return await nali_reflection_service.get_analytics(
            curriculum=curriculum,
            grade=grade,
            student_email=student_email,
        )

    @router.get("/calibration/audit")
    async def get_calibration_audit(
        curriculum: Optional[str] = None,
        subject: Optional[str] = None,
        admin_sec=Depends(verify_admin_dep),
    ):
        return await nali_service.run_calibration_audit(curriculum=curriculum, subject=subject)

    @router.get("/content/quality")
    async def get_content_quality(admin_sec=Depends(verify_admin_dep)):
        return await nali_service.audit_question_bank_quality()

    return router
