import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

const API = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

function isSyntheticTestEmail(email) {
  const e = String(email || "").toLowerCase();
  return !e || e.endsWith("@naavi.test") || e.startsWith("nali_live_") || e.includes("anonymous");
}

function formatName(email) {
  const local = String(email || "").split("@")[0].replace(/[._-]+/g, " ").replace(/\d+$/g, "").trim();
  return local ? local.replace(/\b\w/g, (c) => c.toUpperCase()) : email;
}

export default function AdminNaliIntelligencePanel({ getAdminHeaders }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [calibration, setCalibration] = useState(null);
  const [quality, setQuality] = useState(null);
  const [coverage, setCoverage] = useState(null);
  const [reflection, setReflection] = useState(null);

  const [students, setStudents] = useState([]);
  const [studentFilter, setStudentFilter] = useState("");
  const [showTestAccounts, setShowTestAccounts] = useState(false);
  const [selectedEmail, setSelectedEmail] = useState("");
  const [studentLoading, setStudentLoading] = useState(false);
  const [studentError, setStudentError] = useState("");
  const [studentGaps, setStudentGaps] = useState(null);
  const [studentRefl, setStudentRefl] = useState(null);
  const [showPendingSteps, setShowPendingSteps] = useState(false);
  const studentCacheRef = useRef({});
  const headersRef = useRef(getAdminHeaders);
  headersRef.current = getAdminHeaders;
  const reflectionRef = useRef(reflection);
  reflectionRef.current = reflection;
  const selectedEmailRef = useRef(selectedEmail);
  selectedEmailRef.current = selectedEmail;

  const loadStudentDetail = useCallback(async (email, forceRefresh = false) => {
    const clean = String(email || "").trim().toLowerCase();
    if (!clean) return;
    setSelectedEmail(clean);
    selectedEmailRef.current = clean;
    if (!forceRefresh && studentCacheRef.current[clean]) {
      setStudentGaps(studentCacheRef.current[clean].gaps);
      setStudentRefl(studentCacheRef.current[clean].refl);
      setStudentError("");
      setStudentLoading(false);
      return;
    }
    setStudentLoading(true);
    setStudentError("");
    try {
      const headers = headersRef.current ? headersRef.current() : { "Content-Type": "application/json" };
      const gapsRes = await fetch(`${API}/api/nali/mentor/students/${encodeURIComponent(clean)}/gaps`, { headers });
      if (!gapsRes.ok) {
        const errJson = await gapsRes.json().catch(() => ({}));
        throw new Error(errJson.detail || `Failed to load student skill gaps (HTTP ${gapsRes.status}).`);
      }
      const gapsJson = await gapsRes.json();
      const stuRecords = (reflectionRef.current?.records || []).filter(
        (r) => String(r.student_email || "").trim().toLowerCase() === clean
      );
      const stuReflObj = stuRecords.length
        ? {
            total_records: stuRecords.length,
            avg_learning_delta:
              stuRecords.reduce((acc, r) => acc + Number(r.learning_delta || 0), 0) / stuRecords.length,
          }
        : null;
      studentCacheRef.current[clean] = { gaps: gapsJson, refl: stuReflObj };
      setStudentGaps(gapsJson);
      setStudentRefl(stuReflObj);
    } catch (e) {
      setStudentError(e.message || "Could not load student NALI details.");
      setStudentGaps(null);
      setStudentRefl(null);
    } finally {
      setStudentLoading(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const headers = headersRef.current ? headersRef.current() : { "Content-Type": "application/json" };
      const [calRes, qualRes, covRes, reflRes, stuRes] = await Promise.all([
        fetch(`${API}/api/nali/calibration/audit`, { headers }),
        fetch(`${API}/api/nali/content/quality`, { headers }),
        fetch(`${API}/api/nali/content/coverage`, { headers }),
        fetch(`${API}/api/nali/reflection/analytics`, { headers }),
        fetch(`${API}/api/admin/monitoring/students`, { headers }),
      ]);

      const responses = [calRes, qualRes, covRes, reflRes];
      const unauthorized = responses.find((r) => r.status === 401 || r.status === 403);
      if (unauthorized) {
        throw new Error(`Admin authorization required (HTTP ${unauthorized.status}).`);
      }

      const [calJson, qualJson, covJson, reflJson, stuJson] = await Promise.all(
        [calRes, qualRes, covRes, reflRes, stuRes].map(async (r) => {
          if (!r.ok) return null;
          const ct = r.headers.get("content-type") || "";
          if (!ct.includes("application/json")) return null;
          return r.json().catch(() => null);
        })
      );

      if (!calJson && !qualJson && !covJson && !reflJson) {
        const statuses = [calRes, qualRes, covRes, reflRes].map((r) => r.status).join(", ");
        throw new Error(`NALI Admin Intelligence endpoints unavailable (HTTP statuses: ${statuses}).`);
      }

      setCalibration(calJson);
      setQuality(qualJson);
      setCoverage(covJson);
      setReflection(reflJson);
      reflectionRef.current = reflJson;

      const rawStudents = stuJson?.students || [];
      const seen = new Set();
      const uniqueStudents = [];
      for (const s of rawStudents) {
        const em = String(s.student_email || "").trim().toLowerCase();
        if (em && !seen.has(em)) {
          seen.add(em);
          uniqueStudents.push({
            email: em,
            name: formatName(em),
            progress: Math.round(Number(s.overall_progress_percentage || 0)),
            stage: s.current_academic_stage || "",
          });
        }
      }
      for (const r of (reflJson?.records || [])) {
        const em = String(r.student_email || "").trim().toLowerCase();
        if (em && !seen.has(em)) {
          seen.add(em);
          uniqueStudents.push({ email: em, name: formatName(em), progress: 0, stage: r.grade || "" });
        }
      }
      setStudents(uniqueStudents);
      const firstReal = uniqueStudents.find((s) => !isSyntheticTestEmail(s.email)) || uniqueStudents[0];
      if (firstReal && !selectedEmailRef.current) {
        loadStudentDetail(firstReal.email);
      }
    } catch (e) {
      setError(e.message || "Failed to load NALI Admin Intelligence.");
    } finally {
      setLoading(false);
    }
  }, [loadStudentDetail]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const visibleStudents = useMemo(() => {
    const q = studentFilter.trim().toLowerCase();
    return students.filter((s) => {
      if (!showTestAccounts && isSyntheticTestEmail(s.email)) return false;
      if (!q) return true;
      return s.email.includes(q) || s.name.toLowerCase().includes(q);
    });
  }, [students, studentFilter, showTestAccounts]);

  const calItems = calibration?.items || [];
  const totalValidResponses = calItems.reduce((acc, it) => acc + (it.valid_response_count || 0), 0);
  const maxDistinctStudents = calItems.reduce((acc, it) => Math.max(acc, it.distinct_students || 0), 0);

  const summary = studentGaps?.overall_readiness_summary || {};
  const skills = studentGaps?.skills || [];
  const gaps = studentGaps?.gaps || [];
  const retRecs = studentGaps?.retention_recommendations || [];
  const journey = studentGaps?.journey_summary || {};
  const assignedPaths = journey.assigned_paths || [];
  const stepDiagnostics = journey.step_diagnostics || [];
  const unassessedStepSkills = journey.unassessed_step_skills || [];
  const completedSteps = journey.completed_steps || [];
  const marketplaceRes = journey.marketplace_resources || [];

  return (
    <div data-testid="admin-nali-intelligence-panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Top Bar */}
      <div className="card" style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 17, color: "#0f172a" }}>NALI Student Skill Gaps &amp; Intelligence</h2>
          <div style={{ fontSize: 12, color: "#64748b" }}>Per-student skill gaps, mastery, misconceptions &amp; system calibration</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <label style={{ fontSize: 12, color: "#475569", display: "flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
            <input type="checkbox" checked={showTestAccounts} onChange={(e) => setShowTestAccounts(e.target.checked)} />
            Show test accounts
          </label>
          <button
            type="button"
            onClick={() => {
              studentCacheRef.current = {};
              loadAll();
              if (selectedEmail) loadStudentDetail(selectedEmail, true);
            }}
            disabled={loading}
            style={{ padding: "7px 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", fontWeight: 600, fontSize: 12, cursor: "pointer" }}
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      {loading && <div className="card" style={{ padding: 18, fontSize: 13, color: "#64748b" }}>Loading NALI student intelligence...</div>}
      {error && <div className="card" style={{ padding: 14, background: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b", fontSize: 13 }}>{error}</div>}

      {!loading && !error && (
        <>
          {/* Master-Detail Layout for 100+ Students */}
          <div className="nali-admin-split" data-testid="nali-per-student-inspector">
            {/* Left: Scalable Student Directory */}
            <div className="card" style={{ padding: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <strong style={{ fontSize: 13, color: "#0f172a" }}>Students ({visibleStudents.length})</strong>
              </div>
              <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                <input
                  type="text"
                  value={studentFilter}
                  onChange={(e) => setStudentFilter(e.target.value)}
                  placeholder="Search student..."
                  style={{ flex: 1, padding: "6px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 12 }}
                />
                {studentFilter.includes("@") && (
                  <button
                    type="button"
                    onClick={() => loadStudentDetail(studentFilter)}
                    style={{ padding: "6px 10px", borderRadius: 8, border: "none", background: "#16a34a", color: "#fff", fontWeight: 600, fontSize: 11, cursor: "pointer" }}
                  >
                    Go
                  </button>
                )}
              </div>

              <div style={{ maxHeight: 420, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6, paddingRight: 2 }}>
                {visibleStudents.length === 0 ? (
                  <div style={{ fontSize: 12, color: "#64748b", padding: 8 }}>No students found.</div>
                ) : (
                  visibleStudents.map((st) => {
                    const active = selectedEmail === st.email;
                    return (
                      <button
                        key={st.email}
                        type="button"
                        onClick={() => loadStudentDetail(st.email)}
                        style={{
                          textAlign: "left",
                          padding: "8px 10px",
                          borderRadius: 8,
                          border: active ? "1.5px solid #16a34a" : "1px solid #e2e8f0",
                          background: active ? "#f0fdf4" : "#fff",
                          cursor: "pointer",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 12.5, fontWeight: 700, color: active ? "#166534" : "#0f172a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {st.name}
                          </div>
                          <div style={{ fontSize: 11, color: "#64748b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {st.email}
                          </div>
                        </div>
                        <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 6px", borderRadius: 6, background: active ? "#dcfce7" : "#f1f5f9", color: active ? "#166534" : "#475569", flexShrink: 0 }}>
                          {st.progress}%
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right: Selected Student Skill Gaps & Mastery */}
            <div className="card" style={{ padding: 16 }}>
              {studentLoading && <div style={{ fontSize: 13, color: "#64748b" }}>Loading {selectedEmail}...</div>}
              {studentError && <div style={{ padding: 10, borderRadius: 8, background: "#fef2f2", color: "#991b1b", fontSize: 12 }}>{studentError}</div>}

              {!studentLoading && !studentError && studentGaps && (
                <>
                  {/* Header + Path Badge */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 16, color: "#0f172a" }}>{formatName(studentGaps.student_email)}</h3>
                      <div style={{ fontSize: 12, color: "#64748b" }}>
                        {studentGaps.student_email}
                        {assignedPaths[0] && ` • ${assignedPaths[0].curriculum} ${assignedPaths[0].grade}`}
                      </div>
                    </div>
                    {assignedPaths[0] && (
                      <span style={{ fontSize: 11, fontWeight: 600, padding: "4px 10px", borderRadius: 999, background: "#f1f5f9", color: "#334155" }}>
                        {assignedPaths[0].completed_steps_count} Steps Done • {journey.events_count || 0} Events
                      </span>
                    )}
                  </div>

                  {/* 4 Compact KPI Tiles */}
                  <div className="nali-kpi-grid">
                    <div style={{ padding: 10, borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                      <div style={{ fontSize: 11, color: "#64748b" }}>Journey Progress</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: "#0f172a" }}>{assignedPaths[0]?.overall_progress_percentage ?? 0}%</div>
                    </div>
                    <div style={{ padding: 10, borderRadius: 10, background: "#f0fdf4", border: "1px solid #bbf7d0" }}>
                      <div style={{ fontSize: 11, color: "#166534" }}>Skill Mastery</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: "#15803d" }}>{Math.round((summary.average_mastery || 0) * 100)}%</div>
                    </div>
                    <div style={{ padding: 10, borderRadius: 10, background: "#fff7ed", border: "1px solid #fed7aa" }}>
                      <div style={{ fontSize: 11, color: "#9a3412" }}>Topics to Improve</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: "#c2410c" }}>{gaps.length}</div>
                    </div>
                    <div style={{ padding: 10, borderRadius: 10, background: "#eff6ff", border: "1px solid #bfdbfe" }}>
                      <div style={{ fontSize: 11, color: "#1e40af" }}>Steps Tested</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: "#1d4ed8" }}>{stepDiagnostics.length}</div>
                    </div>
                  </div>

                  {/* Section 1: Steps Where Student Started / Completed Skill Check */}
                  <div style={{ marginBottom: 14 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>
                      Steps Where Student Started Skill Check ({stepDiagnostics.length})
                    </div>
                    {stepDiagnostics.length === 0 ? (
                      <div style={{ padding: 12, borderRadius: 8, background: "#f8fafc", fontSize: 12, color: "#64748b" }}>
                        This student hasn&apos;t started a Skill Check quiz on any step yet.
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {stepDiagnostics.map((sd) => {
                          const statusColors =
                            sd.progress_status === "Improving" || sd.progress_status === "Ready"
                              ? { bg: "#dcfce7", color: "#166534" }
                              : sd.progress_status === "Needs Practice"
                              ? { bg: "#ffedd5", color: "#9a3412" }
                              : { bg: "#e0f2fe", color: "#0369a1" };
                          return (
                            <div key={sd.step_id} style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid #cbd5e1", background: "#f8fafc" }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
                                <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", flex: 1 }}>
                                  {sd.step_title}
                                </div>
                                <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 9px", borderRadius: 999, background: statusColors.bg, color: statusColors.color, flexShrink: 0 }}>
                                  {sd.progress_status}
                                  {sd.learning_delta_pct !== null && sd.learning_delta_pct !== undefined
                                    ? ` (${sd.learning_delta_pct > 0 ? "+" : ""}${sd.learning_delta_pct}%)`
                                    : ""}
                                </span>
                              </div>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 11.5, color: "#475569", marginTop: 6 }}>
                                <span><strong>{sd.subject}</strong> • {sd.curriculum}</span>
                                <span>Quizzes: <strong>{sd.completed_assessments_count}/{sd.assessments_count}</strong></span>
                                {sd.score_total > 0 && (
                                  <span>Score: <strong>{sd.score_correct}/{sd.score_total}</strong></span>
                                )}
                                <span>Study Plans: <strong>{sd.study_plans_completed}/{sd.study_plans_count}</strong></span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Section 2: Assessed Topics & Skill Gaps */}
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>
                    Assessed Topics &amp; Skill Gaps ({skills.length})
                  </div>
                  {skills.length === 0 ? (
                    <div style={{ padding: 12, borderRadius: 8, background: "#f8fafc", fontSize: 12, color: "#64748b" }}>
                      No assessed topics recorded yet.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {skills.map((sk) => {
                        const effPct = Math.round((sk.effective_mastery ?? sk.mastery_prob ?? 0) * 100);
                        const lastPct = Math.round((sk.last_assessed_mastery ?? sk.mastery_prob ?? 0) * 100);
                        const hasDecay = (sk.evidence_count || 0) > 0 && Boolean(sk.retention_decay_applied);
                        const isGap = sk.status === "gap" || effPct < 65;
                        const activeMis = sk.active_misconceptions || [];
                        return (
                          <div key={sk.skill_id} style={{ padding: "10px 12px", borderRadius: 10, border: isGap ? "1px solid #fdba74" : "1px solid #e2e8f0", background: isGap ? "#fff7ed" : "#fff" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                              <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>{sk.skill_name || sk.skill_id}</div>
                              <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: sk.status === "mastered" ? "#dcfce7" : isGap ? "#fee2e2" : "#e0f2fe", color: sk.status === "mastered" ? "#166534" : isGap ? "#991b1b" : "#0369a1" }}>
                                {effPct}% • {sk.status === "mastered" ? "Ready" : isGap ? "Needs Practice" : "In Progress"}
                              </span>
                            </div>
                            <div style={{ height: 5, borderRadius: 999, background: "#e2e8f0", margin: "6px 0", overflow: "hidden" }}>
                              <div style={{ width: `${effPct}%`, height: "100%", background: sk.status === "mastered" ? "#16a34a" : isGap ? "#ea580c" : "#0284c7" }} />
                            </div>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, fontSize: 11, color: "#475569", alignItems: "center" }}>
                              <span>{sk.subject} • {sk.evidence_count || 0} questions answered</span>
                              {hasDecay && <span style={{ color: "#9a3412" }}>• Refresher needed ({sk.days_since_last_assessment || 0}d ago)</span>}
                              {(sk.gap_reappearance_count || 0) > 0 && <span style={{ color: "#b91c1c" }}>• Needs review ({sk.gap_reappearance_count}x)</span>}
                              {activeMis.map((m) => (
                                <span key={m.error_code} style={{ padding: "1px 6px", borderRadius: 4, background: "#fee2e2", color: "#991b1b" }}>
                                  Common mistake: {String(m.error_code).replace(/_/g, " ")} ({m.occurrences}x)
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}

                    </div>
                  )}

                  {unassessedStepSkills.length > 0 && (
                    <div style={{ marginTop: 12 }}>
                      <button
                        type="button"
                        onClick={() => setShowPendingSteps((v) => !v)}
                        style={{ background: "none", border: "none", padding: 0, fontSize: 11.5, fontWeight: 600, color: "#64748b", cursor: "pointer", textDecoration: "underline" }}
                      >
                        {showPendingSteps
                          ? `Hide untested step topics (${unassessedStepSkills.length})`
                          : `Show untested step topics (${unassessedStepSkills.length})`}
                      </button>
                      {showPendingSteps && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                          {unassessedStepSkills.map((us) => (
                            <div key={us.skill_id} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #e2e8f0", background: "#f8fafc", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                              <div>
                                <div style={{ fontSize: 12, fontWeight: 600, color: "#334155" }}>{us.skill_name}</div>
                                <div style={{ fontSize: 11, color: "#64748b" }}>Step {us.from_step_id} ({us.step_status}) • {us.subject}</div>
                              </div>
                              <span style={{ fontSize: 10.5, fontWeight: 600, padding: "2px 7px", borderRadius: 999, background: "#e2e8f0", color: "#475569" }}>
                                NOT TESTED YET
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Compact Footer Pills for Marketplace, Completed Steps & Reflection */}
                  {(completedSteps.length > 0 || marketplaceRes.length > 0 || (studentRefl?.total_records || 0) > 0 || retRecs.length > 0) && (
                    <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid #f1f5f9", display: "flex", flexWrap: "wrap", gap: 6, fontSize: 11 }}>
                      {completedSteps.length > 0 && (
                        <span style={{ padding: "3px 8px", borderRadius: 6, background: "#f1f5f9", color: "#334155" }}>
                          Steps Done: {completedSteps.slice(0, 4).map((s) => `#${s.step_id}`).join(", ")}{completedSteps.length > 4 ? ` +${completedSteps.length - 4}` : ""}
                        </span>
                      )}
                      {marketplaceRes.length > 0 && (
                        <span style={{ padding: "3px 8px", borderRadius: 6, background: "#eff6ff", color: "#1d4ed8" }}>
                          Marketplace: {marketplaceRes.slice(0, 2).map((m) => m.name).join(", ")}{marketplaceRes.length > 2 ? ` +${marketplaceRes.length - 2}` : ""}
                        </span>
                      )}
                      {(studentRefl?.total_records || 0) > 0 && (
                        <span style={{ padding: "3px 8px", borderRadius: 6, background: "#f0fdf4", color: "#166534" }}>
                          Avg Improvement: +{Math.round((studentRefl.avg_learning_delta || 0) * 1000) / 10}%
                        </span>
                      )}
                      {retRecs.length > 0 && (
                        <span style={{ padding: "3px 8px", borderRadius: 6, background: "#fefce8", color: "#854d0e" }}>
                          Retention Due: {retRecs[0].skill_name}
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Compact 3-Card System Summary */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
            <div className="card" style={{ padding: 14 }} data-testid="nali-panel-calibration">
              <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 6 }}>Calibration Readiness</div>
              <div style={{ fontSize: 12, color: "#334155" }}>
                {calibration?.total_evaluated ?? 0} items • {totalValidResponses} responses ({maxDistinctStudents} students max)
              </div>
              <div style={{ fontSize: 11, color: "#64748b", marginTop: 3 }}>
                IRT: {calibration?.irt_active ? `Active (${calibration.irt_calibrated_count})` : `Gated (${calibration?.uncalibrated_fallback || "bkt_staircase_v1"})`}
              </div>
            </div>

            <div className="card" style={{ padding: 14 }} data-testid="nali-panel-quality-coverage">
              <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 6 }}>Content &amp; Quality</div>
              <div style={{ fontSize: 12, color: "#334155" }}>
                {coverage?.total_approved_objectives ?? 0} Objectives • {coverage?.total_approved_skills ?? 0} Skills • {coverage?.total_approved_questions ?? 0} Questions
              </div>
              <div style={{ fontSize: 11, color: "#15803d", marginTop: 3 }}>
                {(quality?.flagged_low_quality || []).length} low-quality • {(quality?.overexposed_questions || []).length} overexposed
              </div>
            </div>

            <div className="card" style={{ padding: 14 }} data-testid="nali-panel-reflection">
              <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 6 }}>Cohort Effectiveness</div>
              <div style={{ fontSize: 12, color: "#334155" }}>
                {reflection?.total_records ?? 0} Reflections • Avg Delta {Math.round((reflection?.avg_learning_delta || 0) * 1000) / 10}%
              </div>
              <div style={{ fontSize: 11, color: "#64748b", marginTop: 3 }}>
                Reassessments: {reflection?.retention_reassessments_count ?? 0} • Reappeared: {reflection?.gap_reappearance_count ?? 0}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
