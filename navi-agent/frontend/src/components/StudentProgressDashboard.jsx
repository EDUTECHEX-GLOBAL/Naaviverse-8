import React, { useState, useEffect } from "react";
import { X, Star } from "lucide-react";
import SkillMasteryDrawer from "./nali/SkillMasteryDrawer";
import AgentGuidancePanel from "./nali/AgentGuidancePanel";
import "./StudentProgressDashboard.css";
import "./StudentProgressDashboard.scss";

const API = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "")).replace(/\/+$/, "");

// SVG Icons
function IconCheckCircle({ size = 16, color = "#10b981" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
      <polyline points="22 4 12 14.01 9 11.01" />
    </svg>
  );
}

function IconClock({ size = 16, color = "#f59e0b" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

function IconAlertCircle({ size = 16, color = "#ef4444" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function IconNavigationArrow({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="3 11 22 2 13 21 11 13 3 11" />
    </svg>
  );
}

function IconTrendingUp({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
      <polyline points="17 6 23 6 23 12" />
    </svg>
  );
}

function IconRefresh({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  );
}

function IconBell({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function IconBookOpen({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </svg>
  );
}

function IconShieldCheck({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <polyline points="9 12 11 14 15 10" />
    </svg>
  );
}

export default function StudentProgressDashboard({
  pathId = "default_path",
  activeRouteType = "standard_balanced",
  destinationName = "",
  studentEmail = "",
  profile = null,
  onOpenReplanModal = () => { },
  onActivityStatusUpdate = () => { }
}) {
  const [progressData, setProgressData] = useState(null);
  const [nextActionRec, setNextActionRec] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Modals state
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [showMarketplaceModal, setShowMarketplaceModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showNaliMastery, setShowNaliMastery] = useState(false);

  // Profile update form state
  const [marksInput, setMarksInput] = useState({ subject: "Mathematics", term: "Class 11 Finals", score: 85 });
  const [satScoreInput, setSatScoreInput] = useState(1480);
  const [studyHoursInput, setStudyHoursInput] = useState(20);

  // Notifications state
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Marketplace recommendations state
  const [marketplaceData, setMarketplaceData] = useState({ activity_title: "", recommendations: [] });
  const [marketplaceFilter, setMarketplaceFilter] = useState("all");
  const [marketplaceLoading, setMarketplaceLoading] = useState(false);
  const [marketplaceError, setMarketplaceError] = useState("");
  const [lastActivityRef, setLastActivityRef] = useState({ id: "", title: "" });

  // Profile validation state
  const [profileValidation, setProfileValidation] = useState(null);
  const [profileValidationLoading, setProfileValidationLoading] = useState(false);
  const [profileValidationError, setProfileValidationError] = useState("");

  // Fetch progress
  const fetchProgress = async () => {
    try {
      setLoading(true);
      setError("");
      const headers = studentEmail ? { "X-User-Email": studentEmail } : {};
      const res = await fetch(`${API}/api/student-progress/${pathId}/summary`, { headers });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setProgressData(data);
    } catch (e) {
      console.warn("Could not fetch progress from backend:", e);
      setError("Unable to load live academic progress telemetry. Please retry.");
    } finally {
      setLoading(false);
    }
  };

  // Fetch Next Best Action
  const fetchNextAction = async () => {
    try {
      const headers = studentEmail ? { "X-User-Email": studentEmail } : {};
      const token = sessionStorage.getItem("nv_auth_token");
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${API}/api/path/${pathId}/next-actions`, { headers });
      if (res.ok) {
        const data = await res.json();
        setNextActionRec(data);
      }
    } catch (e) {
      console.warn("Could not fetch next action:", e);
    }
  };

  // Fetch Notifications
  const fetchNotifications = async () => {
    try {
      const sId = studentEmail || "cbse_pcm_student";
      const res = await fetch(`${API}/api/notifications/${encodeURIComponent(sId)}`);
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
        setUnreadCount(data.unread_count || 0);
      }
    } catch (e) {
      console.warn("Could not fetch notifications:", e);
    }
  };

  useEffect(() => {
    if (pathId) {
      fetchProgress();
      fetchNextAction();
      fetchNotifications();
    }
  }, [pathId, studentEmail]);

  // Mark single notification read
  const handleMarkNotificationRead = async (notifId) => {
    try {
      const res = await fetch(`${API}/api/notifications/${notifId}/read`, { method: "POST" });
      if (res.ok) {
        fetchNotifications();
      }
    } catch (err) {
      console.error("Failed to mark notification read:", err);
    }
  };

  // Mark all notifications read
  const handleMarkAllRead = async () => {
    try {
      const sId = studentEmail || "cbse_pcm_student";
      const res = await fetch(`${API}/api/notifications/read-all`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_id: sId })
      });
      if (res.ok) {
        fetchNotifications();
      }
    } catch (err) {
      console.error("Failed to mark all read:", err);
    }
  };

  // Fetch Marketplace resources for an activity
  const handleOpenMarketplace = async (activityId, activityTitle) => {
    const targetId = activityId || nextActionRec?.activity_id || "1";
    const actTitle = activityTitle || nextActionRec?.title || "Academic Activity";
    setLastActivityRef({ id: targetId, title: actTitle });
    try {
      setMarketplaceLoading(true);
      setMarketplaceError("");
      setShowMarketplaceModal(true);
      setMarketplaceFilter("all");
      const titleParam = encodeURIComponent(actTitle);
      const catParam = encodeURIComponent(profile?.activeSegment || "academic");
      const subParam = encodeURIComponent(profile?.subSegment || "");
      const res = await fetch(`${API}/api/marketplace/recommendations/${pathId}/${targetId}?title=${titleParam}&view=macro&budget_tier=free&content_category=${catParam}&sub_segment=${subParam}`);
      if (res.ok) {
        const data = await res.json();
        setMarketplaceData({
          activity_title: data.activity_title || actTitle,
          recommendations: Array.isArray(data.recommendations) ? data.recommendations : []
        });
      } else {
        setMarketplaceError("Failed to fetch verified recommendations. Please try again.");
        setMarketplaceData({
          activity_title: actTitle,
          recommendations: []
        });
      }
    } catch (err) {
      console.error("Failed to fetch marketplace recommendations:", err);
      setMarketplaceError("Network connection issue while fetching recommendations.");
      setMarketplaceData({
        activity_title: actTitle,
        recommendations: []
      });
    } finally {
      setMarketplaceLoading(false);
    }
  };

  // Validate student profile
  const handleCheckProfile = async () => {
    try {
      setProfileValidationLoading(true);
      setProfileValidationError("");
      setShowProfileModal(true);

      const currentGrade = profile?.grade || profile?.current_grade || profile?.academics?.gradeLevel || 11;
      const educationSystem = profile?.curriculum || profile?.education_system || "CBSE";
      const academicStream = profile?.stream || profile?.academicStream || "PCM + Computer Science";
      const targetDest = profile?.targetCountry || profile?.target_destination || "USA";
      const targetUni = profile?.targetUniversity || destinationName || "UC Irvine (Computer Science)";
      const studyHours = Number(studyHoursInput) || profile?.weeklyAvailableHours || 20;

      const profilePayload = {
        student_id: studentEmail || "cbse_pcm_student",
        education_system: educationSystem,
        curriculum: educationSystem,
        current_grade: currentGrade,
        grade: currentGrade,
        stream: academicStream,
        academicStream: academicStream,
        cbse_10th_marks: profile?.tenth_marks || 92.5,
        weekly_study_availability_hours: studyHours,
        weeklyAvailableHours: studyHours,
        target_qualification: "Bachelor's",
        target_destination: targetDest,
        targetUniversity: targetUni,
        target_institutions: [targetUni, "Purdue University"],
        target_intake_term: "Fall 2027",
        financial_constraint_tier: profile?.financialSituation || "Standard / Moderate",
        standardized_testing: {
          sat_status: "PLANNED",
          sat_target_score: Number(satScoreInput) || 1500,
          ielts_target_band: 7.5
        },
        standardized_testing_status: "PLANNED (Target SAT: 1500+)"
      };

      const res = await fetch(`${API}/api/profile/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile_data: profilePayload,
          ...profilePayload
        })
      });

      if (!res.ok) {
        throw new Error(`Profile validation failed (HTTP ${res.status})`);
      }
      const data = await res.json();
      setProfileValidation(data);
    } catch (err) {
      console.error("Failed to validate profile:", err);
      setProfileValidationError(err.message || "Failed to load profile validation.");
    } finally {
      setProfileValidationLoading(false);
    }
  };

  // Update marks and availability
  const handleUpdateMarks = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API}/api/student-progress/profile/update`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(studentEmail ? { "X-User-Email": studentEmail } : {}),
        },
        body: JSON.stringify({
          path_id: pathId,
          profile_data: {
            weekly_study_availability_hours: Number(studyHoursInput),
            cbse_marks: [
              {
                subject: marksInput.subject,
                academic_term: marksInput.term,
                marks_obtained: Number(marksInput.score),
                max_marks: 100.0
              }
            ],
            standardized_tests: [
              {
                test_type: "SAT",
                total_score: Number(satScoreInput),
                retake_planned: Number(satScoreInput) < 1450
              }
            ]
          }
        })
      });
      if (res.ok) {
        const updateRes = await res.json();
        setShowUpdateModal(false);
        fetchProgress();
        fetchNextAction();
        fetchNotifications();
        if (updateRes.has_replan_recommended) {
          onOpenReplanModal();
        }
      }
    } catch (err) {
      console.error("Failed to update profile marks:", err);
    }
  };

  const progressPct = progressData?.progress_percentage ?? 0;
  const verifiedPct = progressData?.verified_progress_percentage ?? 0;
  const completedCount = progressData?.completed_activities ?? 0;
  const verifiedCount = progressData?.verified_completed_count ?? 0;
  const reportedOnlyCount = progressData?.student_reported_completed_count ?? 0;
  const inProgressCount = progressData?.in_progress_count ?? 0;
  const blockedCount = progressData?.blocked_count ?? 0;
  const totalCount = progressData?.total_activities ?? 0;
  const pendingReconciliationCount = progressData?.pending_reconciliation_count ?? 0;
  const totalWeight = progressData?.total_weight ?? 0;
  const completedWeight = progressData?.completed_weight ?? 0;
  const velocityWpw = progressData?.velocity_weight_per_week;
  const scheduleHealth = progressData?.schedule_health_status || "ON_TRACK";
  const spiVal = progressData?.schedule_performance_index;
  const plannedRemMonths = progressData?.planned_remaining_duration_months ?? progressData?.remaining_months ?? 0;
  const actualPaceRemMonths = progressData?.actual_pace_remaining_months;
  const actualPaceEtaDate = progressData?.actual_pace_eta_date;
  const etaReason = progressData?.eta_reason || "Insufficient timed completions (< 2)";
  const expectedAdmissionDate = progressData?.expected_admission_date || "";
  const resolvedDestination = destinationName || progressData?.target_destination || "Academic Target";
  const currentPhase = progressData?.current_phase || "Not started";
  const hasReplan = progressData?.has_pending_replan || false;

  // Active Next Action display data (no hardcoded fallback activity)
  const currentActionTitle = nextActionRec?.title || progressData?.next_recommended_action || "No pending actions";
  const currentActionId = nextActionRec?.activity_id || "";
  const currentActionStage = nextActionRec?.academic_stage || currentPhase;
  const currentActionWhy = nextActionRec?.why_recommended || "";
  const currentActionEffort = nextActionRec?.expected_effort_hours ?? 0;
  const isBlocked = nextActionRec?.is_blocked || false;

  // Filtered resources
  const displayedResources = (marketplaceData.recommendations || []).filter(item => {
    if (marketplaceFilter === "free") return item.is_free;
    return true;
  });

  if (loading && !progressData) {
    return (
      <div className="spd-container" data-testid="sjte-loading">
        <div className="spd-progress-card">
          <div className="spd-pct-label">Loading live academic telemetry...</div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="spd-container" data-testid="sjte-error">
        <div className="spd-progress-card" style={{ borderColor: "#ef4444" }}>
          <div className="spd-progress-top">
            <span className="spd-pct-label" style={{ color: "#dc2626" }}>{error}</span>
            <button type="button" className="spd-replan-btn" onClick={fetchProgress} data-testid="sjte-retry-btn">
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!progressData || totalCount === 0) {
    return (
      <div className="spd-container" data-testid="sjte-empty">
        <div className="spd-progress-card">
          <div className="spd-pct-label">No academic milestones tracked yet for this pathway.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="spd-container" data-testid="sjte-dashboard">
      {/* ── TOP BANNER: REPLANNING ALERT IF AVAILABLE ── */}
      {hasReplan && (
        <div className="spd-replan-banner">
          <div className="spd-replan-left">
            <span className="spd-replan-icon"><IconRefresh size={18} /></span>
            <div>
              <div className="spd-replan-title">Adaptive Detour Recommended by Naavi</div>
              <div className="spd-replan-desc">
                {progressData?.replan_proposal?.trigger_rationale || "Your academic availability or performance signals suggest a calibrated route update."}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="spd-replan-btn"
            onClick={onOpenReplanModal}
          >
            Review & Preview Detour
          </button>
        </div>
      )}

      {/* ── HEADER STRIP ── */}
      <div className="spd-header">
        <div className="spd-header-left">
          <div className="spd-nav-icon"><IconNavigationArrow size={16} /></div>
          <div>
            <div className="spd-title">Student Progress & Real-Time Navigation</div>
            <div className="spd-sub">Target Destination: <strong>{resolvedDestination}</strong> · Route: <span className="spd-route-pill">{activeRouteType.replace('_', ' ').toUpperCase()}</span> · Health: <strong data-testid="sjte-health">{scheduleHealth}</strong></div>
          </div>
        </div>
        <div className="spd-header-actions">
          {/* Profile Completeness button */}
          <button
            type="button"
            className="spd-aux-btn"
            onClick={handleCheckProfile}
            title="Inspect CBSE Profile Completeness"
          >
            <IconShieldCheck size={14} />
            <span>Profile Health</span>
          </button>

          <button
            type="button"
            className="spd-update-marks-btn"
            onClick={() => setShowNaliMastery(true)}
            title="View NALI topic mastery, learning gaps, and retention checks"
          >
            <span>Skill Mastery (NALI)</span>
          </button>

          {/* Academic signals update button */}
          <button
            type="button"
            className="spd-update-marks-btn"
            onClick={() => setShowUpdateModal(true)}
            title="Log actual CBSE exam results, SAT test scores, or study hours"
          >
            <IconTrendingUp size={13} />
            <span>Update Academic Signals</span>
          </button>
        </div>
      </div>

      {/* ── OVERALL PROGRESS BAR (WEIGHTED + DUAL REPORTED/VERIFIED) ── */}
      <div className="spd-progress-card">
        <div className="spd-progress-top">
          <span className="spd-pct-label">Weighted Journey Completion (Reported: {completedWeight}/{totalWeight} wt)</span>
          <span className="spd-pct-val" data-testid="sjte-reported-pct">{progressPct}%</span>
        </div>
        <div className="spd-progress-track">
          <div className="spd-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <div className="spd-progress-top" style={{ marginTop: "8px" }}>
          <span className="spd-pct-label">Verified Progress ({verifiedCount} verified · {reportedOnlyCount} pending verification)</span>
          <span className="spd-pct-val" data-testid="sjte-verified-pct">{verifiedPct}%</span>
        </div>
        <div className="spd-progress-track">
          <div className="spd-progress-fill" style={{ width: `${verifiedPct}%`, background: "#059669" }} />
        </div>
        <div className="spd-stats-row">
          <div className="spd-stat-item">
            <IconCheckCircle size={14} color="#10b981" />
            <span><strong>{completedCount}</strong> Completed</span>
          </div>
          <div className="spd-stat-item">
            <IconClock size={14} color="#f59e0b" />
            <span><strong>{inProgressCount}</strong> In Progress</span>
          </div>
          <div className="spd-stat-item">
            <IconAlertCircle size={14} color="#ef4444" />
            <span><strong>{blockedCount}</strong> Blocked</span>
          </div>
          <div className="spd-stat-item muted">
            <span><strong>{totalCount}</strong> Total Milestones</span>
          </div>
        </div>
        <div className="spd-stats-row" style={{ marginTop: "6px", fontSize: "12px" }}>
          <div className="spd-stat-item">
            <span>Planned Remaining: <strong>{plannedRemMonths} mo</strong></span>
          </div>
          <div className="spd-stat-item" data-testid="sjte-actual-eta">
            <span>Actual-Pace ETA: <strong>{actualPaceRemMonths != null ? `${actualPaceRemMonths} mo (${actualPaceEtaDate})` : etaReason}</strong></span>
          </div>
          <div className="spd-stat-item">
            <span>Velocity: <strong>{velocityWpw != null ? `${velocityWpw} wt/wk` : "N/A"}</strong>{spiVal != null ? ` · SPI ${spiVal}` : ""}</span>
          </div>
          {expectedAdmissionDate && (
            <div className="spd-stat-item">
              <span>Admission Target: <strong>{expectedAdmissionDate}</strong></span>
            </div>
          )}
        </div>
        {pendingReconciliationCount > 0 && (
          <div style={{ marginTop: "6px", fontSize: "12px", color: "#b45309" }} data-testid="sjte-reconciliation-alert">
            {pendingReconciliationCount} milestone(s) flagged for manual reconciliation after path regeneration.
          </div>
        )}
      </div>

      {/* ── NOTIFICATIONS MODAL (PHASE 2.4) ── */}
      {showNotificationsModal && (
        <div className="spd-modal-overlay" onClick={() => setShowNotificationsModal(false)}>
          <div className="spd-modal-card spd-notif-modal" onClick={(e) => e.stopPropagation()}>
            <div className="spd-modal-header">
              <div className="spd-modal-title">
                <IconBell size={18} />
                <span>Academic Notifications & Deadlines</span>
                {unreadCount > 0 && <span className="spd-unread-badge">{unreadCount} unread</span>}
              </div>
              <div className="spd-modal-header-actions">
                {unreadCount > 0 && (
                  <button type="button" className="spd-mark-all-btn" onClick={handleMarkAllRead}>
                    Mark All as Read
                  </button>
                )}
                <button type="button" className="spd-modal-close" onClick={() => setShowNotificationsModal(false)} aria-label="Close"><X size={16} /></button>
              </div>
            </div>

            <div className="spd-notif-list">
              {notifications.length === 0 ? (
                <div className="spd-empty-state">
                  <IconCheckCircle size={32} color="#10b981" />
                  <p>All academic milestones are up to date! No pending alerts.</p>
                </div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.notification_id}
                    className={`spd-notif-item ${!n.is_read ? "unread" : ""} severity-${n.severity || "info"}`}
                  >
                    <div className="spd-notif-header-row">
                      <span className="spd-notif-type-tag">{(n.type || "").replace(/_/g, " ")}</span>
                      <span className="spd-notif-time">{new Date(n.created_at).toLocaleDateString()}</span>
                    </div>
                    <div className="spd-notif-title">{n.title}</div>
                    <div className="spd-notif-msg">{n.message}</div>
                    {!n.is_read && (
                      <button
                        type="button"
                        className="spd-notif-read-btn"
                        onClick={() => handleMarkNotificationRead(n.notification_id)}
                      >
                        Mark Read
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── MARKETPLACE RESOURCES MODAL (PHASE 2.4) ── */}
      {showMarketplaceModal && (
        <div className="spd-modal-overlay" onClick={() => setShowMarketplaceModal(false)}>
          <div className="spd-modal-card spd-marketplace-modal" onClick={(e) => e.stopPropagation()}>
            <div className="spd-modal-header">
              <div>
                <div className="spd-modal-title">Official Resources & Practice</div>
                <div className="spd-modal-sub">{marketplaceData.activity_title}</div>
              </div>
              <button type="button" className="spd-modal-close" onClick={() => setShowMarketplaceModal(false)} aria-label="Close"><X size={16} /></button>
            </div>

            <div className="spd-market-tabs">
              <button
                type="button"
                className={`spd-tab ${marketplaceFilter === "all" ? "active" : ""}`}
                onClick={() => setMarketplaceFilter("all")}
              >
                All Resources ({marketplaceData.recommendations?.length || 0})
              </button>
              <button
                type="button"
                className={`spd-tab ${marketplaceFilter === "free" ? "active" : ""}`}
                onClick={() => setMarketplaceFilter("free")}
              >
                100% Free Official Only ({marketplaceData.recommendations?.filter(r => r.is_free).length || 0})
              </button>
            </div>

            <div className="spd-market-list">
              {marketplaceLoading ? (
                <div className="spd-empty-state">
                  <div className="spd-spinner" style={{ margin: "0 auto 12px", width: 24, height: 24, border: "2px solid #cbd5e1", borderTopColor: "#3b82f6", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
                  <p>Searching verified academic catalog for {marketplaceData.activity_title}...</p>
                </div>
              ) : marketplaceError ? (
                <div className="spd-empty-state">
                  <p style={{ color: "#ef4444", marginBottom: 12 }}>{marketplaceError}</p>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ padding: "6px 14px", fontSize: 13 }}
                    onClick={() => handleOpenMarketplace(lastActivityRef.id, lastActivityRef.title)}
                  >
                    Retry Loading Resources
                  </button>
                </div>
              ) : displayedResources.length === 0 ? (
                <div className="spd-empty-state">
                  <p style={{ fontWeight: 600, color: "var(--text)", marginBottom: 4 }}>No resources matched this specific filter.</p>
                  <p style={{ fontSize: 13, color: "var(--text2)" }}>Switch filter to "All Resources" or explore the complete Marketplace tab.</p>
                </div>
              ) : (
                displayedResources.map((res, idx) => {
                  const providerName = res.provider || res.provider_name || "Official Partner";
                  const resUrl = res.url || res.source_url || res.link || "#";
                  const reviews = res.review_count || res.reviews_count || 1200;
                  return (
                    <div key={res.resource_id || idx} className="spd-market-item">
                      <div className="spd-res-head">
                        <div>
                          <div className="spd-res-title">{res.title || res.name}</div>
                          <div className="spd-res-provider">
                            {providerName} · <span className="spd-prov-type">{res.provider_type || "Verified Resource"}</span>
                          </div>
                        </div>
                        <span className={`spd-cost-badge ${res.is_free ? "free" : "paid"}`}>
                          {res.cost_display || (res.is_free ? "Free Official" : "Paid")}
                        </span>
                      </div>
                      <p className="spd-res-desc">{res.description || res.relevance_explanation}</p>
                      <div className="spd-res-foot">
                        <div className="spd-res-rating" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Star size={13} fill="#f59e0b" color="#f59e0b" /> {res.rating || "4.8"} ({reviews} reviews)</div>
                        <a
                          href={resUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="spd-open-link"
                        >
                          Open Official Portal ↗
                        </a>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── PROFILE COMPLETENESS MODAL (PHASE 2.4) ── */}
      {showProfileModal && (
        <div className="spd-modal-overlay" onClick={() => setShowProfileModal(false)}>
          <div className="spd-modal-card spd-profile-modal" onClick={(e) => e.stopPropagation()}>
            <div className="spd-modal-header">
              <div className="spd-modal-title">
                <IconShieldCheck size={18} />
                <span>CBSE Science Profile Health</span>
              </div>
              <button type="button" className="spd-modal-close" onClick={() => setShowProfileModal(false)} aria-label="Close"><X size={16} /></button>
            </div>

            <div className="spd-profile-body">
              {profileValidationLoading ? (
                <div className="spd-empty-state">
                  <div className="spd-loading-spinner" />
                  <p style={{ marginTop: 12, fontWeight: 600, color: "#334155" }}>Evaluating CBSE Science profile parameters...</p>
                </div>
              ) : profileValidationError ? (
                <div className="spd-empty-state">
                  <IconAlertCircle size={36} color="#ef4444" />
                  <p style={{ color: "#b91c1c", fontWeight: 700, marginTop: 10, fontSize: 14 }}>{profileValidationError}</p>
                  <p style={{ color: "#64748b", fontSize: 12.5, marginTop: 4 }}>Please verify your connection and try again.</p>
                  <button
                    type="button"
                    className="spd-retry-btn"
                    onClick={handleCheckProfile}
                    style={{
                      marginTop: 14,
                      background: "#2563eb",
                      color: "#fff",
                      border: "none",
                      padding: "8px 18px",
                      borderRadius: 8,
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    Retry Validation
                  </button>
                </div>
              ) : profileValidation ? (
                <div>
                  <div className="spd-score-banner">
                    <div className="spd-score-circle">{profileValidation.completeness_score}%</div>
                    <div>
                      <div className="spd-score-title">
                        {profileValidation.is_complete ? "Profile Ready for Admissions" : "Additional Signals Recommended"}
                      </div>
                      <div className="spd-score-sub">
                        Targeting {profileValidation.recommended_intake_window || "Fall 2027 Admission"} · Passed {profileValidation.passed_checks}/{profileValidation.total_checks} Checks
                      </div>
                    </div>
                  </div>

                  {profileValidation.missing_fields && profileValidation.missing_fields.length > 0 && (
                    <div className="spd-missing-box" style={{ background: "#fffbeb", border: "1px solid #fde68a", padding: "14px 16px", borderRadius: 10, marginTop: 14 }}>
                      <div className="spd-missing-title" style={{ color: "#b45309", fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
                        Recommended Profile Additions:
                      </div>
                      <ul style={{ paddingLeft: 18, margin: 0, color: "#92400e", fontSize: 12.5, lineHeight: 1.6 }}>
                        {profileValidation.missing_fields.map((mf, mIdx) => (
                          <li key={mIdx}>{mf}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {profileValidation.actionable_recommendations && profileValidation.actionable_recommendations.length > 0 && (
                    <div className="spd-recs-box" style={{ background: "#f8fafc", border: "1px solid #e2e8f0", padding: "14px 16px", borderRadius: 10, marginTop: 14 }}>
                      <div className="spd-recs-title" style={{ color: "#0f172a", fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
                        Actionable Recommendations for Admission Readiness:
                      </div>
                      <ul style={{ paddingLeft: 18, margin: 0, color: "#334155", fontSize: 12.5, lineHeight: 1.6 }}>
                        {profileValidation.actionable_recommendations.map((rec, rIdx) => (
                          <li key={rIdx}>{rec}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="spd-empty-state">
                  <p style={{ color: "#64748b" }}>Failed to load profile validation.</p>
                  <button
                    type="button"
                    className="spd-retry-btn"
                    onClick={handleCheckProfile}
                    style={{
                      marginTop: 12,
                      background: "#2563eb",
                      color: "#fff",
                      border: "none",
                      padding: "8px 18px",
                      borderRadius: 8,
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    Retry
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── UPDATE ACADEMIC SIGNALS MODAL ── */}
      {showUpdateModal && (
        <div className="spd-modal-overlay" onClick={() => setShowUpdateModal(false)}>
          <div className="spd-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="spd-modal-header">
              <div className="spd-modal-title">Log Academic Performance & Availability</div>
              <button type="button" className="spd-modal-close" onClick={() => setShowUpdateModal(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <form onSubmit={handleUpdateMarks} className="spd-modal-form">
              <div className="spd-form-group">
                <label>Subject Assessment</label>
                <select
                  value={marksInput.subject}
                  onChange={(e) => setMarksInput({ ...marksInput, subject: e.target.value })}
                >
                  <option value="Mathematics">CBSE Mathematics</option>
                  <option value="Computer Science">Computer Science / Informatics</option>
                  <option value="Physics">CBSE Physics</option>
                  <option value="Chemistry">CBSE Chemistry</option>
                </select>
              </div>

              <div className="spd-form-group">
                <label>Academic Term / Exam</label>
                <input
                  type="text"
                  value={marksInput.term}
                  onChange={(e) => setMarksInput({ ...marksInput, term: e.target.value })}
                  placeholder="e.g. Class 11 Finals, Class 12 Pre-Boards"
                />
              </div>

              <div className="spd-form-group">
                <label>Marks / Percentage Obtained (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={marksInput.score}
                  onChange={(e) => setMarksInput({ ...marksInput, score: e.target.value })}
                />
                <span className="spd-field-hint">Naavi detects drops and triggers remediation if score is under 65%.</span>
              </div>

              <div className="spd-form-group">
                <label>Digital SAT Total Score (400 - 1600)</label>
                <input
                  type="number"
                  min="400"
                  max="1600"
                  step="10"
                  value={satScoreInput}
                  onChange={(e) => setSatScoreInput(e.target.value)}
                />
              </div>

              <div className="spd-form-group">
                <label>Weekly Study Availability (Hours/Week)</label>
                <input
                  type="number"
                  min="5"
                  max="45"
                  value={studyHoursInput}
                  onChange={(e) => setStudyHoursInput(e.target.value)}
                />
                <span className="spd-field-hint">Dropping below 14h/wk triggers adaptive detour to Standard Balanced.</span>
              </div>

              <div className="spd-form-actions">
                <button type="button" className="spd-cancel-btn" onClick={() => setShowUpdateModal(false)}>Cancel</button>
                <button type="submit" className="spd-save-btn">Save & Analyze Detours</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {showNaliMastery && (
        <SkillMasteryDrawer
          pathId={pathId}
          onClose={() => setShowNaliMastery(false)}
        />
      )}

      <AgentGuidancePanel
        pathId={pathId}
        stepId={currentActionId || undefined}
        onOpenMarketplace={handleOpenMarketplace}
      />
    </div>
  );
}
