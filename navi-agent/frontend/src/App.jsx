import { useEffect, useState, useRef, useCallback } from "react";
import { Routes, Route, useNavigate, useLocation, Navigate } from "react-router-dom";
import AuthFlow, { useAuth, logout } from "./pages/authflow";
import Dashboard from "./pages/Dashboard";
import StepDetail from "./pages/StepDetail";
import Marketplace from "./pages/Marketplace";
import AdminReview from "./pages/Adminreview";
import ProfileDetails from "./pages/ProfileDetails";
import Analytics from "./pages/Analytics";
import Feedbacks from "./pages/Feedbacks";
import SavedMarketplace from "./pages/SavedMarketplace";
import {
  IconArrowLeft,
  IconBuilding,
  IconMap,
  IconMenu,
  IconNavigation,
  IconPin,
  IconRoute,
  IconShoppingCart,
  IconTarget,
  IconCheck,
  Icongraph,
  IconUser,
  IconLogOut,
  IconMessageSquare,
  IconBookmark,
  IconBell,
} from "./pages/Icons";
import { cleanLocationText } from "./utils/textUtils";
import "./App.css";

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "");

// ── Notification Configuration & Design System ──────────────────────────────
const NOTIF_CONFIG = {
  NEW_ROUTE_RECOMMENDED: {
    bg: "#ede9fe",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <path d="M4 17L8 7l4 6 4-4 4 8" stroke="#7c3aed" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    tag: "Route", tagBg: "#ede9fe", tagColor: "#7c3aed",
  },
  ROUTE_UPDATED: {
    bg: "#e0f2fe",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" stroke="#0284c7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    tag: "Roadmap", tagBg: "#e0f2fe", tagColor: "#0284c7",
  },
  UPCOMING_ACTIVITY: {
    bg: "#dcfce7",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <polyline points="20 6 9 17 4 12" stroke="#15803d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    tag: "Milestone", tagBg: "#dcfce7", tagColor: "#15803d",
  },
  OVERDUE_ACTIVITY: {
    bg: "#fee2e2",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="10" stroke="#b91c1c" strokeWidth="2" />
        <line x1="12" y1="8" x2="12" y2="12" stroke="#b91c1c" strokeWidth="2" strokeLinecap="round" />
        <line x1="12" y1="16" x2="12.01" y2="16" stroke="#b91c1c" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
    tag: "Overdue", tagBg: "#fee2e2", tagColor: "#b91c1c",
  },
  APPLICATION_DEADLINE: {
    bg: "#fef3c7",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <rect x="3" y="4" width="18" height="18" rx="2" stroke="#b45309" strokeWidth="2" />
        <line x1="16" y1="2" x2="16" y2="6" stroke="#b45309" strokeWidth="2" strokeLinecap="round" />
        <line x1="8" y1="2" x2="8" y2="6" stroke="#b45309" strokeWidth="2" strokeLinecap="round" />
        <line x1="3" y1="10" x2="21" y2="10" stroke="#b45309" strokeWidth="2" />
      </svg>
    ),
    tag: "Deadline", tagBg: "#fef3c7", tagColor: "#b45309",
  },
  TEST_REMINDER: {
    bg: "#fdf4ff",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" stroke="#a21caf" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
    tag: "Test", tagBg: "#fdf4ff", tagColor: "#a21caf",
  },
  BLOCKED_PREREQUISITE: {
    bg: "#fff7ed",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <rect x="3" y="11" width="18" height="11" rx="2" stroke="#c2410c" strokeWidth="2" />
        <path d="M7 11V7a5 5 0 0110 0v4" stroke="#c2410c" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
    tag: "Blocked", tagBg: "#fff7ed", tagColor: "#c2410c",
  },
  ACADEMIC_PERFORMANCE_ALERT: {
    bg: "#ecfdf5",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" stroke="#0f766e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    tag: "Audit", tagBg: "#ecfdf5", tagColor: "#0f766e",
  },
  REPLAN_PROPOSAL_PENDING: {
    bg: "#fef3c7",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <circle cx="18" cy="18" r="3" stroke="#b45309" strokeWidth="2" />
        <circle cx="6" cy="6" r="3" stroke="#b45309" strokeWidth="2" />
        <path d="M13 6h3a2 2 0 012 2v7M6 9v12" stroke="#b45309" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
    tag: "Detour", tagBg: "#fef3c7", tagColor: "#b45309",
  },
  ADMISSION_MILESTONE: {
    bg: "#dcfce7",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" stroke="#15803d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    tag: "Milestone", tagBg: "#dcfce7", tagColor: "#15803d",
  },
  VISA_PREDEPARTURE: {
    bg: "#e0e7ff",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="10" stroke="#4338ca" strokeWidth="2" />
        <line x1="2" y1="12" x2="22" y2="12" stroke="#4338ca" strokeWidth="2" />
        <path d="M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z" stroke="#4338ca" strokeWidth="2" />
      </svg>
    ),
    tag: "Visa", tagBg: "#e0e7ff", tagColor: "#4338ca",
  },
  path: {
    bg: "#ede9fe",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <path d="M4 17L8 7l4 6 4-4 4 8" stroke="#7c3aed" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    tag: "Path", tagBg: "#ede9fe", tagColor: "#7c3aed",
  },
  system: {
    bg: "#f1f5f9",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
        <path d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" stroke="#475569" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
    tag: "System", tagBg: "#f1f5f9", tagColor: "#475569",
  }
};

