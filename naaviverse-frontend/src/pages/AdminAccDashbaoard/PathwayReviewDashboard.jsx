import React, { useState, useEffect, useMemo, useCallback } from "react";
import axios from "axios";
import "./PathwayReviewDashboard.scss";

const BASE_URL = process.env.REACT_APP_API_BASE_URL || "http://localhost:8000";

export default function PathwayReviewDashboard() {
  const [feedbacks, setFeedbacks] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [activeModalFeedback, setActiveModalFeedback] = useState(null);
  const [reviewHistory, setReviewHistory] = useState([]);
  const [decisionReason, setDecisionReason] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState(null);

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, fbRes] = await Promise.all([
        axios.get(`${BASE_URL}/api/research/reviews/summary`).catch(() => ({ data: null })),
        axios.get(`${BASE_URL}/api/research/feedback`).catch(() => ({ data: { feedbacks: [] } }))
      ]);

      if (sumRes.data) {
        setSummary(sumRes.data);
      }
      if (fbRes.data?.feedbacks) {
        setFeedbacks(fbRes.data.feedbacks);
      }
    } catch (err) {
      console.error("Failed fetching review dashboard data:", err);
      setError("Unable to load academic review data. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const openInspectionModal = async (fb) => {
    setActiveModalFeedback(fb);
    setDecisionReason("");
    setSubmitMessage(null);
    setReviewHistory([]);

    if (fb.generation_record_id) {
      try {
        const histRes = await axios.get(`${BASE_URL}/api/research/reviews/${fb.generation_record_id}/history`);
        if (histRes.data?.history) {
          setReviewHistory(histRes.data.history);
        }
      } catch (e) {
        console.warn("Could not load history for generation:", e);
      }
    }
  };

  const closeModal = () => {
    setActiveModalFeedback(null);
    setDecisionReason("");
    setSubmitMessage(null);
  };

  const handleDecisionSubmit = async (newStatus) => {
    if (!activeModalFeedback) return;
    if ((newStatus === "REJECTED" || newStatus === "NEEDS_REVISION") && !decisionReason.trim()) {
      alert(`A non-empty justification reason is required when marking as ${newStatus}.`);
      return;
    }

    setIsSubmitting(true);
    setSubmitMessage(null);

    try {
      const userStr = localStorage.getItem("adminuser");
      const user = userStr ? JSON.parse(userStr) : {};
      const reviewerId = user.email || user.name || "academic_reviewer_admin";

      await axios.post(
        `${BASE_URL}/api/research/feedback/${activeModalFeedback.feedback_id}/decision`,
        {
          reviewer_id: reviewerId,
          reviewer_role: "ACADEMIC_ADMIN",
          new_status: newStatus,
          decision_reason: decisionReason.trim() || `Marked ${newStatus} by ${reviewerId}`
        }
      );

      setSubmitMessage({ type: "success", text: `Decision recorded: ${newStatus}` });
      await fetchDashboardData();
      setTimeout(() => {
        closeModal();
      }, 1000);
    } catch (err) {
      console.error("Decision submission error:", err);
      const detail = err.response?.data?.detail || "Failed to record decision.";
      setSubmitMessage({ type: "error", text: detail });
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredFeedbacks = useMemo(() => {
    if (statusFilter === "all") return feedbacks;
    return feedbacks.filter((f) => f.review_status === statusFilter);
  }, [feedbacks, statusFilter]);

  const stats = useMemo(() => {
    const total = summary?.total_feedbacks ?? feedbacks.length;
    const byStatus = summary?.feedbacks_by_status || {};
    return {
      total,
      pending: byStatus["PENDING_REVIEW"] || feedbacks.filter((f) => f.review_status === "PENDING_REVIEW").length,
      inReview: byStatus["IN_REVIEW"] || feedbacks.filter((f) => f.review_status === "IN_REVIEW").length,
      approved: byStatus["APPROVED"] || feedbacks.filter((f) => f.review_status === "APPROVED").length,
      rejected: byStatus["REJECTED"] || feedbacks.filter((f) => f.review_status === "REJECTED").length,
      needsRevision: byStatus["NEEDS_REVISION"] || feedbacks.filter((f) => f.review_status === "NEEDS_REVISION").length
    };
  }, [summary, feedbacks]);

  return (
    <div className="prd-root">
      {/* Header */}
      <div className="prd-header">
        <div className="prd-header-left">
          <h1>Academic Pathway Reviews & Governance</h1>
          <p>Rigorous human oversight, Observer Agent evaluation auditing, and evidence verification.</p>
        </div>
        <button className="prd-refresh-btn" onClick={fetchDashboardData} disabled={loading}>
          {loading ? "Refreshing..." : "↻ Refresh Ledger"}
        </button>
      </div>

      {/* KPI Stats Ledger */}
      <div className="prd-stats-strip">
        <div className="prd-stat-card">
          <span className="prd-stat-label">Total Submissions</span>
          <span className="prd-stat-value">{stats.total}</span>
        </div>
        <div className="prd-stat-card pending">
          <span className="prd-stat-label">Pending Review</span>
          <span className="prd-stat-value">{stats.pending}</span>
        </div>
        <div className="prd-stat-card in-review">
          <span className="prd-stat-label">In Review</span>
          <span className="prd-stat-value">{stats.inReview}</span>
        </div>
        <div className="prd-stat-card approved">
          <span className="prd-stat-label">Approved</span>
          <span className="prd-stat-value">{stats.approved}</span>
        </div>
        <div className="prd-stat-card revision">
          <span className="prd-stat-label">Needs Revision</span>
          <span className="prd-stat-value">{stats.needsRevision}</span>
        </div>
        <div className="prd-stat-card rejected">
          <span className="prd-stat-label">Rejected</span>
          <span className="prd-stat-value">{stats.rejected}</span>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="prd-tabs">
        {["all", "PENDING_REVIEW", "IN_REVIEW", "APPROVED", "NEEDS_REVISION", "REJECTED"].map((tab) => (
          <button
            key={tab}
            className={`prd-tab-btn ${statusFilter === tab ? "active" : ""}`}
            onClick={() => setStatusFilter(tab)}
          >
            {tab.replace("_", " ")}
          </button>
        ))}
      </div>

      {/* Error Banner */}
      {error && <div style={{ color: "#ef4444", marginBottom: "16px", fontWeight: "600" }}>{error}</div>}

      {/* Main Table */}
      <div className="prd-table-container">
        <table>
          <thead>
            <tr>
              <th>ID & Level</th>
              <th>Category</th>
              <th>Severity</th>
              <th>Description</th>
              <th>Status</th>
              <th>Reviewer</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredFeedbacks.length === 0 ? (
              <tr>
                <td colSpan="7" style={{ textAlign: "center", padding: "36px", color: "#6b7390" }}>
                  {loading ? "Loading academic reviews..." : "No pathway review records found for this filter."}
                </td>
              </tr>
            ) : (
              filteredFeedbacks.map((fb) => (
                <tr key={fb.feedback_id}>
                  <td>
                    <div style={{ fontWeight: 600, color: "#1a2340" }}>{fb.feedback_id}</div>
                    <div style={{ fontSize: "0.72rem", color: "#6b7390" }}>
                      {fb.feedback_level} {fb.step_id ? `(Step #${fb.step_id})` : ""}
                    </div>
                  </td>
                  <td>
                    <span style={{ fontSize: "0.78rem", fontWeight: 500 }}>
                      {(fb.feedback_category || "").replace(/_/g, " ")}
                    </span>
                  </td>
                  <td>
                    <span className={`prd-badge sev-${fb.severity}`}>{fb.severity}</span>
                  </td>
                  <td style={{ maxWidth: "280px" }}>
                    <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {fb.description}
                    </div>
                    {fb.suggested_correction && (
                      <div style={{ fontSize: "0.72rem", color: "#0d9488", marginTop: "2px" }}>
                        ↳ Correction: {fb.suggested_correction}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`prd-badge status-${fb.review_status}`}>{fb.review_status}</span>
                  </td>
                  <td>
                    <div style={{ fontSize: "0.78rem", fontWeight: 600 }}>{fb.reviewer_id}</div>
                    <div style={{ fontSize: "0.7rem", color: "#6b7390" }}>{fb.reviewer_role}</div>
                  </td>
                  <td>
                    <button className="prd-inspect-btn" onClick={() => openInspectionModal(fb)}>
                      Inspect & Decide
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Inspection Modal */}
      {activeModalFeedback && (
        <div className="prd-modal-overlay" onClick={closeModal}>
          <div className="prd-modal" onClick={(e) => e.stopPropagation()}>
            <div className="prd-modal-header">
              <h2>Review Details: {activeModalFeedback.feedback_id}</h2>
              <button className="prd-close-btn" onClick={closeModal}>
                ×
              </button>
            </div>

            <div className="prd-modal-body">
              {/* Submission Overview */}
              <div className="prd-modal-section">
                <h3>Pathway & Feedback Context</h3>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "0.82rem" }}>
                  <div>
                    <strong>Generation ID:</strong> {activeModalFeedback.generation_record_id}
                  </div>
                  <div>
                    <strong>Level:</strong> {activeModalFeedback.feedback_level}{" "}
                    {activeModalFeedback.step_id ? `(Step #${activeModalFeedback.step_id})` : ""}
                  </div>
                  <div>
                    <strong>Category:</strong> {activeModalFeedback.feedback_category}
                  </div>
                  <div>
                    <strong>Severity:</strong>{" "}
                    <span className={`prd-badge sev-${activeModalFeedback.severity}`}>
                      {activeModalFeedback.severity}
                    </span>
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <strong>Issue Description:</strong>
                    <div style={{ background: "#ffffff", padding: "8px", borderRadius: "4px", marginTop: "4px" }}>
                      {activeModalFeedback.description}
                    </div>
                  </div>
                  {activeModalFeedback.suggested_correction && (
                    <div style={{ gridColumn: "span 2" }}>
                      <strong>Suggested Correction:</strong>
                      <div style={{ background: "#ffffff", padding: "8px", borderRadius: "4px", marginTop: "4px" }}>
                        {activeModalFeedback.suggested_correction}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Evidence Verification */}
              {activeModalFeedback.evidence_verification && (
                <div className="prd-modal-section">
                  <h3>Evidence Verification</h3>
                  <div style={{ fontSize: "0.82rem", display: "flex", flexDirection: "column", gap: "6px" }}>
                    <div>
                      <strong>Source:</strong> {activeModalFeedback.evidence_verification.source_title} (
                      {activeModalFeedback.evidence_verification.source_type})
                    </div>
                    <div>
                      <strong>URL:</strong>{" "}
                      <a
                        href={activeModalFeedback.evidence_verification.evidence_url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: "#3b82f6" }}
                      >
                        {activeModalFeedback.evidence_verification.evidence_url}
                      </a>
                    </div>
                    <div>
                      <strong>Relevant Claim:</strong> {activeModalFeedback.evidence_verification.relevant_claim}
                    </div>
                    <div>
                      <strong>Verification Status:</strong>{" "}
                      <span className="prd-badge status-APPROVED">
                        {activeModalFeedback.evidence_verification.verification_status}
                      </span>
                    </div>
                    <div>
                      <strong>Reviewer Notes:</strong> {activeModalFeedback.evidence_verification.reviewer_notes}
                    </div>
                  </div>
                </div>
              )}

              {/* Human vs Observer Canonical Comparison */}
              {activeModalFeedback.observer_comparison && (
                <div className="prd-modal-section">
                  <h3>Observer vs. Human Evaluation Comparison (Canonical 10-Dimensions)</h3>
                  <div className="prd-comparison-grid">
                    <div className="prd-comp-col">
                      <h4>Observer Agent Scores</h4>
                      {Object.entries(activeModalFeedback.observer_comparison.observer_scores || {}).map(
                        ([dim, sc]) => (
                          <div key={dim} className="prd-dim-row">
                            <span>{dim.replace(/_/g, " ")}</span>
                            <span className="score-val">{sc}</span>
                          </div>
                        )
                      )}
                    </div>
                    <div className="prd-comp-col">
                      <h4>Human Reviewer Scores</h4>
                      {Object.entries(activeModalFeedback.observer_comparison.human_scores || {}).map(([dim, sc]) => (
                        <div key={dim} className="prd-dim-row">
                          <span>{dim.replace(/_/g, " ")}</span>
                          <span className="score-val">{sc}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {activeModalFeedback.observer_comparison.disagreements?.length > 0 && (
                    <div className="prd-disagreement-alert">
                      <strong>⚠ Disagreements Identified:</strong>
                      <ul style={{ margin: "6px 0 0 16px", padding: 0 }}>
                        {activeModalFeedback.observer_comparison.disagreements.map((d, idx) => (
                          <li key={idx}>
                            [{d.disagreement_type}] <strong>{d.dimension}</strong>: {d.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Review History */}
              {reviewHistory.length > 1 && (
                <div className="prd-modal-section">
                  <h3>Review & Revision Lineage</h3>
                  <div style={{ fontSize: "0.78rem", display: "flex", flexDirection: "column", gap: "8px" }}>
                    {reviewHistory.map((h, i) => (
                      <div key={i} style={{ borderLeft: "2px solid #3b82f6", paddingLeft: "8px" }}>
                        <strong>{h.review_status}</strong> by {h.reviewer_id} ({h.reviewer_role}) at{" "}
                        {new Date(h.review_timestamp || h.created_at).toLocaleString()}
                        {h.decision_reason && <div style={{ color: "#475569" }}>↳ Reason: {h.decision_reason}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Decision Submission Panel */}
              <div className="prd-modal-section prd-decision-panel">
                <h3>Record Governance Decision</h3>
                <textarea
                  placeholder="Enter detailed reviewer justification reason (Required for Rejection or Needs Revision)..."
                  value={decisionReason}
                  onChange={(e) => setDecisionReason(e.target.value)}
                />

                {submitMessage && (
                  <div
                    style={{
                      color: submitMessage.type === "error" ? "#ef4444" : "#10b981",
                      fontSize: "0.82rem",
                      fontWeight: 600
                    }}
                  >
                    {submitMessage.text}
                  </div>
                )}

                <div className="prd-decision-actions">
                  <button
                    className="btn-approve"
                    disabled={isSubmitting}
                    onClick={() => handleDecisionSubmit("APPROVED")}
                  >
                    ✓ Approve Pathway
                  </button>
                  <button
                    className="btn-revision"
                    disabled={isSubmitting}
                    onClick={() => handleDecisionSubmit("NEEDS_REVISION")}
                  >
                    ✎ Request Revision
                  </button>
                  <button
                    className="btn-reject"
                    disabled={isSubmitting}
                    onClick={() => handleDecisionSubmit("REJECTED")}
                  >
                    ✕ Reject Pathway
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

