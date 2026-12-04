import React, { useEffect, useState, useCallback } from "react";
import marketplaceApi from "../../services/marketplaceApi";
import "../PartnerMarketplacePortal/PartnerMarketplacePortal.scss";

export default function PathEngineCurationPanel() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [insights, setInsights] = useState(null);
  const [staleData, setStaleData] = useState(null);

  const loadCuration = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [insRes, staleRes] = await Promise.allSettled([
        marketplaceApi.getPathEngineCurationInsights(),
        marketplaceApi.getStaleResources(),
      ]);
      if (insRes.status === "fulfilled") setInsights(insRes.value?.data || null);
      if (staleRes.status === "fulfilled") setStaleData(staleRes.value?.data || null);

      const rej = [insRes, staleRes].find((r) => r.status === "rejected");
      if (rej) {
        const msg = marketplaceApi.extractErrorMessage(rej.reason, "");
        if (msg) setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCuration();
  }, [loadCuration]);

  const handleLifecycle = async (resourceId, action) => {
    const comment = action === "reject"
      ? window.prompt("Enter rejection reason for curation:") || ""
      : "";
    if (action === "reject" && !comment.trim()) return;
    if (!window.confirm(`Confirm '${action}' on resource ${resourceId}?`)) return;
    setError("");
    setSuccessMsg("");
    try {
      await marketplaceApi.transitionResourceLifecycle(resourceId, { action, comment });
      setSuccessMsg(`Resource ${resourceId} transitioned (${action}).`);
      loadCuration();
    } catch (err) {
      setError(marketplaceApi.extractErrorMessage(err, "Lifecycle transition failed."));
    }
  };

  const gaps = insights?.coverageGaps || [];
  const poorQuality = insights?.poorQualityResources || [];
  const unavailable = insights?.unavailableResources || [];
  const duplicates = insights?.crossStepDuplicates || [];
  const externalDep = insights?.externalDependency || {};
  const staleList = staleData?.staleResources || staleData?.expired || [];

  return (
    <div className="pmp-root">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>Path Engine Resource Curation Insights</h3>
          <div style={{ fontSize: 12, color: "#64748b" }}>
            Coverage gaps, quality alerts, cross-step duplicates, external dependency & stale checks
          </div>
        </div>
        <button type="button" className="pmp-btn pmp-btn--secondary" onClick={loadCuration}>
          Refresh Insights
        </button>
      </div>

      {error && <div className="pmp-alert pmp-alert--error">{error}</div>}
      {successMsg && <div className="pmp-alert pmp-alert--success">{successMsg}</div>}
      {loading && <div className="pmp-alert pmp-alert--info">Loading curation insights...</div>}

      <div className="pmp-grid-4">
        <div className="pmp-stat-card">
          <div className="pmp-stat-label">Coverage Gaps</div>
          <div className="pmp-stat-value">{gaps.length}</div>
        </div>
        <div className="pmp-stat-card">
          <div className="pmp-stat-label">Poor Quality Alerts</div>
          <div className="pmp-stat-value">{poorQuality.length}</div>
        </div>
        <div className="pmp-stat-card">
          <div className="pmp-stat-label">Unavailable / Stale</div>
          <div className="pmp-stat-value">{unavailable.length + staleList.length}</div>
        </div>
        <div className="pmp-stat-card">
          <div className="pmp-stat-label">External Dependency</div>
          <div className="pmp-stat-value">
            {externalDep.externalSharePct !== undefined ? `${Math.round(externalDep.externalSharePct)}%` : `${externalDep.externalCount ?? 0}`}
          </div>
        </div>
      </div>

      {gaps.length > 0 && (
        <div className="pmp-card">
          <h4 className="pmp-card-title">Domain & Step Coverage Gaps</h4>
          <div className="pmp-table-wrap">
            <table className="pmp-table">
              <thead>
                <tr>
                  <th>Domain / Topic</th>
                  <th>Empty / Low-Match Steps</th>
                  <th>Severity</th>
                </tr>
              </thead>
              <tbody>
                {gaps.map((g, i) => (
                  <tr key={i}>
                    <td>{g.domain || g.topic || "General"}</td>
                    <td>{g.emptySteps ?? g.count ?? 0}</td>
                    <td><span className="pmp-badge pmp-badge--amber">{g.severity || "attention"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {poorQuality.length > 0 && (
        <div className="pmp-card">
          <h4 className="pmp-card-title">Poor-Quality Resources Requiring Curation</h4>
          <div className="pmp-table-wrap">
            <table className="pmp-table">
              <thead>
                <tr>
                  <th>Resource</th>
                  <th>Not Relevant Rate</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {poorQuality.map((r, i) => (
                  <tr key={r.resourceId || r._id || i}>
                    <td>{r.name || r.title || r.resourceId}</td>
                    <td>{r.notRelevantRate !== undefined ? `${Math.round(r.notRelevantRate * 100)}%` : "Flagged"}</td>
                    <td style={{ display: "flex", gap: 6 }}>
                      <button type="button" className="pmp-btn pmp-btn--danger" onClick={() => handleLifecycle(r.resourceId || r._id, "deactivate")}>
                        Deactivate
                      </button>
                      <button type="button" className="pmp-btn pmp-btn--secondary" onClick={() => handleLifecycle(r.resourceId || r._id, "approve")}>
                        Keep Approved
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {duplicates.length > 0 && (
        <div className="pmp-card">
          <h4 className="pmp-card-title">Cross-Step Duplicate Recommendations ({duplicates.length})</h4>
          <div className="pmp-table-wrap">
            <table className="pmp-table">
              <thead>
                <tr>
                  <th>Resource</th>
                  <th>Repeated Across Steps</th>
                </tr>
              </thead>
              <tbody>
                {duplicates.map((d, i) => (
                  <tr key={i}>
                    <td>{d.resourceTitle || d.resourceId || "Resource"}</td>
                    <td>{d.stepCount ?? d.count ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
