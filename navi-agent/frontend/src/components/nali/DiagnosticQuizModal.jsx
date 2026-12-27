import React, { useEffect, useRef, useState } from "react";

const API = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "")).replace(/\/+$/, "");

function getAuthHeaders() {
  const token = sessionStorage.getItem("nv_auth_token");
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export default function DiagnosticQuizModal({
  pathId,
  pathVersion = 1,
  activityId,
  mode = "diagnostic",
  interventionId = null,
  classification = {},
  onClose,
  onCompleted,
}) {
  const [session, setSession] = useState(null);
  const [question, setQuestion] = useState(null);
  const [selectedOption, setSelectedOption] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [completedResult, setCompletedResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const qStartRef = useRef(Date.now());

  useEffect(() => {
    let cancelled = false;
    async function start() {
      setBusy(true);
      setError("");
      try {
        const res = await fetch(`${API}/api/nali/assessments/start`, {
          method: "POST",
          headers: getAuthHeaders(),
          body: JSON.stringify({
            path_id: pathId,
            path_version: pathVersion,
            activity_id: activityId,
            canonical_step_id: activityId,
            mode,
            intervention_id: interventionId,
            curriculum: classification?.resolved_curriculum,
            grade: classification?.resolved_grade,
            subject: classification?.resolved_subject,
            idempotency_key: `start_${pathId}_${activityId}_${mode}_${Date.now()}`,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
        if (!cancelled) {
          setSession(data);
          setQuestion(data.first_question);
          qStartRef.current = Date.now();
        }
      } catch (e) {
        if (!cancelled) setError(e.message || "Could not start assessment.");
      } finally {
        if (!cancelled) setBusy(false);
      }
    }
    start();
    return () => { cancelled = true; };
  }, [pathId, activityId, mode, interventionId]);

  const handleSubmit = async () => {
    if (!session || !question || !selectedOption) return;
    setBusy(true);
    setError("");
    try {
      const latency = Date.now() - qStartRef.current;
      const res = await fetch(`${API}/api/nali/assessments/${session.assessment_id}/answer`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          question_id: question.question_id,
          selected_option: selectedOption,
          latency_ms: latency,
          hint_used: false,
          idempotency_key: `ans_${session.assessment_id}_${question.question_id}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setFeedback({ is_correct: data.is_correct, explanation: data.explanation_summary });
      setSelectedOption("");
      if (data.completed) {
        setCompletedResult(data);
        setQuestion(null);
        if (onCompleted) onCompleted(data);
      } else {
        setQuestion(data.next_question);
        qStartRef.current = Date.now();
      }
    } catch (e) {
      setError(e.message || "Failed to submit answer.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1200, padding: 16 }}>
      <div style={{ background: "#fff", borderRadius: 16, maxWidth: 560, width: "100%", padding: 24, boxShadow: "0 20px 50px rgba(0,0,0,0.2)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>
            NALI {mode === "reassessment" ? "Reassessment" : "Diagnostic"} ({classification?.resolved_subject || "Learning"})
          </h3>
          <button type="button" onClick={onClose} style={{ border: "none", background: "transparent", fontSize: 20, cursor: "pointer" }}>×</button>
        </div>

        {error && <div style={{ padding: 10, borderRadius: 8, background: "#fef2f2", color: "#b91c1c", fontSize: 13, marginBottom: 12 }}>{error}</div>}

        {feedback && (
          <div style={{ padding: 10, borderRadius: 8, background: feedback.is_correct ? "#f0fdf4" : "#fff7ed", color: feedback.is_correct ? "#166534" : "#9a3412", fontSize: 13, marginBottom: 12 }}>
            <strong>{feedback.is_correct ? "Correct!" : "Review Needed:"}</strong> {feedback.explanation}
          </div>
        )}

        {question && (
          <div>
            <div style={{ fontSize: 11, color: "#64748b", textTransform: "uppercase", marginBottom: 6 }}>
              Difficulty: {question.difficulty_tier}
              {question.selection_explanation?.selection_mode && (
                <> • {question.selection_explanation.selection_mode === "irt_informed" ? "Calibrated IRT" : "BKT Adaptive"}</>
              )}
            </div>
            {question.selection_explanation && (
              <div style={{ padding: "8px 10px", borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: 12, color: "#334155", marginBottom: 10 }}>
                <div>
                  <strong>Why selected:</strong> {question.selection_explanation.reason}
                  {question.selection_explanation.misconception_aligned && " (Targets active misconception)"}
                </div>
                {(question.selection_explanation.skill_names?.length > 0 || question.selection_explanation.objective_titles?.length > 0) && (
                  <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
                    Skill: {(question.selection_explanation.skill_names || []).join(", ")}
                    {question.selection_explanation.objective_titles?.length > 0 && ` • Objective: ${question.selection_explanation.objective_titles[0]}`}
                  </div>
                )}
              </div>
            )}
            <p style={{ fontSize: 15, fontWeight: 600, color: "#0f172a", marginBottom: 14 }}>{question.prompt}</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {(question.options || []).map((opt) => (
                <label key={opt} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 8, border: selectedOption === opt ? "2px solid #16a34a" : "1px solid #cbd5e1", cursor: "pointer" }}>
                  <input type="radio" name="nali_opt" value={opt} checked={selectedOption === opt} onChange={() => setSelectedOption(opt)} />
                  <span style={{ fontSize: 14 }}>{opt}</span>
                </label>
              ))}
            </div>
            <div style={{ marginTop: 16, display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={handleSubmit} disabled={busy || !selectedOption} style={{ padding: "9px 18px", borderRadius: 8, border: "none", background: "#16a34a", color: "#fff", fontWeight: 600, cursor: "pointer" }}>
                {busy ? "Evaluating..." : "Submit Answer"}
              </button>
            </div>
          </div>
        )}

        {completedResult && (
          <div style={{ padding: 14, borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: completedResult.readiness_passed ? "#15803d" : "#b45309" }}>
              {completedResult.readiness_passed ? "Readiness Verified & Synced to SJTE" : "Learning Gaps Identified"}
            </div>
            <p style={{ fontSize: 13, color: "#475569", marginTop: 6 }}>
              SJTE Sync: {completedResult.sjte_sync?.synced ? "Evidence recorded in journey_events" : "Pending sync"}
            </p>
            <button type="button" onClick={onClose} style={{ marginTop: 10, padding: "8px 16px", borderRadius: 8, border: "none", background: "#0f172a", color: "#fff", cursor: "pointer" }}>
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
