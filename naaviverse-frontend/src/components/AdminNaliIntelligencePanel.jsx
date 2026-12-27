import React, { useCallback, useEffect, useState } from "react";

const BASE_URL = (process.env.REACT_APP_API_BASE_URL || "http://localhost:4545").replace(/\/+$/, "");

export default function AdminNaliIntelligencePanel({ apiBase = BASE_URL }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [calibration, setCalibration] = useState(null);
  const [quality, setQuality] = useState(null);
  const [coverage, setCoverage] = useState(null);
  const [reflection, setReflection] = useState(null);
  const [studentEmailInput, setStudentEmailInput] = useState("");
  const [studentLoading, setStudentLoading] = useState(false);
  const [studentError, setStudentError] = useState("");
  const [studentGaps, setStudentGaps] = useState(null);

  const inspectStudent = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const clean = String(studentEmailInput || "").trim().toLowerCase();
    if (!clean) return;
    setStudentLoading(true);
    setStudentError("");
    try {
      const token = localStorage.getItem("superAdminToken") || localStorage.getItem("token") || "";
      if (!token) throw new Error("Admin authentication required.");
      const base = (apiBase || "").replace(/\/+$/, "");
      const res = await fetch(`${base}/api/nali/admin/students/${encodeURIComponent(clean)}/gaps`, {
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Failed to load student skill gaps (HTTP ${res.status}).`);
      setStudentGaps(await res.json());
    } catch (err) {
      setStudentError(err.message || "Could not load student skill gaps.");
      setStudentGaps(null);
    } finally {
      setStudentLoading(false);
    }
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = localStorage.getItem("superAdminToken") || localStorage.getItem("token") || "";
      if (!token) {
        throw new Error("Admin authentication required (missing session token).");
      }
      const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      };
      const base = (apiBase || "").replace(/\/+$/, "");
      const [calRes, qualRes, covRes, reflRes] = await Promise.all([
        fetch(`${base}/api/nali/calibration/audit`, { headers }),
        fetch(`${base}/api/nali/content/quality`, { headers }),
        fetch(`${base}/api/nali/content/coverage`, { headers }),
        fetch(`${base}/api/nali/reflection/analytics`, { headers }),
      ]);

      const responses = [calRes, qualRes, covRes, reflRes];
      const denied = responses.find((r) => r.status === 401 || r.status === 403);
      if (denied) {
        throw new Error(`Admin access denied (HTTP ${denied.status}).`);
      }

      const [calJson, qualJson, covJson, reflJson] = await Promise.all(
        responses.map(async (r) => (r.ok ? r.json() : null))
      );

      if (!calJson && !qualJson && !covJson && !reflJson) {
        throw new Error("NALI Admin Intelligence service is currently unavailable.");
      }

      setCalibration(calJson);
      setQuality(qualJson);
      setCoverage(covJson);
      setReflection(reflJson);
    } catch (e) {
      setError(e.message || "Failed to load NALI Admin Intelligence.");
    } finally {
      setLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const calItems = calibration?.items || [];
  const totalValidResponses = calItems.reduce((acc, it) => acc + (it.valid_response_count || 0), 0);
  const maxDistinctStudents = calItems.reduce((acc, it) => Math.max(acc, it.distinct_students || 0), 0);

  return (
    <div style={{ padding: 20, maxWidth: 1200, margin: "0 auto" }} data-testid="nv-admin-nali-intelligence">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20, color: "#0f172a" }}>NALI Academic Intelligence</h2>
          <div style={{ fontSize: 13, color: "#64748b", marginTop: 2 }}>
            Live read-only Calibration Readiness, Question Quality & Coverage, and Reflection Effectiveness via Node Proxy.
          </div>
        </div>
        <button
          type="button"
          onClick={loadAll}
          disabled={loading}
          style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: 13, cursor: "pointer" }}
        >
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {loading && (
        <div style={{ padding: 16, borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: 13, color: "#64748b" }}>
          Loading live NALI Admin Intelligence...
        </div>
      )}

      {error && (
        <div style={{ padding: 16, borderRadius: 10, background: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b", fontSize: 13 }}>
          <strong>Unavailable:</strong> {error}
        </div>
      )}

      {!loading && !error && (
        <>
          <form onSubmit={inspectStudent} style={{ padding: 14, borderRadius: 12, background: "#fff", border: "1px solid #e2e8f0", marginBottom: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div>
                <strong style={{ fontSize: 14, color: "#0f172a" }}>Per-Student Skill Gaps &amp; Mastery Lookup</strong>
                <div style={{ fontSize: 12, color: "#64748b" }}>Enter a student email to inspect their separate skill gaps, misconceptions, and retention status.</div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="email"
                  value={studentEmailInput}
                  onChange={(ev) => setStudentEmailInput(ev.target.value)}
                  placeholder="student@example.com"
                  style={{ padding: "7px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12, minWidth: 220 }}
                />
                <button type="submit" disabled={studentLoading} style={{ padding: "7px 12px", borderRadius: 8, border: "none", background: "#16a34a", color: "#fff", fontWeight: 600, fontSize: 12, cursor: "pointer" }}>
                  {studentLoading ? "Loading..." : "Inspect Student"}
                </button>
              </div>
            </div>
            {studentError && <div style={{ marginTop: 8, fontSize: 12, color: "#991b1b" }}>{studentError}</div>}
            {studentGaps && (
              <div style={{ marginTop: 10, fontSize: 12, color: "#334155" }}>
                <strong>{studentGaps.student_email}</strong> — Avg Mastery:{" "}
                {Math.round((studentGaps.overall_readiness_summary?.average_mastery || 0) * 100)}% • Active Gaps:{" "}
                {(studentGaps.gaps || []).length} • Tracked Skills: {(studentGaps.skills || []).length}
                {(studentGaps.skills || []).length > 0 && (
                  <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {studentGaps.skills.map((sk) => (
                      <span key={sk.skill_id} style={{ padding: "3px 8px", borderRadius: 6, background: sk.status === "gap" ? "#fee2e2" : "#f1f5f9", color: sk.status === "gap" ? "#991b1b" : "#0f172a" }}>
                        {sk.skill_name || sk.skill_id}: {Math.round((sk.effective_mastery ?? sk.mastery_prob ?? 0) * 100)}% ({sk.status})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </form>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 16 }}>
          {/* A. Calibration Readiness */}
          <div style={{ padding: 16, borderRadius: 12, background: "#fff", border: "1px solid #e2e8f0" }} data-testid="nv-panel-calibration">
            <h3 style={{ margin: "0 0 10px 0", fontSize: 15, color: "#0f172a" }}>A. Calibration Readiness</h3>
            {!calibration ? (
              <div style={{ fontSize: 12, color: "#64748b" }}>Calibration audit data unavailable.</div>
            ) : (
              <div style={{ fontSize: 13, color: "#334155", display: "flex", flexDirection: "column", gap: 6 }}>
                <div><strong>Items Evaluated:</strong> {calibration.total_evaluated ?? 0}</div>
                <div><strong>Valid Responses:</strong> {totalValidResponses} (Max Distinct Students/Item: {maxDistinctStudents})</div>
                <div>
                  <strong>IRT Status:</strong>{" "}
                  {calibration.irt_active
                    ? `Active (${calibration.irt_calibrated_count} calibrated)`
                    : `Gated — Fallback Active (${calibration.uncalibrated_fallback || "bkt_staircase_v1"})`}
                </div>
                <div><strong>DINA Status:</strong> {calibration.dina_active ? "Active" : "Inactive (insufficient multi-skill data)"}</div>
              </div>
            )}
          </div>

          {/* B. Question Quality & Content Coverage */}
          <div style={{ padding: 16, borderRadius: 12, background: "#fff", border: "1px solid #e2e8f0" }} data-testid="nv-panel-quality">
            <h3 style={{ margin: "0 0 10px 0", fontSize: 15, color: "#0f172a" }}>B. Question Quality & Content Coverage</h3>
            {!quality && !coverage ? (
              <div style={{ fontSize: 12, color: "#64748b" }}>Quality and coverage data unavailable.</div>
            ) : (
              <div style={{ fontSize: 13, color: "#334155", display: "flex", flexDirection: "column", gap: 6 }}>
                {coverage && (
                  <div>
                    <strong>Approved Content:</strong> {coverage.total_approved_objectives ?? 0} Objectives • {coverage.total_approved_skills ?? 0} Skills • {coverage.total_approved_questions ?? 0} Questions
                  </div>
                )}
                {quality && (
                  <>
                    <div>
                      <strong>Difficulty Mix:</strong> Easy {quality.difficulty_distribution?.easy ?? 0} / Medium {quality.difficulty_distribution?.medium ?? 0} / Hard {quality.difficulty_distribution?.hard ?? 0}
                    </div>
                    <div>
                      <strong>Warnings:</strong> {(quality.flagged_low_quality || []).length} low-quality • {(quality.overexposed_questions || []).length} overexposed • {(quality.duplicate_prompt_groups || []).length} duplicate groups
                    </div>
                  </>
                )}
                {coverage && (
                  <div style={{ fontSize: 12, color: (coverage.skills_missing_questions || []).length > 0 ? "#b91c1c" : "#15803d" }}>
                    {(coverage.skills_missing_questions || []).length > 0
                      ? `Missing questions for: ${coverage.skills_missing_questions.join(", ")}`
                      : "All approved skills have question coverage."}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* C. Reflection & Learning Effectiveness */}
          <div style={{ padding: 16, borderRadius: 12, background: "#fff", border: "1px solid #e2e8f0" }} data-testid="nv-panel-reflection">
            <h3 style={{ margin: "0 0 10px 0", fontSize: 15, color: "#0f172a" }}>C. Reflection & Learning Effectiveness</h3>
            {!reflection ? (
              <div style={{ fontSize: 12, color: "#64748b" }}>Reflection analytics unavailable.</div>
            ) : (reflection.total_records || 0) === 0 ? (
              <div style={{ fontSize: 12, color: "#64748b" }}>No reflection records recorded yet.</div>
            ) : (
              <div style={{ fontSize: 13, color: "#334155", display: "flex", flexDirection: "column", gap: 6 }}>
                <div><strong>Total Reflections:</strong> {reflection.total_records}</div>
                <div><strong>Avg Learning Delta:</strong> {Math.round((reflection.avg_learning_delta || 0) * 1000) / 10}%</div>
                <div>
                  <strong>Retention Reassessments:</strong> {reflection.retention_reassessments_count ?? 0} (Recovered: {reflection.retention_recovered_count ?? 0})
                </div>
                <div>
                  <strong>Gap Reappearances:</strong> {reflection.gap_reappearance_count ?? 0} • <strong>Misconceptions Resolved:</strong> {reflection.misconceptions_resolved_total ?? 0}
                </div>
                <div><strong>Failed Interventions:</strong> {reflection.failed_interventions_count ?? 0}</div>
              </div>
            )}
          </div>
        </div>
        </>
      )}
    </div>
  );
}
