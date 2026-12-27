"""
=============================================================================
NALI CONVERSATIONAL AGENT ORCHESTRATION SERVICE
=============================================================================
Connects the Shared Student Learning Context (NALI + SJTE + Reflection +
Marketplace) to the conversational Naavi Agent (/api/agent/chat).
Strictly grounded in retrieved NALI & SJTE records — never invents scores,
evidence, or completed steps, and never directly mutates SJTE progress/ETA.
=============================================================================
"""

import uuid
from typing import Any, Dict, List, Optional

from nali_models import (
    AssessmentMode,
    AssessmentStartRequest,
    InterventionGenerateRequest,
)
from nali_reflection_service import nali_reflection_service
from nali_service import nali_service


class NALIAgentChatService:
    """
    Evidence-grounded conversational reasoning and action execution over
    the Shared Student Learning Context.
    """

    async def handle_chat(
        self,
        student_email: str,
        path_id: str,
        message: str,
        step_id: Optional[str] = None,
        confirm_action: Optional[str] = None,
        roadmap_data: Optional[Dict[str, Any]] = None,
        doc: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        # Always retrieve fresh Shared Learning Context & Agent Guidance (never stale)
        ctx = await nali_service.build_shared_learning_context(
            student_email=student_email,
            path_id=path_id,
            step_id=step_id,
            roadmap_data=roadmap_data,
            doc=doc,
        )
        guidance = await nali_service.generate_agent_guidance(
            student_email=student_email,
            path_id=path_id,
            step_id=ctx["current_step"]["step_id"],
            question=message,
            roadmap_data=roadmap_data,
            doc=doc,
        )

        # Optional confirmed state-changing NALI action (never mutates SJTE directly)
        executed_action: Optional[Dict[str, Any]] = None
        if confirm_action in ("initiate_diagnostic", "initiate_reassessment"):
            mode = AssessmentMode.REASSESSMENT if confirm_action == "initiate_reassessment" else AssessmentMode.DIAGNOSTIC
            intv_id = None
            if mode == AssessmentMode.REASSESSMENT and ctx["interventions"]["completed"]:
                intv_id = ctx["interventions"]["completed"][0].get("intervention_id")
            try:
                started = await nali_service.start_assessment(
                    student_email=student_email,
                    req=AssessmentStartRequest(
                        path_id=path_id,
                        path_version=ctx["path_version"],
                        activity_id=ctx["current_step"]["step_id"],
                        canonical_step_id=ctx["canonical_step_id"],
                        mode=mode,
                        intervention_id=intv_id,
                        curriculum=ctx["current_step"]["curriculum"],
                        grade=ctx["current_step"]["grade"],
                        subject=ctx["current_step"]["subject"],
                        idempotency_key=f"chat_{confirm_action}_{path_id}_{ctx['current_step']['step_id']}_{uuid.uuid4().hex[:8]}",
                    ),
                    step_title=ctx["current_step"]["title"],
                    step_description=ctx["current_step"]["description"],
                    category=(doc or {}).get("category") or "academic",
                    sub_segment=(doc or {}).get("sub_segment") or "",
                    current_path_version=ctx["path_version"],
                )
                executed_action = {"action": confirm_action, "status": "started", "assessment": started}
            except Exception as exc:
                executed_action = {"action": confirm_action, "status": "blocked", "reason": str(exc)}
        elif confirm_action == "create_intervention":
            gap_ids = [g["skill_id"] for g in ctx["identified_skill_gaps"][:3]]
            if gap_ids:
                intv = await nali_service.generate_intervention(
                    student_email=student_email,
                    req=InterventionGenerateRequest(
                        path_id=path_id,
                        canonical_step_id=ctx["current_step"]["step_id"],
                        gap_skill_ids=gap_ids,
                        budget_tier="free",
                        preferred_format="interactive_practice",
                        idempotency_key=f"chat_intv_{path_id}_{ctx['current_step']['step_id']}_{len(ctx['assessment_history'])}",
                    ),
                    step_title=ctx["current_step"]["title"],
                    curriculum=ctx["current_step"]["curriculum"],
                    grade=ctx["current_step"]["grade"],
                    subject=ctx["current_step"]["subject"],
                )
                executed_action = {"action": "create_intervention", "status": "created", "intervention": intv}
            else:
                executed_action = {"action": "create_intervention", "status": "skipped", "reason": "No diagnosed skill gaps require remediation."}

        # Deterministic, evidence-grounded reasoning over the 10 student questions
        q_low = (message or "").lower().strip()
        cur_step = ctx["current_step"]
        gaps = ctx["identified_skill_gaps"]
        skill_states = ctx["skill_states"]
        mastered = [s for s in skill_states if s["state"] == "mastered"]
        not_assessed = [s for s in skill_states if s["state"] == "not_assessed"]
        insufficient = [s for s in skill_states if s["state"] == "insufficient_evidence"]
        sjte = ctx["sjte_official_progress"]
        nali_prog = ctx["nali_learning_progress"]
        intv_info = ctx["interventions"]
        d_rec = guidance["D_agent_guidance"]

        # Fetch reflection history for improvement questions
        refl = await nali_reflection_service.get_analytics(limit=20)
        student_refl = [
            r for r in (refl.get("records") or [])
            if (r.get("student_email") or "").lower() == student_email.lower()
        ]

        reply_parts: List[str] = []
        pending_confirmation: Optional[Dict[str, str]] = None

        if any(k in q_low for k in ("currently learning", "current step", "what am i learning")):
            objs = ", ".join(cur_step["learning_objectives"]) or "General milestone objectives"
            skills_str = ", ".join(cur_step["required_skills"]) or "No graded skills (non-quiz milestone)"
            reply_parts.append(
                f"You are currently on '{cur_step['title']}' ({cur_step['curriculum']} • {cur_step['grade']} • {cur_step['subject']}, step type: {cur_step['step_intelligence_type']}). "
                f"Learning objectives: {objs}. Required skills: {skills_str}."
            )
        elif any(k in q_low for k in ("already mastered", "mastered")):
            if mastered:
                m_list = "; ".join(f"{s['skill_name']} ({round((s['mastery_prob'] or 0)*100)}%, {s['evidence_count']} attempts)" for s in mastered)
                reply_parts.append(f"Skills you have mastered based on stored NALI evidence: {m_list}.")
            else:
                reply_parts.append(
                    f"No skills are verified as mastered yet ({len(not_assessed)} not assessed, {len(insufficient)} with insufficient evidence). "
                    "Missing assessment data is not treated as a failure."
                )
        elif any(k in q_low for k in ("struggling", "weak", "gap", "why was this skill")):
            if not cur_step["assessment_enabled"]:
                reply_parts.append(
                    f"'{cur_step['title']}' is classified as {cur_step['step_intelligence_type'].replace('_', ' ')} — academic skill-gap grading is disabled for this step."
                )
            elif gaps:
                g_lines = []
                for g in gaps:
                    prereq_txt = f" Prerequisite gaps: {', '.join(g['prerequisite_gaps'])}." if g.get("prerequisite_gaps") else ""
                    mis_list = g.get("active_misconceptions") or []
                    mis_txt = (
                        f" Recurring misconception(s): {', '.join(m['error_code'].replace('_', ' ') for m in mis_list)}."
                        if mis_list
                        else ""
                    )
                    g_lines.append(
                        f"{g['skill_name']} (mastery {round(g['current_mastery']*100)}% vs {round(g['required_threshold']*100)}% threshold; evidence: {g['evidence_supporting']}.{prereq_txt}{mis_txt})"
                    )
                reply_parts.append("Based on your stored NALI assessment evidence, you are struggling with: " + " | ".join(g_lines))
            elif not_assessed or insufficient:
                reply_parts.append(
                    f"No skill gaps are confirmed yet because {len(not_assessed)} skill(s) have not been assessed and {len(insufficient)} have insufficient evidence. "
                    "Complete a diagnostic assessment so NALI can measure your mastery accurately."
                )
                pending_confirmation = {"action": "initiate_diagnostic", "label": "Start Diagnostic Assessment"}
            else:
                reply_parts.append("You currently have no diagnosed skill gaps on this step.")
        elif any(k in q_low for k in ("improved", "improvement", "before and after", "reassessment")):
            if student_refl:
                latest_r = student_refl[0]
                delta_pct = round(float(latest_r.get("learning_delta", 0.0)) * 100, 1)
                if latest_r.get("failed_intervention"):
                    reply_parts.append(
                        f"Your latest reassessment after intervention '{latest_r.get('intervention_id')}' showed no mastery gain (delta: {delta_pct}%). "
                        "NALI flagged this intervention as ineffective and recommends an alternative remediation approach."
                    )
                else:
                    reply_parts.append(
                        f"Yes — your latest reassessment recorded a measured mastery change of +{delta_pct}% across {latest_r.get('subject')} "
                        f"(diagnosis quality: {latest_r.get('diagnosis_quality')}, limitations: {', '.join(latest_r.get('evidence_limitations') or ['none'])})."
                    )
            elif intv_info["reassessment_required"]:
                reply_parts.append("You completed your intervention, but no post-intervention reassessment has been completed yet. Take a reassessment to measure your improvement.")
                pending_confirmation = {"action": "initiate_reassessment", "label": "Start Reassessment"}
            else:
                reply_parts.append("There is no completed intervention-to-reassessment comparison recorded yet.")
        elif any(k in q_low for k in ("another assessment", "need a quiz", "reassess", "retention", "forgotten", "review")):
            ret_recs = ctx.get("retention_recommendations") or []
            if not cur_step["assessment_enabled"]:
                reply_parts.append(f"No academic assessment is required for '{cur_step['title']}' ({cur_step['step_intelligence_type']}).")
            elif ret_recs:
                top_ret = ret_recs[0]
                eff_pct = round((top_ret.get("effective_mastery") or 0.0) * 100)
                last_pct = round((top_ret.get("last_assessed_mastery") or 0.0) * 100)
                days_ago = top_ret.get("days_since_last_assessment") or 0
                stale_note = " Your existing NALI evidence is stale." if ctx.get("data_freshness") == "stale" else ""
                reply_parts.append(
                    f"Retention reinforcement is recommended for '{top_ret['skill_name']}' (estimated retention decayed from {last_pct}% to {eff_pct}% over {days_ago} day(s)).{stale_note} "
                    "A short unseen reassessment will confirm your current retention level."
                )
                if not top_ret.get("pending_reassessment_exists"):
                    pending_confirmation = {"action": "initiate_reassessment", "label": "Start Retention Reassessment"}
            elif intv_info["reassessment_required"]:
                reply_parts.append("Yes — you completed an intervention and need a reassessment to verify mastery improvement.")
                pending_confirmation = {"action": "initiate_reassessment", "label": "Start Reassessment"}
            elif ctx["data_freshness"] == "stale":
                reply_parts.append("Yes — your existing NALI evidence is stale (>14 days old or from an earlier path version). A fresh diagnostic is recommended.")
                pending_confirmation = {"action": "initiate_diagnostic", "label": "Refresh Diagnostic"}
            elif not_assessed:
                reply_parts.append(f"Yes — {len(not_assessed)} required skill(s) have not been assessed yet.")
                pending_confirmation = {"action": "initiate_diagnostic", "label": "Start Diagnostic"}
            else:
                reply_parts.append("No new assessment is urgently required right now; all required step skills have recent evidence.")
        elif any(k in q_low for k in ("why was this question", "why this question", "difficulty", "calibrat", "irt")):
            hist = ctx.get("assessment_history") or []
            latest_a = hist[0] if hist else {}
            sel_log = latest_a.get("selection_log") or []
            cal_mode = "calibrated 2PL-IRT" if latest_a.get("theta_est") is not None else "BKT adaptive staircase (IRT calibration unavailable/uncalibrated)"
            if sel_log:
                last_sel = sel_log[-1]
                reply_parts.append(
                    f"Question '{last_sel.get('question_id')}' (difficulty: {last_sel.get('difficulty_tier')}) was selected using {cal_mode}: "
                    f"{last_sel.get('reason', 'matched current mastery and difficulty progression')}."
                )
            elif insufficient or not_assessed:
                reply_parts.append(
                    f"Assessment selection currently uses {cal_mode}; {len(not_assessed)} skill(s) are not yet assessed and {len(insufficient)} have insufficient evidence."
                )
            else:
                reply_parts.append(
                    f"Questions adapt to your BKT mastery and active misconceptions using {cal_mode}. Calibrated IRT confidence is not claimed until item calibration thresholds are met."
                )
        elif any(k in q_low for k in ("resource", "marketplace", "help me")):
            recs = d_rec.get("marketplace_resources") or []
            if recs:
                names = "; ".join(f"{r.get('name') or r.get('title')} ({r.get('cost_display') or r.get('costDisplay') or 'Resource'})" for r in recs[:4])
                reply_parts.append(f"Marketplace resources matched to your step and NALI gaps: {names}.")
            else:
                reply_parts.append(f"Recommended next step: {d_rec['recommended_action']}. Open Marketplace for '{cur_step['title']}' to browse verified resources.")
        elif any(k in q_low for k in ("journey", "overall", "sjte", "related")):
            avg_pct = f"{round(nali_prog['average_mastery'] * 100)}%" if nali_prog["average_mastery"] is not None else "not yet assessed"
            reply_parts.append(
                f"SJTE tracks your official academic journey progress ({sjte['overall_progress_percentage']}% reported, {sjte['verified_progress_percentage']}% verified, "
                f"schedule status: {sjte['schedule_health_status']}, ETA: {sjte['eta_status']}). "
                f"NALI tracks topic mastery inside each learning step (current average mastery: {avg_pct}) and feeds verified assessment evidence to SJTE without overwriting SJTE's official progress or ETA."
            )
        else:
            # Default: "What should I improve first?" / "What should I learn next?"
            reply_parts.append(f"{d_rec['recommended_action']}. Reason: {d_rec['why_recommended']}")
            if d_rec.get("marketplace_resources"):
                names = ", ".join((r.get("name") or r.get("title") or "") for r in d_rec["marketplace_resources"][:3] if r.get("name") or r.get("title"))
                if names:
                    reply_parts.append(f"Suggested Marketplace resources: {names}.")
            if d_rec["next_action_type"] == "remediate_gap":
                pending_confirmation = {"action": "create_intervention", "label": "Create Remediation Intervention"}
            elif d_rec["next_action_type"] in ("start_diagnostic", "refresh_diagnostic"):
                pending_confirmation = {"action": "initiate_diagnostic", "label": "Start Diagnostic"}
            elif d_rec["next_action_type"] == "reassessment":
                pending_confirmation = {"action": "initiate_reassessment", "label": "Start Reassessment"}

        return {
            "reply": " ".join(reply_parts),
            "student_email": ctx["student_email"],
            "path_id": ctx["path_id"],
            "path_version": ctx["path_version"],
            "data_freshness": ctx["data_freshness"],
            "pending_confirmation": pending_confirmation,
            "executed_action": executed_action,
            "context": ctx,
            "guidance": guidance,
        }


nali_agent_chat_service = NALIAgentChatService()
