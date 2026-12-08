import React, { useEffect, useState } from "react";

const API = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "")).replace(/\/+$/, "");

export default function AdminStudentMonitoring({ getAdminHeaders }) {
  const [overview, setOverview] = useState(null);
  const [students, setStudents] = useState([]);
  const [events, setEvents] = useState([]);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [eventTypeFilter, setEventTypeFilter] = useState("");
  const [adminNote, setAdminNote] = useState("");
  const [rejectReason, setRejectReason] = useState("Incomplete or unclear transcript/evidence");
  const [actionMsg, setActionMsg] = useState("");

  async function loadMonitoring() {
    setLoading(true);
    setError("");
    try {
      const headers = getAdminHeaders(false);
      const [ovRes, stRes, evRes] = await Promise.all([
        fetch(`${API}/api/admin/monitoring/overview`, { headers }),
        fetch(`${API}/api/admin/monitoring/students?search=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}`, { headers }),
        fetch(`${API}/api/admin/monitoring/events?event_type=${encodeURIComponent(eventTypeFilter)}&limit=50`, { headers }),
      ]);
      if (!ovRes.ok || !stRes.ok || !evRes.ok) {
        throw new Error(`Monitoring API error (${ovRes.status}/${stRes.status}/${evRes.status})`);
      }
      setOverview(await ovRes.json());
      const stData = await stRes.json();
      setStudents(stData.students || []);
      const evData = await evRes.json();
      setEvents(evData.events || []);
    } catch (e) {
      setError(e.message || "Failed to load Admin Student Monitoring data.");
    } finally {
      setLoading(false);
    }
  }

  async function openStudentDetail(pathId) {
    try {
      const res = await fetch(`${API}/api/admin/monitoring/students/${pathId}`, {
        headers: getAdminHeaders(false),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setSelectedDetail(await res.json());
    } catch (e) {
      setError(`Could not load student detail: ${e.message}`);
    }
  }

  async function handleVerifyEvidence(pathId, activityId) {
    setActionMsg("");
    const res = await fetch(`${API}/api/student-progress/evidence/verify`, {
      method: "POST",
      headers: getAdminHeaders(true),
      body: JSON.stringify({ path_id: pathId, activity_id: activityId, verified_by: "admin" }),
    });
    if (res.ok) {
      setActionMsg(`Verified evidence for Step ${activityId}.`);
      await openStudentDetail(pathId);
      await loadMonitoring();
    }
  }

  async function handleRejectEvidence(pathId, activityId) {
    setActionMsg("");
    const res = await fetch(`${API}/api/admin/monitoring/evidence/reject`, {
      method: "POST",
      headers: getAdminHeaders(true),
      body: JSON.stringify({ path_id: pathId, activity_id: activityId, reason: rejectReason }),
    });
    if (res.ok) {
      setActionMsg(`Rejected evidence for Step ${activityId}.`);
      await openStudentDetail(pathId);
      await loadMonitoring();
    }
  }

  async function handleAddNoteOrFlag(pathId, flagVal = null) {
    setActionMsg("");
    const res = await fetch(`${API}/api/admin/monitoring/journey/note`, {
      method: "POST",
      headers: getAdminHeaders(true),
      body: JSON.stringify({
        path_id: pathId,
        note: adminNote || null,
        flag_for_followup: flagVal,
        followup_reason: flagVal ? "Flagged by Admin for follow-up" : "",
      }),
    });
    if (res.ok) {
      setAdminNote("");
      setActionMsg("Updated admin note / follow-up flag.");
      await openStudentDetail(pathId);
      await loadMonitoring();
    }
  }

  useEffect(() => {
    loadMonitoring();
  }, [statusFilter, eventTypeFilter]);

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
    <div data-testid="admin-student-monitoring" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {actionMsg && (
        <div className="ar-success-alert card"><span>{actionMsg}</span></div>
      )}

      {/* A. Overview KPIs */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }} data-testid="admin-mon-overview">
        {[
          ["Published Paths", overview?.total_published_academic_paths ?? 0],
          ["Assigned Students", overview?.total_assigned_students ?? 0],
          ["Active Journeys", overview?.active_student_journeys ?? 0],
          ["On Track", overview?.students_on_track ?? 0],
          ["Needs Attention", overview?.students_needing_attention ?? 0],
          ["Blocked", overview?.blocked_journeys ?? 0],
          ["Evidence Pending", overview?.evidence_awaiting_verification ?? 0],
          ["Completed", overview?.completed_journeys ?? 0],
        ].map(([label, val]) => (
          <div key={label} className="card" style={{ padding: 14 }}>
            <div style={{ fontSize: 12, color: "#64748b" }}>{label}</div>
            <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{val}</div>
          </div>
        ))}
      </div>

      {/* B. Student List */}
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
          <strong style={{ marginRight: "auto" }}>Academic Student Journeys ({students.length})</strong>
          <input
            type="text"
            placeholder="Search student, path, destination..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ padding: "6px 10px", borderRadius: 6, border: "1px solid #cbd5e1" }}
          />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ padding: "6px 10px", borderRadius: 6 }}>
            <option value="all">All Statuses</option>
            <option value="attention">Needing Attention</option>
            <option value="flagged">Flagged</option>
            <option value="completed">Completed</option>
          </select>
          <button type="button" className="btn-primary" onClick={loadMonitoring}>Refresh</button>
        </div>

        {students.length === 0 ? (
          <p style={{ color: "#64748b" }}>No tracked academic student journeys match this filter.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }} data-testid="admin-mon-student-table">
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: 8 }}>Student</th>
                  <th style={{ padding: 8 }}>Destination / Path</th>
                  <th style={{ padding: 8 }}>Ver.</th>
                  <th style={{ padding: 8 }}>Reported</th>
                  <th style={{ padding: 8 }}>Verified</th>
                  <th style={{ padding: 8 }}>Health</th>
                  <th style={{ padding: 8 }}>ETA</th>
                  <th style={{ padding: 8 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {students.map((st) => (
                  <tr key={st.path_id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ padding: 8 }}>{st.student_email}</td>
                    <td style={{ padding: 8 }}>
                      <div>{st.target_destination || st.path_id}</div>
                      <div style={{ fontSize: 11, color: "#64748b" }}>{st.current_academic_stage}</div>
                    </td>
                    <td style={{ padding: 8 }}>v{st.assigned_version}</td>
                    <td style={{ padding: 8 }}>{st.overall_progress_percentage}%</td>
                    <td style={{ padding: 8 }}>{st.verified_progress_percentage}%</td>
                    <td style={{ padding: 8 }}>{st.schedule_health_status}{st.flagged_for_followup ? " (Flagged)" : ""}</td>
                    <td style={{ padding: 8 }}>{st.actual_pace_eta_date || st.eta_status}</td>
                    <td style={{ padding: 8 }}>
                      <button type="button" className="filter-btn" onClick={() => openStudentDetail(st.path_id)}>
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* C. Individual Student Journey */}
      {selectedDetail && (
        <div className="card" style={{ padding: 16 }} data-testid="admin-mon-detail">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h3>Student Journey: {selectedDetail.progress_document?.student_email} ({selectedDetail.path_id})</h3>
            <button type="button" className="filter-btn" onClick={() => setSelectedDetail(null)}>Close</button>
          </div>
          <div style={{ fontSize: 13, marginBottom: 12 }}>
            Reported: <strong>{selectedDetail.summary?.progress_percentage}%</strong> · Verified: <strong>{selectedDetail.summary?.verified_progress_percentage}%</strong> · Health: <strong>{selectedDetail.summary?.schedule_health_status}</strong>
          </div>

          <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
            <input
              type="text"
              placeholder="Add administrative note..."
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
              style={{ flex: 1, minWidth: 220, padding: "6px 10px", borderRadius: 6, border: "1px solid #cbd5e1" }}
            />
            <button type="button" className="btn-primary" onClick={() => handleAddNoteOrFlag(selectedDetail.path_id, null)}>Save Note</button>
            <button
              type="button"
              className="filter-btn"
              onClick={() => handleAddNoteOrFlag(selectedDetail.path_id, !selectedDetail.progress_document?.flagged_for_followup)}
            >
              {selectedDetail.progress_document?.flagged_for_followup ? "Clear Follow-Up Flag" : "Flag for Follow-Up"}
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {Object.values(selectedDetail.progress_document?.activities_progress || {}).map((act) => (
              <div key={act.activity_id} style={{ padding: 10, border: "1px solid #e2e8f0", borderRadius: 8, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Step {act.activity_id}: {act.activity_title}</div>
                  <div style={{ fontSize: 12, color: "#475569" }}>
                    Status: {act.status} · Verification: {act.verification_state} · Time: {act.actual_time_spent_hours}h · Evidence: {(act.uploaded_evidence || []).length}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  {act.verification_state !== "verified_evidence" && (act.status === "COMPLETED" || (act.uploaded_evidence || []).length > 0) && (
                    <>
                      <button type="button" className="btn-primary" onClick={() => handleVerifyEvidence(selectedDetail.path_id, act.activity_id)}>
                        Verify
                      </button>
                      <button type="button" className="filter-btn" onClick={() => handleRejectEvidence(selectedDetail.path_id, act.activity_id)}>
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* D. Activity Monitoring Events */}
      <div className="card" style={{ padding: 16 }} data-testid="admin-mon-events">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <strong>Chronological Journey Events ({events.length})</strong>
          <select value={eventTypeFilter} onChange={(e) => setEventTypeFilter(e.target.value)} style={{ padding: "6px 10px", borderRadius: 6 }}>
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
        {events.length === 0 ? (
          <p style={{ color: "#64748b" }}>No journey events recorded yet.</p>
        ) : (
          <div style={{ maxHeight: 260, overflowY: "auto", fontSize: 12, display: "flex", flexDirection: "column", gap: 6 }}>
            {events.map((ev) => (
              <div key={ev.event_id} style={{ padding: "6px 8px", background: "#f8fafc", borderRadius: 6, display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span>
                  <strong>{ev.event_type}</strong> · {ev.student_email} · Path {ev.path_id} (v{ev.path_version || 1})
                  {ev.activity_id ? ` · Step ${ev.activity_id}` : ""}
                  {ev.new_status ? ` [${ev.previous_status || "-"} → ${ev.new_status}]` : ""}
                </span>
                <span style={{ color: "#64748b" }}>{ev.created_at}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