function getNotifCfg(type) {
  if (!type) return NOTIF_CONFIG.system;
  const key = String(type).toUpperCase();
  if (NOTIF_CONFIG[key]) return NOTIF_CONFIG[key];
  const lowerKey = String(type).toLowerCase();
  if (NOTIF_CONFIG[lowerKey]) return NOTIF_CONFIG[lowerKey];
  return NOTIF_CONFIG.system;
}

function formatNotifTime(dateStr) {
  if (!dateStr) return "";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const now = new Date();
    const diffMs = now - d;
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHr = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHr / 24);

    if (diffSec < 60) return "Just now";
    if (diffMin < 60) return `${diffMin}m ago`;
    if (diffHr < 24) return `${diffHr}h ago`;
    if (diffDays === 1) return "Yesterday";
    if (diffDays < 7) return `${diffDays}d ago`;
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  } catch (e) {
    return dateStr;
  }
}

function buildPositionLabel(profile) {
  if (!profile) return "Profile unavailable";
  // PART 4: No default data in current position — show only user-provided values
  return cleanLocationText(profile.name) || "Student";
}

async function pathRecordExists(dbId) {
  if (!dbId) return false;
  try {
    const res = await fetch(`${API}/api/paths/${dbId}`);
    return res.ok;
  } catch {
    return true;
  }
}

function stripSavedState(path) {
  if (!path) return path;
  const { db_id, status, ...rest } = path;
  return rest;
}

async function removeStaleSavedIds(pathData) {
  if (!pathData) return pathData;

  if (pathData.alternatives) {
    let changed = false;
    const alternatives = await Promise.all(pathData.alternatives.map(async (alt) => {
      if (!alt?.db_id) return alt;
      const exists = await pathRecordExists(alt.db_id);
      if (exists) return alt;
      changed = true;
      return stripSavedState(alt);
    }));
    return changed ? { ...pathData, alternatives } : pathData;
  }

  if (pathData.db_id) {
    const exists = await pathRecordExists(pathData.db_id);
    if (!exists) return stripSavedState(pathData);
  }

  return pathData;
}

