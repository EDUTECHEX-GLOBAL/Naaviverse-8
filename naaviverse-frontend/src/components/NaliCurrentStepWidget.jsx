import React, { useCallback, useEffect, useState } from "react";
import "./NaliCurrentStepWidget.css";
import naaviLogo from "../assets/images/logo/naavi_final_logo2.png";

const BASE_URL = (process.env.REACT_APP_API_BASE_URL || "http://localhost:4545").replace(/\/+$/, "");

function getTokenHeaders() {
  const token = localStorage.getItem("authToken") || localStorage.getItem("partnerToken") || "";
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function formatSkillLabel(name, id) {
  if (name && !String(name).includes(".")) return name;
  const raw = String(name || id || "Topic")
    .split(".")
    .pop()
    .replace(/_/g, " ")
    .trim();
  return raw.replace(/\b\w/g, (c) => c.toUpperCase());
}

function cleanStudentText(text) {
  if (!text) return "";
  return String(text)
    .replace(/\(Diagnosis Quality:[^)]*\)/gi, "")
    .replace(/\bNALI\b/g, "Skill Check")
    .replace(/\bIntervention\b/gi, "Study Plan")
    .replace(/\bReassessment\b/gi, "Practice Quiz")
    .replace(/\bDiagnosed Skill Gaps\b/gi, "Topics to Practice")
    .replace(/\bRemediation Plan\b/gi, "Study Plan")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export default function NaliCurrentStepWidget({
  pathId,
  stepId,
  stepTitle,
  stepDescription,
  pathVersion: propPathVersion,
}) {
  const [studioOpen, setStudioOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("quiz"); // "quiz" | "progress" | "plan"
  const [loadingInit, setLoadingInit] = useState(false);
  const [initError, setInitError] = useState("");
  const [classification, setClassification] = useState(null);
  const [learningContext, setLearningContext] = useState(null);

  // Quiz state
  const [quizSession, setQuizSession] = useState(null);
  const [question, setQuestion] = useState(null);
  const [selected, setSelected] = useState("");
  const [answerReview, setAnswerReview] = useState(null);
  const [quizSummary, setQuizSummary] = useState(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [authExpired, setAuthExpired] = useState(false);
  const [busy, setBusy] = useState(false);

  // Progress state
  const [masteryData, setMasteryData] = useState(null);
  const [masteryLoading, setMasteryLoading] = useState(false);

  // Study Plan state
  const [intervention, setIntervention] = useState(null);
  const [reflectionNote, setReflectionNote] = useState("");
  const [interventionCompleted, setInterventionCompleted] = useState(false);

  // Coach state
  const [agentGuidance, setAgentGuidance] = useState(null);
  const [chatQuestion, setChatQuestion] = useState("");
  const [agentReply, setAgentReply] = useState("");
  const [askBusy, setAskBusy] = useState(false);

  const handleAuthFailure = () => {
    setAuthExpired(true);
    localStorage.removeItem("authToken");
    localStorage.removeItem("partnerToken");
  };

  const resolvedPathVersion =
    learningContext?.current_step?.path_version ||
    learningContext?.path_version ||
    propPathVersion ||
    1;
  const resolvedCanonicalStepId =
    learningContext?.current_step?.canonical_step_id || String(stepId || "1");

  const loadContextAndClassify = useCallback(
    async (silent = false) => {
      if (!stepTitle) return;
      const token = localStorage.getItem("authToken") || localStorage.getItem("partnerToken");
      if (!token) {
        handleAuthFailure();
        setInitError("Please sign in again to open your Skill Check.");
        return;
      }
      if (!silent) {
        setLoadingInit(true);
        setInitError("");
      }
      try {
        let ctxData = null;
        if (pathId) {
          const ctxRes = await fetch(
            `${BASE_URL}/api/nali/context/${encodeURIComponent(pathId)}?step_id=${encodeURIComponent(String(stepId || "1"))}`,
            { headers: getTokenHeaders() }
          );
          if (ctxRes.status === 401) {
            handleAuthFailure();
            throw new Error("Your session expired. Please sign in again.");
          }
          if (ctxRes.ok) {
            ctxData = await ctxRes.json();
            setLearningContext(ctxData);
            if (ctxData?.incomplete_interventions?.length > 0) {
              setIntervention(ctxData.incomplete_interventions[0]);
              setInterventionCompleted(false);
            }
          }
        }

        const ctxStep = ctxData?.current_step || {};
        const clsRes = await fetch(`${BASE_URL}/api/nali/steps/classify`, {
          method: "POST",
          headers: getTokenHeaders(),
          body: JSON.stringify({
            path_id: pathId || "default",
            step_id: String(stepId || "1"),
            title: stepTitle,
            description: stepDescription || "",
            curriculum: ctxStep.curriculum || "",
            grade: ctxStep.grade || "",
            subject: ctxStep.subject || "",
          }),
        });
        if (clsRes.status === 401) {
          handleAuthFailure();
          throw new Error("Your session expired. Please sign in again.");
        }
        if (!clsRes.ok) {
          const err = await clsRes.json().catch(() => ({}));
          throw new Error(err.detail || err.message || "Unable to load this step's skill check");
        }
        setClassification(await clsRes.json());
      } catch (e) {
        if (!silent) setInitError(e.message || "Could not load Skill Coach");
      } finally {
        if (!silent) setLoadingInit(false);
      }
    },
    [pathId, stepId, stepTitle, stepDescription]
  );

  useEffect(() => {
    loadContextAndClassify(false);
  }, [loadContextAndClassify]);

  const loadMastery = useCallback(async () => {
    if (!pathId) return;
    setMasteryLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/api/nali/mastery/${encodeURIComponent(pathId)}`, {
        headers: getTokenHeaders(),
      });
      if (res.status === 401) {
        handleAuthFailure();
        setErrorMsg("Your session expired. Please sign in again.");
        return;
      }
      if (res.ok) {
        setMasteryData(await res.json());
      }
    } catch {
      // ignore non-fatal refresh error
    } finally {
      setMasteryLoading(false);
    }
  }, [pathId]);

  const askNaaviAgent = async (msg) => {
    const qText = (msg || chatQuestion || "What should I practice next?").trim();
    if (!qText || askBusy) return;
    setAskBusy(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${BASE_URL}/api/nali/agent/chat`, {
        method: "POST",
        headers: getTokenHeaders(),
        body: JSON.stringify({ path_id: pathId, step_id: String(stepId || "1"), message: qText }),
      });
      if (res.status === 401) {
        handleAuthFailure();
        setErrorMsg("Your session expired. Please sign in again.");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.detail || data.message || "Could not reach your coach right now.");
        return;
      }
      setAgentReply(data.reply || "");
      if (data.guidance) setAgentGuidance(data.guidance);
      if (!msg) setChatQuestion("");
    } catch (e) {
      setErrorMsg(e.message || "Could not send message. Please try again.");
    } finally {
      setAskBusy(false);
    }
  };

  const startAssessment = async (mode = "diagnostic", interventionId = null) => {
    setBusy(true);
    setErrorMsg("");
    setAnswerReview(null);
    setQuizSummary(null);
    setCorrectCount(0);
    setAnsweredCount(0);
    setSelected("");
    setActiveTab("quiz");
    try {
      const res = await fetch(`${BASE_URL}/api/nali/assessments/start`, {
        method: "POST",
        headers: getTokenHeaders(),
        body: JSON.stringify({
          path_id: pathId,
          path_version: resolvedPathVersion,
          activity_id: String(stepId || "1"),
          canonical_step_id: resolvedCanonicalStepId,
          mode,
          intervention_id: interventionId || undefined,
          curriculum: classification?.resolved_curriculum,
          grade: classification?.resolved_grade,
          subject: classification?.resolved_subject,
          idempotency_key: `nv_${mode}_${pathId}_${stepId}_${Date.now()}`,
        }),
      });
      if (res.status === 401) {
        handleAuthFailure();
        throw new Error("Your session expired. Please sign in again.");
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.message || "Unable to start quiz right now.");
      setQuizSession(data);
      setQuestion(data.first_question);
    } catch (e) {
      setErrorMsg(e.message || "Unable to start quiz right now.");
    } finally {
      setBusy(false);
    }
  };

  const submitAnswer = async () => {
    if (!quizSession || !question || !selected || answerReview) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${BASE_URL}/api/nali/assessments/${quizSession.assessment_id}/answer`, {
        method: "POST",
        headers: getTokenHeaders(),
        body: JSON.stringify({
          question_id: question.question_id,
          selected_option: selected,
          latency_ms: 4000,
          hint_used: false,
          idempotency_key: `nv_ans_${quizSession.assessment_id}_${question.question_id}`,
        }),
      });
      if (res.status === 401) {
        handleAuthFailure();
        throw new Error("Your session expired. Please sign in again.");
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.message || "Could not submit your answer.");

      const nextCorrect = correctCount + (data.is_correct ? 1 : 0);
      const nextAnswered = answeredCount + 1;
      setCorrectCount(nextCorrect);
      setAnsweredCount(nextAnswered);

      setAnswerReview({
        is_correct: Boolean(data.is_correct),
        explanation: data.explanation_summary || "",
        selected_option: selected,
        completed: Boolean(data.completed),
        readiness_passed: Boolean(data.readiness_passed),
        next_question: data.next_question || null,
        total_correct: nextCorrect,
        total_answered: nextAnswered,
      });

      if (data.completed) {
        loadMastery();
        loadContextAndClassify(true);
      }
    } catch (e) {
      setErrorMsg(e.message || "Could not submit your answer.");
    } finally {
      setBusy(false);
    }
  };

  const handleContinueAfterReview = () => {
    if (!answerReview) return;
    if (answerReview.completed) {
      setQuestion(null);
      setQuizSummary({
        total_correct: answerReview.total_correct,
        total_answered: answerReview.total_answered,
        readiness_passed: answerReview.readiness_passed,
      });
      setAnswerReview(null);
      setSelected("");
    } else {
      setQuestion(answerReview.next_question);
      setAnswerReview(null);
      setSelected("");
    }
  };

  const generateIntervention = async () => {
    setBusy(true);
    setErrorMsg("");
    setActiveTab("plan");
    try {
      const masteryGaps = (masteryData?.skills || [])
        .filter((s) => s.status !== "mastered")
        .map((s) => s.skill_id);
      const contextGaps = (learningContext?.identified_gaps || []).map((g) => g.skill_id);
      const gapIds =
        masteryGaps.length > 0
          ? masteryGaps
          : contextGaps.length > 0
          ? contextGaps
          : classification?.skill_ids || [];
      const res = await fetch(`${BASE_URL}/api/nali/interventions/generate`, {
        method: "POST",
        headers: getTokenHeaders(),
        body: JSON.stringify({
          path_id: pathId,
          canonical_step_id: resolvedCanonicalStepId,
          gap_skill_ids: gapIds,
          budget_tier: "free",
          preferred_format: "interactive_practice",
          idempotency_key: `nv_intv_${pathId}_${stepId}_${Date.now()}`,
        }),
      });
      if (res.status === 401) {
        handleAuthFailure();
        throw new Error("Your session expired. Please sign in again.");
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.message || "Could not create your study plan.");
      setIntervention(data);
      setInterventionCompleted(false);
    } catch (e) {
      setErrorMsg(e.message || "Could not create your study plan.");
    } finally {
      setBusy(false);
    }
  };

  const completeIntervention = async () => {
    if (!intervention?.intervention_id) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const res = await fetch(
        `${BASE_URL}/api/nali/interventions/${encodeURIComponent(intervention.intervention_id)}/complete`,
        {
          method: "POST",
          headers: getTokenHeaders(),
          body: JSON.stringify({
            completed_resource_ids: intervention.recommended_resource_ids || [],
            time_spent_mins: 20,
            reflection_note: reflectionNote || "Completed study practice",
            idempotency_key: `nv_comp_${intervention.intervention_id}`,
          }),
        }
      );
      if (res.status === 401) {
        handleAuthFailure();
        throw new Error("Your session expired. Please sign in again.");
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || data.message || "Could not mark study plan complete.");
      setInterventionCompleted(true);
    } catch (e) {
      setErrorMsg(e.message || "Could not mark study plan complete.");
    } finally {
      setBusy(false);
    }
  };

  const openStudio = () => {
    setStudioOpen(true);
    loadMastery();
  };

  if (loadingInit && !studioOpen) {
    return (
      <div className="asc-loader-card" role="status" aria-live="polite">
        <div className="asc-loader-header">
          <div className="asc-spinner" />
          <div className="asc-loader-title">
            <span>Preparing Skill Coach</span>
            <span className="asc-dots">
              <span />
              <span />
              <span />
            </span>
          </div>
        </div>
        <div className="asc-shimmer-btn" />
      </div>
    );
  }

  if (initError && !studioOpen) {
    return (
      <div className="asc-compact-bar" style={{ background: "#fef2f2", borderColor: "#fecaca" }}>
        <span style={{ fontSize: 13, color: "#991b1b" }}>{initError}</span>
        {authExpired ? (
          <button
            type="button"
            onClick={() => { window.location.href = "/login"; }}
            style={{ padding: "7px 14px", borderRadius: 8, background: "#991b1b", color: "#fff", border: "none", cursor: "pointer", fontWeight: 600, fontSize: 12 }}
          >
            Sign In Again
          </button>
        ) : (
          <button
            type="button"
            onClick={() => loadContextAndClassify(false)}
            style={{ padding: "7px 14px", borderRadius: 8, background: "#fff", color: "#991b1b", border: "1px solid #fecaca", cursor: "pointer", fontWeight: 600, fontSize: 12 }}
          >
            Try Again
          </button>
        )}
      </div>
    );
  }

  if (!classification) return null;

  if (!classification.assessment_enabled) {
    if (classification.step_intelligence_type === "non_academic_counselling") return null;
    return (
      <div className="asc-compact-bar" style={{ background: "#f8fafc", borderColor: "#e2e8f0" }}>
        <div className="asc-compact-left">
          <span style={{ fontSize: 13, color: "#334155" }}>
            <strong>Step Check:</strong> No quiz needed for this milestone — complete the step tasks below.
          </span>
        </div>
      </div>
    );
  }

  // Clean compact animated button on CurrentStep
  if (!studioOpen) {
    const gapCount = (learningContext?.identified_gaps || []).length;
    return (
      <div className="asc-compact-bar">
        <div className="asc-compact-left">
          <div className="asc-compact-icon">✓</div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: "#14532d" }}>
              Skill Check &amp; Study Coach
            </div>
            <div style={{ fontSize: 12, color: "#475569" }}>
              {classification.resolved_subject} •{" "}
              {gapCount > 0
                ? `${gapCount} topic(s) to practice`
                : "Take a quick quiz to check what you know"}
            </div>
          </div>
        </div>
        <button type="button" className="asc-cta-btn" onClick={openStudio}>
          <span>Open Skill Coach</span>
          <span className="asc-cta-arrow">→</span>
        </button>
      </div>
    );
  }

  const skillsList = masteryData?.skills || [];
  const masteredCount = skillsList.filter((s) => s.status === "mastered").length;
  const practiceCount = skillsList.filter((s) => s.status !== "mastered").length;
  const avgPct = skillsList.length
    ? Math.round(
        skillsList.reduce((acc, s) => acc + Number(s.effective_mastery ?? s.mastery_prob ?? 0) * 100, 0) /
          skillsList.length
      )
    : 0;

  // Dedicated full-page view in the same tab
  const totalEstimated = Number(quizSession?.total_estimated_items || 10);
  const progressPct = totalEstimated > 0 ? Math.min(100, Math.round((answeredCount / totalEstimated) * 100)) : 0;

  return (
    <div className="asc-studio-overlay">
      <div className="asc-studio-shell">
        <div className="asc-studio-topbar">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <img src={naaviLogo} alt="Naavi" style={{ height: 30, objectFit: "contain" }} />
            <button type="button" className="asc-back-btn" onClick={() => setStudioOpen(false)}>
              ← Back to Step
            </button>
          </div>
          <span style={{ fontSize: 12, fontWeight: 600, padding: "6px 14px", borderRadius: 999, background: "linear-gradient(135deg, #dcfce7 0%, #dbeafe 100%)", color: "#14532d", border: "1px solid #bbf7d0" }}>
            {classification.resolved_curriculum} • {classification.resolved_grade} • {classification.resolved_subject}
          </span>
        </div>

        <div className="asc-hero-banner">
          <h2 style={{ margin: 0, fontSize: 21, color: "#0f172a" }}>Skill Check &amp; Study Coach</h2>
          <p style={{ margin: "6px 0 0", fontSize: 13.5, color: "#334155" }}>
            Step: <strong>{stepTitle}</strong>
          </p>
        </div>

        <div className="asc-tabs">
          <button
            type="button"
            className={`asc-tab-btn ${activeTab === "quiz" ? "active" : ""}`}
            onClick={() => setActiveTab("quiz")}
          >
            1. Quick Quiz
          </button>
          <button
            type="button"
            className={`asc-tab-btn ${activeTab === "progress" ? "active" : ""}`}
            onClick={() => {
              setActiveTab("progress");
              loadMastery();
            }}
          >
            2. My Progress
          </button>
          <button
            type="button"
            className={`asc-tab-btn ${activeTab === "plan" ? "active" : ""}`}
            onClick={() => setActiveTab("plan")}
          >
            3. Study Plan &amp; Coach
          </button>
        </div>

        {errorMsg && (
          <div style={{ marginBottom: 14, padding: "10px 14px", borderRadius: 10, background: "#fef2f2", border: "1px solid #fecaca", fontSize: 13, color: "#991b1b", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span>{errorMsg}</span>
            {authExpired && (
              <button type="button" onClick={() => { window.location.href = "/login"; }} style={{ padding: "5px 12px", borderRadius: 6, background: "#991b1b", color: "#fff", border: "none", cursor: "pointer", fontWeight: 600, fontSize: 12 }}>
                Sign In Again
              </button>
            )}
          </div>
        )}

        {activeTab === "quiz" && (
          <div className="asc-panel">
            {question ? (
              <div>
                <div style={{ marginBottom: 14 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, fontSize: 12, color: "#64748b", flexWrap: "wrap", gap: 8 }}>
                    <span>
                      Question <strong>{Math.min(totalEstimated, answeredCount + (answerReview ? 0 : 1))}</strong> of <strong>{totalEstimated}</strong>
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span
                        style={{
                          padding: "2px 10px",
                          borderRadius: 999,
                          fontWeight: 600,
                          textTransform: "capitalize",
                          background:
                            question.difficulty_tier === "hard"
                              ? "#fae8ff"
                              : question.difficulty_tier === "medium"
                              ? "#fef3c7"
                              : "#dcfce7",
                          color:
                            question.difficulty_tier === "hard"
                              ? "#86198f"
                              : question.difficulty_tier === "medium"
                              ? "#b45309"
                              : "#15803d",
                        }}
                      >
                        {question.difficulty_tier}
                      </span>
                      <span>Score: <strong>{correctCount}/{answeredCount}</strong></span>
                    </div>
                  </div>
                  <div className="asc-progress-track">
                    <div
                      className="asc-progress-fill"
                      style={{ width: `${Math.max(6, progressPct)}%`, background: "linear-gradient(90deg, #16a34a 0%, #0ea5e9 100%)" }}
                    />
                  </div>
                </div>

                <div style={{ fontWeight: 600, fontSize: 16, color: "#0f172a", marginBottom: 14 }}>
                  {question.prompt}
                </div>

                {(question.options || []).map((opt) => {
                  const isChosen = (answerReview ? answerReview.selected_option : selected) === opt;
                  let cls = "asc-option-label";
                  if (answerReview && isChosen) {
                    cls += answerReview.is_correct ? " correct" : " wrong";
                  } else if (isChosen) {
                    cls += " selected";
                  }
                  return (
                    <label key={opt} className={cls} style={{ cursor: answerReview ? "default" : "pointer" }}>
                      <input
                        type="radio"
                        name="nv_nali_opt"
                        value={opt}
                        disabled={Boolean(answerReview)}
                        checked={isChosen}
                        onChange={() => setSelected(opt)}
                      />
                      <span>{opt}</span>
                      {answerReview && isChosen && (
                        <span style={{ marginLeft: "auto", fontSize: 12, fontWeight: 700 }}>
                          {answerReview.is_correct ? "✓ Right" : "✗ Wrong"}
                        </span>
                      )}
                    </label>
                  );
                })}

                {answerReview && (
                  <div
                    style={{
                      marginTop: 14,
                      padding: 14,
                      borderRadius: 10,
                      background: answerReview.is_correct ? "#ecfdf5" : "#fef2f2",
                      border: `1px solid ${answerReview.is_correct ? "#86efac" : "#fecaca"}`,
                      fontSize: 14,
                      color: "#1e293b",
                    }}
                  >
                    <strong style={{ color: answerReview.is_correct ? "#15803d" : "#b91c1c" }}>
                      {answerReview.is_correct ? "✓ Right Answer! " : "✗ Not quite right. "}
                    </strong>
                    {answerReview.explanation}
                  </div>
                )}

                <div style={{ marginTop: 14 }}>
                  {!answerReview ? (
                    <button
                      type="button"
                      disabled={busy || !selected}
                      onClick={submitAnswer}
                      style={{
                        padding: "10px 20px",
                        borderRadius: 10,
                        border: "none",
                        background: busy || !selected ? "#94a3b8" : "#16a34a",
                        color: "#fff",
                        fontSize: 14,
                        fontWeight: 600,
                        cursor: busy || !selected ? "not-allowed" : "pointer",
                      }}
                    >
                      {busy ? "Checking..." : "Check Answer"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleContinueAfterReview}
                      className="asc-cta-btn"
                      style={{ animation: "none" }}
                    >
                      {answerReview.completed ? "See My Results →" : "Next Question →"}
                    </button>
                  )}
                </div>
              </div>
            ) : quizSummary ? (
              <div style={{ textAlign: "center", padding: "24px 12px", background: "linear-gradient(135deg, #f0fdf4 0%, #eff6ff 100%)", borderRadius: 14 }}>
                <div className="asc-score-ring">
                  {quizSummary.total_correct}/{quizSummary.total_answered}
                </div>
                <h3 style={{ margin: "0 0 8px", fontSize: 21, color: "#0f172a" }}>
                  You got {quizSummary.total_correct} out of {quizSummary.total_answered} right!
                </h3>
                <p style={{ margin: "0 0 20px", fontSize: 14, color: "#475569" }}>
                  {quizSummary.readiness_passed
                    ? "Great job! You're ready for this step."
                    : "Let's review the topics you missed with a quick personal study plan."}
                </p>
                <div style={{ display: "flex", justifyContent: "center", gap: 10, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("progress");
                      loadMastery();
                    }}
                    style={{ padding: "10px 18px", borderRadius: 10, border: "1px solid #16a34a", background: "#fff", color: "#15803d", fontWeight: 600, fontSize: 13, cursor: "pointer" }}
                  >
                    View My Progress
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("plan");
                      if (!intervention) generateIntervention();
                    }}
                    className="asc-cta-btn"
                    style={{ animation: "none" }}
                  >
                    Open My Study Plan →
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ textAlign: "center", padding: "18px 8px" }}>
                <h3 style={{ margin: "0 0 8px", fontSize: 18, color: "#0f172a" }}>
                  Check what you already know
                </h3>
                <p style={{ margin: "0 0 18px", fontSize: 14, color: "#475569" }}>
                  Answer a few short questions. Right after each answer, you&apos;ll see if you got it right and why.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => startAssessment("diagnostic")}
                  className="asc-cta-btn"
                  style={{ animation: "none" }}
                >
                  {busy ? "Starting Quiz..." : "Take Quick Quiz"}
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === "progress" && (
          <div className="asc-panel">
            <h3 style={{ margin: "0 0 14px", fontSize: 18, color: "#0f172a" }}>Your Topic Progress</h3>
            {masteryLoading && <div style={{ fontSize: 13, color: "#64748b" }}>Loading your progress...</div>}
            {!masteryLoading && skillsList.length === 0 && (
              <div style={{ fontSize: 14, color: "#475569" }}>
                You haven&apos;t taken a quiz on this path yet. Go to <strong>1. Quick Quiz</strong> to get started!
              </div>
            )}
            {!masteryLoading && skillsList.length > 0 && (
              <>
                <div className="asc-summary-grid">
                  <div className="asc-summary-tile" style={{ background: "#f0fdf4", borderColor: "#bbf7d0" }}>
                    <div className="asc-summary-val" style={{ color: "#15803d" }}>{avgPct}%</div>
                    <div className="asc-summary-lbl">Overall Readiness</div>
                  </div>
                  <div className="asc-summary-tile">
                    <div className="asc-summary-val">{masteredCount} / {skillsList.length}</div>
                    <div className="asc-summary-lbl">Topics Ready</div>
                  </div>
                  <div className="asc-summary-tile" style={{ background: practiceCount > 0 ? "#fff7ed" : "#f8fafc", borderColor: practiceCount > 0 ? "#fed7aa" : "#e2e8f0" }}>
                    <div className="asc-summary-val" style={{ color: practiceCount > 0 ? "#c2410c" : "#0f172a" }}>{practiceCount}</div>
                    <div className="asc-summary-lbl">Needs Practice</div>
                  </div>
                </div>

                {(masteryData?.retention_recommendations || []).length > 0 && (
                  <div style={{ marginBottom: 14, padding: 12, borderRadius: 10, background: "#fefce8", border: "1px solid #fde047", fontSize: 13 }}>
                    <strong style={{ color: "#854d0e" }}>Time for a quick refresher</strong>
                    <div style={{ color: "#713f12", marginTop: 4 }}>
                      It has been a while since you practiced this topic. A quick refresher quiz helps keep it fresh.
                    </div>
                    <button
                      type="button"
                      disabled={busy || masteryData.retention_recommendations[0]?.pending_reassessment_exists}
                      onClick={() => startAssessment("reassessment")}
                      style={{
                        marginTop: 8,
                        padding: "7px 14px",
                        borderRadius: 8,
                        border: "none",
                        background: masteryData.retention_recommendations[0]?.pending_reassessment_exists ? "#94a3b8" : "#ca8a04",
                        color: "#fff",
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: masteryData.retention_recommendations[0]?.pending_reassessment_exists ? "not-allowed" : "pointer",
                      }}
                    >
                      {masteryData.retention_recommendations[0]?.pending_reassessment_exists
                        ? "Refresher Quiz In Progress"
                        : "Take Refresher Quiz"}
                    </button>
                  </div>
                )}

                {skillsList.map((sk) => {
                  const effPct = Math.round((sk.effective_mastery ?? sk.mastery_prob ?? 0) * 100);
                  const activeMis = sk.active_misconceptions || [];
                  const resolvedMis = sk.resolved_misconceptions || [];
                  const badge =
                    sk.status === "mastered"
                      ? { label: "Ready", bg: "#dcfce7", color: "#15803d" }
                      : sk.status === "developing"
                      ? { label: "Almost There", bg: "#fef3c7", color: "#b45309" }
                      : { label: "Needs Practice", bg: "#ffedd5", color: "#c2410c" };

                  return (
                    <div key={sk.skill_id} style={{ padding: "14px 16px", marginBottom: 10, borderRadius: 12, border: "1px solid #e2e8f0", background: "#ffffff" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 14, color: "#0f172a" }}>{formatSkillLabel(sk.skill_name, sk.skill_id)}</strong>
                          <span style={{ fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: badge.bg, color: badge.color }}>
                            {badge.label}
                          </span>
                        </div>
                        <span style={{ fontSize: 13, fontWeight: 600, color: effPct >= 75 ? "#15803d" : "#0f172a" }}>
                          {effPct}% • {sk.evidence_count || 0} question(s)
                        </span>
                      </div>
                      <div className="asc-progress-track">
                        <div
                          className="asc-progress-fill"
                          style={{
                            width: `${Math.max(4, Math.min(100, effPct))}%`,
                            background: effPct >= 75 ? "#16a34a" : effPct >= 45 ? "#f59e0b" : "#ef4444",
                          }}
                        />
                      </div>
                      {(activeMis.length > 0 || resolvedMis.length > 0) && (
                        <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                          <span style={{ fontSize: 11, color: "#64748b" }}>What to review:</span>
                          {activeMis.map((m) => (
                            <span key={m.error_code} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 6, background: "#ffedd5", color: "#9a3412" }}>
                              {String(m.error_code).replace(/_/g, " ")}
                            </span>
                          ))}
                          {resolvedMis.map((ec) => (
                            <span key={ec} style={{ fontSize: 11, padding: "3px 8px", borderRadius: 6, background: "#dcfce7", color: "#166534" }}>
                              ✓ {String(ec).replace(/_/g, " ")}
                            </span>
                          ))}
                        </div>
                      )}
                      {sk.status !== "mastered" && (
                        <div style={{ marginTop: 10 }}>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab("plan");
                              if (!intervention) generateIntervention();
                            }}
                            style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid #0284c7", background: "#f0f9ff", color: "#0369a1", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                          >
                            Practice This Topic →
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}

        {activeTab === "plan" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="asc-panel">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>Your Personal Study Plan</h3>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                    Follow these short practice steps, then retake the quick quiz.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={generateIntervention}
                  style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #0284c7", background: "#f0f9ff", color: "#0369a1", fontWeight: 600, fontSize: 13, cursor: "pointer" }}
                >
                  {busy ? "Building Plan..." : intervention ? "Refresh Study Plan" : "Build My Study Plan"}
                </button>
              </div>
              {!intervention ? (
                <p style={{ margin: 0, fontSize: 14, color: "#475569" }}>
                  Click <strong>Build My Study Plan</strong> to get simple practice steps tailored to this topic.
                </p>
              ) : (
                <div>
                  {(intervention.plan_steps || []).map((ps, i) => (
                    <div key={i} className="asc-plan-step-card">
                      <div className="asc-plan-num">{i + 1}</div>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 14, color: "#0f172a" }}>
                            {formatSkillLabel(ps.skill_name, ps.skill_id)}
                          </strong>
                          <span style={{ fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 999, background: "#e0f2fe", color: "#0369a1" }}>
                            ⏱ {ps.estimated_mins} mins
                          </span>
                        </div>
                        <div style={{ fontSize: 13, color: "#475569", marginTop: 4 }}>{ps.action}</div>
                      </div>
                    </div>
                  ))}
                  {!interventionCompleted && intervention.status !== "completed" ? (
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 12 }}>
                      <input
                        type="text"
                        value={reflectionNote}
                        onChange={(e) => setReflectionNote(e.target.value)}
                        placeholder="Write a quick note on what you practiced..."
                        style={{ flex: 1, minWidth: 200, padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={completeIntervention}
                        style={{ padding: "9px 18px", borderRadius: 8, border: "none", background: "#0284c7", color: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
                      >
                        {busy ? "Saving..." : "Mark Study Plan Done"}
                      </button>
                    </div>
                  ) : (
                    <div style={{ marginTop: 12, padding: 12, borderRadius: 10, background: "#ecfdf5", border: "1px solid #a7f3d0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                      <span style={{ fontSize: 13, fontWeight: 600, color: "#15803d" }}>
                        ✓ Study Plan completed! Ready to check your progress?
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => startAssessment("reassessment", intervention.intervention_id)}
                        style={{ padding: "9px 16px", borderRadius: 8, border: "none", background: "#16a34a", color: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
                      >
                        Retake Practice Quiz →
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="asc-panel" style={{ background: "#eff6ff", borderColor: "#bfdbfe" }}>
              <h3 style={{ margin: "0 0 8px", fontSize: 16, color: "#1e3a8a" }}>Ask Your Study Coach</h3>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                {["What should I study next?", "Have I improved?", "Explain what I missed"].map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={askBusy}
                    className="asc-chip-btn"
                    onClick={() => askNaaviAgent(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
              {agentGuidance?.D_agent_guidance && (
                <div style={{ fontSize: 13, color: "#1e40af", marginBottom: 8 }}>
                  <strong>Suggested Next Step:</strong> {cleanStudentText(agentGuidance.D_agent_guidance.recommended_action)}
                </div>
              )}
              {agentReply && (
                <div style={{ padding: 12, borderRadius: 10, background: "#ffffff", border: "1px solid #bfdbfe", fontSize: 13, color: "#1e293b", marginBottom: 10 }}>
                  {cleanStudentText(agentReply)}
                </div>
              )}
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="text"
                  value={chatQuestion}
                  disabled={askBusy}
                  onChange={(e) => setChatQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !askBusy) askNaaviAgent();
                  }}
                  placeholder="Ask your own question..."
                  style={{ flex: 1, padding: "9px 12px", borderRadius: 8, border: "1px solid #93c5fd", fontSize: 13 }}
                />
                <button
                  type="button"
                  disabled={askBusy}
                  onClick={() => askNaaviAgent()}
                  style={{ padding: "9px 18px", borderRadius: 8, border: "none", background: askBusy ? "#93c5fd" : "#1d4ed8", color: "#fff", fontSize: 13, fontWeight: 600, cursor: askBusy ? "not-allowed" : "pointer" }}
                >
                  {askBusy ? "Sending..." : "Ask"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
