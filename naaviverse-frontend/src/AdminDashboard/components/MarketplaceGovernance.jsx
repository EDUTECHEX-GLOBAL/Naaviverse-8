import React, { useEffect, useState, useCallback, useMemo } from "react";
import marketplaceApi from "../../services/marketplaceApi";
import "../../components/PartnerMarketplacePortal/PartnerMarketplacePortal.scss";

const fmtINR = (v) => `₹${Number(v || 0).toLocaleString("en-IN")}`;

const TX_BADGE = {
  paid: "pmp-badge--green",
  pending: "pmp-badge--amber",
  failed: "pmp-badge--red",
  refunded: "pmp-badge--red",
  partially_refunded: "pmp-badge--amber",
};

export default function MarketplaceGovernance() {
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [overview, setOverview] = useState(null);
  const [txAnalytics, setTxAnalytics] = useState(null);
  const [partners, setPartners] = useState([]);
  const [partnerFilter, setPartnerFilter] = useState("");
  const [partnerSearch, setPartnerSearch] = useState("");
  const [selectedPartnerAudit, setSelectedPartnerAudit] = useState(null);

  // Transaction & Razorpay monitoring filters
  const [txFilters, setTxFilters] = useState({
    startDate: "",
    endDate: "",
    partnerId: "",
    status: "",
    resourceQuery: "",
  });
  const [selectedTx, setSelectedTx] = useState(null);
  const [reconcileResult, setReconcileResult] = useState(null);
  const [reconciling, setReconciling] = useState(false);

  // Payout review form
  const [payoutLookupId, setPayoutLookupId] = useState("");
  const [payoutAction, setPayoutAction] = useState("approve");
  const [payoutComment, setPayoutComment] = useState("");
  const [settlementRef, setSettlementRef] = useState("");

  // Resource lifecycle form
  const [lifecycleResourceId, setLifecycleResourceId] = useState("");
  const [lifecycleAction, setLifecycleAction] = useState("approve");
  const [lifecycleComment, setLifecycleComment] = useState("");
  const [verificationHistory, setVerificationHistory] = useState([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const txParams = {};
      if (txFilters.startDate) txParams.startDate = txFilters.startDate;
      if (txFilters.endDate) txParams.endDate = txFilters.endDate;
      if (txFilters.partnerId) txParams.partnerId = txFilters.partnerId;
      if (txFilters.status) txParams.status = txFilters.status;

      const [ovRes, txRes, prtRes] = await Promise.allSettled([
        marketplaceApi.getSuperAdminOverview(),
        marketplaceApi.getSuperAdminTransactionAnalytics(txParams),
        marketplaceApi.listPartnersForAdmin({
          ...(partnerFilter ? { onboardingStatus: partnerFilter } : {}),
          ...(partnerSearch ? { search: partnerSearch } : {}),
          limit: 50,
        }),
      ]);

      if (ovRes.status === "fulfilled") setOverview(ovRes.value?.data || null);
      if (txRes.status === "fulfilled") setTxAnalytics(txRes.value?.data || null);
      if (prtRes.status === "fulfilled") setPartners(prtRes.value?.data?.partners || []);

      const rejected = [ovRes, txRes, prtRes].find((r) => r.status === "rejected");
      if (rejected) {
        const msg = marketplaceApi.extractErrorMessage(rejected.reason, "");
        if (msg) setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [partnerFilter, partnerSearch, txFilters.startDate, txFilters.endDate, txFilters.partnerId, txFilters.status]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const txStats = txAnalytics?.totals || {};
  const rawTransactions = useMemo(() => txAnalytics?.transactions || [], [txAnalytics]);

  const filteredTransactions = useMemo(() => {
    const rq = txFilters.resourceQuery.trim().toLowerCase();
    if (!rq) return rawTransactions;
    return rawTransactions.filter(
      (t) =>
        String(t.resourceId || "").toLowerCase().includes(rq) ||
        String(t.productName || "").toLowerCase().includes(rq) ||
        String(t.razorpayOrderId || "").toLowerCase().includes(rq) ||
        String(t.razorpayPaymentId || "").toLowerCase().includes(rq)
    );
  }, [rawTransactions, txFilters.resourceQuery]);

  const workflowBreakdown = useMemo(() => {
    let internalCount = 0;
    let internalAmount = 0;
    let externalCount = 0;
    let externalAmount = 0;
    for (const t of filteredTransactions) {
      if (t.workflowType === "external_direct" || t.resourceSource === "verified_external") {
        externalCount += 1;
        if (t.status === "paid") externalAmount += Number(t.amount || 0);
      } else {
        internalCount += 1;
        if (t.status === "paid") internalAmount += Number(t.amount || 0);
      }
    }
    return { internalCount, internalAmount, externalCount, externalAmount };
  }, [filteredTransactions]);

  const getPaymentVerificationLabel = (tx) => {
    if (tx.workflowType === "external_direct") {
      return tx.externalConfirmationRef ? "External Confirmed" : "External Recorded";
    }
    if (tx.status === "paid" && tx.razorpayPaymentId) {
      return "Razorpay Verified";
    }
    if (tx.status === "paid") {
      return "DB Paid (No RZP ID)";
    }
    if (tx.status === "pending") {
      return "Unverified / Pending";
    }
    return tx.status || "Unknown";
  };

  const handleReconcile = async () => {
    if (!window.confirm("Run authorized Razorpay reconciliation on pending transactions?")) return;
    setReconciling(true);
    setError("");
    setSuccessMsg("");
    try {
      const res = await marketplaceApi.reconcileMarketplaceTransactions();
      const data = res?.data || res;
      setReconcileResult(data);
      setSuccessMsg(`Reconciliation checked ${data?.checked ?? 0} pending orders; updated ${(data?.reconciled || []).length}.`);
      loadAll();
    } catch (err) {
      setError(marketplaceApi.extractErrorMessage(err, "Reconciliation failed."));
    } finally {
      setReconciling(false);
    }
  };

  const handleRefundTransaction = async (tx) => {
    const amountStr = window.prompt(
      `Enter refund amount in INR (max ${tx.amount}) for order ${tx.razorpayOrderId || tx._id}:`,
      String(tx.amount || 0)
    );
    if (amountStr === null) return;
    const refundAmount = Number(amountStr);
    if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundAmount > Number(tx.amount || 0)) {
      alert("Invalid refund amount.");
      return;
    }
    const reason = window.prompt("Enter refund reason:", "Super Admin authorized refund") || "Super Admin refund";
    if (!window.confirm(`Confirm refund of ${fmtINR(refundAmount)} for transaction ${tx._id}?`)) return;
    setError("");
    setSuccessMsg("");
    try {
      await marketplaceApi.refundMarketplaceTransaction({
        paymentId: tx._id,
        razorpayPaymentId: tx.razorpayPaymentId,
        amount: refundAmount,
        reason,
      });
      setSuccessMsg(`Refund of ${fmtINR(refundAmount)} processed for ${tx._id}.`);
      setSelectedTx(null);
      loadAll();
    } catch (err) {
      setError(marketplaceApi.extractErrorMessage(err, "Refund request failed."));
    }
  };

  const handlePartnerAction = async (partner, action) => {
    let comment = "";
    let commissionRate;
    if (action === "reject" || action === "suspend") {
      comment = window.prompt(`Enter reason to ${action} ${partner.businessName || partner.email}:`) || "";
      if (action === "reject" && !comment.trim()) return;
    } else if (action === "approve") {
      const rateInput = window.prompt("Optional commission rate (0 to 1, e.g. 0.2 for 20%, leave blank for default):", "");
      if (rateInput !== null && rateInput.trim() !== "") {
        const parsed = Number(rateInput);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
          alert("Commission rate must be between 0 and 1.");
          return;
        }
        commissionRate = parsed;
      }
      if (!window.confirm(`Approve partner "${partner.businessName || partner.email}"?`)) return;
    } else {
      if (!window.confirm(`Confirm '${action}' for partner "${partner.businessName || partner.email}"?`)) return;
    }

    setError("");
    setSuccessMsg("");
    try {
      await marketplaceApi.reviewPartnerOnboarding(partner._id, { action, comment, commissionRate });
      setSuccessMsg(`Partner ${action} completed.`);
      loadAll();
    } catch (err) {
      setError(marketplaceApi.extractErrorMessage(err, `Failed to ${action} partner.`));
    }
  };

  const handlePayoutReview = async (e) => {
    e.preventDefault();
    if (!payoutLookupId.trim()) {
      setError("Payout ID is required.");
      return;
    }
    if (!window.confirm(`Confirm payout action '${payoutAction}' on payout ${payoutLookupId}?`)) return;
    setError("");
    setSuccessMsg("");
    try {
      await marketplaceApi.reviewPartnerPayout(payoutLookupId.trim(), {
        action: payoutAction,
        comment: payoutComment,
        settlementRef: settlementRef || undefined,
      });
      setSuccessMsg(`Payout ${payoutLookupId} updated (${payoutAction}).`);
      setPayoutComment("");
      setSettlementRef("");
    } catch (err) {
      setError(marketplaceApi.extractErrorMessage(err, "Payout review failed."));
    }
  };

  const handleLifecycleTransition = async (e) => {
    e.preventDefault();
    if (!lifecycleResourceId.trim()) {
      setError("Resource ID is required.");
      return;
    }
    if (!window.confirm(`Confirm resource action '${lifecycleAction}' on ${lifecycleResourceId}?`)) return;
    setError("");
    setSuccessMsg("");
    try {
      await marketplaceApi.superAdminTransitionResourceLifecycle(lifecycleResourceId.trim(), {
        action: lifecycleAction,
        comment: lifecycleComment,
      });
      const histRes = await marketplaceApi.superAdminGetVerificationHistory(lifecycleResourceId.trim());
      setVerificationHistory(histRes?.data?.history || histRes?.data || []);
      setSuccessMsg(`Resource ${lifecycleResourceId} updated (${lifecycleAction}).`);
    } catch (err) {
      setError(marketplaceApi.extractErrorMessage(err, "Resource lifecycle update failed."));
    }
  };

  const resStats = overview?.resources || {};
  const engStats = overview?.engagement || {};

  return (
    <div style={{ padding: 20 }}>
      <div className="pmp-root">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 22, color: "#0f172a" }}>Super Admin Marketplace Governance</h2>
            <div style={{ fontSize: 13, color: "#64748b", marginTop: 2 }}>
              P6 Intelligence · P7 Razorpay & Credits · P8 Partner Onboarding, Commissions & Payouts
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="pmp-btn pmp-btn--secondary" disabled={reconciling} onClick={handleReconcile}>
              {reconciling ? "Reconciling..." : "Reconcile Pending Razorpay"}
            </button>
            <button type="button" className="pmp-btn pmp-btn--primary" onClick={loadAll}>
              Refresh
            </button>
          </div>
        </div>

        <div className="pmp-tabs">
          <button type="button" className={`pmp-tab ${tab === "overview" ? "active" : ""}`} onClick={() => setTab("overview")}>
            Financial Overview
          </button>
          <button type="button" className={`pmp-tab ${tab === "razorpay" ? "active" : ""}`} onClick={() => setTab("razorpay")}>
            Razorpay & Transactions ({filteredTransactions.length})
          </button>
          <button type="button" className={`pmp-tab ${tab === "partners" ? "active" : ""}`} onClick={() => setTab("partners")}>
            Partner Governance ({partners.length})
          </button>
          <button type="button" className={`pmp-tab ${tab === "payouts" ? "active" : ""}`} onClick={() => setTab("payouts")}>
            Commissions & Payouts
          </button>
          <button type="button" className={`pmp-tab ${tab === "lifecycle" ? "active" : ""}`} onClick={() => setTab("lifecycle")}>
            Resource Lifecycle & Audit
          </button>
        </div>

        {error && <div className="pmp-alert pmp-alert--error">{error}</div>}
        {successMsg && <div className="pmp-alert pmp-alert--success">{successMsg}</div>}
        {loading && <div className="pmp-alert pmp-alert--info">Loading governance metrics...</div>}

        {reconcileResult && (
          <div className="pmp-alert pmp-alert--info">
            Reconciliation checked <strong>{reconcileResult.checked ?? 0}</strong> pending Razorpay orders;{" "}
            updated <strong>{(reconcileResult.reconciled || []).length}</strong> records.
          </div>
        )}

        {tab === "overview" && (
          <>
            <div className="pmp-grid-4">
              <div className="pmp-stat-card">
                <div className="pmp-stat-label">Total Marketplace Revenue</div>
                <div className="pmp-stat-value">{fmtINR(txStats.totalRevenue)}</div>
              </div>
              <div className="pmp-stat-card">
                <div className="pmp-stat-label">Platform Fees (Commission)</div>
                <div className="pmp-stat-value">{fmtINR(txStats.totalPlatformFee)}</div>
              </div>
              <div className="pmp-stat-card">
                <div className="pmp-stat-label">Partner Commissions Payable</div>
                <div className="pmp-stat-value">{fmtINR(txStats.totalPartnerCommissions)}</div>
              </div>
              <div className="pmp-stat-card">
                <div className="pmp-stat-label">Total Refunds ({txStats.refundedPayments ?? 0})</div>
                <div className="pmp-stat-value" style={{ color: "#b91c1c" }}>{fmtINR(txStats.totalRefunds)}</div>
              </div>
            </div>

            <div className="pmp-grid-4">
              <div className="pmp-stat-card">
                <div className="pmp-stat-label">Transactions (Paid / Pending / Failed)</div>
                <div className="pmp-stat-value" style={{ fontSize: 16 }}>
                  {txStats.successfulPayments ?? 0} / {txStats.pendingPayments ?? 0} / {txStats.failedPayments ?? 0}
                </div>
              </div>
              <div className="pmp-stat-card">
                <div className="pmp-stat-label">Internal vs External (Count)</div>
                <div className="pmp-stat-value" style={{ fontSize: 16 }}>
                  {workflowBreakdown.internalCount} ({fmtINR(workflowBreakdown.internalAmount)}) · {workflowBreakdown.externalCount}
                </div>
              </div>
              <div className="pmp-stat-card">
                <div className="pmp-stat-label">Credits (Allocated / Consumed)</div>
                <div className="pmp-stat-value" style={{ fontSize: 16 }}>
                  {txStats.creditsAllocated ?? 0} / {txStats.creditsConsumed ?? 0}
                </div>
              </div>
              <div className="pmp-stat-card">
                <div className="pmp-stat-label">Resources (Active / Pending / Total)</div>
                <div className="pmp-stat-value" style={{ fontSize: 16 }}>
                  {resStats.active ?? 0} / {resStats.pending ?? 0} / {resStats.total ?? 0}
                </div>
              </div>
            </div>

            <div className="pmp-grid-4">
              <div className="pmp-stat-card">
                <div className="pmp-stat-label">Recommendations / Saves / Enrolls</div>
                <div className="pmp-stat-value" style={{ fontSize: 16 }}>
                  {engStats.totalRecommendations ?? 0} / {engStats.totalSaves ?? 0} / {engStats.totalEnrollments ?? 0}
                </div>
              </div>
            </div>

            {Array.isArray(overview?.domainCoverage) && overview.domainCoverage.length > 0 && (
              <div className="pmp-card">
                <h3 className="pmp-card-title">Domain-Wise Resource Coverage</h3>
                <div className="pmp-table-wrap">
                  <table className="pmp-table">
                    <thead>
                      <tr>
                        <th>Domain</th>
                        <th>Resources</th>
                        <th>Active</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.domainCoverage.map((d, idx) => (
                        <tr key={d.domain || idx}>
                          <td>{d.domain || "General"}</td>
                          <td>{d.count ?? d.total ?? 0}</td>
                          <td>{d.active ?? d.count ?? 0}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {tab === "razorpay" && (
          <div className="pmp-card">
            <h3 className="pmp-card-title">Razorpay & Marketplace Transactions</h3>
            <div className="pmp-form-grid" style={{ marginBottom: 14 }}>
              <input
                type="date"
                className="pmp-input"
                value={txFilters.startDate}
                onChange={(e) => setTxFilters((f) => ({ ...f, startDate: e.target.value }))}
                title="Start Date"
              />
              <input
                type="date"
                className="pmp-input"
                value={txFilters.endDate}
                onChange={(e) => setTxFilters((f) => ({ ...f, endDate: e.target.value }))}
                title="End Date"
              />
              <select
                className="pmp-select"
                value={txFilters.status}
                onChange={(e) => setTxFilters((f) => ({ ...f, status: e.target.value }))}
              >
                <option value="">All Statuses</option>
                <option value="paid">Paid</option>
                <option value="pending">Pending / Unverified</option>
                <option value="failed">Failed</option>
                <option value="refunded">Refunded</option>
                <option value="partially_refunded">Partially Refunded</option>
              </select>
              <input
                className="pmp-input"
                placeholder="Filter by Partner ID..."
                value={txFilters.partnerId}
                onChange={(e) => setTxFilters((f) => ({ ...f, partnerId: e.target.value }))}
              />
              <input
                className="pmp-input"
                placeholder="Search Resource / Order / Payment ID..."
                value={txFilters.resourceQuery}
                onChange={(e) => setTxFilters((f) => ({ ...f, resourceQuery: e.target.value }))}
              />
            </div>

            {filteredTransactions.length === 0 ? (
              <div style={{ fontSize: 13, color: "#64748b" }}>No transaction records match the selected filters.</div>
            ) : (
              <div className="pmp-table-wrap">
                <table className="pmp-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Student</th>
                      <th>Resource / Product</th>
                      <th>Workflow</th>
                      <th>Gross / Fee / Net</th>
                      <th>Status & Verification</th>
                      <th>Order / Payment Ref</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTransactions.map((tx) => (
                      <tr key={tx._id}>
                        <td>{tx.createdAt ? new Date(tx.createdAt).toLocaleString() : "—"}</td>
                        <td>{tx.userEmail || "—"}</td>
                        <td>{tx.productName || tx.resourceId || "—"}</td>
                        <td>{tx.workflowType || "internal_purchase"}</td>
                        <td>
                          {fmtINR(tx.grossAmount ?? tx.amount)} / {fmtINR(tx.platformFee)} / {fmtINR(tx.partnerAmount)}
                        </td>
                        <td>
                          <span className={`pmp-badge ${TX_BADGE[tx.status] || "pmp-badge--blue"}`}>
                            {tx.status}
                          </span>
                          <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
                            {getPaymentVerificationLabel(tx)}
                          </div>
                        </td>
                        <td style={{ fontSize: 11 }}>
                          <div>Order: {tx.razorpayOrderId || tx.externalConfirmationRef || "—"}</div>
                          <div>Pay: {tx.razorpayPaymentId || "—"}</div>
                        </td>
                        <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button type="button" className="pmp-btn pmp-btn--secondary" onClick={() => setSelectedTx(tx)}>
                            Details
                          </button>
                          {tx.status === "paid" && tx.razorpayPaymentId && (
                            <button type="button" className="pmp-btn pmp-btn--danger" onClick={() => handleRefundTransaction(tx)}>
                              Refund
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {selectedTx && (
              <div style={{ marginTop: 16, padding: 14, borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <strong>Transaction Details: {selectedTx._id}</strong>
                  <button type="button" className="pmp-btn pmp-btn--secondary" onClick={() => setSelectedTx(null)}>Close</button>
                </div>
                <div className="pmp-form-grid" style={{ fontSize: 12 }}>
                  <div><strong>Verification:</strong> {getPaymentVerificationLabel(selectedTx)}</div>
                  <div><strong>Razorpay Order ID:</strong> {selectedTx.razorpayOrderId || "—"}</div>
                  <div><strong>Razorpay Payment ID:</strong> {selectedTx.razorpayPaymentId || "—"}</div>
                  <div><strong>Commission Status:</strong> {selectedTx.commissionStatus || "—"}</div>
                  <div><strong>Refund Amount:</strong> {fmtINR(selectedTx.refundAmount || 0)}</div>
                  <div><strong>Refund Ref:</strong> {selectedTx.refundId || "—"}</div>
                  <div><strong>Failure Reason:</strong> {selectedTx.failureReason || "—"}</div>
                  <div><strong>External Ref:</strong> {selectedTx.externalConfirmationRef || "—"}</div>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "partners" && (
          <div className="pmp-card">
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
              <select className="pmp-select" style={{ maxWidth: 200 }} value={partnerFilter} onChange={(e) => setPartnerFilter(e.target.value)}>
                <option value="">All Onboarding Statuses</option>
                <option value="pending_review">Pending Review</option>
                <option value="under_verification">Under Verification</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="suspended">Suspended</option>
              </select>
              <input
                className="pmp-input"
                style={{ maxWidth: 260 }}
                placeholder="Search partner email or name..."
                value={partnerSearch}
                onChange={(e) => setPartnerSearch(e.target.value)}
              />
            </div>

            {partners.length === 0 ? (
              <div style={{ fontSize: 13, color: "#64748b" }}>No partners match the current filter.</div>
            ) : (
              <div className="pmp-table-wrap">
                <table className="pmp-table">
                  <thead>
                    <tr>
                      <th>Partner</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th>Commission</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {partners.map((p) => (
                      <tr key={p._id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{p.businessName || p.firstName || "Partner"}</div>
                          <div style={{ fontSize: 12, color: "#64748b" }}>{p.email}</div>
                        </td>
                        <td>{String(p.partnerType || "external").toUpperCase()}</td>
                        <td>
                          <span className="pmp-badge pmp-badge--blue">{p.onboardingStatus || p.accountStatus || "pending"}</span>
                        </td>
                        <td>
                          {typeof p.settlementConfig?.commissionRate === "number"
                            ? `${Math.round(p.settlementConfig.commissionRate * 100)}%`
                            : "Default"}
                        </td>
                        <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button type="button" className="pmp-btn pmp-btn--secondary" onClick={() => handlePartnerAction(p, "start_verification")}>
                            Verify
                          </button>
                          <button type="button" className="pmp-btn pmp-btn--primary" onClick={() => handlePartnerAction(p, "approve")}>
                            Approve
                          </button>
                          <button type="button" className="pmp-btn pmp-btn--danger" onClick={() => handlePartnerAction(p, "reject")}>
                            Reject
                          </button>
                          {p.onboardingStatus === "suspended" ? (
                            <button type="button" className="pmp-btn pmp-btn--secondary" onClick={() => handlePartnerAction(p, "reactivate")}>
                              Reactivate
                            </button>
                          ) : (
                            <button type="button" className="pmp-btn pmp-btn--danger" onClick={() => handlePartnerAction(p, "suspend")}>
                              Suspend
                            </button>
                          )}
                          <button type="button" className="pmp-btn pmp-btn--secondary" onClick={() => setSelectedPartnerAudit(p)}>
                            Audit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {selectedPartnerAudit && (
              <div style={{ marginTop: 16, padding: 14, borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <strong>Audit History: {selectedPartnerAudit.email}</strong>
                  <button type="button" className="pmp-btn pmp-btn--secondary" onClick={() => setSelectedPartnerAudit(null)}>Close</button>
                </div>
                {(selectedPartnerAudit.auditHistory || []).length === 0 ? (
                  <div style={{ fontSize: 12, color: "#64748b" }}>No audit events recorded.</div>
                ) : (
                  selectedPartnerAudit.auditHistory.map((ev, i) => (
                    <div key={i} style={{ fontSize: 12, padding: "4px 0", borderBottom: "1px solid #e2e8f0" }}>
                      <strong>{ev.action}</strong> ({ev.fromStatus || "—"} → {ev.toStatus}) by {ev.actor} · {ev.comment || "No comment"}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {tab === "payouts" && (
          <div className="pmp-card">
            <h3 className="pmp-card-title">Super Admin Payout Review & Settlement</h3>
            <form onSubmit={handlePayoutReview} className="pmp-form-grid">
              <input
                className="pmp-input"
                placeholder="Payout ID *"
                value={payoutLookupId}
                onChange={(e) => setPayoutLookupId(e.target.value)}
              />
              <select className="pmp-select" value={payoutAction} onChange={(e) => setPayoutAction(e.target.value)}>
                <option value="start_review">Start Review</option>
                <option value="approve">Approve</option>
                <option value="process">Mark Processing</option>
                <option value="complete">Mark Completed</option>
                <option value="fail">Mark Failed</option>
                <option value="retry">Retry Failed Payout</option>
                <option value="reject">Reject Payout</option>
              </select>
              <input
                className="pmp-input"
                placeholder="Settlement Reference (e.g. UTR...)"
                value={settlementRef}
                onChange={(e) => setSettlementRef(e.target.value)}
              />
              <input
                className="pmp-input"
                placeholder="Review / Failure Comment"
                value={payoutComment}
                onChange={(e) => setPayoutComment(e.target.value)}
              />
              <div>
                <button type="submit" className="pmp-btn pmp-btn--primary">
                  Execute Payout Action
                </button>
              </div>
            </form>
          </div>
        )}

        {tab === "lifecycle" && (
          <div className="pmp-card">
            <h3 className="pmp-card-title">Resource Lifecycle & Verification History</h3>
            <form onSubmit={handleLifecycleTransition} className="pmp-form-grid">
              <input
                className="pmp-input"
                placeholder="Marketplace Resource ID *"
                value={lifecycleResourceId}
                onChange={(e) => setLifecycleResourceId(e.target.value)}
              />
              <select className="pmp-select" value={lifecycleAction} onChange={(e) => setLifecycleAction(e.target.value)}>
                <option value="approve">Approve</option>
                <option value="activate">Activate</option>
                <option value="deactivate">Deactivate</option>
                <option value="reject">Reject</option>
              </select>
              <input
                className="pmp-input"
                placeholder="Verification Comment"
                value={lifecycleComment}
                onChange={(e) => setLifecycleComment(e.target.value)}
              />
              <div>
                <button type="submit" className="pmp-btn pmp-btn--primary">
                  Apply Lifecycle Action
                </button>
              </div>
            </form>

            {verificationHistory.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <strong style={{ fontSize: 13 }}>Verification History</strong>
                {verificationHistory.map((h, i) => (
                  <div key={i} style={{ fontSize: 12, padding: "5px 0", borderBottom: "1px solid #f1f5f9" }}>
                    {h.action} ({h.fromStatus || "—"} → {h.toStatus}) · {h.actor} · {h.comment || ""}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
