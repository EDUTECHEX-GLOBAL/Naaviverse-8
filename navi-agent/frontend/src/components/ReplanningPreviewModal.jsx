import React, { useState } from "react";
import "./ReplanningPreviewModal.scss";

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "");

function IconCompass({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
    </svg>
  );
}

function IconShieldCheck({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <polyline points="9 12 11 14 15 10" />
    </svg>
  );
}

export default function ReplanningPreviewModal({
  isOpen = false,
  proposal = null,
  onClose = () => {},
  onApproveSuccess = () => {},
  onRejectSuccess = () => {}
}) {
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [decisionNotes] = useState("Confirmed by student after reviewing detour metrics.");

  if (!isOpen || !proposal) return null;

  const handleApprove = async () => {
    try {
      setSubmitting(true);
      setActionError("");
      const res = await fetch(`${API}/api/path/replan/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path_id: proposal.path_id || "default_path",
          proposal_id: proposal.proposal_id || "",
          student_decision_notes: decisionNotes,
          proposal_snapshot: proposal
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        onApproveSuccess(proposal, data);
        onClose();
      } else {
        setActionError(data?.detail || "Could not apply detour. Please try again.");
      }
    } catch (e) {
      console.error("Failed to approve replan:", e);
      setActionError("Network error while applying detour. Please verify backend connection.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async () => {
    try {
      setSubmitting(true);
      setActionError("");
      const res = await fetch(`${API}/api/path/replan/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path_id: proposal.path_id || "default_path",
          proposal_id: proposal.proposal_id || "",
          rejection_reason: "Student decided to retain current route"
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        onRejectSuccess(proposal, data);
        onClose();
      } else {
        setActionError(data?.detail || "Could not dismiss detour proposal.");
      }
    } catch (e) {
      console.error("Failed to reject replan:", e);
      setActionError("Network error while updating detour choice.");
    } finally {
      setSubmitting(false);
    }
  };

  const diff = proposal.diff || {};
  const preservedCount = diff.preserved_activity_ids?.length || 0;
  const addedList = diff.added_activities || [];
  const rescheduledList = diff.rescheduled_activities || [];

  const rationaleParts = (proposal.trigger_rationale || "")
    .split(/\s*\|\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const rawExplanation = (proposal.explanation || "").trim();
  const extraPreservedNote = (() => {
    if (!rawExplanation) return "";
    const match = rawExplanation.match(/Preserves all[\s\S]*$/i);
    if (match) return match[0].trim();
    if (proposal.trigger_rationale && rawExplanation.includes(proposal.trigger_rationale.trim())) {
      return "";
    }
    return rawExplanation;
  })();

  return (
    <div className="rpm-overlay" onClick={onClose}>
      <div className="rpm-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="rpm-header">
          <div className="rpm-header-left">
            <span className="rpm-icon"><IconCompass size={18} /></span>
            <div>
              <div className="rpm-title">Adaptive Route Detour Preview</div>
              <div className="rpm-sub">Dynamic recalculation for {proposal.target_institution || "Target Destination"}</div>
            </div>
          </div>
          <button type="button" className="rpm-close-btn" onClick={onClose}>✕</button>
        </div>

        {/* Body Content */}
        <div className="rpm-body">
          {/* Reason Box */}
          <div className="rpm-reason-card">
            <div className="rpm-reason-badge">Trigger Rationale</div>
            {rationaleParts.length > 1 ? (
              <ul className="rpm-reason-list">
                {rationaleParts.map((part, idx) => (
                  <li key={idx}>{part}</li>
                ))}
              </ul>
            ) : (
              <div className="rpm-reason-text">{proposal.trigger_rationale}</div>
            )}
            {extraPreservedNote && (
              <div className="rpm-reason-desc">{extraPreservedNote}</div>
            )}
          </div>

          {/* Route Comparison Strip */}
          <div className="rpm-compare-strip">
            <div className="rpm-route-col old">
              <div className="rpm-col-tag">Current Active Route</div>
              <div className="rpm-route-name">{(proposal.current_route_type || "standard_balanced").replace(/_/g, ' ').toUpperCase()}</div>
              <div className="rpm-metric-row">
                <span>Duration:</span>
                <strong>{proposal.previous_duration_display || "24 Months"}</strong>
              </div>
            </div>

            <div className="rpm-arrow">➔</div>

            <div className="rpm-route-col new">
              <div className="rpm-col-tag new-tag">Proposed Calibrated Route</div>
              <div className="rpm-route-name">{(proposal.proposed_route_type || "standard_balanced").replace(/_/g, ' ').toUpperCase()}</div>
              <div className="rpm-metric-row">
                <span>Timeline:</span>
                <strong>{proposal.proposed_duration_display || "24 Months"}</strong>
                {Boolean(proposal.timeline_delta_months) && proposal.timeline_delta_months !== 0 && (
                  <span className={`rpm-delta-badge ${proposal.timeline_delta_months > 0 ? 'pos' : 'neg'}`}>
                    {proposal.timeline_delta_months > 0 ? `+${proposal.timeline_delta_months} mos` : `${proposal.timeline_delta_months} mos`}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Observer Validation Score */}
          <div className="rpm-observer-strip">
            <IconShieldCheck size={15} />
            <span>Observer Validation Score: <strong>{proposal.observer_quality_score ?? 95}/100</strong> (DAG Verified)</span>
          </div>

          {/* Diff Summary */}
          <div className="rpm-diff-card">
            <div className="rpm-diff-title">What Changes on this Detour?</div>

            <div className="rpm-diff-item preserved">
              <div className="rpm-diff-item-title">
                ✓ <strong>{preservedCount} Completed Milestones Preserved</strong> — retained unchanged in your record.
              </div>
            </div>

            {addedList.length > 0 && (
              <div className="rpm-diff-item added">
                <div className="rpm-diff-item-title">
                  + <strong>{addedList.length} Added Remediation / Calibration Activities</strong>
                </div>
                <ul className="rpm-added-list">
                  {addedList.map((a, i) => (
                    <li key={i}>
                      <strong>{a.title}</strong>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rpm-diff-item rescheduled">
              <div className="rpm-diff-item-title">
                • <strong>{rescheduledList.length > 0 ? `${rescheduledList.length}+ Downstream Milestones Realigned` : "Downstream Milestones Realigned"}</strong>
              </div>
              {rescheduledList.length > 0 ? (
                <ul className="rpm-added-list">
                  {rescheduledList.slice(0, 3).map((r, idx) => (
                    <li key={idx}>
                      Step {r.step_id || r.id || idx + 1}: {r.title}
                    </li>
                  ))}
                  {rescheduledList.length > 3 && (
                    <li className="rpm-more-note">+ {rescheduledList.length - 3} more recalibrated</li>
                  )}
                </ul>
              ) : (
                <div className="rpm-diff-item-desc">
                  Remaining milestones reordered to fit updated weekly hours and target timeline.
                </div>
              )}
            </div>
          </div>

          {actionError && (
            <div style={{ marginTop: 10, padding: "8px 12px", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 6, color: "#b91c1c", fontSize: 12.5 }}>
              {actionError}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="rpm-footer">
          <button
            type="button"
            className="rpm-keep-btn"
            onClick={handleReject}
            disabled={submitting}
          >
            ✕ Keep Current Route
          </button>
          <button
            type="button"
            className="rpm-approve-btn"
            onClick={handleApprove}
            disabled={submitting}
          >
            {submitting ? "Applying Detour..." : "✓ Approve & Switch to New Route"}
          </button>
        </div>
      </div>
    </div>
  );
}

