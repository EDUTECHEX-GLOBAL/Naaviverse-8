import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import "./StudentProgressDashboard.css";
import "./StudentProgressDashboard.scss";

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "");

const SUBJECT_ASSESSMENT_OPTIONS = [
  { value: "Mathematics", label: "CBSE Mathematics" },
  { value: "Computer Science", label: "Computer Science / Informatics" },
  { value: "Physics", label: "CBSE Physics" },
  { value: "Chemistry", label: "CBSE Chemistry" },
];

// SVG Icons
function IconTarget({ size = 18, color = "currentColor" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  );
}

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
  currentPosition = "",
  userInput = null,
  studentEmail = "anonymous@naavi.com",
  profile = null,
  steps = [],
  roadmapData = null,
  onOpenReplanModal = () => {},
  onDetourApproved = () => {},
  replanDecisionEvent = null
}) {
  const [progressData, setProgressData] = useState(null);
  const [nextActionRec, setNextActionRec] = useState(null);

  // Modals state
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [showMarketplaceModal, setShowMarketplaceModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);

  // Profile update form & detour analysis feedback state
  const [marksInput, setMarksInput] = useState({ subject: "Mathematics", term: "Class 11 Finals", score: 85 });
  const [subjectDropdownOpen, setSubjectDropdownOpen] = useState(false);
  const subjectDropdownRef = useRef(null);
  const [satScoreInput, setSatScoreInput] = useState(1480);

  useEffect(() => {
    if (!showUpdateModal) {
      setSubjectDropdownOpen(false);
    }
  }, [showUpdateModal]);

  useEffect(() => {
    if (!subjectDropdownOpen) return;
    const handleOutside = (e) => {
      if (subjectDropdownRef.current && !subjectDropdownRef.current.contains(e.target)) {
        setSubjectDropdownOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") setSubjectDropdownOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [subjectDropdownOpen]);
  const [studyHoursInput, setStudyHoursInput] = useState(20);
  const [savingSignals, setSavingSignals] = useState(false);
  const [saveSignalsError, setSaveSignalsError] = useState("");
  const [applyingDetour, setApplyingDetour] = useState(false);
  const [detourApplyError, setDetourApplyError] = useState("");
  const [analysisFeedback, setAnalysisFeedback] = useState(null); // { summary, proposal }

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
  const fetchProgress = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/student-progress/${pathId}/summary`);
      if (res.ok) {
        const data = await res.json();
        setProgressData(data);
      }
    } catch (e) {
      console.warn("Could not fetch progress from backend:", e);
    }
  }, [pathId]);

  // Fetch Next Best Action
  const fetchNextAction = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/path/${pathId}/next-actions`);
      if (res.ok) {
        const data = await res.json();
        setNextActionRec(data);
      }
    } catch (e) {
      console.warn("Could not fetch next action:", e);
    }
  }, [pathId]);

  // Fetch Notifications
  const fetchNotifications = useCallback(async () => {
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
  }, [studentEmail]);

  useEffect(() => {
    if (pathId) {
      fetchProgress();
      fetchNextAction();
      fetchNotifications();
    }
  }, [pathId, fetchProgress, fetchNextAction, fetchNotifications]);

  useEffect(() => {
    if (!replanDecisionEvent) return;
    if (replanDecisionEvent.type === "approved" && replanDecisionEvent.proposal) {
      const prop = replanDecisionEvent.proposal;
      setAnalysisFeedback({
        summary: {
          status: "detour_applied",
          current_route: prop.current_route_type,
          recommended_route: prop.proposed_route_type,
          previous_duration: prop.previous_duration_display,
          proposed_duration: prop.proposed_duration_display,
          reason: `Roadmap updated to ${(prop.proposed_route_type || "standard_balanced").replace(/_/g, " ").toUpperCase()} (${prop.proposed_duration_display || ""}).`,
          explanation: prop.explanation
        },
        proposal: null
      });
      setDetourApplyError("");
      setProgressData((prev) => (prev ? { ...prev, has_pending_replan: false, replan_proposal: null } : prev));
      fetchProgress();
      fetchNextAction();
      fetchNotifications();
    } else if (replanDecisionEvent.type === "rejected") {
      setAnalysisFeedback(null);
      setDetourApplyError("");
      setProgressData((prev) => (prev ? { ...prev, has_pending_replan: false, replan_proposal: null } : prev));
      fetchProgress();
      fetchNextAction();
      fetchNotifications();
    }
  }, [replanDecisionEvent, fetchProgress, fetchNextAction, fetchNotifications]);

  // Open Update Academic Signals Modal pre-populated with latest saved values
  const handleOpenUpdateModal = () => {
    setSaveSignalsError("");
    const latestMark = progressData?.recent_academic_scores?.[progressData.recent_academic_scores.length - 1];
    const latestSat = (progressData?.standardized_tests || []).find((t) => String(t.test_type).toUpperCase() === "SAT");
    const savedHours = progressData?.weekly_study_availability_hours ?? profile?.weeklyAvailableHours;

    if (latestMark) {
      setMarksInput({
        subject: latestMark.subject || "Mathematics",
        term: latestMark.academic_term || "Class 12 Finals",
        score: latestMark.marks_obtained ?? latestMark.percentage ?? 85
      });
    }
    if (latestSat && latestSat.total_score > 0) {
      setSatScoreInput(Math.round(latestSat.total_score));
    }
    if (savedHours) {
      setStudyHoursInput(savedHours);
    }
    setShowUpdateModal(true);
  };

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
      const res = await fetch(`${API}/api/marketplace/recommendations/${pathId}/${targetId}?title=${titleParam}`);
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

  // Validate student profile using genuine profile, academic signals, and destination goal (no fake defaults)
  const handleCheckProfile = async () => {
    try {
      setProfileValidationLoading(true);
      setProfileValidationError("");
      setShowProfileModal(true);

      const aca = profile?.academics || {};
      const pg = profile?.personalityGeography || {};

      const currentGrade = profile?.grade || profile?.current_grade || aca.gradeLevel || "";
      const educationSystem = profile?.curriculum || profile?.education_system || aca.curriculum || "";
      const academicStream = profile?.stream || profile?.academicStream || aca.academicStream || "";
      const targetDest = profile?.targetCountry || pg.country || profile?.target_destination || "";
      const destGoal = destinationName || userInput?.goal || roadmapData?.target_goal || "";
      const targetUni = profile?.targetUniversity || roadmapData?.target_institution || "";
      const studyHours = progressData?.weekly_study_availability_hours ?? profile?.weeklyAvailableHours ?? profile?.weekly_study_availability_hours ?? null;

      const profilePayload = {
        student_id: studentEmail || "",
        academics: profile?.academics || null,
        personalityGeography: profile?.personalityGeography || null,
        education_stage: aca.educationStage || profile?.education_stage || "",
        education_system: educationSystem,
        curriculum: educationSystem,
        current_grade: currentGrade,
        grade: currentGrade,
        current_degree: aca.degreeType || profile?.degreeType || profile?.degree_type || "",
        current_position: currentPosition || userInput?.current || roadmapData?.current_position || "",
        stream: academicStream,
        academicStream: academicStream,
        selected_subjects: profile?.subjects || profile?.selected_subjects || aca.subjects || [],
        current_performance: aca.currentPerformance || profile?.performance || profile?.tenth_marks || "",
        academic_scores: progressData?.recent_academic_scores || [],
        weekly_study_availability_hours: studyHours,
        weeklyAvailableHours: studyHours,
        target_qualification: profile?.targetQualification || profile?.target_qualification || "",
        target_destination: targetDest,
        destination_goal: destGoal,
        targetUniversity: targetUni,
        target_intake_term: profile?.targetIntake || profile?.target_intake_term || "",
        financial_constraint_tier: profile?.financialSituation || pg.financialSituation || profile?.financial_constraint_tier || "",
        standardized_tests: progressData?.standardized_tests || profile?.standardized_tests || [],
        standardized_testing: profile?.standardized_testing || null,
        standardized_testing_status: profile?.standardized_testing_status || "",
        roadmap_duration_months: roadmapData?.total_duration_months || roadmapData?.authoritative_duration_months || null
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

  // Update marks and availability + trigger live detour evaluation
  const handleUpdateMarks = async (e) => {
    e.preventDefault();
    try {
      setSavingSignals(true);
      setSaveSignalsError("");
      setDetourApplyError("");

      const res = await fetch(`${API}/api/student-progress/profile/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path_id: pathId,
          active_route_type: activeRouteType,
          destination_name: destinationName,
          roadmap_data: roadmapData,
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
                retake_planned: false
              }
            ]
          }
        })
      });

      const updateRes = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(updateRes?.detail || `Failed to save academic signals (HTTP ${res.status})`);
      }

      setShowUpdateModal(false);
      setAnalysisFeedback({
        summary: updateRes.analysis_summary || null,
        proposal: updateRes.replan_proposal || null
      });

      await Promise.all([fetchProgress(), fetchNextAction(), fetchNotifications()]);
    } catch (err) {
      console.error("Failed to update profile marks:", err);
      setSaveSignalsError(err.message || "Failed to save academic signals. Please try again.");
    } finally {
      setSavingSignals(false);
    }
  };

  // Apply recommended detour directly to the live roadmap
  const handleQuickApplyDetour = async (proposalObj) => {
    if (!proposalObj || !proposalObj.proposal_id) return;
    try {
      setApplyingDetour(true);
      setDetourApplyError("");
      const res = await fetch(`${API}/api/path/replan/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path_id: proposalObj.path_id || pathId,
          proposal_id: proposalObj.proposal_id,
          student_decision_notes: "Applied from Academic Signals & Detour Analysis",
          proposal_snapshot: proposalObj
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.detail || "Could not apply detour proposal.");
      }

      onDetourApproved(proposalObj, data);
      setProgressData((prev) => (prev ? { ...prev, has_pending_replan: false, replan_proposal: null } : prev));
      setAnalysisFeedback({
        summary: {
          status: "detour_applied",
          current_route: proposalObj.current_route_type,
          recommended_route: proposalObj.proposed_route_type,
          previous_duration: proposalObj.previous_duration_display,
          proposed_duration: proposalObj.proposed_duration_display,
          reason: `Roadmap updated to ${(proposalObj.proposed_route_type || "standard_balanced").replace(/_/g, " ").toUpperCase()} (${proposalObj.proposed_duration_display || ""}).`,
          explanation: proposalObj.explanation
        },
        proposal: null
      });
      await Promise.all([fetchProgress(), fetchNextAction(), fetchNotifications()]);
    } catch (err) {
      console.error("Failed to apply detour:", err);
      setDetourApplyError(err.message || "Failed to apply detour to roadmap.");
    } finally {
      setApplyingDetour(false);
    }
  };

  const hasReplan = progressData?.has_pending_replan || false;
  const activeDetourProposal = analysisFeedback?.proposal || progressData?.replan_proposal || null;
  const activeFeedbackSummary = analysisFeedback?.summary || null;

  // Resolve Roadmap Steps (from prop or parent roadmapData)
  const allSteps = (steps && steps.length > 0)
    ? steps
    : (roadmapData?.steps && roadmapData.steps.length > 0)
      ? roadmapData.steps
      : [];

  // Derive saved and backend completion state
  const completedStepIds = useMemo(() => {
    const savedCompleted = {};
    if (pathId) {
      try {
        const c = localStorage.getItem(`naavi_mcd_completed_${pathId}`);
        if (c) Object.assign(savedCompleted, JSON.parse(c) || {});
      } catch (e) {
        console.warn("Error reading localStorage for milestones:", e);
      }
    }

    // Merge backend progress activities if available
    if (progressData?.activities_progress && Array.isArray(progressData.activities_progress)) {
      progressData.activities_progress.forEach((act) => {
        const aId = String(act.activity_id);
        if (act.status === "COMPLETED") {
          savedCompleted[aId] = true;
        }
      });
    }

    return savedCompleted;
  }, [pathId, progressData]);

  // Dynamic Milestone Metrics
  const totalMilestonesCount = allSteps.length > 0 ? allSteps.length : (progressData?.total_activities || 0);
  const completedMilestonesCount = allSteps.length > 0
    ? allSteps.filter((step, idx) => Boolean(completedStepIds[String(step.id || step.step_id || idx + 1)])).length
    : (progressData?.completed_activities || 0);
  const pendingMilestonesCount = Math.max(0, totalMilestonesCount - completedMilestonesCount);
  const overallProgressPct = totalMilestonesCount > 0
    ? Math.round((completedMilestonesCount / totalMilestonesCount) * 100)
    : Math.round(progressData?.progress_percentage || 0);

  // Filtered resources
  const displayedResources = (marketplaceData.recommendations || []).filter(item => {
    if (marketplaceFilter === "free") return item.is_free;
    return true;
  });

  const renderRationaleContent = (rawText) => {
    const text = (rawText || "Your updated academic signals suggest calibrating your pathway.").trim();
    const parts = text.split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) {
      return (
        <ul className="spd-rationale-list">
          {parts.map((part, i) => (
            <li key={i}>{part}</li>
          ))}
        </ul>
      );
    }
    return <div className="spd-replan-desc">{text}</div>;
  };

  return (
    <div className="spd-container">
      {/* ── MILESTONE COMPLETION DASHBOARD HEADER ── */}
      <div className="mcd-header">
        <div className="mcd-header-left">
          <div className="mcd-target-icon">
            <IconTarget size={18} color="#2563eb" />
          </div>
          <div>
            <div className="mcd-title">Milestone Completion Dashboard</div>
            <div className="mcd-sub">
              Target Destination: <strong>{destinationName}</strong> · Route:{" "}
              <span className="spd-route-pill">{activeRouteType.replace(/_/g, " ").toUpperCase()}</span>
            </div>
          </div>
        </div>

        <div className="mcd-header-actions">
          <button
            type="button"
            className="spd-aux-btn"
            onClick={handleCheckProfile}
            title="Inspect Profile Health, Readiness & Admission Eligibility"
          >
            <IconShieldCheck size={14} />
            <span>Profile Health</span>
          </button>

          <button
            type="button"
            className="spd-update-marks-btn"
            onClick={handleOpenUpdateModal}
            title="Log actual CBSE exam results, SAT test scores, or study hours"
          >
            <IconTrendingUp size={13} />
            <span>Update Academic Signals</span>
          </button>
        </div>
      </div>

      {/* ── DYNAMIC COMPLETION SUMMARY CARD ── */}
      <div className="mcd-summary-card">
        <div className="mcd-summary-header">
          <div className="mcd-summary-title-wrap">
            <div className="mcd-summary-label">OVERALL MILESTONE COMPLETION</div>
            <div className="mcd-summary-sub">
              Dynamic roadmap progress tracked across {totalMilestonesCount} verified milestones
            </div>
          </div>
          <div className="mcd-summary-pct-large">{overallProgressPct}%</div>
        </div>

        <div className="mcd-progress-track">
          <div
            className="mcd-progress-fill"
            style={{ width: `${overallProgressPct}%` }}
          />
        </div>

        <div className="mcd-summary-metrics-grid">
          <div className="mcd-metric-card completed">
            <div className="mcd-metric-icon">
              <IconCheckCircle size={18} color="#10b981" />
            </div>
            <div className="mcd-metric-info">
              <div className="mcd-metric-value">{completedMilestonesCount} / {totalMilestonesCount}</div>
              <div className="mcd-metric-label">Completed Milestones</div>
              <div className="mcd-metric-sub">
                {completedMilestonesCount === 1 ? "1 milestone completed" : `${completedMilestonesCount} milestones completed`}
              </div>
            </div>
          </div>

          <div className="mcd-metric-card pending">
            <div className="mcd-metric-icon">
              <IconClock size={18} color="#f59e0b" />
            </div>
            <div className="mcd-metric-info">
              <div className="mcd-metric-value">{pendingMilestonesCount}</div>
              <div className="mcd-metric-label">Pending Milestones</div>
              <div className="mcd-metric-sub">
                {pendingMilestonesCount === 1 ? "1 milestone remaining" : `${pendingMilestonesCount} milestones remaining`}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── DETOUR RECOMMENDATION / ANALYSIS FEEDBACK BANNER ── */}
      {(activeDetourProposal || hasReplan) && (
        <div className="spd-analysis-card detour">
          <div className="spd-analysis-top">
            <div className="spd-analysis-title-row">
              <span className="spd-replan-icon"><IconRefresh size={16} /></span>
              <div className="spd-replan-title">Adaptive Detour Recommended by Naavi</div>
            </div>
            <div className="spd-analysis-actions">
              <button
                type="button"
                className="spd-replan-btn secondary"
                onClick={() => onOpenReplanModal(activeDetourProposal)}
                disabled={applyingDetour}
              >
                Review & Preview Detour
              </button>
              {activeDetourProposal && (
                <button
                  type="button"
                  className="spd-replan-btn"
                  onClick={() => handleQuickApplyDetour(activeDetourProposal)}
                  disabled={applyingDetour}
                >
                  {applyingDetour ? "Applying..." : "Apply Detour to Roadmap"}
                </button>
              )}
            </div>
          </div>

          <div className="spd-rationale-box">
            {renderRationaleContent(activeDetourProposal?.trigger_rationale)}
          </div>

          {activeDetourProposal && (
            <div className="spd-detour-meta-grid">
              <div className="spd-detour-meta-item">
                <span className="meta-lbl">Route Update</span>
                <span className="meta-val">
                  <span className="meta-route-seg">{(activeDetourProposal.current_route_type || activeRouteType).replace(/_/g, " ").toUpperCase()}</span>
                  <span className="meta-arrow">➔</span>
                  <strong className="meta-route-seg">{(activeDetourProposal.proposed_route_type || activeRouteType).replace(/_/g, " ").toUpperCase()}</strong>
                </span>
              </div>
              <div className="spd-detour-meta-item">
                <span className="meta-lbl">Duration</span>
                <span className="meta-val">
                  <span>{activeDetourProposal.previous_duration_display || "--"}</span>
                  <span className="meta-arrow">➔</span>
                  <strong>{activeDetourProposal.proposed_duration_display || "--"}</strong>
                </span>
              </div>
              <div className="spd-detour-meta-item">
                <span className="meta-lbl">Affected Milestones</span>
                <span className="meta-val">
                  <strong>{(activeDetourProposal.diff?.added_activities?.length || 0)}</strong> added
                  {activeDetourProposal.diff?.rescheduled_activities?.length
                    ? `, ${activeDetourProposal.diff.rescheduled_activities.length}+ realigned`
                    : ""}
                </span>
              </div>
            </div>
          )}

          {(activeDetourProposal?.diff?.added_activities?.length > 0 || activeFeedbackSummary?.submitted_signals) && (
            <div className={`spd-detour-subsections-row ${activeDetourProposal?.diff?.added_activities?.length > 0 && activeFeedbackSummary?.submitted_signals ? "two-col" : ""}`}>
              {activeDetourProposal?.diff?.added_activities?.length > 0 && (
                <div className="spd-detour-subsection">
                  <div className="spd-subsection-label">Proposed Roadmap Additions</div>
                  <div className="spd-detour-added-tags">
                    {activeDetourProposal.diff.added_activities.map((act, idx) => (
                      <span key={idx} className="spd-detour-tag">+ {act.title}</span>
                    ))}
                  </div>
                </div>
              )}

              {activeFeedbackSummary?.submitted_signals && (
                <div className="spd-detour-subsection">
                  <div className="spd-subsection-label">Evaluated Academic Signals</div>
                  <div className="spd-signals-pills detour-pills">
                    <span className="spd-sig-pill detour">
                      Assessment: <strong>{activeFeedbackSummary.submitted_signals.subject}</strong> ({activeFeedbackSummary.submitted_signals.term}) — <strong>{activeFeedbackSummary.submitted_signals.score}%</strong>
                    </span>
                    {activeFeedbackSummary.submitted_signals.sat_score && (
                      <span className="spd-sig-pill detour">
                        Digital SAT: <strong>{activeFeedbackSummary.submitted_signals.sat_score}</strong>
                      </span>
                    )}
                    <span className="spd-sig-pill detour">
                      Weekly Study Availability: <strong>{activeFeedbackSummary.submitted_signals.weekly_hours} hrs/week</strong>
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {Array.isArray(activeFeedbackSummary?.checks) && activeFeedbackSummary.checks.length > 0 && (
            <div className="spd-checks-list">
              {activeFeedbackSummary.checks.map((chk, idx) => (
                <div key={idx} className={`spd-check-row ${chk.passed ? "pass" : "fail"}`}>
                  <span className="chk-mark">{chk.passed ? "✓" : "✕"}</span>
                  <span className="chk-text"><strong>{chk.rule}:</strong> {chk.detail}</span>
                </div>
              ))}
            </div>
          )}

          {detourApplyError && (
            <div className="spd-inline-error">{detourApplyError}</div>
          )}
        </div>
      )}

      {!activeDetourProposal && !hasReplan && activeFeedbackSummary && activeFeedbackSummary.status !== "detour_recommended" && (
        <div className="spd-analysis-card suitable">
          <div className="spd-analysis-top">
            <div className="spd-analysis-title-row">
              <span className="spd-suitable-icon"><IconCheckCircle size={18} color="#10b981" /></span>
              <div>
                <div className="spd-suitable-title">
                  {activeFeedbackSummary.status === "detour_applied"
                    ? "Adaptive Detour Applied to Roadmap"
                    : "Academic Signals Saved — Current Route Remains Optimal"}
                </div>
                <div className="spd-suitable-desc">{activeFeedbackSummary.explanation || activeFeedbackSummary.reason}</div>
              </div>
            </div>
            <button
              type="button"
              className="spd-dismiss-feedback"
              onClick={() => setAnalysisFeedback(null)}
              aria-label="Dismiss status message"
            >
              ✕
            </button>
          </div>

          {activeFeedbackSummary.submitted_signals && (
            <div className="spd-detour-subsection">
              <div className="spd-subsection-label suitable">Evaluated Academic Signals</div>
              <div className="spd-signals-pills">
                <span className="spd-sig-pill">
                  Assessment: <strong>{activeFeedbackSummary.submitted_signals.subject}</strong> ({activeFeedbackSummary.submitted_signals.term}) — <strong>{activeFeedbackSummary.submitted_signals.score}%</strong>
                </span>
                {activeFeedbackSummary.submitted_signals.sat_score && (
                  <span className="spd-sig-pill">
                    Digital SAT: <strong>{activeFeedbackSummary.submitted_signals.sat_score}</strong>
                  </span>
                )}
                <span className="spd-sig-pill">
                  Weekly Study Availability: <strong>{activeFeedbackSummary.submitted_signals.weekly_hours} hrs/week</strong>
                </span>
              </div>
            </div>
          )}

          {Array.isArray(activeFeedbackSummary.checks) && activeFeedbackSummary.checks.length > 0 && (
            <div className="spd-checks-list">
              {activeFeedbackSummary.checks.map((chk, idx) => (
                <div key={idx} className={`spd-check-row ${chk.passed ? "pass" : "warn"}`}>
                  <span className="chk-mark">{chk.passed ? "✓" : "!"}</span>
                  <span className="chk-text"><strong>{chk.rule}:</strong> {chk.detail}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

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
                <button type="button" className="spd-modal-close" onClick={() => setShowNotificationsModal(false)}>✕</button>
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
              <button type="button" className="spd-modal-close" onClick={() => setShowMarketplaceModal(false)}>✕</button>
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
                        <div className="spd-res-rating">★ {res.rating || "4.8"} ({reviews} reviews)</div>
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

      {/* ── PROFILE HEALTH MODAL (PHASE 2.4) ── */}
      {showProfileModal && (
        <div className="spd-modal-overlay" onClick={() => setShowProfileModal(false)}>
          <div className="spd-modal-card spd-profile-modal" onClick={(e) => e.stopPropagation()}>
            <div className="spd-modal-header">
              <div className="spd-modal-title">
                <IconShieldCheck size={18} />
                <span>{profileValidation?.dynamic_header_title || "Academic Profile Health"}</span>
              </div>
              <button type="button" className="spd-modal-close" onClick={() => setShowProfileModal(false)}>✕</button>
            </div>

            <div className="spd-profile-body">
              {profileValidationLoading ? (
                <div className="spd-empty-state">
                  <div className="spd-loading-spinner" />
                  <p style={{ marginTop: 12, fontWeight: 600, color: "#334155" }}>Evaluating profile completeness, readiness & admission eligibility...</p>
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
                  {(() => {
                    const eligStatus = profileValidation.eligibility_status;
                    const isReady = Boolean(profileValidation.is_complete);
                    const bannerStyle = isReady
                      ? { background: "#f0fdf4", borderColor: "#bbf7d0" }
                      : eligStatus === "not_eligible"
                        ? { background: "#fef2f2", borderColor: "#fecaca" }
                        : { background: "#fffbeb", borderColor: "#fde68a" };
                    const circleStyle = isReady
                      ? { background: "#16a34a" }
                      : eligStatus === "not_eligible"
                        ? { background: "#dc2626" }
                        : { background: "#d97706" };
                    const titleColor = isReady ? "#166534" : eligStatus === "not_eligible" ? "#991b1b" : "#92400e";
                    const subColor = isReady ? "#15803d" : eligStatus === "not_eligible" ? "#b91c1c" : "#b45309";
                    return (
                      <div className="spd-score-banner" style={bannerStyle}>
                        <div className="spd-score-circle" style={circleStyle}>
                          {profileValidation.readiness_score ?? profileValidation.completeness_score}%
                        </div>
                        <div>
                          <div className="spd-score-title" style={{ color: titleColor }}>
                            {profileValidation.readiness_status || (isReady ? "Profile Ready for Admissions" : "Additional Profile Details Recommended")}
                          </div>
                          <div className="spd-score-sub" style={{ color: subColor }}>
                            {profileValidation.recommended_intake_window} · Profile Progress: <strong>{profileValidation.profile_progress_pct ?? profileValidation.completeness_score}%</strong> ({profileValidation.passed_checks}/{profileValidation.total_checks} Checks)
                          </div>
                          {profileValidation.eligibility_label && (
                            <div className="spd-score-sub" style={{ color: subColor, marginTop: 3 }}>
                              Admission Eligibility: <strong>{profileValidation.eligibility_label}</strong>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {profileValidation.missing_fields && profileValidation.missing_fields.length > 0 && (
                    <div className="spd-missing-box" style={{ background: "#fffbeb", border: "1px solid #fde68a", padding: "14px 16px", borderRadius: 10, marginTop: 14 }}>
                      <div className="spd-missing-title" style={{ color: "#b45309", fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
                        Recommended Profile Additions & Verification Needed:
                      </div>
                      <ul style={{ paddingLeft: 18, margin: 0, color: "#92400e", fontSize: 12.5, lineHeight: 1.6 }}>
                        {profileValidation.missing_fields.map((mf, mIdx) => (
                          <li key={mIdx}>{mf}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {((profileValidation.actionable_recommendations && profileValidation.actionable_recommendations.length > 0) ||
                    (Array.isArray(profileValidation.checks) && profileValidation.checks.length > 0)) && (
                    <div className="spd-recs-box" style={{ background: "#f8fafc", border: "1px solid #e2e8f0", padding: "14px 16px", borderRadius: 10, marginTop: 14 }}>
                      {profileValidation.actionable_recommendations && profileValidation.actionable_recommendations.length > 0 && (
                        <>
                          <div className="spd-recs-title" style={{ color: "#0f172a", fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
                            Actionable Recommendations for Admission Readiness:
                          </div>
                          <ul style={{ paddingLeft: 18, margin: 0, color: "#334155", fontSize: 12.5, lineHeight: 1.6 }}>
                            {profileValidation.actionable_recommendations.map((rec, rIdx) => (
                              <li key={rIdx}>{rec}</li>
                            ))}
                          </ul>
                        </>
                      )}

                      {Array.isArray(profileValidation.checks) && profileValidation.checks.length > 0 && (
                        <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid #e2e8f0" }}>
                          <div style={{ color: "#0f172a", fontWeight: 700, fontSize: 12, marginBottom: 6 }}>
                            Individual Check Assessment ({profileValidation.mandatory_passed ?? profileValidation.passed_checks}/{profileValidation.mandatory_total ?? profileValidation.total_checks} Mandatory Passed):
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            {profileValidation.checks.map((chk, cIdx) => {
                              const st = chk.status;
                              const mark = st === "passed" ? "✓" : st === "unmet" ? "✕" : st === "needs_verification" ? "?" : "!";
                              const color = st === "passed" ? "#15803d" : st === "unmet" ? "#b91c1c" : "#b45309";
                              return (
                                <div key={chk.id || cIdx} style={{ fontSize: 12, color: "#334155", lineHeight: 1.5, display: "flex", gap: 6 }}>
                                  <span style={{ color, fontWeight: 800, minWidth: 12 }}>{mark}</span>
                                  <span>
                                    <strong>{chk.label}</strong> ({chk.category === "mandatory" ? "Mandatory" : "Recommended"}): {chk.detail}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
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
              <button type="button" className="spd-modal-close" onClick={() => setShowUpdateModal(false)}>✕</button>
            </div>
            <form onSubmit={handleUpdateMarks} className="spd-modal-form">
              <div className="spd-form-group">
                <label>Subject Assessment</label>
                <div
                  ref={subjectDropdownRef}
                  className={`spd-custom-dropdown ${subjectDropdownOpen ? "open" : ""}`}
                >
                  <button
                    type="button"
                    className="spd-dropdown-trigger"
                    aria-haspopup="listbox"
                    aria-expanded={subjectDropdownOpen}
                    disabled={savingSignals}
                    onClick={() => setSubjectDropdownOpen((o) => !o)}
                  >
                    <span className="spd-dropdown-value">
                      {SUBJECT_ASSESSMENT_OPTIONS.find((o) => o.value === marksInput.subject)?.label || marksInput.subject}
                    </span>
                    <svg
                      className="spd-dropdown-chevron"
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>
                  {subjectDropdownOpen && (
                    <div className="spd-dropdown-menu" role="listbox" aria-label="Subject Assessment">
                      {SUBJECT_ASSESSMENT_OPTIONS.map((opt) => {
                        const isSelected = marksInput.subject === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            className={`spd-dropdown-option ${isSelected ? "active" : ""}`}
                            onClick={() => {
                              setMarksInput({ ...marksInput, subject: opt.value });
                              setSubjectDropdownOpen(false);
                            }}
                          >
                            <span className="spd-dropdown-opt-label">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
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

              {saveSignalsError && (
                <div className="spd-inline-error" style={{ marginBottom: 10 }}>
                  {saveSignalsError}
                </div>
              )}

              <div className="spd-form-actions">
                <button type="button" className="spd-cancel-btn" onClick={() => setShowUpdateModal(false)} disabled={savingSignals}>Cancel</button>
                <button type="submit" className="spd-save-btn" disabled={savingSignals}>
                  {savingSignals ? "Analyzing Detours..." : "Save & Analyze Detours"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
