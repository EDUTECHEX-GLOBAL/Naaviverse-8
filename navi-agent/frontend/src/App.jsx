import { useEffect, useState, useRef } from "react";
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

const ADMIN_EMAILS = new Set(["pathengine.admin@gmail.com", "admin@gmail.com"]);

function isAdminAccount(profile, email) {
  const role = String(profile?.role || "").trim().toLowerCase();
  if (role === "admin" || role === "super_admin" || profile?.is_admin === true) return true;
  const cleanEmail = String(email || profile?.email || "").trim().toLowerCase();
  return Boolean(cleanEmail && ADMIN_EMAILS.has(cleanEmail));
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
  } catch { }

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
  } catch { }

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

  // Auto-load assigned published academic path for authenticated student when no local pathData exists
  useEffect(() => {
    if (!activeEmail || pathData) return;
    let canceled = false;
    const token = sessionStorage.getItem("nv_auth_token");
    const headers = { "X-User-Email": activeEmail };
    if (token) headers.Authorization = `Bearer ${token}`;

    fetch(`${API}/api/student/assigned-paths`, { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then(async (data) => {
        if (canceled || !data?.assignments?.length) return;
        const first = data.assignments[0];
        let rm = first.roadmap_data;
        if (!rm?.steps?.length && first.path_id) {
          const pRes = await fetch(`${API}/api/paths/${first.path_id}`, { headers });
          if (pRes.ok) {
            const pDoc = await pRes.json();
            rm = pDoc?.roadmap_data || pDoc;
          }
        }
        if (!canceled && rm?.steps?.length) {
          const normSteps = rm.steps.map((s, idx) => ({
            ...s,
            id: typeof s.id === "number" ? s.id : (Number(s.step_id) || idx + 1),
            step_id: String(s.step_id ?? s.id ?? idx + 1),
          }));
          setPathData({
            ...rm,
            steps: normSteps,
            _id: first.path_id,
            id: first.path_id,
            db_id: first.path_id,
            path_id: first.path_id,
            version_number: first.path_version || 1,
          });
          setUserInput({
            current: first.current_coordinate || "",
            goal: first.destination_coordinate || "",
          });
        }
      })
      .catch((err) => console.warn("[Naavi App] Assigned path load notice:", err));

    return () => {
      canceled = true;
    };
  }, [activeEmail, pathData]);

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

  // Topbar Notification Bell State
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const notifDropdownRef = useRef(null);

  const fetchNotifications = async () => {
    try {
      const sId = activeEmail || "cbse_pcm_student";
      const res = await fetch(`/api/notifications/${encodeURIComponent(sId)}`);
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
        setUnreadCount(data.unread_count || 0);
      }
    } catch (e) {
      console.warn("[Naavi Header] Could not fetch notifications:", e);
    }
  };

  useEffect(() => {
    fetchNotifications();
    const timer = setInterval(fetchNotifications, 60000);
    return () => clearInterval(timer);
  }, [activeEmail, pathData]);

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

  const handleMarkNotificationRead = async (notifId) => {
    try {
      await fetch(`/api/notifications/${notifId}/read`, { method: "POST" });
      setNotifications(prev => prev.map(n => (n.notification_id === notifId || n.id === notifId) ? { ...n, is_read: true } : n));
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (e) {
      console.warn("[Naavi Header] Error marking notification read:", e);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const sId = activeEmail || "cbse_pcm_student";
      await fetch("/api/notifications/read-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_id: sId })
      });
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch (e) {
      console.warn("[Naavi Header] Error marking all notifications read:", e);
    }
  };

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
    setSelectedAltIdx(0);
    // stay on dashboard — path renders inline on right
    if (activeEmail) {
      const inputHash = computeInputHash(checkedInput, profile);
      safeSetStorage(`nv_path_data_${activeEmail.toLowerCase()}_${inputHash}`, JSON.stringify(data));
      try { localStorage.setItem(`nv_user_input_${activeEmail.toLowerCase()}`, JSON.stringify(checkedInput)); } catch { }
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

  const isAdmin = isAdminAccount(profile, activeEmail);

  const navItems = [
    { key: "dashboard", label: "Dashboard", Icon: IconNavigation, enabled: true },
    { key: "stepdetail", label: "Step Details", Icon: IconMap, enabled: !!currentStep },
    { key: "marketplace", label: "Marketplace", Icon: IconShoppingCart, enabled: !!currentStep },
    { key: "savedmarketplace", label: "Saved", Icon: IconBookmark, enabled: true },
    ...(isAdmin ? [{ key: "adminreview", label: "Admin Review", Icon: IconCheck, enabled: true }] : []),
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
            <div className="topbar-notif-container" ref={notifDropdownRef}>
              <button
                type="button"
                className={`topbar-bell-btn ${unreadCount > 0 ? "has-unread" : ""}`}
                onClick={() => setShowNotifDropdown(o => !o)}
                title="Academic Notifications & Deadlines"
                aria-label="Academic Notifications"
              >
                <IconBell size={18} />
                {unreadCount > 0 && <span className="topbar-bell-badge">{unreadCount}</span>}
              </button>

              {showNotifDropdown && (
                <div className="topbar-notif-dropdown">
                  <div className="topbar-notif-header">
                    <div className="topbar-notif-title">
                      <IconBell size={16} />
                      <span>Notifications</span>
                      {unreadCount > 0 && <span className="topbar-notif-badge">{unreadCount} unread</span>}
                    </div>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        className="topbar-notif-markall"
                        onClick={handleMarkAllRead}
                      >
                        Mark All Read
                      </button>
                    )}
                  </div>

                  <div className="topbar-notif-list">
                    {notifications.length === 0 ? (
                      <div className="topbar-notif-empty">
                        <IconCheck size={22} color="#10b981" />
                        <p>All academic milestones are up to date! No pending alerts.</p>
                      </div>
                    ) : (
                      notifications.map(n => {
                        const notifId = n.notification_id || n.id;
                        return (
                          <div key={notifId} className={`topbar-notif-item ${!n.is_read ? "unread" : ""}`}>
                            <div className="topbar-notif-item-header">
                              <span className="topbar-notif-tag">{(n.type || "").replace(/_/g, " ")}</span>
                              <span className="topbar-notif-time">{n.created_at ? new Date(n.created_at).toLocaleDateString() : ""}</span>
                            </div>
                            <div className="topbar-notif-item-title">{n.title}</div>
                            <div className="topbar-notif-item-msg">{n.message}</div>
                            {!n.is_read && (
                              <button
                                type="button"
                                className="topbar-notif-read-btn"
                                onClick={() => handleMarkNotificationRead(notifId)}
                              >
                                Mark Read
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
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
                  pathId={pathData?._id || pathData?.id || pathData?.db_id || "default"}
                  pathVersion={pathData?.version_number || pathData?.current_version_number || 1}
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
                  pathId={pathData?._id || pathData?.id || pathData?.db_id || "default"}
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
              isAdmin ? (
                <AdminReview
                  pathData={pathData}
                  userInput={userInput}
                  profile={profile}
                  onBack={() => navigate("/admin-review")}
                />
              ) : (
                <Navigate to="/dashboard" replace />
              )
            } />
            <Route path="/admin-review" element={
              isAdmin ? (
                <AdminReview
                  pathData={pathData}
                  userInput={userInput}
                  profile={profile}
                  onBack={() => navigate("/dashboard")}
                />
              ) : (
                <Navigate to="/dashboard" replace />
              )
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
