import React, { useEffect, useState } from "react";

const API = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "")).replace(/\/+$/, "");

function getAuthHeaders() {
  const token = sessionStorage.getItem("nv_auth_token");
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

const QUICK_PROMPTS = [
  "What am I struggling with?",
  "What should I learn next?",
  "Have I improved?",
  "Which resources can help me?",
  "How is my learning progress related to my overall academic journey?",
];

export default function AgentGuidancePanel({ pathId, stepId = null, refreshTrigger = 0, onOpenMarketplace }) {
  const [guidance, setGuidance] = useState(null);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [pendingAction, setPendingAction] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const fetchGuidance = async () => {
    if (!pathId || !sessionStorage.getItem("nv_auth_token")) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/api/nali/agent/guidance`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          path_id: pathId,
          step_id: stepId || undefined,
          question: "What should I improve next?",
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setGuidance(await res.json());
    } catch (e) {
      setError(e.message || "Unable to load Naavi Agent NALI guidance.");
    } finally {
      setLoading(false);
    }
  };

  const sendChat = async (text, confirmAction = null) => {
    const msgText = (text || question || "").trim();
    if (!msgText && !confirmAction) return;
    if (!pathId || !sessionStorage.getItem("nv_auth_token")) return;
    if (msgText) {
      setMessages((prev) => [...prev, { role: "student", text: msgText }]);
      setQuestion("");
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/api/agent/chat`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          path_id: pathId,
          step_id: stepId || undefined,
          message: msgText || "Confirm action",
          confirm_action: confirmAction || undefined,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.guidance) setGuidance(data.guidance);
      setPendingAction(data.pending_confirmation || null);
      setMessages((prev) => [
        ...prev,
        {
          role: "agent",
          text: data.reply,
          executed: data.executed_action || null,
        },
      ]);
    } catch (e) {
      setError(e.message || "Naavi Agent chat failed.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGuidance();
  }, [pathId, stepId, refreshTrigger]);

  if (!pathId || (!guidance && !loading && !error)) return null;

  const ctx = guidance?.A_current_learning_context;
  const gaps = guidance?.B_skill_gap_analysis || [];
  const prog = guidance?.C_learning_progress;
  const rec = guidance?.D_agent_guidance;

  return (
    <div style={{ marginTop: 16, padding: 16, borderRadius: 12, background: "#f8fafc", border: "1px solid #cbd5e1" }} data-testid="nali-agent-guidance-panel">
      <div style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: "#1d4ed8", textTransform: "uppercase" }}>
          Conversational Naavi Agent • Live NALI + SJTE Context ({ctx?.data_freshness || "live"})
        </div>
        <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>
          {ctx?.current_step?.title || "Current Step"} ({ctx?.current_step?.curriculum} • {ctx?.current_step?.subject})
        </div>
      </div>

      {error && <div style={{ fontSize: 12, color: "#b91c1c", marginBottom: 8 }}>{error}</div>}

      {guidance && (
        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12, color: "#334155", background: "#fff", padding: 10, borderRadius: 8, border: "1px solid #e2e8f0" }}>
            <span><strong>Mastered:</strong> {prog?.mastered_count || 0}</span>
            <span><strong>In Progress:</strong> {prog?.in_progress_count || 0}</span>
            <span><strong>Needs Improvement:</strong> {prog?.needs_improvement_count || 0}</span>
            <span><strong>Not Assessed:</strong> {prog?.not_assessed_count || 0}</span>
            <span><strong>Interventions:</strong> {prog?.interventions?.completed_count || 0}/{prog?.interventions?.assigned_count || 0}</span>
          </div>

          {gaps.length > 0 && (
            <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 8, padding: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#9a3412", marginBottom: 4 }}>Identified Skill Gaps</div>
              {gaps.map((g) => (
                <div key={g.skill_id} style={{ fontSize: 12, color: "#7c2d12", marginBottom: 3 }}>
                  • <strong>{g.skill_name}</strong>: {Math.round(g.current_mastery * 100)}% (target {Math.round(g.required_threshold * 100)}%) — {g.evidence_supporting}
                </div>
              ))}
            </div>
          )}

          <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#1e3a8a" }}>
              Next Action: {rec?.recommended_action}
            </div>
            <div style={{ fontSize: 12, color: "#1e40af", marginTop: 4 }}>
              <strong>Why:</strong> {rec?.why_recommended}
            </div>
            {onOpenMarketplace && (
              <button
                type="button"
                onClick={() => onOpenMarketplace(ctx?.current_step?.step_id, ctx?.current_step?.title)}
                style={{ marginTop: 8, padding: "6px 12px", borderRadius: 6, border: "1px solid #2563eb", background: "#fff", color: "#1d4ed8", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
              >
                Open Marketplace for This Step
              </button>
            )}
          </div>

          {/* Conversational Agent Thread */}
          <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: 10 }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  disabled={loading}
                  onClick={() => sendChat(qp)}
                  style={{ padding: "4px 8px", borderRadius: 12, border: "1px solid #cbd5e1", background: "#f8fafc", fontSize: 11, cursor: "pointer" }}
                >
                  {qp}
                </button>
              ))}
            </div>

            {messages.length > 0 && (
              <div style={{ maxHeight: 180, overflowY: "auto", marginBottom: 8, display: "grid", gap: 6 }}>
                {messages.map((m, i) => (
                  <div key={i} style={{ padding: "7px 10px", borderRadius: 8, fontSize: 12, background: m.role === "student" ? "#e2e8f0" : "#eff6ff", color: "#0f172a" }}>
                    <strong>{m.role === "student" ? "You" : "Naavi Agent"}:</strong> {m.text}
                  </div>
                ))}
              </div>
            )}

            {pendingAction && (
              <div style={{ marginBottom: 8 }}>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => sendChat(`Confirm: ${pendingAction.label}`, pendingAction.action)}
                  style={{ padding: "6px 12px", borderRadius: 6, border: "none", background: "#16a34a", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  Confirm: {pendingAction.label}
                </button>
              </div>
            )}

            <div style={{ display: "flex", gap: 6 }}>
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") sendChat(); }}
                placeholder="Ask Naavi Agent about your skills, gaps, or improvement..."
                style={{ flex: 1, padding: "7px 10px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: 12 }}
              />
              <button
                type="button"
                disabled={loading || !question.trim()}
                onClick={() => sendChat()}
                style={{ padding: "7px 14px", borderRadius: 6, border: "none", background: "#1d4ed8", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
              >
                {loading ? "Thinking..." : "Send"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
