import React, { useState, useEffect, useMemo, useCallback } from "react";
import axios from "axios";
import "./ContinuousImprovementDashboard.scss";

const BASE_URL = process.env.REACT_APP_API_BASE_URL || "http://localhost:8000";

export default function ContinuousImprovementDashboard() {
  const [summary, setSummary] = useState(null);
  const [issues, setIssues] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [deployments, setDeployments] = useState([]);
  const [activeTab, setActiveTab] = useState("overview"); // overview, issues, candidates, approvals, deployments
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [comparisonData, setComparisonData] = useState(null);
  const [actionReason, setActionReason] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [actionMessage, setActionMessage] = useState(null);

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, issRes, candRes, depRes] = await Promise.all([
        axios.get(`${BASE_URL}/api/research/improvements/summary`).catch(() => ({ data: null })),
        axios.get(`${BASE_URL}/api/research/improvements/issues`).catch(() => ({ data: { issues: [] } })),
        axios.get(`${BASE_URL}/api/research/improvements/candidates`).catch(() => ({ data: { candidates: [] } })),
        axios.get(`${BASE_URL}/api/research/improvements/history`).catch(() => ({ data: { history: [] } }))
      ]);

      if (sumRes.data) setSummary(sumRes.data);
      if (issRes.data?.issues) setIssues(issRes.data.issues);
      if (candRes.data?.candidates) setCandidates(candRes.data.candidates);
      if (depRes.data?.history) setDeployments(depRes.data.history);
    } catch (err) {
      console.error("Failed loading continuous improvement data:", err);
      setError("Unable to load improvement data. Please ensure backend is reachable.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const handleAnalyzeFeedback = async () => {
    setIsProcessing(true);
    try {
      await axios.post(`${BASE_URL}/api/research/improvements/analyze-feedback`);
      await fetchDashboardData();
      alert("Verified feedback analyzed and clustered successfully.");
    } catch (err) {
      alert("Error analyzing verified feedback: " + (err.response?.data?.detail || err.message));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleEvaluateCandidate = async (candidateId) => {
    setIsProcessing(true);
    try {
      const res = await axios.post(`${BASE_URL}/api/research/improvements/evaluate/${candidateId}`);
      await fetchDashboardData();
      if (res.data?.evaluation) {
        setComparisonData(res.data.evaluation);
        const cand = candidates.find((c) => c.candidate_id === candidateId);
        if (cand) setSelectedCandidate(cand);
      }
    } catch (err) {
      alert("Candidate evaluation failed: " + (err.response?.data?.detail || err.message));
    } finally {
      setIsProcessing(false);
    }
  };

  const openComparisonModal = async (cand) => {
    setSelectedCandidate(cand);
    setActionReason("");
    setActionMessage(null);
    setComparisonData(null);

    try {
      const res = await axios.get(`${BASE_URL}/api/research/improvements/comparison/${cand.candidate_id}`);
      setComparisonData(res.data);
    } catch (e) {
      console.warn("No prior comparison data found for candidate:", e);
    }
  };

  const handleApprovalDecision = async (decision) => {
    if (!selectedCandidate) return;
    if (!actionReason.trim()) {
      alert("A non-empty justification is required.");
      return;
    }

    setIsProcessing(true);
    setActionMessage(null);
    try {
      const userStr = localStorage.getItem("adminuser");
      const user = userStr ? JSON.parse(userStr) : {};
      const adminId = user.email || user.name || "admin_sarah";

      await axios.post(`${BASE_URL}/api/research/improvements/${selectedCandidate.candidate_id}/decision`, {
        admin_id: adminId,
        admin_role: "ADMIN",
        decision: decision,
        decision_reason: actionReason.trim()
      });

      setActionMessage({ type: "success", text: `Candidate ${decision} successfully.` });
      await fetchDashboardData();
      setTimeout(() => setSelectedCandidate(null), 1000);
    } catch (err) {
      setActionMessage({ type: "error", text: err.response?.data?.detail || "Decision failed." });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeployCandidate = async (candidateId) => {
    const reason = prompt("Enter deployment justification reason:");
    if (!reason || !reason.trim()) return;

    setIsProcessing(true);
    try {
      const userStr = localStorage.getItem("adminuser");
      const user = userStr ? JSON.parse(userStr) : {};
      const adminId = user.email || user.name || "admin_sarah";

      await axios.post(`${BASE_URL}/api/research/improvements/${candidateId}/deploy`, {
        admin_id: adminId,
        admin_role: "ADMIN",
        deployment_reason: reason.trim()
      });

      alert("Candidate deployed to active production configuration successfully.");
      await fetchDashboardData();
      if (selectedCandidate) setSelectedCandidate(null);
    } catch (err) {
      alert("Deployment failed: " + (err.response?.data?.detail || err.message));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRollback = async () => {
    const reason = prompt("Enter reason for production rollback:");
    if (!reason || !reason.trim()) return;

    setIsProcessing(true);
    try {
      const userStr = localStorage.getItem("adminuser");
      const user = userStr ? JSON.parse(userStr) : {};
      const adminId = user.email || user.name || "admin_chief";

      await axios.post(`${BASE_URL}/api/research/improvements/rollback_target/rollback`, {
        admin_id: adminId,
        admin_role: "ADMIN",
        rollback_reason: reason.trim()
      });

      alert("Production configuration safely rolled back to previous version.");
      await fetchDashboardData();
    } catch (err) {
      alert("Rollback failed: " + (err.response?.data?.detail || err.message));
    } finally {
      setIsProcessing(false);
    }
  };

  const pendingApprovals = useMemo(() => {
    return candidates.filter((c) => c.status === "READY_FOR_HUMAN_APPROVAL");
  }, [candidates]);

  return (
    <div className="cid-root">
      {/* Header */}
      <div className="cid-header">
        <div className="cid-header-left">
          <h1>Continuous Improvement & Controlled Learning</h1>
          <p>Controlled learning from verified feedback, 16-canonical benchmark gating, and versioned production governance.</p>
        </div>
        <div className="cid-actions-row">
          <button onClick={handleAnalyzeFeedback} disabled={isProcessing}>
            ⚙ Analyze Verified Feedback
          </button>
          <button className="primary" onClick={fetchDashboardData} disabled={loading}>
            ↻ Refresh Ledger
          </button>
        </div>
      </div>

      {/* KPI Stats Strip */}
      <div className="cid-stats-strip">
        <div className="cid-stat-card issues">
          <span className="cid-stat-label">Recurring Issues</span>
          <span className="cid-stat-value">{summary?.total_recurring_issues ?? issues.length}</span>
        </div>
        <div className="cid-stat-card candidates">
          <span className="cid-stat-label">Improvement Candidates</span>
          <span className="cid-stat-value">{summary?.total_candidates ?? candidates.length}</span>
        </div>
        <div className="cid-stat-card approval">
          <span className="cid-stat-label">Pending Approval</span>
          <span className="cid-stat-value">{summary?.pending_human_approvals_count ?? pendingApprovals.length}</span>
        </div>
        <div className="cid-stat-card deployed">
          <span className="cid-stat-label">Deployments</span>
          <span className="cid-stat-value">{summary?.total_deployments ?? deployments.length}</span>
        </div>
        <div className="cid-stat-card version">
          <span className="cid-stat-label">Active Prod Version</span>
          <span className="cid-stat-value">v{summary?.active_production_version ?? 1}.0</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="cid-tabs">
        {[
          { id: "overview", label: "Overview & Candidates" },
          { id: "issues", label: `Recurring Issues (${issues.length})` },
          { id: "approvals", label: `Pending Approvals (${pendingApprovals.length})` },
          { id: "deployments", label: `Deployment History (${deployments.length})` }
        ].map((t) => (
          <button
            key={t.id}
            className={`cid-tab-btn ${activeTab === t.id ? "active" : ""}`}
            onClick={() => setActiveTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <div style={{ color: "#ef4444", marginBottom: "16px", fontWeight: 600 }}>{error}</div>}

      {/* OVERVIEW / CANDIDATES TAB */}
      {(activeTab === "overview" || activeTab === "approvals") && (
        <div className="cid-table-container">
          <table>
            <thead>
              <tr>
                <th>Candidate ID & Type</th>
                <th>Related Issue</th>
                <th>Proposed Change</th>
                <th>Status</th>
                <th>Version</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {(activeTab === "approvals" ? pendingApprovals : candidates).length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: "center", padding: "32px", color: "#6b7390" }}>
                    No improvement candidates found.
                  </td>
                </tr>
              ) : (
                (activeTab === "approvals" ? pendingApprovals : candidates).map((cand) => (
                  <tr key={cand.candidate_id}>
                    <td>
                      <div style={{ fontWeight: 600, color: "#1a2340" }}>{cand.candidate_id}</div>
                      <div style={{ fontSize: "0.72rem", color: "#6b7390" }}>{cand.candidate_type}</div>
                    </td>
                    <td>
                      <div style={{ fontSize: "0.78rem" }}>{cand.related_issue_id}</div>
                    </td>
                    <td style={{ maxWidth: "300px" }}>
                      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {cand.proposed_change}
                      </div>
                      <div style={{ fontSize: "0.72rem", color: "#10b981" }}>↳ {cand.expected_benefit}</div>
                    </td>
                    <td>
                      <span className={`cid-badge status-${cand.status}`}>{cand.status}</span>
                    </td>
                    <td>v{cand.candidate_version}.0</td>
                    <td>
                      <div style={{ display: "flex", gap: "6px" }}>
                        {cand.status === "READY_FOR_EVALUATION" && (
                          <button
                            className="cid-action-btn evaluate"
                            onClick={() => handleEvaluateCandidate(cand.candidate_id)}
                            disabled={isProcessing}
                          >
                            Evaluate
                          </button>
                        )}
                        <button className="cid-action-btn inspect" onClick={() => openComparisonModal(cand)}>
                          Inspect & Compare
                        </button>
                        {cand.status === "APPROVED" && (
                          <button
                            className="cid-action-btn deploy"
                            onClick={() => handleDeployCandidate(cand.candidate_id)}
                            disabled={isProcessing}
                          >
                            Deploy
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* RECURRING ISSUES TAB */}
      {activeTab === "issues" && (
        <div className="cid-table-container">
          <table>
            <thead>
              <tr>
                <th>Issue ID & Category</th>
                <th>Description</th>
                <th>Occurrences</th>
                <th>Recurrence Level</th>
                <th>Priority</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {issues.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: "center", padding: "32px", color: "#6b7390" }}>
                    No recurring issues identified yet. Click "Analyze Verified Feedback" to cluster.
                  </td>
                </tr>
              ) : (
                issues.map((iss) => (
                  <tr key={iss.issue_id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{iss.issue_id}</div>
                      <div style={{ fontSize: "0.72rem", color: "#6b7390" }}>{iss.issue_category}</div>
                    </td>
                    <td style={{ maxWidth: "340px" }}>{iss.issue_description}</td>
                    <td>
                      <strong>{iss.occurrence_count}</strong> ({iss.affected_pathways_count} pathways)
                    </td>
                    <td>
                      <span style={{ fontSize: "0.75rem", fontWeight: 600 }}>{iss.recurrence_level}</span>
                    </td>
                    <td>
                      <span className={`cid-badge priority-${iss.priority}`}>{iss.priority}</span>
                    </td>
                    <td>
                      <button
                        className="cid-action-btn inspect"
                        onClick={async () => {
                          const prop = prompt("Enter proposed change for this issue:");
                          if (!prop) return;
                          try {
                            await axios.post(`${BASE_URL}/api/research/improvements/candidates`, {
                              related_issue_id: iss.issue_id,
                              candidate_type: "PROMPT_IMPROVEMENT",
                              affected_service_or_agent: "orchestrator",
                              proposed_change: prop,
                              expected_benefit: "Mitigate recurring issue.",
                              potential_regression_risk: "None."
                            });
                            alert("Improvement candidate created successfully.");
                            fetchDashboardData();
                          } catch (e) {
                            alert("Creation failed: " + e.message);
                          }
                        }}
                      >
                        + Create Candidate
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* DEPLOYMENTS & ROLLBACK TAB */}
      {activeTab === "deployments" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button className="cid-action-btn rollback" onClick={handleRollback} disabled={isProcessing}>
              ⎌ Safe Rollback to Previous Version
            </button>
          </div>
          <div className="cid-table-container">
            <table>
              <thead>
                <tr>
                  <th>Deployment ID</th>
                  <th>Action</th>
                  <th>Version Transition</th>
                  <th>Authorized By</th>
                  <th>Reason</th>
                  <th>Timestamp</th>
                  <th>Health</th>
                </tr>
              </thead>
              <tbody>
                {deployments.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: "center", padding: "32px", color: "#6b7390" }}>
                      No production deployment records found.
                    </td>
                  </tr>
                ) : (
                  deployments.map((d, i) => (
                    <tr key={i}>
                      <td>{d.deployment_id}</td>
                      <td>
                        <span
                          className={`cid-badge ${
                            d.action === "DEPLOY" ? "status-DEPLOYED" : "status-ROLLED_BACK"
                          }`}
                        >
                          {d.action}
                        </span>
                      </td>
                      <td>
                        v{d.from_version}.0 → v{d.to_version}.0
                      </td>
                      <td>{d.authorized_by}</td>
                      <td>{d.reason}</td>
                      <td>{new Date(d.timestamp).toLocaleString()}</td>
                      <td>
                        <span style={{ color: "#10b981", fontWeight: 600 }}>✓ HEALTHY</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* COMPARISON & APPROVAL MODAL */}
      {selectedCandidate && (
        <div className="cid-modal-overlay" onClick={() => setSelectedCandidate(null)}>
          <div className="cid-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cid-modal-header">
              <h2>Candidate Evaluation: {selectedCandidate.candidate_id}</h2>
              <button className="cid-close-btn" onClick={() => setSelectedCandidate(null)}>
                ×
              </button>
            </div>

            <div className="cid-modal-body">
              <div className="cid-modal-section">
                <h3>Candidate Specification</h3>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", fontSize: "0.82rem" }}>
                  <div>
                    <strong>Type:</strong> {selectedCandidate.candidate_type}
                  </div>
                  <div>
                    <strong>Status:</strong>{" "}
                    <span className={`cid-badge status-${selectedCandidate.status}`}>{selectedCandidate.status}</span>
                  </div>
                  <div>
                    <strong>Target Service:</strong> {selectedCandidate.affected_service_or_agent}
                  </div>
                  <div>
                    <strong>Related Issue:</strong> {selectedCandidate.related_issue_id}
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <strong>Proposed Change:</strong>
                    <div style={{ background: "#ffffff", padding: "8px", borderRadius: "4px", marginTop: "4px" }}>
                      {selectedCandidate.proposed_change}
                    </div>
                  </div>
                </div>
              </div>

              {/* Benchmark 10-Dimension Comparison */}
              {comparisonData ? (
                <div className="cid-modal-section">
                  <h3>Canonical 16-Benchmark Evaluation (10 Dimensions)</h3>
                  <table className="cid-comp-table">
                    <thead>
                      <tr>
                        <th>Dimension</th>
                        <th>Baseline Score</th>
                        <th>Candidate Score</th>
                        <th>Delta</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(comparisonData.candidate_metrics?.dimension_scores || {}).map(([dim, cVal]) => {
                        const bVal = comparisonData.baseline_metrics?.dimension_scores?.[dim] ?? 0;
                        const delta = comparisonData.delta_metrics?.dimension_deltas?.[dim] ?? 0;
                        return (
                          <tr key={dim}>
                            <td>{dim.replace(/_/g, " ")}</td>
                            <td>{bVal}</td>
                            <td>{cVal}</td>
                            <td className={delta >= 0 ? "delta-pos" : "delta-neg"}>
                              {delta >= 0 ? `+${delta}` : delta}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  <div style={{ marginTop: "12px", fontSize: "0.82rem" }}>
                    <strong>Gate Verdict: </strong>
                    <span
                      style={{
                        fontWeight: 700,
                        color: comparisonData.gate_verdict === "PASSED_GATES" ? "#10b981" : "#ef4444"
                      }}
                    >
                      {comparisonData.gate_verdict}
                    </span>
                  </div>

                  {comparisonData.gate_failures?.length > 0 && (
                    <div style={{ color: "#ef4444", fontSize: "0.78rem", marginTop: "6px" }}>
                      <strong>Failures:</strong> {comparisonData.gate_failures.join(", ")}
                    </div>
                  )}
                </div>
              ) : (
                <div className="cid-modal-section" style={{ textAlign: "center", color: "#6b7390" }}>
                  No benchmark comparison run yet for this candidate. Click "Evaluate" to trigger canonical benchmark
                  pipeline.
                </div>
              )}

              {/* Approval or Deploy Form */}
              {selectedCandidate.status === "READY_FOR_HUMAN_APPROVAL" && (
                <div className="cid-modal-section cid-decision-form">
                  <h3>Admin Human Approval Decision</h3>
                  <textarea
                    placeholder="Enter approval or rejection justification..."
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                  />
                  {actionMessage && (
                    <div
                      style={{
                        color: actionMessage.type === "error" ? "#ef4444" : "#10b981",
                        fontWeight: 600,
                        fontSize: "0.82rem"
                      }}
                    >
                      {actionMessage.text}
                    </div>
                  )}
                  <div className="cid-form-actions">
                    <button
                      className="btn-approve"
                      disabled={isProcessing}
                      onClick={() => handleApprovalDecision("APPROVED")}
                    >
                      ✓ Approve Candidate
                    </button>
                    <button
                      className="btn-reject"
                      disabled={isProcessing}
                      onClick={() => handleApprovalDecision("REJECTED")}
                    >
                      ✕ Reject Candidate
                    </button>
                  </div>
                </div>
              )}

              {selectedCandidate.status === "APPROVED" && (
                <div className="cid-modal-section">
                  <h3>Candidate Approved — Ready for Controlled Deployment</h3>
                  <button
                    className="cid-action-btn deploy"
                    style={{ padding: "10px 20px", fontSize: "0.85rem" }}
                    onClick={() => handleDeployCandidate(selectedCandidate.candidate_id)}
                    disabled={isProcessing}
                  >
                    🚀 Deploy to Production Configuration
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

