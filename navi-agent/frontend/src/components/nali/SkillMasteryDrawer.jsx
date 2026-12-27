import React, { useEffect, useState } from "react";

const API = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "")).replace(/\/+$/, "");

function getAuthHeaders() {
  const token = sessionStorage.getItem("nv_auth_token");
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export default function SkillMasteryDrawer({ pathId, onClose, onGeneratePlan, onStartRetentionReassessment }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reassessStatus, setReassessStatus] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const res = await fetch(`${API}/api/nali/mastery/${encodeURIComponent(pathId)}`, {
          headers: getAuthHeaders(),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.detail || `HTTP ${res.status}`);
        if (!cancelled) setData(json);
      } catch (e) {
        if (!cancelled) setError(e.message || "Failed to load skill mastery.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [pathId]);

  const retentionRecs = data?.retention_recommendations || [];

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", display: "flex", justifyContent: "flex-end", zIndex: 1200 }}>
      <div style={{ background: "#fff", width: "100%", maxWidth: 460, height: "100%", overflowY: "auto", padding: 24, boxShadow: "-8px 0 30px rgba(0,0,0,0.15)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 style={{ margin: 0, fontSize: 18 }}>NALI Skill Mastery, Misconceptions & Retention</h3>
          <button type="button" onClick={onClose} style={{ border: "none", background: "transparent", fontSize: 20, cursor: "pointer" }}>×</button>
        </div>

        {loading && <div style={{ fontSize: 13, color: "#64748b", marginBottom: 12 }}>Loading mastery & retention intelligence...</div>}
        {error && <div style={{ padding: 10, borderRadius: 8, background: "#fef2f2", color: "#b91c1c", fontSize: 13, marginBottom: 12 }}>{error}</div>}
        {reassessStatus && <div style={{ padding: 10, borderRadius: 8, background: "#eff6ff", color: "#1d4ed8", fontSize: 12, marginBottom: 12 }}>{reassessStatus}</div>}

        {data && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8, marginBottom: 16 }}>
              <div style={{ padding: 10, borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                <div style={{ fontSize: 11, color: "#64748b" }}>Avg Effective</div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>{Math.round((data.overall_readiness_summary?.average_mastery || 0) * 100)}%</div>
              </div>
              <div style={{ padding: 10, borderRadius: 10, background: "#fff7ed", border: "1px solid #fed7aa" }}>
                <div style={{ fontSize: 11, color: "#9a3412" }}>Active Gaps</div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>{data.overall_readiness_summary?.gap_count || 0}</div>
              </div>
              <div style={{ padding: 10, borderRadius: 10, background: "#fefce8", border: "1px solid #fde047" }}>
                <div style={{ fontSize: 11, color: "#854d0e" }}>Retention Due</div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>{data.overall_readiness_summary?.retention_due_count || 0}</div>
              </div>
            </div>

            {retentionRecs.length > 0 && (
              <div style={{ padding: 12, borderRadius: 10, background: "#fefce8", border: "1px solid #fde047", marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#854d0e", marginBottom: 6 }}>Retention Reinforcement Recommended</div>
                {retentionRecs.slice(0, 2).map((r) => (
                  <div key={r.skill_id} style={{ fontSize: 12, color: "#713f12", marginBottom: 6 }}>
                    <strong>{r.skill_name}:</strong> {r.reason}
                  </div>
                ))}
                {onStartRetentionReassessment ? (
                  <button
                    type="button"
                    disabled={retentionRecs[0]?.pending_reassessment_exists}
                    onClick={() => {
                      if (retentionRecs[0]?.pending_reassessment_exists) {
                        setReassessStatus("A retention reassessment is already in progress.");
                        return;
                      }
                      onStartRetentionReassessment();
                    }}
                    style={{
                      width: "100%",
                      padding: "8px 12px",
                      borderRadius: 8,
                      border: "none",
                      background: retentionRecs[0]?.pending_reassessment_exists ? "#94a3b8" : "#ca8a04",
                      color: "#fff",
                      fontWeight: 600,
                      fontSize: 12,
                      cursor: retentionRecs[0]?.pending_reassessment_exists ? "not-allowed" : "pointer",
                    }}
                  >
                    {retentionRecs[0]?.pending_reassessment_exists ? "Retention Reassessment In Progress" : "Start Unseen Retention Reassessment"}
                  </button>
                ) : (
                  <div style={{ fontSize: 11, color: "#854d0e" }}>Retention reassessment available from the step quiz panel.</div>
                )}
              </div>
            )}

            {(data.skills || []).map((s) => {
              const effPct = Math.round((s.effective_mastery ?? s.mastery_prob ?? 0) * 100);
              const lastPct = Math.round((s.last_assessed_mastery ?? s.mastery_prob ?? 0) * 100);
              const hasDecay = (s.evidence_count || 0) > 0 && Boolean(s.retention_decay_applied);
              const activeMis = s.active_misconceptions || [];
              const resolvedMis = s.resolved_misconceptions || [];
              return (
                <div key={s.skill_id} style={{ padding: 12, borderRadius: 10, border: "1px solid #e2e8f0", marginBottom: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600, fontSize: 14 }}>
                    <span>{s.skill_name || s.skill_id}</span>
                    <span>{effPct}%</span>
                  </div>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
                    Status: {s.status} • Confidence: {Math.round((s.confidence || 0) * 100)}% • {s.evidence_count || 0} attempts
                  </div>
                  {hasDecay && (
                    <div style={{ fontSize: 11, color: "#9a3412", marginTop: 4 }}>
                      Last Assessed: {lastPct}% → Effective Retention: {effPct}% ({s.days_since_last_assessment || 0}d elapsed)
                    </div>
                  )}
                  {(s.gap_reappearance_count || 0) > 0 && (
                    <div style={{ fontSize: 11, color: "#b91c1c", marginTop: 3 }}>
                      Gap Reappeared: {s.gap_reappearance_count} time(s)
                    </div>
                  )}
                  {activeMis.length > 0 && (
                    <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {activeMis.map((m) => (
                        <span
                          key={m.error_code}
                          title={`Occurrences: ${m.occurrences} (${m.status})`}
                          style={{ fontSize: 11, padding: "2px 6px", borderRadius: 6, background: m.confirmed ? "#fee2e2" : "#ffedd5", color: m.confirmed ? "#991b1b" : "#9a3412" }}
                        >
                          {m.confirmed ? "Misconception:" : "Watch:"} {String(m.error_code).replace(/_/g, " ")} ({m.occurrences}x)
                        </span>
                      ))}
                    </div>
                  )}
                  {resolvedMis.length > 0 && (
                    <div style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {resolvedMis.map((ec) => (
                        <span key={ec} style={{ fontSize: 11, padding: "2px 6px", borderRadius: 6, background: "#dcfce7", color: "#166534" }}>
                          Resolved: {String(ec).replace(/_/g, " ")}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {(data.gaps || []).length > 0 && onGeneratePlan && (
              <button
                type="button"
                onClick={() => onGeneratePlan(data.gaps.map((g) => g.skill_id))}
                style={{ width: "100%", marginTop: 12, padding: "10px 14px", borderRadius: 8, border: "none", background: "#16a34a", color: "#fff", fontWeight: 600, cursor: "pointer" }}
              >
                Generate Personalized Remediation Plan
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
