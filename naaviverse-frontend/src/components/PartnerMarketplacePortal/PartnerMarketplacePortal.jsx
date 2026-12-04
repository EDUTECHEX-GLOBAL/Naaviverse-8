import React, { useEffect, useState, useCallback } from "react";
import marketplaceApi from "../../services/marketplaceApi";
import "./PartnerMarketplacePortal.scss";

const STATUS_BADGE = {
  approved: "pmp-badge--green",
  active: "pmp-badge--green",
  completed: "pmp-badge--green",
  settled: "pmp-badge--green",
  pending_review: "pmp-badge--amber",
  under_verification: "pmp-badge--blue",
  under_review: "pmp-badge--blue",
  requested: "pmp-badge--amber",
  processing: "pmp-badge--blue",
  rejected: "pmp-badge--red",
  suspended: "pmp-badge--red",
  failed: "pmp-badge--red",
  inactive: "pmp-badge--amber",
};

const fmtINR = (val) => `₹${Number(val || 0).toLocaleString("en-IN")}`;

export default function PartnerMarketplacePortal() {
  const [subTab, setSubTab] = useState("resources");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [resources, setResources] = useState([]);
  const [earnings, setEarnings] = useState(null);
  const [payouts, setPayouts] = useState([]);
  const [analytics, setAnalytics] = useState(null);

  const [newResource, setNewResource] = useState({
    name: "",
    layer: "micro",
    category: "resource",
    cost: "",
    goal: "",
    features: "",
    duration: "",
  });

  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutNotes, setPayoutNotes] = useState("");

  const [resubmitForm, setResubmitForm] = useState({
    businessName: "",
    description: "",
    website: "",
    comment: "",
  });

  const partnerLocal = (() => {
    try {
      return JSON.parse(localStorage.getItem("partner") || "{}");
    } catch {
      return {};
    }
  })();

  const loadPartnerData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [resList, earnRes, payRes, anaRes] = await Promise.allSettled([
        marketplaceApi.listPartnerResources({ limit: 50 }),
        marketplaceApi.getPartnerEarnings(),
        marketplaceApi.listPartnerPayouts(),
        marketplaceApi.getPartnerAnalytics(),
      ]);

      if (resList.status === "fulfilled") {
        setResources(resList.value?.data?.resources || []);
      }
      if (earnRes.status === "fulfilled") {
        setEarnings(earnRes.value?.data || null);
      }
      if (payRes.status === "fulfilled") {
        setPayouts(payRes.value?.data || []);
      }
      if (anaRes.status === "fulfilled") {
        setAnalytics(anaRes.value?.data || null);
      }

      const firstRejected = [resList, earnRes, payRes, anaRes].find((r) => r.status === "rejected");
      if (firstRejected) {
        const msg = marketplaceApi.extractErrorMessage(firstRejected.reason, "");
        if (msg) setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPartnerData();
  }, [loadPartnerData]);

  const handleSubmitResource = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    if (!newResource.name.trim()) {
      setError("Resource name is required.");
      return;
    }
    try {
      await marketplaceApi.submitPartnerResource(newResource);
      setSuccessMsg("Resource submitted for review (status: pending_review).");
      setNewResource({ name: "", layer: "micro", category: "resource", cost: "", goal: "", features: "", duration: "" });
      loadPartnerData();
    } catch (err) {
      setError(marketplaceApi.extractErrorMessage(err, "Failed to submit resource."));
    }
  };

  const handleToggleAvailability = async (item) => {
    const next = item.status === "active" ? "inactive" : "active";
    if (!window.confirm(`Change resource "${item.name}" availability to ${next}?`)) return;
    setError("");
    setSuccessMsg("");
    try {
      await marketplaceApi.updatePartnerResource(item._id, { availability: next });
      setSuccessMsg(`Resource updated to ${next}.`);
      loadPartnerData();
    } catch (err) {
      setError(marketplaceApi.extractErrorMessage(err, "Failed to update resource availability."));
    }
  };

  const handleRequestPayout = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    const amt = Number(payoutAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Enter a valid payout amount greater than 0.");
      return;
    }
    if (!window.confirm(`Confirm payout request of ${fmtINR(amt)}?`)) return;
    try {
      const res = await marketplaceApi.requestPartnerPayout({
        amount: amt,
        notes: payoutNotes,
        idempotencyKey: `payout_${Date.now()}`,
      });
      setSuccessMsg(
        res?.data?.idempotentReplay
          ? "Payout request already recorded (idempotent replay)."
          : `Payout request for ${fmtINR(amt)} submitted for Super Admin review.`
      );
      setPayoutAmount("");
      setPayoutNotes("");
      loadPartnerData();
    } catch (err) {
      setError(marketplaceApi.extractErrorMessage(err, "Payout request failed."));
    }
  };

  const handleResubmitOnboarding = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    try {
      await marketplaceApi.resubmitPartnerOnboarding(resubmitForm);
      setSuccessMsg("Onboarding application resubmitted for review.");
      loadPartnerData();
    } catch (err) {
      setError(marketplaceApi.extractErrorMessage(err, "Resubmission failed."));
    }
  };

  const summary = earnings?.summary || {};
  const partnerInfo = analytics?.partner || partnerLocal;
  const onboardingStatus = partnerInfo?.onboardingStatus || partnerLocal?.onboardingStatus || "approved";

  return (
    <div className="pmp-root">
      <div className="pmp-tabs">
        <button type="button" className={`pmp-tab ${subTab === "resources" ? "active" : ""}`} onClick={() => setSubTab("resources")}>
          My Resources & Submissions
        </button>
        <button type="button" className={`pmp-tab ${subTab === "earnings" ? "active" : ""}`} onClick={() => setSubTab("earnings")}>
          Earnings Ledger & Payouts
        </button>
        <button type="button" className={`pmp-tab ${subTab === "analytics" ? "active" : ""}`} onClick={() => setSubTab("analytics")}>
          Analytics & Onboarding
        </button>
      </div>

      {error && <div className="pmp-alert pmp-alert--error">{error}</div>}
      {successMsg && <div className="pmp-alert pmp-alert--success">{successMsg}</div>}
      {loading && <div className="pmp-alert pmp-alert--info">Loading partner operations...</div>}

      {subTab === "resources" && (
        <>
          <div className="pmp-card">
            <h3 className="pmp-card-title">Submit New Marketplace Resource</h3>
            <form onSubmit={handleSubmitResource} className="pmp-form-grid">
              <input
                className="pmp-input"
                placeholder="Resource / Service Title *"
                value={newResource.name}
                onChange={(e) => setNewResource((p) => ({ ...p, name: e.target.value }))}
              />
              <select
                className="pmp-select"
                value={newResource.layer}
                onChange={(e) => setNewResource((p) => ({ ...p, layer: e.target.value }))}
              >
                <option value="macro">Macro (Free / Discovery)</option>
                <option value="micro">Micro (Structured)</option>
                <option value="nano">Nano (1-on-1 / Premium)</option>
              </select>
              <select
                className="pmp-select"
                value={newResource.category}
                onChange={(e) => setNewResource((p) => ({ ...p, category: e.target.value }))}
              >
                <option value="resource">Resource</option>
                <option value="mentor">Mentor</option>
                <option value="vendor">Vendor</option>
                <option value="institution">Institution</option>
                <option value="distributor">Distributor</option>
              </select>
              <input
                className="pmp-input"
                placeholder="Price (INR, 0 for Free)"
                value={newResource.cost}
                onChange={(e) => setNewResource((p) => ({ ...p, cost: e.target.value }))}
              />
              <input
                className="pmp-input"
                placeholder="Duration (e.g. 4 weeks)"
                value={newResource.duration}
                onChange={(e) => setNewResource((p) => ({ ...p, duration: e.target.value }))}
              />
              <input
                className="pmp-input"
                placeholder="External URL or Key Features"
                value={newResource.features}
                onChange={(e) => setNewResource((p) => ({ ...p, features: e.target.value }))}
              />
              <input
                className="pmp-input"
                style={{ gridColumn: "1 / -1" }}
                placeholder="Learning Goal / Description"
                value={newResource.goal}
                onChange={(e) => setNewResource((p) => ({ ...p, goal: e.target.value }))}
              />
              <div>
                <button type="submit" className="pmp-btn pmp-btn--primary">
                  Submit for Review
                </button>
              </div>
            </form>
          </div>

          <div className="pmp-card">
            <h3 className="pmp-card-title">My Submitted Resources ({resources.length})</h3>
            {resources.length === 0 ? (
              <div style={{ fontSize: 13, color: "#64748b" }}>No partner resources found yet.</div>
            ) : (
              <div className="pmp-table-wrap">
                <table className="pmp-table">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Layer</th>
                      <th>Access</th>
                      <th>Cost</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resources.map((r) => (
                      <tr key={r._id}>
                        <td>{r.name || r.role || "Untitled"}</td>
                        <td>{String(r.layer || "micro").toUpperCase()}</td>
                        <td>{r.access || "External"}</td>
                        <td>{r.cost && r.cost !== "0" ? fmtINR(r.cost) : "Free"}</td>
                        <td>
                          <span className={`pmp-badge ${STATUS_BADGE[r.status] || "pmp-badge--blue"}`}>
                            {r.status || "pending_review"}
                          </span>
                        </td>
                        <td>
                          {["approved", "active", "inactive"].includes(r.status) ? (
                            <button
                              type="button"
                              className="pmp-btn pmp-btn--secondary"
                              onClick={() => handleToggleAvailability(r)}
                            >
                              {r.status === "active" ? "Pause" : "Activate"}
                            </button>
                          ) : (
                            <span style={{ fontSize: 12, color: "#94a3b8" }}>Awaiting review</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {subTab === "earnings" && (
        <>
          <div className="pmp-grid-4">
            <div className="pmp-stat-card">
              <div className="pmp-stat-label">Gross Earnings</div>
              <div className="pmp-stat-value">{fmtINR(summary.grossEarnings)}</div>
            </div>
            <div className="pmp-stat-card">
              <div className="pmp-stat-label">Platform Commission Fee</div>
              <div className="pmp-stat-value">{fmtINR(summary.totalPlatformFee)}</div>
            </div>
            <div className="pmp-stat-card">
              <div className="pmp-stat-label">Net Partner Earnings</div>
              <div className="pmp-stat-value">{fmtINR(summary.totalPartnerNet)}</div>
            </div>
            <div className="pmp-stat-card">
              <div className="pmp-stat-label">Withdrawable Balance</div>
              <div className="pmp-stat-value" style={{ color: "#059669" }}>{fmtINR(summary.withdrawableBalance)}</div>
            </div>
          </div>

          <div className="pmp-card">
            <h3 className="pmp-card-title">Request Payout</h3>
            <form onSubmit={handleRequestPayout} className="pmp-form-grid">
              <input
                type="number"
                min="1"
                className="pmp-input"
                placeholder={`Amount (INR)${earnings?.minimumPayoutAmount ? ` · Min ${fmtINR(earnings.minimumPayoutAmount)}` : ""}`}
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
              />
              <input
                className="pmp-input"
                placeholder="Settlement notes (optional)"
                value={payoutNotes}
                onChange={(e) => setPayoutNotes(e.target.value)}
              />
              <div>
                <button type="submit" className="pmp-btn pmp-btn--primary">
                  Request Payout
                </button>
              </div>
            </form>
          </div>

          <div className="pmp-card">
            <h3 className="pmp-card-title">Commission Ledger ({(earnings?.ledgerEntries || []).length})</h3>
            {(earnings?.ledgerEntries || []).length === 0 ? (
              <div style={{ fontSize: 13, color: "#64748b" }}>No commission transactions recorded yet.</div>
            ) : (
              <div className="pmp-table-wrap">
                <table className="pmp-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Gross</th>
                      <th>Rate</th>
                      <th>Fee</th>
                      <th>Refund Adj</th>
                      <th>Net Payable</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {earnings.ledgerEntries.map((le) => (
                      <tr key={le.transactionId}>
                        <td>{le.createdAt ? new Date(le.createdAt).toLocaleDateString() : "—"}</td>
                        <td>{fmtINR(le.grossAmount)}</td>
                        <td>{Math.round((le.commissionRate || 0) * 100)}%</td>
                        <td>{fmtINR(le.platformFee)}</td>
                        <td>{fmtINR(le.partnerRefundAdjustment)}</td>
                        <td><strong>{fmtINR(le.netPayable)}</strong></td>
                        <td>
                          <span className={`pmp-badge ${STATUS_BADGE[le.commissionStatus] || "pmp-badge--blue"}`}>
                            {le.commissionStatus}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="pmp-card">
            <h3 className="pmp-card-title">Payout History ({payouts.length})</h3>
            {payouts.length === 0 ? (
              <div style={{ fontSize: 13, color: "#64748b" }}>No payout requests yet.</div>
            ) : (
              <div className="pmp-table-wrap">
                <table className="pmp-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Amount</th>
                      <th>Method</th>
                      <th>Status</th>
                      <th>Settlement Ref</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payouts.map((po) => (
                      <tr key={po._id}>
                        <td>{po.createdAt ? new Date(po.createdAt).toLocaleDateString() : "—"}</td>
                        <td>{fmtINR(po.amount)}</td>
                        <td>{po.payoutMethod || "manual"}</td>
                        <td>
                          <span className={`pmp-badge ${STATUS_BADGE[po.status] || "pmp-badge--blue"}`}>
                            {po.status}
                          </span>
                        </td>
                        <td>{po.settlementRef || "—"}</td>
                        <td>{po.failureReason || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {subTab === "analytics" && (
        <>
          <div className="pmp-card">
            <h3 className="pmp-card-title">Partner Profile & Onboarding Status</h3>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 16, fontSize: 13, color: "#334155" }}>
              <div><strong>Email:</strong> {partnerInfo?.email || "—"}</div>
              <div><strong>Type:</strong> {String(partnerInfo?.partnerType || "external").toUpperCase()}</div>
              <div>
                <strong>Onboarding Status:</strong>{" "}
                <span className={`pmp-badge ${STATUS_BADGE[onboardingStatus] || "pmp-badge--blue"}`}>
                  {onboardingStatus}
                </span>
              </div>
              <div>
                <strong>Commission Rate:</strong>{" "}
                {Math.round((earnings?.configuredCommissionRate || 0) * 100)}%
              </div>
            </div>

            {onboardingStatus === "rejected" && (
              <form onSubmit={handleResubmitOnboarding} className="pmp-form-grid" style={{ marginTop: 14 }}>
                <input
                  className="pmp-input"
                  placeholder="Business Name"
                  value={resubmitForm.businessName}
                  onChange={(e) => setResubmitForm((p) => ({ ...p, businessName: e.target.value }))}
                />
                <input
                  className="pmp-input"
                  placeholder="Website URL"
                  value={resubmitForm.website}
                  onChange={(e) => setResubmitForm((p) => ({ ...p, website: e.target.value }))}
                />
                <input
                  className="pmp-input"
                  placeholder="Resubmission Note"
                  value={resubmitForm.comment}
                  onChange={(e) => setResubmitForm((p) => ({ ...p, comment: e.target.value }))}
                />
                <div>
                  <button type="submit" className="pmp-btn pmp-btn--primary">
                    Resubmit Application
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="pmp-grid-4">
            <div className="pmp-stat-card">
              <div className="pmp-stat-label">Recommendations</div>
              <div className="pmp-stat-value">{analytics?.performance?.totalRecommendations ?? 0}</div>
            </div>
            <div className="pmp-stat-card">
              <div className="pmp-stat-label">Student Saves</div>
              <div className="pmp-stat-value">{analytics?.performance?.totalSaves ?? 0}</div>
            </div>
            <div className="pmp-stat-card">
              <div className="pmp-stat-label">Student Enrollments</div>
              <div className="pmp-stat-value">{analytics?.performance?.totalEnrollments ?? 0}</div>
            </div>
            <div className="pmp-stat-card">
              <div className="pmp-stat-label">Paid Transactions</div>
              <div className="pmp-stat-value">{analytics?.transactions?.totalTransactions ?? 0}</div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
