import React, { useEffect, useState, useMemo } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import "./AdminStudentMonitoring.scss";

const API = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "")).replace(/\/+$/, "");

function CapIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
      <path d="M6 12v5c3 3 9 3 12 0v-5" />
    </svg>
  );
}

function formatStudentDisplayName(email) {
  if (!email) return "Student";
  const local = String(email).split("@")[0].replace(/[._-]+/g, " ").replace(/\d+$/g, "").trim();
  if (!local) return email;
  return local.replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatHealthLabel(health) {
  if (health === "ON_TRACK") return { text: "On Track", cls: "on" };
  if (health === "CRITICAL_DELAY") return { text: "Critical Delay", cls: "critical" };
  if (health === "BEHIND_SCHEDULE") return { text: "Behind Schedule", cls: "behind" };
  return { text: health || "Active", cls: "on" };
}

function formatShortTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function extractStepMarketplaceItems(stepObj) {
  if (!stepObj) return [];
  const rawList = [];
  const mp = stepObj.marketplace;
  if (mp && typeof mp === "object") {
    [
      ["macro_free", "Free"],
      ["micro_structured", "Structured"],
      ["nano_expert", "1:1 Expert"],
    ].forEach(([key, tier]) => {
      if (Array.isArray(mp[key])) {
        mp[key].forEach((r) => rawList.push({ r, tier }));
      }
    });
    ["mentors", "vendors", "institutions", "distributors"].forEach((catKey) => {
      if (Array.isArray(mp[catKey])) {
        mp[catKey].forEach((r) => rawList.push({ r, tier: r?.cost || r?.price ? "Marketplace" : "Free", catFallback: catKey }));
      }
    });
  }
  [
    ["macro_view", "Free"],
    ["micro_view", "Structured"],
    ["nano_view", "1:1 Expert"],
  ].forEach(([viewKey, tier]) => {
    const viewMp = stepObj[viewKey]?.marketplace;
    if (Array.isArray(viewMp)) {
      viewMp.forEach((r) => rawList.push({ r, tier }));
    } else if (viewMp && typeof viewMp === "object") {
      Object.entries(viewMp).forEach(([catKey, arr]) => {
        if (Array.isArray(arr)) {
          arr.forEach((r) => rawList.push({ r, tier, catFallback: catKey }));
        }
      });
    }
  });

  const seen = new Set();
  const out = [];
  rawList.forEach(({ r, tier, catFallback }) => {
    if (!r || !(r.name || r.title || r.provider_name)) return;
    const name = r.name || r.title || r.provider_name;
    const k = `${String(name).toLowerCase()}|${tier}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({
      name,
      tier,
      category: r.category || catFallback || r.type || "Resource",
      cost: r.cost || r.price || r.cost_display || (tier === "Free" ? "Free" : ""),
      why: r.why || r.value || r.expected_outcomes || r.description || "",
      url: r.url || r.website || r.source_url || "",
    });
  });
  return out;
}

function formatHoursSpent(hoursVal, startedAt, completionDate) {
  let hrs = Number(hoursVal || 0);
  if (hrs <= 0 && startedAt && completionDate) {
    const s = new Date(startedAt);
    const c = new Date(completionDate);
    if (!Number.isNaN(s.getTime()) && !Number.isNaN(c.getTime()) && c > s) {
      hrs = (c.getTime() - s.getTime()) / 3600000;
    }
  }
  if (hrs <= 0) return "0m";
  if (hrs < 1) return `${Math.max(1, Math.round(hrs * 60))}m`;
  if (hrs < 24) return `${hrs.toFixed(1)}h`;
  const days = Math.floor(hrs / 24);
  const remH = Math.round(hrs % 24);
  return remH > 0 ? `${days}d ${remH}h` : `${days}d`;
}

export default function AdminStudentMonitoring({ getAdminHeaders }) {
  const [overview, setOverview] = useState(null);
  const [students, setStudents] = useState([]);
  const [allStudentsUnfiltered, setAllStudentsUnfiltered] = useState([]);
  const [publishedPathsList, setPublishedPathsList] = useState([]);
  const [events, setEvents] = useState([]);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [kpiModalKey, setKpiModalKey] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [loadingPathId, setLoadingPathId] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [eventTypeFilter, setEventTypeFilter] = useState("");
  const [adminNote, setAdminNote] = useState("");
  const [rejectReason] = useState("Incomplete or unclear transcript/evidence");
  const [actionMsg, setActionMsg] = useState("");
  const [stepFilter, setStepFilter] = useState("all");
  const [stepSearch, setStepSearch] = useState("");
  const [verifyReviewAct, setVerifyReviewAct] = useState(null);
  const [verifyRejectNote, setVerifyRejectNote] = useState("Incomplete or unclear transcript/evidence");
  const [verifyingBusy, setVerifyingBusy] = useState(false);
  const [naliSummary, setNaliSummary] = useState(null);

  async function loadMonitoring() {
    setLoading(true);
    setError("");
    try {
      const headers = getAdminHeaders(false);
      // Fetch overview, full student list, published paths, and recent events once;
      // search/status/event filters run instantaneously in-memory below.
      const [ovRes, stRes, pubRes, evRes] = await Promise.all([
        fetch(`${API}/api/admin/monitoring/overview`, { headers }),
        fetch(`${API}/api/admin/monitoring/students`, { headers }),
        fetch(`${API}/api/admin/paths?status=published`, { headers }),
        fetch(`${API}/api/admin/monitoring/events?limit=50`, { headers }),
      ]);
      if (!ovRes.ok || !stRes.ok || !evRes.ok) {
        throw new Error(`Monitoring API error (${ovRes.status}/${stRes.status}/${evRes.status})`);
      }
      const [ovJson, stJson, pubJson, evJson] = await Promise.all([
        ovRes.json(),
        stRes.json(),
        pubRes.ok ? pubRes.json() : [],
        evRes.json(),
      ]);
      const allStudents = stJson.students || [];
      setOverview(ovJson);
      setAllStudentsUnfiltered(allStudents);
      setPublishedPathsList(Array.isArray(pubJson) ? pubJson : []);
      setEvents(evJson.events || []);
      try {
        const [reflRes, covRes] = await Promise.all([
          fetch(`${API}/api/nali/reflection/analytics`, { headers }),
          fetch(`${API}/api/nali/content/coverage`, { headers }),
        ]);
        if (reflRes.ok && covRes.ok) {
          setNaliSummary({
            reflection: await reflRes.json(),
            coverage: await covRes.json(),
          });
        }
      } catch {}
    } catch (e) {
      setError(e.message || "Failed to load student monitoring.");
    } finally {
      setLoading(false);
    }
  }

  async function openStudentDetail(pathId) {
    setActionMsg("");
    setStepFilter("all");
    setStepSearch("");
    setDetailLoading(true);
    setLoadingPathId(pathId);
    setKpiModalKey(null);
    try {
      const headers = getAdminHeaders(false);
      const res = await fetch(`${API}/api/admin/monitoring/students/${encodeURIComponent(pathId)}`, { headers });
      if (res.ok) {
        const data = await res.json();
        setSelectedDetail(data);
      } else {
        setActionMsg(`Could not load journey details for ${pathId} (status ${res.status}).`);
      }
    } catch (err) {
      setActionMsg(err.message || "Failed to load student journey details.");
    } finally {
      setDetailLoading(false);
      setLoadingPathId("");
    }
  }

  async function handleVerifyEvidence(pathId, activityId) {
    setVerifyingBusy(true);
    try {
      const headers = getAdminHeaders(true);
      const res = await fetch(`${API}/api/student-progress/evidence/verify`, {
        method: "POST",
        headers,
        body: JSON.stringify({ path_id: pathId, activity_id: activityId, verified_by: "admin" }),
      });
      if (res.ok) {
        setActionMsg(`Verified academic evidence for Step ${String(activityId).replace(/^step_/i, "")}.`);
        setVerifyReviewAct(null);
        await openStudentDetail(pathId);
        await loadMonitoring();
      }
    } finally {
      setVerifyingBusy(false);
    }
  }

  async function handleRejectEvidence(pathId, activityId, customReason) {
    setVerifyingBusy(true);
    try {
      const headers = getAdminHeaders(true);
      const res = await fetch(`${API}/api/admin/monitoring/students/${encodeURIComponent(pathId)}/reject-evidence`, {
        method: "POST",
        headers,
        body: JSON.stringify({ activity_id: activityId, reason: customReason || rejectReason }),
      });
      if (res.ok) {
        setActionMsg(`Rejected evidence for Step ${String(activityId).replace(/^step_/i, "")}.`);
        setVerifyReviewAct(null);
        await openStudentDetail(pathId);
        await loadMonitoring();
      }
    } finally {
      setVerifyingBusy(false);
    }
  }

  async function handleAddNoteOrFlag(pathId, flagged) {
    const headers = getAdminHeaders(true);
    const body = { note: adminNote };
    if (typeof flagged === "boolean") body.flagged_for_followup = flagged;
    const res = await fetch(`${API}/api/admin/monitoring/students/${encodeURIComponent(pathId)}/note`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    if (res.ok) {
      setActionMsg("Saved administrative update.");
      setAdminNote("");
      await openStudentDetail(pathId);
      await loadMonitoring();
    }
  }

  useEffect(() => {
    loadMonitoring();
  }, []);

  // Instant client-side filtering without re-hitting MongoDB on filter changes
  const filteredStudents = useMemo(() => {
    const q = (search || "").trim().toLowerCase();
    return (allStudentsUnfiltered || []).filter((s) => {
      if (q) {
        const hay = `${s.student_email || ""} ${s.path_id || ""} ${s.target_destination || ""} ${s.current_academic_stage || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const health = s.schedule_health_status;
      if (statusFilter === "attention" && !(health === "BEHIND_SCHEDULE" || health === "CRITICAL_DELAY" || s.flagged_for_followup)) {
        return false;
      }
      if (statusFilter === "completed" && Number(s.overall_progress_percentage || 0) < 100) {
        return false;
      }
      if (statusFilter === "flagged" && !s.flagged_for_followup) {
        return false;
      }
      return true;
    });
  }, [allStudentsUnfiltered, search, statusFilter]);

  const filteredEvents = useMemo(() => {
    if (!eventTypeFilter) return events;
    return (events || []).filter((ev) => ev.event_type === eventTypeFilter);
  }, [events, eventTypeFilter]);

  const roadmapStepLookup = useMemo(() => {
    const map = {};
    const rm = selectedDetail?.roadmap_data || {};
    const rawSteps = Array.isArray(rm.steps) && rm.steps.length > 0
      ? rm.steps
      : (Array.isArray(rm.alternatives) && rm.alternatives[0]?.steps) || [];
    rawSteps.forEach((s, idx) => {
      const idStr = String(s.id ?? idx + 1);
      map[idStr] = s;
      map[`step_${idStr}`] = s;
      if (s.title) map[s.title.toLowerCase()] = s;
    });
    return map;
  }, [selectedDetail]);

  const filteredDetailActivities = useMemo(() => {
    if (!selectedDetail?.progress_document?.activities_progress) return [];
    const list = Object.values(selectedDetail.progress_document.activities_progress);
    const q = stepSearch.trim().toLowerCase();
    return list.filter((act) => {
      if (stepFilter === "completed" && act.status !== "COMPLETED") return false;
      if (stepFilter === "in_progress" && act.status !== "IN_PROGRESS") return false;
      if (stepFilter === "blocked" && act.status !== "BLOCKED") return false;
      if (stepFilter === "pending_ev" && !(act.verification_state !== "verified_evidence" && (act.status === "COMPLETED" || (act.uploaded_evidence || []).length > 0))) return false;
      if (q) {
        return (
          String(act.activity_title || "").toLowerCase().includes(q) ||
          String(act.activity_id || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [selectedDetail, stepFilter, stepSearch]);

  // Live KPI counts derived consistently from actual live lists so Card Count === Pop-up Items!
  const kpiLive = useMemo(() => {
    const base = allStudentsUnfiltered;
    const uniqueStudentsMap = new Map();
    base.forEach((s) => {
      if (s.student_email && !uniqueStudentsMap.has(s.student_email)) {
        uniqueStudentsMap.set(s.student_email, s);
      }
    });
    const onTrack = base.filter((s) => s.schedule_health_status === "ON_TRACK");
    const attention = base.filter((s) => ["BEHIND_SCHEDULE", "CRITICAL_DELAY"].includes(s.schedule_health_status) || s.flagged_for_followup);
    const blocked = base.filter((s) => (s.blocked_count || 0) > 0 || s.schedule_health_status === "BLOCKED");
    const evidenceStudents = base.filter((s) => (s.evidence_awaiting_verification || 0) > 0);
    const totalPendingEvidenceSteps = base.reduce((acc, s) => acc + (s.evidence_awaiting_verification || 0), 0);
    const completed = base.filter((s) => (s.overall_progress_percentage || 0) >= 100);

    return {
      publishedCount: publishedPathsList.length || overview?.total_published_academic_paths || 0,
      assignedStudents: Array.from(uniqueStudentsMap.values()),
      activeJourneys: base,
      onTrack,
      attention,
      blocked,
      evidenceStudents,
      totalPendingEvidenceSteps,
      completed,
    };
  }, [allStudentsUnfiltered, publishedPathsList, overview]);

  const kpiCards = [
    { key: "published", label: "Published Paths", val: kpiLive.publishedCount, tone: "indigo", desc: "Published academic pathways live for students" },
    { key: "assigned", label: "Assigned Students", val: kpiLive.assignedStudents.length, tone: "blue", desc: "Unique students currently enrolled in tracked paths" },
    { key: "active", label: "Active Journeys", val: kpiLive.activeJourneys.length, tone: "emerald", desc: "Active student academic journeys currently tracked" },
    { key: "on_track", label: "On Track", val: kpiLive.onTrack.length, tone: "emerald", desc: "Students progressing on or ahead of schedule" },
    { key: "attention", label: "Needs Attention", val: kpiLive.attention.length, tone: "amber", desc: "Students behind schedule, delayed, or flagged" },
    { key: "blocked", label: "Blocked", val: kpiLive.blocked.length, tone: "rose", desc: "Students with blocked prerequisites" },
    { key: "evidence", label: "Evidence Pending", val: kpiLive.totalPendingEvidenceSteps, tone: "amber", desc: `${kpiLive.evidenceStudents.length} student(s) with ${kpiLive.totalPendingEvidenceSteps} completed step(s) awaiting verification` },
    { key: "completed", label: "Completed", val: kpiLive.completed.length, tone: "emerald", desc: "Students who completed 100% of their academic path" },
  ];

  const kpiModalData = useMemo(() => {
    if (!kpiModalKey) return null;
    const card = kpiCards.find((c) => c.key === kpiModalKey);
    if (kpiModalKey === "published") {
      return { card, mode: "paths", paths: publishedPathsList, matchedStudents: [] };
    }
    const map = {
      assigned: kpiLive.assignedStudents,
      active: kpiLive.activeJourneys,
      on_track: kpiLive.onTrack,
      attention: kpiLive.attention,
      blocked: kpiLive.blocked,
      evidence: kpiLive.evidenceStudents,
      completed: kpiLive.completed,
    };
    return { card, mode: "students", paths: [], matchedStudents: map[kpiModalKey] || [] };
  }, [kpiModalKey, kpiCards, kpiLive, publishedPathsList]);

  if (loading && !overview) {
    return <div className="card" style={{ padding: 24 }} data-testid="admin-mon-loading">Loading Academic Student Monitoring...</div>;
  }

  if (error) {
    return (
      <div className="card" style={{ padding: 24, borderColor: "#ef4444" }} data-testid="admin-mon-error">
        <p style={{ color: "#dc2626", marginBottom: 12 }}>{error}</p>
        <button type="button" className="btn-primary" onClick={loadMonitoring}>Retry</button>
      </div>
    );
  }

  return (
    <div className="asm-root" data-testid="admin-student-monitoring">
      {actionMsg && (
        <div className="asm-alert"><span>{actionMsg}</span></div>
      )}

      {/* A. Clickable Live Overview KPIs */}
      <div className="asm-kpi-grid" data-testid="admin-mon-overview">
        {kpiCards.map((k) => (
          <button
            key={k.key}
            type="button"
            className={`asm-kpi-card asm-kpi-card--${k.tone} asm-kpi-card--clickable`}
            onClick={() => setKpiModalKey(k.key)}
            title={`${k.desc} (Click to view)`}
          >
            <div className="asm-kpi-card__lbl">{k.label}</div>
            <div className="asm-kpi-card__row">
              <div className="asm-kpi-card__val">{k.val}</div>
              <span className="asm-kpi-card__hint">View →</span>
            </div>
          </button>
        ))}
      </div>

      {/* B. Academic Student Journeys Table */}
      <div className="asm-panel">
        <div className="asm-toolbar">
          <div className="asm-toolbar__title">
            <strong>Academic Student Journeys ({filteredStudents.length})</strong>
            <span>Live student progress, learning pace, and verification status across all tracked paths</span>
          </div>
          <input
            type="text"
            className="asm-toolbar__input"
            placeholder="Search student, path, destination..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") loadMonitoring(); }}
          />
          <select className="asm-toolbar__select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Statuses</option>
            <option value="attention">Needing Attention</option>
            <option value="flagged">Flagged</option>
            <option value="completed">Completed</option>
          </select>
          <button type="button" className="btn-primary" onClick={loadMonitoring}>Refresh</button>
        </div>

        {naliSummary && (
          <div style={{ marginBottom: 14, padding: "10px 14px", borderRadius: 10, background: "#f0fdf4", border: "1px solid #bbf7d0", fontSize: 12, color: "#14532d", display: "flex", gap: 16, flexWrap: "wrap" }}>
            <span><strong>NALI Coverage:</strong> {naliSummary.coverage?.total_approved_objectives || 0} objectives · {naliSummary.coverage?.total_approved_skills || 0} skills · {naliSummary.coverage?.total_approved_questions || 0} questions</span>
            <span><strong>NALI Reflection:</strong> {naliSummary.reflection?.total_records || 0} outcomes · Avg Δ Mastery: {((naliSummary.reflection?.avg_learning_delta || 0) * 100).toFixed(1)}% · Failed Interventions: {naliSummary.reflection?.failed_interventions_count || 0}</span>
          </div>
        )}

        {filteredStudents.length === 0 ? (
          <p style={{ color: "#64748b", margin: 0 }}>No tracked academic student journeys match this filter.</p>
        ) : (
          <div className="asm-table-wrap">
            <table className="asm-table" data-testid="admin-mon-student-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Academic Goal / Path</th>
                  <th>Academic Progress (SJTE)</th>
                  <th>Status</th>
                  <th title="Expected Completion Date (ETA) based on the student's actual learning pace">Expected Completion (ETA)</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredStudents.map((st) => {
                  const displayName = formatStudentDisplayName(st.student_email);
                  const health = formatHealthLabel(st.schedule_health_status);
                  const pct = st.overall_progress_percentage ?? 0;
                  const verPct = st.verified_progress_percentage ?? 0;
                  const isSelected = selectedDetail?.path_id === st.path_id;
                  const etaDisplay = st.actual_pace_eta_date || (st.eta_status === "unavailable" ? "Calibrating" : st.eta_status);
                  return (
                    <tr key={st.path_id} className={isSelected ? "is-selected" : ""}>
                      <td>
                        <div className="asm-student-cell">
                          <div className="asm-avatar">{displayName[0]?.toUpperCase() || "S"}</div>
                          <div>
                            <div className="asm-student-name">{displayName}</div>
                            <div className="asm-student-email">{st.student_email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="asm-path-cell">
                        <div className="asm-path-title">{st.target_destination || st.path_title || "Academic Pathway"}</div>
                        <div className="asm-path-stage">
                          v{st.assigned_version || 1} • {st.current_academic_stage || "Active Journey"}
                        </div>
                      </td>
                      <td className="asm-progress-cell">
                        <div className="asm-prog-top">
                          <strong><CapIcon size={12} /> {pct}% reported</strong>
                          <span>{verPct}% verified</span>
                        </div>
                        <div className="asm-prog-bar">
                          <div className="asm-prog-reported" style={{ width: `${Math.min(100, pct)}%` }} />
                          <div className="asm-prog-verified" style={{ width: `${Math.min(100, verPct)}%` }} />
                        </div>
                        <div className="asm-prog-sub">
                          {st.completed_activities_count ?? 0}/{st.total_activities_count ?? 0} steps completed
                          {st.evidence_awaiting_verification > 0 ? ` • ${st.evidence_awaiting_verification} awaiting verify` : ""}
                        </div>
                      </td>
                      <td>
                        <span className={`asm-health-pill asm-health-pill--${health.cls}`}>
                          {health.text}{st.flagged_for_followup ? " • Flagged" : ""}
                        </span>
                      </td>
                      <td>
                        <div className="asm-eta-pill">{etaDisplay}</div>
                        <div className="asm-eta-sub">
                          {st.actual_pace_eta_date ? "Est. goal completion" : "Needs 2+ timed steps"}
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="asm-inspect-btn"
                          onClick={() => openStudentDetail(st.path_id)}
                          disabled={detailLoading}
                        >
                          {detailLoading && loadingPathId === st.path_id ? "Loading..." : "Inspect Journey →"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* D. Chronological Journey Events
      <div className="asm-panel" data-testid="admin-mon-events">
        <div className="asm-toolbar" style={{ marginBottom: 12 }}>
          <div className="asm-toolbar__title">
            <strong>Chronological Activity Log ({filteredEvents.length})</strong>
            <span>Audit trail of student completions, assignments, and evidence verifications</span>
          </div>
          <select className="asm-toolbar__select" value={eventTypeFilter} onChange={(e) => setEventTypeFilter(e.target.value)}>
            <option value="">All Event Types</option>
            <option value="ACTIVITY_STARTED">ACTIVITY_STARTED</option>
            <option value="ACTIVITY_COMPLETED">ACTIVITY_COMPLETED</option>
            <option value="EVIDENCE_VERIFIED">EVIDENCE_VERIFIED</option>
            <option value="EVIDENCE_REJECTED">EVIDENCE_REJECTED</option>
            <option value="PATH_ASSIGNED">PATH_ASSIGNED</option>
            <option value="PATH_REGENERATED">PATH_REGENERATED</option>
            <option value="PATH_REPLANNED">PATH_REPLANNED</option>
          </select>
        </div>
        {filteredEvents.length === 0 ? (
          <p style={{ color: "#64748b", margin: 0 }}>No activity events recorded yet.</p>
        ) : (
          <div className="asm-events-list">
            {filteredEvents.map((ev) => {
              const evCls = ev.event_type === "ACTIVITY_COMPLETED"
                ? "completed"
                : ev.event_type === "EVIDENCE_VERIFIED"
                  ? "verified"
                  : ev.event_type === "EVIDENCE_REJECTED"
                    ? "rejected"
                    : "default";
              return (
                <div key={ev.event_id} className="asm-event-row">
                  <span>
                    <span className={`asm-event-badge asm-event-badge--${evCls}`}>{ev.event_type}</span>
                    <strong>{formatStudentDisplayName(ev.student_email)}</strong>
                    {ev.activity_id ? ` · ${ev.activity_id.replace("step_", "Step ")}` : ""}
                    {ev.new_status ? ` (${ev.previous_status || "—"} → ${ev.new_status})` : ""}
                  </span>
                  <span style={{ color: "#64748b", flexShrink: 0 }}>{formatShortTime(ev.created_at)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div> */}

      {/* KPI Drill-Down Pop-up Modal */}
      {kpiModalData && createPortal(
        <div className="asm-modal-overlay" onClick={() => setKpiModalKey(null)}>
          <div className="asm-modal-card asm-kpi-modal" onClick={(e) => e.stopPropagation()}>
            <div className="asm-modal-head">
              <div>
                <h3>{kpiModalData.card?.label}: {kpiModalData.card?.val}</h3>
                <p>{kpiModalData.card?.desc}</p>
              </div>
              <button type="button" className="asm-modal-close" onClick={() => setKpiModalKey(null)} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>Close <X size={14} /></button>
            </div>
            <div className="asm-modal-body">
              {kpiModalData.mode === "paths" ? (
                kpiModalData.paths.length === 0 ? (
                  <p className="asm-modal-empty">No published academic paths found.</p>
                ) : (
                  <div className="asm-kpi-list">
                    {kpiModalData.paths.map((p) => (
                      <div key={p.id || p._id} className="asm-kpi-list-row">
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="asm-student-name">{p.target_goal || p.roadmap_data?.path_title || "Published Path"}</div>
                          <div className="asm-student-email">From: {p.current_position || "—"}</div>
                        </div>
                        <span className="asm-health-pill asm-health-pill--on">Published</span>
                      </div>
                    ))}
                  </div>
                )
              ) : kpiModalData.matchedStudents.length === 0 ? (
                <p className="asm-modal-empty">No students currently match "{kpiModalData.card?.label}".</p>
              ) : (
                <div className="asm-kpi-list">
                  {kpiModalData.matchedStudents.map((st) => {
                    const health = formatHealthLabel(st.schedule_health_status);
                    return (
                      <div key={st.path_id} className="asm-kpi-list-row">
                        <div className="asm-student-cell">
                          <div className="asm-avatar">{formatStudentDisplayName(st.student_email)[0]?.toUpperCase() || "S"}</div>
                          <div>
                            <div className="asm-student-name">{formatStudentDisplayName(st.student_email)}</div>
                            <div className="asm-student-email">{st.target_destination || st.path_title}</div>
                          </div>
                        </div>
                        <div className="asm-kpi-list-metrics">
                          <span><strong>{st.overall_progress_percentage ?? 0}%</strong> reported</span>
                          <span><strong>{st.evidence_awaiting_verification ?? 0}</strong> awaiting verify</span>
                          <span className={`asm-health-pill asm-health-pill--${health.cls}`}>{health.text}</span>
                        </div>
                        <button type="button" className="asm-inspect-btn" onClick={() => openStudentDetail(st.path_id)}>
                          Inspect Journey →
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Deep Academic Journey Inspector Modal */}
      {selectedDetail && createPortal(
        (() => {
          const doc = selectedDetail.progress_document || {};
          const sum = selectedDetail.summary || {};
          const nav = doc.navigation_state || {};
          const curr = nav.current_position || {};
          const fut = nav.future_position || {};
          const pct = sum.progress_percentage ?? 0;
          const verPct = sum.verified_progress_percentage ?? 0;
          const markerLeft = Math.min(96, Math.max(4, pct));
          const activeRow = students.find((s) => s.path_id === selectedDetail.path_id) || allStudentsUnfiltered.find((s) => s.path_id === selectedDetail.path_id);
          const destTitle = activeRow?.target_destination || sum.target_destination || "Academic Destination";
          const originTitle = activeRow?.current_coordinate || sum.current_phase || "Current Academic Stage";
          const totalWt = sum.total_weight ?? 0;
          const doneWt = sum.completed_weight ?? 0;
          const remWt = Math.max(0, Number((totalWt - doneWt).toFixed(1)));
          const etaDate = fut.actual_pace_eta_date || activeRow?.actual_pace_eta_date;
          const remMonths = fut.planned_remaining_duration_months ?? activeRow?.remaining_months ?? 0;
          const studentEvents = (selectedDetail.events || selectedDetail.journey_events || []).slice(0, 15);
          const allActs = Object.values(doc.activities_progress || {});
          const totalLoggedHours = Number(allActs.reduce((acc, a) => acc + Number(a.actual_time_spent_hours || 0), 0).toFixed(2));
          const verifiedWt = sum.verified_weight ?? 0;
          const evidenceConfPct = doneWt > 0 ? Math.round((verifiedWt / doneWt) * 100) : 0;
          const readyCount = (curr.activities_ready_to_start || []).length;
          const phaseMap = new Map();
          allActs.forEach((a) => {
            const pName = a.phase || "Phase 1";
            if (!phaseMap.has(pName)) phaseMap.set(pName, { name: pName, total: 0, done: 0, verified: 0 });
            const entry = phaseMap.get(pName);
            entry.total += 1;
            if (a.status === "COMPLETED") entry.done += 1;
            if (a.verification_state === "verified_evidence") entry.verified += 1;
          });
          const phaseRows = Array.from(phaseMap.values());

          return (
            <div className="asm-modal-overlay" onClick={() => setSelectedDetail(null)}>
              <div className="asm-modal-card asm-inspector-modal" data-testid="admin-mon-detail" onClick={(e) => e.stopPropagation()}>
                <div className="asm-modal-head">
                  <div>
                    <h3><CapIcon size={17} /> Academic Journey Progress: {formatStudentDisplayName(doc.student_email)}</h3>
                    <p>{doc.student_email} • {destTitle}</p>
                  </div>
                  <button type="button" className="asm-modal-close" onClick={() => setSelectedDetail(null)} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>Close <X size={14} /></button>
                </div>

                <div className="asm-modal-body">
                  {/* Academic Route Banner */}
                  <div className="asm-route-banner">
                    <div>
                      <span className="asm-route-banner__tag">STARTING ACADEMIC POSITION</span>
                      <span className="asm-route-banner__val">{originTitle}</span>
                    </div>
                    <div className="asm-route-banner__mid">
                      <CapIcon size={14} /> {pct}% Journey Complete
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <span className="asm-route-banner__tag">TARGET ACADEMIC GOAL</span>
                      <span className="asm-route-banner__val">{destTitle}</span>
                    </div>
                  </div>

                  {/* Academic Milestone Progress Track */}
                  <div className="asm-runway">
                    <div className="asm-runway__track">
                      <div className="asm-runway__fill" style={{ width: `${Math.min(100, pct)}%` }} />
                      <div className="asm-runway__jet asm-runway__marker" style={{ left: `${markerLeft}%` }}>
                        <CapIcon size={13} />
                      </div>
                    </div>
                    <div className="asm-runway__labels">
                      <span>Start (0%)</span>
                      <strong>{verPct}% Evidence Verified · {pct}% Student Reported</strong>
                      <span>Goal (100%)</span>
                    </div>
                  </div>

                  {/* 6 Deep Academic Telemetry Boxes */}
                  <div className="asm-telemetry-grid asm-telemetry-grid--6">
                    <div className="asm-t-box">
                      <span>Academic Effort Completed</span>
                      <strong>{sum.completed_activities ?? 0} / {sum.total_activities ?? 0} steps</strong>
                      <small>{doneWt} of {totalWt} effort weight units</small>
                    </div>
                    <div className="asm-t-box">
                      <span>Remaining Effort &amp; Duration</span>
                      <strong>{remMonths} mo left</strong>
                      <small>{remWt} effort units remaining</small>
                    </div>
                    <div className="asm-t-box">
                      <span>Learning Pace &amp; Time</span>
                      <strong>{sum.velocity_weight_per_week ? `${sum.velocity_weight_per_week} wt/wk` : "Calibrating"}</strong>
                      <small>{formatHoursSpent(totalLoggedHours)} total study time logged</small>
                    </div>
                    <div className="asm-t-box">
                      <span>Expected Completion (ETA)</span>
                      <strong>{etaDate || (fut.eta_status === "unavailable" ? "Calibrating" : fut.eta_status || "Calibrating")}</strong>
                      <small>Predicted goal completion at current pace</small>
                    </div>
                    <div className="asm-t-box">
                      <span>Schedule Health (SPI)</span>
                      <strong>{sum.schedule_performance_index ?? 1.0}</strong>
                      <small>Planned {sum.planned_progress_percentage ?? 0}% vs Actual {pct}%</small>
                    </div>
                    <div className="asm-t-box">
                      <span>Evidence Confidence</span>
                      <strong>{evidenceConfPct}% verified</strong>
                      <small>{sum.verified_completed_count ?? 0} verified / {sum.student_reported_completed_count ?? 0} reported</small>
                    </div>
                  </div>

                  {/* SJTE Academic Insights & Phase Trajectory (computed by backend engine) */}
                  <div className="asm-algo-panel">
                    <div className="asm-algo-head">
                      <strong>Academic Readiness &amp; Phase Breakdown</strong>
                      <span>Live status derived from student activity, verification, and prerequisite progression</span>
                    </div>
                    <div className="asm-algo-formulas">
                      <div className="asm-formula-chip">
                        <span className="f-name">Verification Trust</span>
                        <code>
                          {evidenceConfPct >= 75
                            ? `Strong (${evidenceConfPct}% of completed effort verified)`
                            : doneWt > 0
                              ? `${sum.verified_completed_count ?? 0} verified · ${Math.max(0, (sum.student_reported_completed_count ?? 0) - (sum.verified_completed_count ?? 0))} awaiting admin review`
                              : "No completed steps yet"}
                        </code>
                      </div>
                      <div className="asm-formula-chip">
                        <span className="f-name">Schedule Standing</span>
                        <code>
                          {formatHealthLabel(sum.schedule_health_status).text} ({pct}% completed vs {sum.planned_progress_percentage ?? 0}% planned)
                        </code>
                      </div>
                      <div className="asm-formula-chip">
                        <span className="f-name">Next Available Steps</span>
                        <code>
                          {readyCount} step{readyCount === 1 ? "" : "s"} unlocked now · {sum.blocked_count ?? 0} waiting on prerequisites
                        </code>
                      </div>
                      <div className="asm-formula-chip">
                        <span className="f-name">Active Study Time</span>
                        <code>
                          {formatHoursSpent(totalLoggedHours)} logged across {sum.completed_activities ?? 0} completed step{(sum.completed_activities ?? 0) === 1 ? "" : "s"}
                        </code>
                      </div>
                    </div>

                    {phaseRows.length > 0 && (
                      <div className="asm-phase-bars">
                        {phaseRows.map((ph) => {
                          const phPct = ph.total > 0 ? Math.round((ph.done / ph.total) * 100) : 0;
                          return (
                            <div key={ph.name} className="asm-phase-item">
                              <div className="asm-phase-item__top">
                                <span title={ph.name}>{ph.name}</span>
                                <strong>{ph.done}/{ph.total} ({phPct}%)</strong>
                              </div>
                              <div className="asm-phase-item__track">
                                <div className="asm-phase-item__fill" style={{ width: `${phPct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Academic Stage & Next Step Strip */}
                  <div className="asm-radar-strip">
                    <div>
                      <span className="asm-radar-lbl">CURRENT ACADEMIC PHASE</span>
                      <strong>{sum.current_phase || "Phase 1"}</strong>
                    </div>
                    <div>
                      <span className="asm-radar-lbl">NEXT RECOMMENDED STEP</span>
                      <strong>{curr.next_best_action || "Continue next eligible step"}</strong>
                    </div>
                    <div>
                      <span className="asm-radar-lbl">PREREQUISITES / DELAYS</span>
                      <strong>{sum.blocked_count ?? 0} pending prereqs · {(curr.activities_delayed || []).length} delayed</strong>
                    </div>
                  </div>

                  {/* Admin Note & Flag */}
                  <div className="asm-note-bar">
                    <input
                      type="text"
                      placeholder="Add administrative note..."
                      value={adminNote}
                      onChange={(e) => setAdminNote(e.target.value)}
                    />
                    <button type="button" className="btn-primary" onClick={() => handleAddNoteOrFlag(selectedDetail.path_id, null)}>Save Note</button>
                    <button
                      type="button"
                      className="filter-btn"
                      onClick={() => handleAddNoteOrFlag(selectedDetail.path_id, !doc.flagged_for_followup)}
                    >
                      {doc.flagged_for_followup ? "Clear Follow-Up Flag" : "Flag for Follow-Up"}
                    </button>
                  </div>

                  {/* Step Filter & Study/Marketplace Evidence Inspection */}
                  <div className="asm-step-controls">
                    <div className="asm-step-tabs">
                      {[
                        { id: "all", label: "All Steps" },
                        { id: "completed", label: "Completed" },
                        { id: "pending_ev", label: "Awaiting Verification" },
                        { id: "in_progress", label: "In Progress" },
                        { id: "blocked", label: "Blocked" },
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className={`asm-step-tab ${stepFilter === t.id ? "active" : ""}`}
                          onClick={() => setStepFilter(t.id)}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      className="asm-toolbar__input"
                      style={{ minWidth: 180 }}
                      placeholder="Filter steps..."
                      value={stepSearch}
                      onChange={(e) => setStepSearch(e.target.value)}
                    />
                  </div>

                  <div className="asm-steps-scroll">
                    {filteredDetailActivities.map((act) => {
                      const stCls = act.status === "COMPLETED" ? "is-done" : act.status === "IN_PROGRESS" ? "is-progress" : act.status === "BLOCKED" ? "is-blocked" : "";
                      const rmStep =
                        roadmapStepLookup[String(act.activity_id)] ||
                        roadmapStepLookup[String(act.activity_id).replace(/^step_/i, "")] ||
                        roadmapStepLookup[String(act.activity_title || "").toLowerCase()];
                      const mpItems = extractStepMarketplaceItems(rmStep);
                      const evidenceList = act.uploaded_evidence || [];

                      const timeFormatted = formatHoursSpent(act.actual_time_spent_hours, act.started_at, act.completion_date);

                      return (
                        <div key={act.activity_id} className={`asm-step-row asm-step-row--rich ${stCls}`}>
                          <div className="asm-step-main">
                            <div className="asm-step-title">Step {String(act.activity_id).replace(/^step_/i, "")}: {act.activity_title}</div>
                            <div className="asm-step-meta">
                              Status: <strong>{act.status}</strong> · Verification: <strong>{act.verification_state}</strong> · Time Taken: <strong>{timeFormatted}</strong> · Evidence: {evidenceList.length}
                            </div>

                            {rmStep?.description && (
                              <div className="asm-step-study">
                                <strong>What was studied:</strong> {rmStep.description}
                              </div>
                            )}

                            {mpItems.length > 0 && (
                              <div className="asm-step-mp">
                                <span className="asm-step-mp-lbl">Marketplace Resources ({mpItems.length}):</span>
                                <div className="asm-step-mp-chips">
                                  {mpItems.slice(0, 6).map((m, idx) => (
                                    <span key={idx} className="asm-mp-chip" title={`${m.tier} • ${m.category}`}>
                                      {m.name} <em>({m.tier}{m.cost ? ` · ${m.cost}` : ""})</em>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {(act.student_notes || act.student_reported_outcome || evidenceList.length > 0) && (
                              <div className="asm-step-evidence-box">
                                {act.student_notes && <div><strong>Student Notes:</strong> {act.student_notes}</div>}
                                {act.student_reported_outcome && <div><strong>Outcome:</strong> {act.student_reported_outcome}</div>}
                                {evidenceList.map((ev, eIdx) => (
                                  <div key={eIdx}>
                                    <strong>Evidence:</strong> {ev.title || ev.evidence_type || "Submission"}
                                    {ev.url_or_hash ? ` (${ev.url_or_hash})` : ""}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                            {act.verification_state !== "verified_evidence" && (act.status === "COMPLETED" || evidenceList.length > 0) && (
                              <>
                                <button
                                  type="button"
                                  className="btn-primary"
                                  onClick={() => setVerifyReviewAct({ act, rmStep, mpItems, timeFormatted, pathId: selectedDetail.path_id })}
                                >
                                  Review &amp; Verify
                                </button>
                                <button type="button" className="filter-btn" onClick={() => handleRejectEvidence(selectedDetail.path_id, act.activity_id)}>
                                  Reject
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {filteredDetailActivities.length === 0 && (
                      <p style={{ color: "#64748b", fontSize: 12.5, margin: "8px 0" }}>No steps match this filter.</p>
                    )}
                  </div>

                  {studentEvents.length > 0 && (
                    <div style={{ marginTop: 16 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "#475569", marginBottom: 8, textTransform: "uppercase" }}>
                        Recent Academic Activity Log ({studentEvents.length})
                      </div>
                      <div className="asm-events-list" style={{ maxHeight: 170 }}>
                        {studentEvents.map((ev) => (
                          <div key={ev.event_id} className="asm-event-row">
                            <span>
                              <span className="asm-event-badge">{ev.event_type}</span>
                              {ev.activity_id ? ev.activity_id.replace("step_", "Step ") : "Journey"}
                              {ev.new_status ? ` (${ev.previous_status || "—"} → ${ev.new_status})` : ""}
                            </span>
                            <span style={{ color: "#64748b" }}>{formatShortTime(ev.created_at)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })(),
        document.body
      )}

      {/* Step Study & Marketplace Verification Review Pop-up */}
      {verifyReviewAct && createPortal(
        <div className="asm-modal-overlay" style={{ zIndex: 1300 }} onClick={() => setVerifyReviewAct(null)}>
          <div className="asm-modal-card asm-verify-modal" onClick={(e) => e.stopPropagation()}>
            <div className="asm-modal-head">
              <div>
                <h3>Verify Step {String(verifyReviewAct.act.activity_id).replace(/^step_/i, "")} Completion</h3>
                <p>{verifyReviewAct.act.activity_title}</p>
              </div>
              <button type="button" className="asm-modal-close" onClick={() => setVerifyReviewAct(null)} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>Close <X size={14} /></button>
            </div>
            <div className="asm-modal-body">
              <div className="asm-verify-stats">
                <div className="asm-t-box">
                  <span>Time Taken</span>
                  <strong>{verifyReviewAct.timeFormatted}</strong>
                </div>
                <div className="asm-t-box">
                  <span>Step Weight</span>
                  <strong>{verifyReviewAct.act.weight || 1} wt</strong>
                </div>
                <div className="asm-t-box">
                  <span>Started / Completed</span>
                  <strong style={{ fontSize: 12 }}>
                    {formatShortTime(verifyReviewAct.act.started_at)} → {formatShortTime(verifyReviewAct.act.completion_date)}
                  </strong>
                </div>
              </div>

              {verifyReviewAct.rmStep?.description && (
                <div className="asm-step-study" style={{ marginBottom: 12 }}>
                  <strong>What Was Studied:</strong> {verifyReviewAct.rmStep.description}
                </div>
              )}

              <div className="asm-verify-mp-section">
                <span className="asm-step-mp-lbl">Marketplace Resources Associated With This Step ({verifyReviewAct.mpItems.length})</span>
                {verifyReviewAct.mpItems.length === 0 ? (
                  <p style={{ fontSize: 12, color: "#64748b", margin: "4px 0 0" }}>No marketplace resources attached to this step.</p>
                ) : (
                  <div className="asm-verify-mp-grid">
                    {verifyReviewAct.mpItems.map((m, idx) => (
                      <div key={idx} className="asm-verify-mp-card">
                        <div className="asm-verify-mp-top">
                          <strong>{m.name}</strong>
                          <span>{m.tier}{m.cost ? ` · ${m.cost}` : ""}</span>
                        </div>
                        {m.why && <p>{m.why}</p>}
                        {m.url && (
                          <a href={m.url} target="_blank" rel="noopener noreferrer">Open Resource ↗</a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="asm-step-evidence-box" style={{ marginTop: 12 }}>
                <strong>Student Notes &amp; Evidence:</strong>
                <div>{verifyReviewAct.act.student_notes || "No student notes submitted."}</div>
                {(verifyReviewAct.act.uploaded_evidence || []).map((ev, i) => (
                  <div key={i}>• {ev.title || ev.evidence_type} {ev.url_or_hash ? `(${ev.url_or_hash})` : ""}</div>
                ))}
              </div>

              <div className="asm-verify-actions">
                <input
                  type="text"
                  placeholder="Rejection reason (if rejecting)..."
                  value={verifyRejectNote}
                  onChange={(e) => setVerifyRejectNote(e.target.value)}
                />
                <button
                  type="button"
                  className="filter-btn"
                  disabled={verifyingBusy}
                  onClick={() => handleRejectEvidence(verifyReviewAct.pathId, verifyReviewAct.act.activity_id, verifyRejectNote)}
                >
                  Reject
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={verifyingBusy}
                  onClick={() => handleVerifyEvidence(verifyReviewAct.pathId, verifyReviewAct.act.activity_id)}
                >
                  {verifyingBusy ? "Verifying..." : <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>Confirm &amp; Verify <Check size={14} /></span>}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
