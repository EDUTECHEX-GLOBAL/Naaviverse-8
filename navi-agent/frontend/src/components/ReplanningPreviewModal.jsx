import React, { useState } from "react";
import { Check, X, ArrowRight } from "lucide-react";
import "./ReplanningPreviewModal.scss";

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
  const [decisionNotes, setDecisionNotes] = useState("Confirmed by student after reviewing detour metrics.");

  if (!isOpen || !proposal) return null;

  const handleApprove = async () => {
    try {
      setSubmitting(true);
      const res = await fetch("/api/path/replan/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path_id: proposal.path_id,
          proposal_id: proposal.proposal_id,
          student_decision_notes: decisionNotes
        })
      });
      if (res.ok) {
        onApproveSuccess();
        onClose();
      }
    } catch (e) {
      console.error("Failed to approve replan:", e);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async () => {
    try {
      setSubmitting(true);
      const res = await fetch("/api/path/replan/reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path_id: proposal.path_id,
          proposal_id: proposal.proposal_id,
          rejection_reason: "Student decided to retain current route"
        })
      });
      if (res.ok) {
        onRejectSuccess();
        onClose();
      }
    } catch (e) {
      console.error("Failed to reject replan:", e);
    } finally {
      setSubmitting(false);
    }
  };

  const diff = proposal.diff || {};
  const preservedCount = diff.preserved_activity_ids?.length || 0;
  const addedList = diff.added_activities || [];
  const rescheduledList = diff.rescheduled_activities || [];

  return (
    <div className="rpm-overlay" onClick={onClose}>
      <div className="rpm-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="rpm-header">
          <div className="rpm-header-left">
            <span className="rpm-icon"><IconCompass size={20} /></span>
            <div>
              <div className="rpm-title">Adaptive Route Detour Preview</div>
              <div className="rpm-sub">Google Maps-style dynamic recalculation for {proposal.target_institution}</div>
            </div>
          </div>
          <button type="button" className="rpm-close-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        {/* Body Content */}
        <div className="rpm-body">
          {/* Reason Box */}
          <div className="rpm-reason-card">
            <div className="rpm-reason-badge">Trigger Rationale</div>
            <div className="rpm-reason-text">{proposal.trigger_rationale}</div>
            <div className="rpm-reason-desc">{proposal.explanation}</div>
          </div>

          {/* Route Comparison Strip */}
          <div className="rpm-compare-strip">
            <div className="rpm-route-col old">
              <div className="rpm-col-tag">Current Active Route</div>
              <div className="rpm-route-name">{proposal.current_route_type.replace('_', ' ').toUpperCase()}</div>
              <div className="rpm-metric-row">
                <span>Duration:</span>
                <strong>{proposal.previous_duration_display || "24 Months"}</strong>
              </div>
            </div>

            <div className="rpm-arrow"><ArrowRight size={18} /></div>

            <div className="rpm-route-col new">
              <div className="rpm-col-tag new-tag">Proposed Calibrated Route</div>
              <div className="rpm-route-name">{proposal.proposed_route_type.replace('_', ' ').toUpperCase()}</div>
              <div className="rpm-metric-row">
                <span>Timeline:</span>
                <strong>{proposal.proposed_duration_display || "24 Months"}</strong>
                {proposal.timeline_delta_months !== 0 && (
                  <span className={`rpm-delta-badge ${proposal.timeline_delta_months > 0 ? 'pos' : 'neg'}`}>
                    {proposal.timeline_delta_months > 0 ? `+${proposal.timeline_delta_months} mos` : `${proposal.timeline_delta_months} mos`}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Observer Validation Score */}
          <div className="rpm-observer-strip">
            <IconShieldCheck size={16} />
            <span>Observer Agent Pre-Validation Score: <strong>{proposal.observer_quality_score}/100</strong> (Acyclic DAG Verified)</span>
          </div>

          {/* Diff Summary */}
          <div className="rpm-diff-card">
            <div className="rpm-diff-title">What Changes on this Detour?</div>
            
            <div className="rpm-diff-item preserved">
              <div className="rpm-diff-item-title" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Check size={14} /> <strong>{preservedCount} Completed Activities Preserved</strong>
              </div>
              <div className="rpm-diff-item-desc">
                All previously completed coursework, diagnostic assessments, and test milestones remain locked in your permanent record.
              </div>
            </div>

            {addedList.length > 0 && (
              <div className="rpm-diff-item added">
                <div className="rpm-diff-item-title">
                  + <strong>{addedList.length} Injected Remediation / Calibration Activities</strong>
                </div>
                <ul className="rpm-added-list">
                  {addedList.map((a, i) => (
                    <li key={i}>
                      <strong>{a.title}</strong>: {a.description}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rpm-diff-item rescheduled">
              <div className="rpm-diff-item-title">
                • <strong>Future Roadmap Realignment</strong>
              </div>
              <div className="rpm-diff-item-desc">
                Remaining future milestones have been topologically reordered to match updated weekly study limits and target deadlines.
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="rpm-footer">
          <button
            type="button"
            className="rpm-keep-btn"
            onClick={handleReject}
            disabled={submitting}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <X size={14} /> Keep Current Route
          </button>
          <button
            type="button"
            className="rpm-approve-btn"
            onClick={handleApprove}
            disabled={submitting}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            {submitting ? "Applying Detour..." : <><Check size={14} /> Approve &amp; Switch to New Route</>}
          </button>
        </div>
      </div>
    </div>
  );
}