function safeSetStorage(key, value) {
  // Never let localStorage exceptions bubble up to user UI
  try {
    localStorage.setItem(key, value);
    return;
  } catch (err) {
    console.warn(`[Naavi App] localStorage quota exceeded for key '${key}', caching ultra-lightweight summary:`, err);
  }

  // Attempt 1: Clear old stale path data keys first
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith("nv_path_data_") && k !== key) {
        localStorage.removeItem(k);
      }
    }
    localStorage.setItem(key, value);
    return;
  } catch {}

  // Attempt 2: Minimal representation (strip heavy reports, preserve step id, title, description, and views)
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    if (parsed && typeof parsed === "object") {
      const compactStepList = (stepList) =>
        (stepList || []).map(s => ({
          id: s.id,
          title: s.title,
          description: s.description || s.desc || s.details || (s.macro_view && (s.macro_view.strategic_context || s.macro_view.description)) || "",
          academic_stage: s.academic_stage,
          duration: s.duration,
          prerequisites: s.prerequisites || [],
          marketplace: s.marketplace || {},
          macro_view: s.macro_view ? {
            strategic_context: s.macro_view.strategic_context || s.macro_view.description || "",
            marketplace: s.macro_view.marketplace || s.marketplace || { mentors: [], vendors: [], institutions: [], distributors: [] }
          } : undefined,
          micro_view: s.micro_view ? {
            coursework_context: s.micro_view.coursework_context || s.micro_view.description || "",
            marketplace: s.micro_view.marketplace || s.marketplace || { mentors: [], vendors: [], institutions: [], distributors: [] }
          } : undefined,
          nano_view: s.nano_view ? {
            evaluation_context: s.nano_view.evaluation_context || s.nano_view.description || "",
            marketplace: s.nano_view.marketplace || s.marketplace || { mentors: [], vendors: [], institutions: [], distributors: [] }
          } : undefined
        }));

      let lightweight = { ...parsed };
      delete lightweight.original_raw_steps;
      delete lightweight.observer_report;
      delete lightweight.observer_evaluation;
      delete lightweight.uniqueness_report;

      if (Array.isArray(lightweight.alternatives)) {
        lightweight.alternatives = lightweight.alternatives.map(alt => {
          const cAlt = { ...alt };
          delete cAlt.original_raw_steps;
          delete cAlt.observer_report;
          delete cAlt.observer_evaluation;
          delete cAlt.uniqueness_report;
          cAlt.steps = compactStepList(cAlt.steps);
          return cAlt;
        });
      } else if (Array.isArray(lightweight.steps)) {
        lightweight.steps = compactStepList(lightweight.steps);
      }

      localStorage.setItem(key, JSON.stringify(lightweight));
      return;
    }
  } catch (innerErr) {
    console.warn("[Naavi App] Failed to store compact representation:", innerErr);
  }

  // Attempt 3: Pointer representation
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    const targetId = parsed?.db_id || parsed?._id;
    if (targetId) {
      const pointer = {
        _is_pointer: true,
        db_id: targetId,
        generation_id: parsed.generation_id,
        path_title: parsed.path_title || "Academic Pathway"
      };
      localStorage.setItem(key, JSON.stringify(pointer));
      return;
    }
  } catch {}

  // Final fallback: do nothing, leave state in React memory
  console.info("[Naavi App] Large pathway preserved safely in React memory state & MongoDB source of truth.");
}

