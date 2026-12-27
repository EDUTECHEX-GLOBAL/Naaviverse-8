import React, { useEffect, useState } from "react";
import DiagnosticQuizModal from "./DiagnosticQuizModal";
import SkillMasteryDrawer from "./SkillMasteryDrawer";
import InterventionPlanCard from "./InterventionPlanCard";
import AgentGuidancePanel from "./AgentGuidancePanel";

const API = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "")).replace(/\/+$/, "");

function getAuthHeaders() {
  const token = sessionStorage.getItem("nv_auth_token");
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export default function NALIStepPanel({ step, pathId = "default", pathVersion = 1, profile = {} }) {
  const [classification, setClassification] = useState(null);
  const [loading, setLoading] = useState(false);
  const [showQuiz, setShowQuiz] = useState(false);
  const [quizMode, setQuizMode] = useState("diagnostic");
  const [activeInterventionId, setActiveInterventionId] = useState(null);
  const [showMastery, setShowMastery] = useState(false);
  const [gapSkillsForPlan, setGapSkillsForPlan] = useState([]);
  const [guidanceTick, setGuidanceTick] = useState(0);

  const stepId = String(step?.step_id || step?.id || "1");
  const title = step?.title || step?.stepName || "";

  useEffect(() => {
    if (!title) return;
    let cancelled = false;
    async function classify() {
      setLoading(true);
      try {
        const res = await fetch(`${API}/api/nali/steps/classify`, {
          method: "POST",
          headers: getAuthHeaders(),
          body: JSON.stringify({
            path_id: pathId,
            step_id: stepId,
            title,
            description: step?.description || "",
            category: profile?.activeSegment || step?.category || "academic",
            sub_segment: profile?.subSegment || "",
            curriculum: profile?.curriculum || step?.curriculum || "",
            grade: String(profile?.grade || step?.grade || ""),
            subject: step?.subject || "",
          }),
        });
        if (res.ok && !cancelled) {
          setClassification(await res.json());
        }
      } catch {
        // Non-blocking: hide NALI panel if unauthenticated or offline
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    classify();
    return () => { cancelled = true; };
  }, [stepId, title, pathId]);

  if (loading || !classification) return null;

  // Never render academic quiz / mastery UI for non-academic counselling or admin milestones
  if (!classification.assessment_enabled) {
    if (classification.step_intelligence_type === "non_academic_counselling") {
      return null;
    }
    return (
      <div style={{ marginTop: 14, padding: "10px 14px", borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: 12, color: "#475569" }}>
        <strong>Step Intelligence:</strong> {classification.step_intelligence_type.replace(/_/g, " ")} — Verified via {classification.human_review_required ? "document/admin review" : "milestone evidence"} (no quiz required).
      </div>
    );
  }

  return (
    <div style={{ marginTop: 16, padding: 16, borderRadius: 12, background: "#f0fdf4", border: "1px solid #bbf7d0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: "#15803d", textTransform: "uppercase", letterSpacing: "0.04em" }}>
            NALI Adaptive Learning • {classification.resolved_curriculum} • {classification.resolved_grade} • {classification.resolved_subject}
          </div>
          <div style={{ fontSize: 14, fontWeight: 600, color: "#0f172a", marginTop: 2 }}>
            Check topic mastery, diagnose prerequisite gaps, and verify readiness
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => { setQuizMode("diagnostic"); setActiveInterventionId(null); setShowQuiz(true); }}
            style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: "#16a34a", color: "#fff", fontWeight: 600, cursor: "pointer", fontSize: 13 }}
          >
            Start Diagnostic
          </button>
          <button
            type="button"
            onClick={() => setShowMastery(true)}
            style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #16a34a", background: "#fff", color: "#15803d", fontWeight: 600, cursor: "pointer", fontSize: 13 }}
          >
            Skill Mastery & Gaps
          </button>
        </div>
      </div>

      {gapSkillsForPlan.length > 0 && (
        <InterventionPlanCard
          pathId={pathId}
          canonicalStepId={stepId}
          gapSkillIds={gapSkillsForPlan}
          onStartReassessment={(intvId) => {
            setActiveInterventionId(intvId);
            setQuizMode("reassessment");
            setShowQuiz(true);
          }}
        />
      )}

      {showQuiz && (
        <DiagnosticQuizModal
          pathId={pathId}
          pathVersion={pathVersion}
          activityId={stepId}
          mode={quizMode}
          interventionId={activeInterventionId}
          classification={classification}
          onClose={() => setShowQuiz(false)}
          onCompleted={(res) => {
            setGuidanceTick((t) => t + 1);
            if (!res?.readiness_passed && Array.isArray(res?.mastery_snapshot)) {
              const gaps = res.mastery_snapshot.filter((m) => m.mastery_prob < 0.75).map((m) => m.skill_id);
              if (gaps.length) setGapSkillsForPlan(gaps);
            }
          }}
        />
      )}

      {showMastery && (
        <SkillMasteryDrawer
          pathId={pathId}
          onClose={() => setShowMastery(false)}
          onGeneratePlan={(gaps) => {
            setGapSkillsForPlan(gaps);
            setShowMastery(false);
          }}
          onStartRetentionReassessment={() => {
            setActiveInterventionId(null);
            setQuizMode("reassessment");
            setShowMastery(false);
            setShowQuiz(true);
          }}
        />
      )}

      <AgentGuidancePanel pathId={pathId} stepId={stepId} refreshTrigger={guidanceTick} />
    </div>
  );
}