export function computeInputHash(input, profile) {
  const cur = (input?.current || "").trim().toLowerCase();
  const goal = (input?.goal || "").trim().toLowerCase();
  const prof = JSON.stringify(profile || {});
  const str = `${cur}|${goal}|${prof}`;
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

export default function App() {
  const { user, profile: savedProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [authed, setAuthed] = useState(!!user);
  const [activeEmail, setActiveEmail] = useState(user || "");
  const [profile, setProfile] = useState(savedProfile);

  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth > 900);

  const [pathData, setPathData] = useState(() => {
    const email = (() => {
      try { return JSON.parse(sessionStorage.getItem("nv_session") || "null"); }
      catch { return null; }
    })();
    if (!email) return null;
    try {
      const savedInput = JSON.parse(localStorage.getItem(`nv_user_input_${email.toLowerCase()}`) || "null");
      const savedProf = JSON.parse(localStorage.getItem(`nv_profile_${email.toLowerCase()}`) || "null");
      if (!savedInput || !savedInput.current || !savedInput.goal) return null;
      const inputHash = computeInputHash(savedInput, savedProf);
      const pointer = JSON.parse(localStorage.getItem(`nv_path_pointer_${email.toLowerCase()}_${inputHash}`) || "null");
      if (pointer && pointer.db_id) return pointer;
      return JSON.parse(localStorage.getItem(`nv_path_data_${email.toLowerCase()}_${inputHash}`) || "null");
    } catch {
      return null;
    }
  });

  const [selectedAltIdx, setSelectedAltIdx] = useState(0);
  const [userInput, setUserInput] = useState(() => {
    const email = (() => {
      try { return JSON.parse(sessionStorage.getItem("nv_session") || "null"); }
      catch { return null; }
    })();
    if (!email) return { current: "", goal: "" };
    try {
      return JSON.parse(localStorage.getItem(`nv_user_input_${email.toLowerCase()}`) || '{"current": "", "goal": ""}') || { current: "", goal: "" };
    } catch {
      return { current: "", goal: "" };
    }
  });

  const [activeStep, setActiveStep] = useState(null);
  const [activeView, setActiveView] = useState(null);

  const activePath = pathData?.alternatives
    ? pathData.alternatives[selectedAltIdx] || pathData.alternatives[0]
    : pathData;
  const savedNav = (() => {
    if (!activeEmail) return {};
    try {
      return JSON.parse(localStorage.getItem(`nv_active_nav_${activeEmail.toLowerCase()}`) || "{}") || {};
    } catch {
      return {};
    }
  })();
  const routeStepMatch = location.pathname.match(/^\/(?:step-detail|marketplace)\/([^/]+)/);
  const routeStepId = routeStepMatch ? Number(routeStepMatch[1]) : Number(savedNav.stepId) || null;
  const routeViewMatch = location.pathname.match(/^\/marketplace\/[^/]+\/([^/]+)/);
  const routeView = routeViewMatch?.[1] || savedNav.view || null;
  const routeStep = routeStepId
    ? activePath?.steps?.find(step => Number(String(step.id || step.step_id).replace("step_", "")) === Number(String(routeStepId).replace("step_", "")))
    : null;
  const resolvedStep = routeStep && activeStep && Number(String(routeStep.id || routeStep.step_id).replace("step_", "")) === Number(String(activeStep.id || activeStep.step_id).replace("step_", ""))
    ? {
        ...routeStep,
        ...activeStep,
        description: activeStep.description || routeStep.description || activeStep.desc || routeStep.desc || activeStep.details || routeStep.details || "",
        marketplace: activeStep.marketplace || routeStep.marketplace || {}
      }
    : (routeStep || activeStep);
  const defaultStep = activePath?.steps?.[0] || null;
  const currentStep = resolvedStep || defaultStep;
  const currentView = routeView || activeView || "macro";

  function handleAuthenticated(email, profileData) {
    console.log("[Naavi App] User authenticated:", email);
    // Use window.location.replace for a guaranteed navigation.
    // The async login handler (after await) makes React state transitions
    // unreliable — a full page reload reads the freshly saved localStorage
    // session and renders the dashboard correctly every time.
    window.location.replace("/dashboard");
  }

  function handleLogout() {
    console.log("[Naavi App] User logging out.");
    if (activeEmail) {
      localStorage.removeItem(`nv_path_data_${activeEmail.toLowerCase()}`);
      localStorage.removeItem(`nv_user_input_${activeEmail.toLowerCase()}`);
      localStorage.removeItem(`nv_active_nav_${activeEmail.toLowerCase()}`);
    }
    logout();
    // Full page reload to login — clears all React state cleanly.
    window.location.replace("/login");
  }

  useEffect(() => {
    if (!activeEmail || !pathData) return;

    if (pathData._is_pointer && pathData.db_id) {
      fetch(`/api/paths/${pathData.db_id}`)
        .then(res => res.ok ? res.json() : null)
        .then(doc => {
          if (doc?.roadmap_data) {
            console.log("[Naavi App] Restored complete 200+ step pathway from MongoDB source of truth.");
            setPathData(doc.roadmap_data);
          }
        })
        .catch(err => console.warn("[Naavi App] Notice on restoring pathway from backend:", err));
      return;
    }

    let canceled = false;
    removeStaleSavedIds(pathData).then((checkedPathData) => {
      if (canceled || checkedPathData === pathData) return;
      console.log("[Naavi App] Removed stale saved DB reference from cached path data.");
      setPathData(checkedPathData);
      safeSetStorage(`nv_path_data_${activeEmail.toLowerCase()}`, JSON.stringify(checkedPathData));
    });

    return () => {
      canceled = true;
    };
  }, [activeEmail, pathData]);

  // Topbar Notification Bell State & Local Persistence
  const READ_NOTIFS_KEY = "admin_read_notif_ids";
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const notifDropdownRef = useRef(null);

  const getStoredReadIds = useCallback(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(READ_NOTIFS_KEY) || "[]"));
    } catch (e) {
      return new Set();
    }
  }, []);

  const saveStoredReadId = useCallback((id) => {
    try {
      const existing = getStoredReadIds();
      existing.add(id);
      localStorage.setItem(READ_NOTIFS_KEY, JSON.stringify([...existing]));
    } catch (e) {
      console.warn("Could not save read notif id:", e);
    }
  }, [getStoredReadIds]);

  const saveAllStoredReadIds = useCallback((ids) => {
    try {
      const existing = getStoredReadIds();
      ids.forEach(id => existing.add(id));
      localStorage.setItem(READ_NOTIFS_KEY, JSON.stringify([...existing]));
    } catch (e) {
      console.warn("Could not save all read notif ids:", e);
    }
  }, [getStoredReadIds]);

  const fetchNotifications = useCallback(async () => {
    try {
      const sId = activeEmail || "cbse_pcm_student";
      const res = await fetch(`/api/notifications/${encodeURIComponent(sId)}`);
      if (res.ok) {
        const data = await res.json();
        const rawList = Array.isArray(data.notifications) ? data.notifications : [];
        const readIds = getStoredReadIds();
        const formatted = rawList.map(n => {
          const notifId = n.notification_id || n.id;
          const isRead = Boolean(n.is_read || readIds.has(notifId));
          return {
            ...n,
            id: notifId,
            notification_id: notifId,
            is_read: isRead,
            unread: !isRead,
            desc: n.desc || n.message,
            time: n.time || n.created_at
          };
        });
        setNotifications(formatted);
        const unread = formatted.filter(n => n.unread).length;
        setUnreadCount(unread);
      }
    } catch (e) {
      console.warn("[Naavi Header] Could not fetch notifications:", e);
    }
  }, [activeEmail, getStoredReadIds]);

  useEffect(() => {
    fetchNotifications();
    const timer = setInterval(fetchNotifications, 30000);
    return () => clearInterval(timer);
  }, [fetchNotifications, pathData]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notifDropdownRef.current && !notifDropdownRef.current.contains(e.target)) {
        setShowNotifDropdown(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === "Escape") setShowNotifDropdown(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleMarkNotificationRead = useCallback(async (notifId) => {
    saveStoredReadId(notifId);
    setNotifications(prev =>
      prev.map(n => {
        const nId = n.notification_id || n.id;
        if (nId === notifId) {
          return { ...n, is_read: true, unread: false };
        }
        return n;
      })
    );
    setUnreadCount(prev => Math.max(0, prev - 1));

    try {
      const sId = activeEmail || "cbse_pcm_student";
      await fetch(`/api/notifications/${encodeURIComponent(notifId)}/read?student_id=${encodeURIComponent(sId)}`, { method: "POST" });
    } catch (e) {
      console.warn("[Naavi Header] Error marking notification read:", e);
    }
  }, [activeEmail, saveStoredReadId]);

  const handleMarkAllRead = useCallback(async () => {
    const allIds = notifications.map(n => n.notification_id || n.id).filter(Boolean);
    saveAllStoredReadIds(allIds);

    setNotifications(prev => prev.map(n => ({ ...n, is_read: true, unread: false })));
    setUnreadCount(0);

    try {
      const sId = activeEmail || "cbse_pcm_student";
      await fetch("/api/notifications/read-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_id: sId })
      });
    } catch (e) {
      console.warn("[Naavi Header] Error marking all notifications read:", e);
    }
  }, [activeEmail, notifications, saveAllStoredReadIds]);

  const handleNotifAction = useCallback((notif) => {
    const notifId = notif.notification_id || notif.id;
    handleMarkNotificationRead(notifId);
    if (notif.action_url) {
      setShowNotifDropdown(false);
      navigate(notif.action_url);
    }
  }, [handleMarkNotificationRead, navigate]);

  if (!authed) {
    return (
      <Routes>
        <Route path="/login" element={<AuthFlow onAuthenticated={handleAuthenticated} />} />
        <Route path="/" element={<AuthFlow onAuthenticated={handleAuthenticated} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const goTo = (p) => {
    console.log("[Naavi App] Navigation trigger to view:", p);
    const routeMap = {
      dashboard: "/dashboard",
      profile: "/profile",
      stepdetail: currentStep ? `/step-detail/${currentStep.id}` : "/step-detail",
      marketplace: currentStep ? `/marketplace/${currentStep.id}/${currentView}` : "/marketplace",
      adminreview: "/admin-review",
      analytics: "/analytics",
      feedbacks: "/feedbacks",
      savedmarketplace: "/saved-marketplace",
    };
    navigate(routeMap[p] || "/dashboard");
    // Auto-close sidebar on mobile after selecting a page
    if (window.innerWidth <= 900) {
      setSidebarOpen(false);
    }
  };

  const handleGenerationStart = (input, isRegen = false) => {
    console.log("[Naavi App] Generation Start requested. Input:", input, "isRegen:", isRegen);
    setUserInput(input);
    // Clear old steps immediately before generating fresh path
    setPathData(null);
    setSelectedAltIdx(0);
    setSidebarOpen(false); // Auto-collapse sidebar so the path panel has full width
    if (activeEmail) {
      localStorage.setItem(`nv_user_input_${activeEmail.toLowerCase()}`, JSON.stringify(input));
    }
  };

  const handlePathGenerated = (data, input, preserveAltIdx = false) => {
    console.log("[Naavi App] Path generated/updated. Data:", data, "Input:", input);
    setPathData(data);
    const checkedInput = input || { current: "", goal: "" };
    setUserInput(checkedInput);
    if (!preserveAltIdx) {
      setSelectedAltIdx(0);
    }
    // stay on dashboard — path renders inline on right
    if (activeEmail) {
      const inputHash = computeInputHash(checkedInput, profile);
      safeSetStorage(`nv_path_data_${activeEmail.toLowerCase()}_${inputHash}`, JSON.stringify(data));
      try { localStorage.setItem(`nv_user_input_${activeEmail.toLowerCase()}`, JSON.stringify(checkedInput)); } catch {}
    }
  };



  const handleProfileUpdated = (newProfile) => {
    console.log("[Naavi App] Student Signals profile updated. New profile:", newProfile);
    setProfile(newProfile);
    if (activeEmail && newProfile) {
      localStorage.setItem(`nv_profile_${activeEmail.toLowerCase()}`, JSON.stringify(newProfile));
    }
  };

  const handleStepClick = (step) => {
    console.log("[Naavi App] Step selected to explore:", step);
    setActiveStep(step);
    setActiveView("macro"); // Reset back to macro when exploring a new step
    if (activeEmail) {
      localStorage.setItem(`nv_active_nav_${activeEmail.toLowerCase()}`, JSON.stringify({ stepId: step.id, view: "macro" }));
    }
    navigate(`/step-detail/${step.id}`);
  };

  const handleStepPatched = (stepId, field, newValue) => {
    console.log("[Naavi App] Step patched — stepId:", stepId, "field:", field);
    // Update the patched field inside pathData without touching other steps
    setPathData(prev => {
      if (!prev) return prev;
      const updateStepsArr = (stepsArr) =>
        stepsArr.map(s => {
          if (s.id !== stepId) return s;
          if (field === "__step__") return newValue;
          return { ...s, [field]: newValue };
        });

      let updated;
      if (prev.alternatives) {
        updated = {
          ...prev,
          alternatives: prev.alternatives.map((alt, idx) => idx === selectedAltIdx
            ? { ...alt, steps: updateStepsArr(alt.steps || []) }
            : alt
          )
        };
      } else {
        updated = { ...prev, steps: updateStepsArr(prev.steps || []) };
      }
      // Persist to storage safely
      if (activeEmail) {
        safeSetStorage(`nv_path_data_${activeEmail.toLowerCase()}`, JSON.stringify(updated));
      }
      return updated;
    });
    // Also update the activeStep so StepDetail reflects the new value immediately
    setActiveStep(prev => {
      if (prev?.id !== stepId) return prev;
      if (field === "__step__") return newValue;
      return { ...prev, [field]: newValue };
    });
  };

  const handleViewClick = (view) => {
    console.log("[Naavi App] Selecting step view in marketplace details:", view);
    setActiveView(view);
    const step = currentStep || activeStep;
    if (activeEmail && step) {
      localStorage.setItem(`nv_active_nav_${activeEmail.toLowerCase()}`, JSON.stringify({ stepId: step.id, view }));
    }
    navigate(step ? `/marketplace/${step.id}/${view}` : "/marketplace");
  };

  const handleBack = () => {
    const currentPath = location.pathname;
    console.log("[Naavi App] Back button clicked from page:", currentPath);
    if (currentPath.startsWith("/marketplace")) {
      const step = currentStep || activeStep;
      navigate(step ? `/step-detail/${step.id}` : "/dashboard");
    }
    else if (currentPath.startsWith("/step-detail")) navigate("/dashboard");
    else if (currentPath.startsWith("/admin-review/")) navigate("/admin-review");
    else navigate("/dashboard");
  };

  const navItems = [
    { key: "dashboard", label: "Dashboard", Icon: IconNavigation, enabled: true },
    { key: "stepdetail", label: "Step Details", Icon: IconMap, enabled: !!currentStep },
    { key: "marketplace", label: "Marketplace", Icon: IconShoppingCart, enabled: !!currentStep },
    { key: "savedmarketplace", label: "Saved", Icon: IconBookmark, enabled: true },
    { key: "adminreview", label: "Admin Review", Icon: IconCheck, enabled: true },
    { key: "feedbacks", label: "Feedbacks", Icon: IconMessageSquare, enabled: true },
    { key: "analytics", label: "Analytics", Icon: Icongraph, enabled: true },
    { key: "profile", label: "Student Signals", Icon: IconUser, enabled: true },
  ];

  const currentPath = location.pathname;
  const isDashboard = currentPath === "/" || currentPath === "/dashboard";

  return (
    <div className={`app-root maps-shell ${sidebarOpen ? "sidebar-open" : "sidebar-closed"}`}>

      {/* Dim backdrop mask for mobile screens */}
      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* ── Sidebar ── */}
      <aside className="app-sidebar">
        <div className="sidebar-brand" onClick={() => goTo("dashboard")}>
          <img
            src={sidebarOpen ? "/naavi_logo.png" : "/naavi_favicon.png"}
            alt="naavi logo"
            className="logo-image-sidebar"
          />
          <div className="sidebar-brand-copy">
            {/* <span className="logo-name">Naavi</span>
            <span className="logo-tag">AI Path Engine</span> */}
          </div>
          <button
            type="button"
            className="sidebar-mobile-close-btn"
            onClick={(e) => {
              e.stopPropagation();
              setSidebarOpen(false);
            }}
            aria-label="Close navigation menu"
            title="Close menu"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <nav className="sidebar-nav">
          {navItems.map(item => {
            const isActive = (item.key === "dashboard" && isDashboard) ||
              (item.key === "profile" && currentPath === "/profile") ||
              (item.key === "stepdetail" && currentPath.startsWith("/step-detail")) ||
              (item.key === "marketplace" && currentPath.startsWith("/marketplace")) ||
              (item.key === "savedmarketplace" && currentPath === "/saved-marketplace") ||
              (item.key === "adminreview" && currentPath.startsWith("/admin-review")) ||
              (item.key === "feedbacks" && currentPath === "/feedbacks") ||
              (item.key === "analytics" && currentPath === "/analytics");
            return (
              <button
                key={item.key}
                className={`sidebar-nav-item ${isActive ? "active" : ""}`}
                onClick={() => item.enabled && goTo(item.key)}
                disabled={!item.enabled}
                title={item.label}
              >
                <span className="sidebar-nav-icon"><item.Icon size={18} /></span>
                <span className="sidebar-nav-label">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <button className="sidebar-logout-btn" onClick={handleLogout} title="Log out">
            <span className="sidebar-logout-icon"><IconLogOut size={18} /></span>
            <span className="sidebar-logout-label">Log out</span>
          </button>
        </div>
      </aside>

      {/* ── Workspace ── */}
      <div className="app-workspace">

        {/* Topbar */}
        <header className={`maps-topbar ${!isDashboard ? "has-back" : ""}`}>
          <button className="hamburger-btn" onClick={() => setSidebarOpen(o => !o)} aria-label="Toggle navigation menu" title="Toggle navigation menu">
            <IconMenu size={20} />
          </button>

          {!isDashboard && (
            <button className="nav-back" onClick={handleBack} aria-label="Go back">
              <IconArrowLeft size={15} /> <span className="nav-back-label">Back</span>
            </button>
          )}

          <div className="route-searchbar" aria-label="Current career route">
            <div className="route-search-point"><IconPin size={14} /></div>
            <div className="route-search-copy route-from">
              <span>From</span>
              <strong>{cleanLocationText(userInput?.current) || cleanLocationText(buildPositionLabel(profile)) || "Please select"}</strong>
            </div>
            <div className="route-search-divider" />
            <div className="route-search-point goal"><IconTarget size={14} /></div>
            <div className="route-search-copy route-to">
              <span>To</span>
              <strong style={{ color: !userInput?.goal ? "#94a3b8" : "inherit" }}>
                {cleanLocationText(userInput?.goal) || "Please select"}
              </strong>
            </div>
            <div className="route-search-divider" />
            <div className="route-search-copy route-steps">
              <span>Steps</span>
              <strong style={{ color: !pathData ? "#94a3b8" : "inherit" }}>
                {pathData
                  ? `${(pathData?.alternatives
                      ? pathData.alternatives[selectedAltIdx] || pathData.alternatives[0]
                      : pathData
                    )?.steps?.length || 0} steps`
                  : "Please select"}
              </strong>
            </div>
          </div>

          <div className="topbar-right-actions">
            <div className="topbar-profile" title={cleanLocationText(profile?.city) || activeEmail}>
              <IconPin size={15} />
              <span>{cleanLocationText(profile?.city) || activeEmail}</span>
            </div>

            {/* Notification Bell positioned at extreme right of top header */}
            <div className="notif-dropdown-wrapper" ref={notifDropdownRef} style={{ position: "relative" }}>
              <button
                type="button"
                className="notif-bell-btn"
                onClick={() => setShowNotifDropdown(o => !o)}
                title="Academic Notifications & Deadlines"
                aria-label="Academic Notifications"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0"
                    stroke="#475569"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {unreadCount > 0 && <span className="notif-bell-badge">{unreadCount}</span>}
              </button>

              {showNotifDropdown && (
                <>
                  <div
                    className="notif-mobile-backdrop"
                    onClick={() => setShowNotifDropdown(false)}
                  />
                  <div className="notif-dropdown">
                    <div className="notif-dd-header">
                      <span className="notif-dd-title">Notifications</span>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        {unreadCount > 0 && <span className="notif-dd-count">{unreadCount} new</span>}
                        <button
                          type="button"
                          className="notif-mark-all-btn"
                          onClick={handleMarkAllRead}
                        >
                          Mark all read
                        </button>
                      </div>
                    </div>

                    <div className="notif-dd-list">
                      {notifications.length === 0 ? (
                        <div className="notif-dd-empty">
                          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                            <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" stroke="#10b981" strokeWidth="2" strokeLinecap="round" />
                          </svg>
                          <p>All academic milestones are up to date! No pending alerts.</p>
                        </div>
                      ) : (
                        notifications.map(n => {
                          const notifId = n.notification_id || n.id;
                          const cfg = getNotifCfg(n.type);
                          const isUnread = Boolean(n.unread ?? !n.is_read);
                          return (
                            <div
                              key={notifId}
                              className={`notif-dd-item ${isUnread ? "unread" : ""}`}
                              onClick={() => handleMarkNotificationRead(notifId)}
                            >
                              <div className="notif-dd-icon" style={{ background: cfg.bg }}>
                                {cfg.icon}
                              </div>
                              <div className="notif-dd-body">
                                <div className="notif-dd-item-title" title={n.title}>
                                  {n.title}
                                </div>
                                <div className="notif-dd-item-desc">{n.desc || n.message}</div>
                                <div className="notif-dd-item-time">{formatNotifTime(n.time || n.created_at)}</div>
                              </div>
                              <div className="notif-dd-right">
                                {isUnread && <div className="notif-unread-dot" />}
                                <button
                                  type="button"
                                  className="notif-item-view-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleNotifAction(n);
                                  }}
                                >
                                  {isUnread ? "Mark read" : "View"}
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Main content */}
        <main className="app-main">
          <Routes>
            <Route path="/login" element={<AuthFlow onAuthenticated={handleAuthenticated} />} />
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={
              <Dashboard
                profile={profile}
                pathData={pathData}
                userInput={userInput}
                initialCurrent={[profile?.grade, profile?.curriculum, profile?.country].filter(Boolean).join(" • ") || ""}
                onPathGenerated={handlePathGenerated}
                onStepClick={handleStepClick}
                onGenerationStart={handleGenerationStart}
                onProfileUpdated={handleProfileUpdated}
                selectedAltIdx={selectedAltIdx}
                setSelectedAltIdx={setSelectedAltIdx}
                onStepPatched={handleStepPatched}
              />
            } />
            <Route path="/profile" element={
              <ProfileDetails
                profile={profile}
                onProfileUpdated={handleProfileUpdated}
                onBack={() => navigate("/dashboard")}
              />
            } />
            <Route path="/step-detail/:stepId?" element={
              currentStep ? (
                <StepDetail
                  step={currentStep}
                  initialView={currentView}
                  onViewClick={handleViewClick}
                  onBack={() => navigate("/dashboard")}
                  userInput={userInput}
                  profile={profile}
                  onStepPatched={handleStepPatched}
                />
              ) : pathData?._is_pointer ? (
                <div className="page" style={{ padding: 60, textAlign: "center" }}>
                  <div style={{ margin: "0 auto 16px", width: 32, height: 32, border: "3px solid #cbd5e1", borderTopColor: "#3b82f6", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
                  <p style={{ fontSize: 15, color: "var(--text2)" }}>Loading academic pathway...</p>
                </div>
              ) : (
                <Navigate to="/dashboard" replace />
              )
            } />
            <Route path="/marketplace/:stepId?/:view?" element={
              currentStep ? (
                <Marketplace
                  step={currentStep}
                  view={currentView}
                  pathId={pathData?._id || pathData?.id || "default"}
                  onBack={() => navigate(`/step-detail/${currentStep.id}`)}
                  userInput={userInput}
                  profile={profile}
                  onStepPatched={handleStepPatched}
                />
              ) : pathData?._is_pointer ? (
                <div className="page" style={{ padding: 60, textAlign: "center" }}>
                  <div style={{ margin: "0 auto 16px", width: 32, height: 32, border: "3px solid #cbd5e1", borderTopColor: "#3b82f6", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
                  <p style={{ fontSize: 15, color: "var(--text2)" }}>Loading academic marketplace resources...</p>
                </div>
              ) : (
                <Navigate to="/dashboard" replace />
              )
            } />
            <Route path="/admin-review/:pathId" element={
              <AdminReview
                pathData={pathData}
                userInput={userInput}
                profile={profile}
                onBack={() => navigate("/admin-review")}
              />
            } />
            <Route path="/admin-review" element={
              <AdminReview
                pathData={pathData}
                userInput={userInput}
                profile={profile}
                onBack={() => navigate("/dashboard")}
              />
            } />
            <Route path="/saved-marketplace" element={<SavedMarketplace />} />
            <Route path="/feedbacks" element={<Feedbacks />} />
            <Route path="/analytics" element={<Analytics />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
