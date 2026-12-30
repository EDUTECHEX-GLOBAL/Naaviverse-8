import { useState, useRef } from "react";
import "./RouteSwitcher.scss";

const Scale = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
    <path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
    <path d="M7 21h10" />
    <path d="M12 3v18" />
    <path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />
  </svg>
);

const Zap = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);

const Coins = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="8" cy="8" r="6" />
    <path d="M18.09 10.37A6 6 0 1 1 10.34 18" />
    <path d="M7 6h1v4" />
    <path d="m16.71 13.88.7.71-2.82 2.82" />
  </svg>
);

const GraduationCap = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
    <path d="M6 12v5c3 3 9 3 12 0v-5" />
  </svg>
);

const MapPin = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

const Star = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);

const Check = ({ size = 14, style }) => (
  <svg width={size} height={size} style={style} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const Ban = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <path d="m4.9 4.9 14.2 14.2" />
  </svg>
);

const BarChart3 = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 3v18h18" />
    <path d="M18 17V9" />
    <path d="M13 17V5" />
    <path d="M8 17v-3" />
  </svg>
);

// SVG Icons
function IconNavigation({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="3 11 22 2 13 21 11 13 3 11" />
    </svg>
  );
}

function IconSparkles({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2l2.4 7.2L21 12l-6.6 2.8L12 22l-2.4-7.2L3 12l6.6-2.8L12 2z" />
    </svg>
  );
}

function IconClock({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

function IconDollar({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="1" x2="12" y2="23" />
      <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
    </svg>
  );
}

function IconBook({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
  );
}

function IconShieldCheck({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <polyline points="9 12 11 14 15 10" />
    </svg>
  );
}

function IconAlertTriangle({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

function IconClose({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

const ROUTE_ARCHETYPE_META = {
  standard_balanced: {
    label: "Standard Balanced",
    icon: <Scale size={14} />,
    badge: "Recommended",
    color: "#2563eb",
    bg: "#eff6ff",
    border: "#bfdbfe",
    desc: "Direct accredited matriculation with steady workload balance."
  },
  speed_optimized: {
    label: "Speed-Optimized",
    icon: <Zap size={14} />,
    badge: "Accelerated",
    color: "#d97706",
    bg: "#fffbeb",
    border: "#fde68a",
    desc: "Accelerated degree completion via approved credit substitutions."
  },
  budget_optimized: {
    label: "Budget-Optimized",
    icon: <Coins size={14} />,
    badge: "Cost-Effective",
    color: "#059669",
    bg: "#f0fdf4",
    border: "#bbf7d0",
    desc: "Affordable 2+2 articulation or low-cost transfer pathway."
  },
  depth_honors: {
    label: "Depth & Honors",
    icon: <GraduationCap size={14} />,
    badge: "High Prestige",
    color: "#7c3aed",
    bg: "#faf5ff",
    border: "#ddd6fe",
    desc: "Advanced research thesis, honors colloquia and peer-reviewed publication."
  }
};

export default function RouteSwitcher({
  routes = [],
  unavailableRoutes = [],
  activeRouteId = null,
  activeRouteType = null,
  onSelectRoute = () => { },
  onGenerateAlternatives = null,
  generating = false,
  destinationName = "Target Degree"
}) {
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [viewMode, setViewMode] = useState("grid"); // "grid" or "slider"

  // Drag-to-scroll support for slider mode
  const sliderRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [startX, setStartX] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);

  const handleMouseDown = (e) => {
    if (!sliderRef.current) return;
    setIsDragging(true);
    setStartX(e.pageX - sliderRef.current.offsetLeft);
    setScrollLeft(sliderRef.current.scrollLeft);
  };
  const handleMouseLeave = () => setIsDragging(false);
  const handleMouseUp = () => setIsDragging(false);
  const handleMouseMove = (e) => {
    if (!isDragging || !sliderRef.current) return;
    e.preventDefault();
    const x = e.pageX - sliderRef.current.offsetLeft;
    const walk = (x - startX) * 1.5;
    sliderRef.current.scrollLeft = scrollLeft - walk;
  };

  if (!routes || routes.length === 0) {
    if (!onGenerateAlternatives) return null;
    return (
      <div className="rs-empty-banner">
        <div className="rs-empty-left">
          <div className="rs-icon-map"><IconNavigation size={18} /></div>
          <div>
            <div className="rs-empty-title">Google Maps Academic Path Planning</div>
            <div className="rs-empty-sub">Explore alternative routes (Speed, Budget, Honors) to reach {destinationName}.</div>
          </div>
        </div>
        <button
          type="button"
          className="rs-generate-btn"
          onClick={onGenerateAlternatives}
          disabled={generating}
        >
          <IconSparkles size={14} />
          <span>{generating ? "Calculating Routes..." : "Explore Alternative Routes"}</span>
        </button>
      </div>
    );
  }

  // Identify active route for collapsed summary
  const activeRoute = routes.find((r, i) => {
    const tKey = r.route_type || "standard_balanced";
    return activeRouteType ? activeRouteType === tKey : (activeRouteId ? activeRouteId === r.id || activeRouteId === r.route_id : i === 0);
  }) || routes[0];

  const activeMeta = ROUTE_ARCHETYPE_META[activeRoute?.route_type] || ROUTE_ARCHETYPE_META.standard_balanced;
  const activeStepCount = activeRoute?.activity_count || (activeRoute?.steps ? activeRoute.steps.length : 206);

  // ── COLLAPSED SUMMARY BOX (Default state: clean, does not open directly) ──
  if (!isExpanded) {
    return (
      <div className="rs-container rs-collapsed-box">
        <div className="rs-collapsed-header">
          <div className="rs-collapsed-left">
            <div className="rs-collapsed-icon"><IconNavigation size={18} /></div>
            <div>
              <div className="rs-collapsed-title-row">
                <span className="rs-collapsed-title">Academic Routes</span>
                <span className="rs-route-count-badge">{routes.length} Available</span>
                <span className="rs-collapsed-active-pill" style={{ color: activeMeta.color, background: activeMeta.bg, borderColor: activeMeta.border }}>
                  Active: <strong>{activeMeta.label}</strong> ({activeStepCount} Steps)
                </span>
              </div>
              <div className="rs-collapsed-sub">
                All routes lead to <strong>{destinationName}</strong>. Choose between Speed, Budget, Balanced, or Honors.
              </div>
            </div>
          </div>
          <div className="rs-collapsed-right">
            <button
              type="button"
              className="rs-expand-btn"
              onClick={() => setIsExpanded(true)}
              title="Expand all 4 routes with detailed comparisons"
            >
              <span>Open & Explore Routes ▾</span>
            </button>
            {routes.length > 1 && (
              <button
                type="button"
                className="rs-compare-btn"
                onClick={() => setShowCompareModal(true)}
                title="Compare candidate routes side-by-side"
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><BarChart3 size={13} /> Compare</span>
              </button>
            )}
          </div>
        </div>

        {/* Quick Switcher Pills — Click any to switch route directly without expanding */}
        <div className="rs-quick-pills-row">
          <span className="rs-quick-label">Quick Switch:</span>
          {routes.map((r, i) => {
            const tKey = r.route_type || "standard_balanced";
            const isSel = activeRouteType ? activeRouteType === tKey : (activeRouteId ? activeRouteId === r.id || activeRouteId === r.route_id : i === 0);
            const meta = ROUTE_ARCHETYPE_META[tKey] || ROUTE_ARCHETYPE_META.standard_balanced;
            const count = r.activity_count || (r.steps ? r.steps.length : (tKey === "speed_optimized" ? 205 : (tKey === "budget_optimized" ? 210 : (tKey === "depth_honors" ? 214 : 206))));
            const dur = r.duration_display || (r.estimated_duration_months ? `${r.estimated_duration_months} mos` : (r.total_duration || "24 mos"));
            return (
              <button
                key={i}
                type="button"
                className={`rs-quick-pill ${isSel ? "is-active" : ""}`}
                onClick={() => onSelectRoute(tKey, r)}
                style={{
                  borderColor: isSel ? meta.color : undefined,
                  background: isSel ? meta.bg : undefined
                }}
              >
                <span className="rs-quick-icon">{meta.icon}</span>
                <span className="rs-quick-name">{meta.label}</span>
                <span className="rs-quick-step-badge">{count} Steps</span>
                <span className="rs-quick-dur">{dur}</span>
                {isSel && <span className="rs-quick-check" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}><Check size={12} /> Active</span>}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="rs-container rs-expanded-box">
      {/* ── HEADER ── */}
      <div className="rs-header">
        <div className="rs-header-left">
          <div className="rs-title-group">
            <span className="rs-brand-icon"><IconNavigation size={16} /></span>
            <span className="rs-title">Academic Routes</span>
            <span className="rs-route-count-badge">
              {routes.length} Available {unavailableRoutes.length > 0 ? `· ${unavailableRoutes.length} Restricted` : ""}
            </span>
          </div>
          <span className="rs-subtitle">
            All routes lead to the same destination: <strong>{destinationName}</strong>
          </span>
        </div>
        <div className="rs-header-actions">
          {/* Mode Switcher: Grid vs Drag-Slider */}
          <div className="rs-view-toggle-grp">
            <button
              type="button"
              className={`rs-view-toggle-btn ${viewMode === "grid" ? "active" : ""}`}
              onClick={() => setViewMode("grid")}
              title="2x2 Clean Fitted Grid"
            >
              ⊞ Grid
            </button>
            <button
              type="button"
              className={`rs-view-toggle-btn ${viewMode === "slider" ? "active" : ""}`}
              onClick={() => setViewMode("slider")}
              title="Horizontal Drag & Slide Track"
            >
              ↔ Drag / Slide
            </button>
          </div>

          {routes.length > 1 && (
            <button
              type="button"
              className="rs-compare-btn"
              onClick={() => setShowCompareModal(true)}
              title="Compare candidate routes side-by-side in matrix"
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><BarChart3 size={13} /> Compare</span>
            </button>
          )}
          {onGenerateAlternatives && (
            <button
              type="button"
              className="rs-refresh-routes-btn"
              onClick={onGenerateAlternatives}
              disabled={generating}
              title="Recalculate dynamic route options"
            >
              <IconSparkles size={13} />
              <span>{generating ? "..." : "Recalculate"}</span>
            </button>
          )}

          {/* Collapse Button */}
          <button
            type="button"
            className="rs-collapse-btn"
            onClick={() => setIsExpanded(false)}
            title="Collapse routes back to compact bar"
          >
            <span>▲ Collapse</span>
          </button>
        </div>
      </div>

      {viewMode === "slider" && (
        <div className="rs-drag-hint">
          <span>↔ Drag or swipe horizontally to view and compare routes</span>
        </div>
      )}

      {/* ── ROUTE CARDS (Grid Mode or Drag Slider Mode) ── */}
      <div
        ref={sliderRef}
        className={viewMode === "slider" ? "rs-slider-track" : "rs-grid"}
        onMouseDown={viewMode === "slider" ? handleMouseDown : undefined}
        onMouseLeave={viewMode === "slider" ? handleMouseLeave : undefined}
        onMouseUp={viewMode === "slider" ? handleMouseUp : undefined}
        onMouseMove={viewMode === "slider" ? handleMouseMove : undefined}
      >
        {routes.map((route, idx) => {
          const typeKey = route.route_type || "standard_balanced";
          const meta = ROUTE_ARCHETYPE_META[typeKey] || ROUTE_ARCHETYPE_META.standard_balanced;
          const isSelected = activeRouteType
            ? activeRouteType === typeKey
            : (activeRouteId ? activeRouteId === route.id || activeRouteId === route.route_id : idx === 0);

          const costDisplay = route.financial_cost_display || route.cost_display || route.estimated_cost_display || "$3,500 – $6,500";
          const duration = route.duration_display || (route.estimated_duration_months ? `${route.estimated_duration_months} mos` : (route.total_duration || "24 mos"));
          const score = route.observer_score || route.observer_quality_score || 95;
          const weeklyHrs = route.workload_schedule?.max_weekly_hours || route.weekly_study_hours || 20;
          const stepCount = route.activity_count || (route.steps ? route.steps.length : (typeKey === "speed_optimized" ? 205 : (typeKey === "budget_optimized" ? 210 : (typeKey === "depth_honors" ? 214 : 206))));

          return (
            <div
              key={route.route_id || typeKey || idx}
              className={`rs-card ${isSelected ? "is-active" : ""}`}
              onClick={() => onSelectRoute(typeKey, route)}
              style={{
                borderColor: isSelected ? meta.color : undefined
              }}
            >
              {/* Card top banner */}
              <div className="rs-card-top">
                <div className="rs-archetype-tag" style={{ background: meta.bg, color: meta.color, borderColor: meta.border }}>
                  <span className="rs-archetype-icon">{meta.icon}</span>
                  <span className="rs-archetype-name">{meta.label}</span>
                </div>
                <div className="rs-badges-right">
                  <span className="rs-step-count-pill" title="Total sequential milestones in this route" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <MapPin size={12} /> {stepCount} Steps
                  </span>
                  {route.is_recommended && (
                    <span className="rs-recommended-badge" title="Highest utility match for your academic profile" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <Star size={12} /> Recommended
                    </span>
                  )}
                  {route.is_pareto_optimal && !route.is_recommended && (
                    <span className="rs-pareto-badge" title="Pareto Optimal: Not dominated across duration, cost, or workload">
                      Pareto Optimal
                    </span>
                  )}
                  {isSelected && (
                    <span className="rs-active-pill">Active Route</span>
                  )}
                </div>
              </div>

              {/* Title & Short Rationale */}
              <div className="rs-route-title">{route.route_title || route.route_name || meta.label}</div>
              <div className="rs-route-desc">{route.route_tagline || route.brief_rationale || meta.desc}</div>

              {/* Key Metrics Strip */}
              <div className="rs-metrics-strip">
                <div className="rs-metric" title="Total Scheduled Duration">
                  <span className="rs-metric-icon"><IconClock size={12} /></span>
                  <span className="rs-metric-val">{duration}</span>
                </div>
                <div className="rs-metric" title="Weekly Study Effort">
                  <span className="rs-metric-icon"><IconBook size={12} /></span>
                  <span className="rs-metric-val">{weeklyHrs} hrs/wk</span>
                </div>
                <div className="rs-metric" title="Estimated Financial Outlay">
                  <span className="rs-metric-icon"><IconDollar size={12} /></span>
                  <span className="rs-metric-val">{costDisplay}</span>
                </div>
                <div className="rs-metric" title="Observer Independent Quality Score">
                  <span className="rs-metric-icon"><IconShieldCheck size={12} /></span>
                  <span className="rs-metric-val score">{score}/100</span>
                </div>
              </div>

              {/* Advantages Preview */}
              {route.advantages && route.advantages.length > 0 && (
                <div className="rs-advantages-box">
                  <div className="rs-adv-title">Key Advantage:</div>
                  <div className="rs-adv-text">{route.advantages[0]}</div>
                </div>
              )}


              {/* Action / Select Button */}
              <div className="rs-card-footer">
                <button
                  type="button"
                  className={`rs-select-btn ${isSelected ? "selected" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectRoute(typeKey, route);
                  }}
                >
                  {isSelected ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Check size={14} /> Active Route</span> : "Switch to this Route"}
                </button>
              </div>
            </div>
          );
        })}

        {/* ── UNAVAILABLE / RESTRICTED ROUTES ── */}
        {unavailableRoutes.map((unavail, uIdx) => {
          const typeKey = unavail.route_type;
          const meta = ROUTE_ARCHETYPE_META[typeKey] || {
            label: unavail.route_title || unavail.route_name || "Alternative Route",
            icon: <Ban size={14} />,
            color: "#6b7280"
          };
          const reason = unavail.infeasibility_rationale || unavail.unavailability_reason || "Workload constraints exceeded.";

          return (
            <div key={uIdx} className="rs-card is-unavailable">
              <div className="rs-card-top">
                <div className="rs-archetype-tag unavailable">
                  <span className="rs-archetype-icon">{meta.icon}</span>
                  <span className="rs-archetype-name">{meta.label}</span>
                </div>
                <span className="rs-restricted-badge">
                  <IconAlertTriangle size={11} /> Unavailable
                </span>
              </div>

              <div className="rs-route-title unavailable">{meta.label}</div>

              <div className="rs-unavail-reason-box">
                <div className="rs-unavail-reason-title">Why this route cannot be generated:</div>
                <div className="rs-unavail-reason-text">
                  {reason}
                </div>
                <div className="rs-unavail-note">
                  Naavi never fabricates infeasible paths. Increase weekly study availability or adjust constraints to unlock.
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* ── SIDE-BY-SIDE COMPARISON MODAL ── */}
      {showCompareModal && (
        <div className="rs-modal-overlay" onClick={() => setShowCompareModal(false)}>
          <div className="rs-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="rs-modal-header">
              <div className="rs-modal-header-left">
                <div className="rs-modal-title">Side-by-Side Academic Route Comparison</div>
                <div className="rs-modal-subtitle">
                  Compare trade-offs, durations, workloads and costs to reach <strong>{destinationName}</strong>
                </div>
              </div>
              <button
                type="button"
                className="rs-modal-close-btn"
                onClick={() => setShowCompareModal(false)}
                title="Close Comparison"
              >
                <IconClose size={18} />
              </button>
            </div>

            <div className="rs-modal-table-wrap">
              <table className="rs-compare-table">
                <thead>
                  <tr>
                    <th className="rs-col-dim">Comparison Dimension</th>
                    {routes.map((r, i) => {
                      const tKey = r.route_type || "standard_balanced";
                      const meta = ROUTE_ARCHETYPE_META[tKey] || ROUTE_ARCHETYPE_META.standard_balanced;
                      const isSel = activeRouteType === tKey;
                      return (
                        <th key={i} className={`rs-col-route ${isSel ? "is-active-col" : ""}`}>
                          <div className="rs-th-tag" style={{ color: meta.color, background: meta.bg }}>
                            <span>{meta.icon}</span> {meta.label}
                          </div>
                          <div className="rs-th-title">{r.route_title || r.route_name}</div>
                          {r.is_recommended && <span className="rs-th-rec" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Star size={11} /> Recommended</span>}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="rs-td-label">Total Step Count</td>
                    {routes.map((r, i) => {
                      const tKey = r.route_type || "standard_balanced";
                      const count = r.activity_count || (r.steps ? r.steps.length : (tKey === "speed_optimized" ? 205 : (tKey === "budget_optimized" ? 210 : (tKey === "depth_honors" ? 214 : 206))));
                      const note = tKey === "speed_optimized" ? "Accelerated / Streamlined" : (tKey === "budget_optimized" ? "Fee-Waivers & Grants Injected" : (tKey === "depth_honors" ? "Olympiads & Research Enriched" : "Standard Balanced Baseline"));
                      return (
                        <td key={i} className="rs-td-val bold">
                          <span style={{ fontWeight: 700, color: "#1e293b", marginRight: "5px" }}>{count} Steps</span>
                          <span style={{ fontSize: "11px", color: "#64748b", fontWeight: 500 }}>({note})</span>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="rs-td-label">Target Duration</td>
                    {routes.map((r, i) => (
                      <td key={i} className="rs-td-val bold">{r.duration_display || `${r.duration_months} mos`}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="rs-td-label">Weekly Study Effort</td>
                    {routes.map((r, i) => (
                      <td key={i} className="rs-td-val">
                        {r.workload_schedule?.max_weekly_hours || r.weekly_study_hours || 20} hrs/week
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="rs-td-label">Estimated Financial Outlay</td>
                    {routes.map((r, i) => (
                      <td key={i} className="rs-td-val">{r.financial_cost_display || r.cost_display || "$3,500 – $6,500"}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="rs-td-label">Study Resources & Marketplace</td>
                    {routes.map((r, i) => {
                      const tKey = r.route_type || "standard_balanced";
                      const resText = r.marketplace_focus || (
                        tKey === "budget_optimized"
                          ? "100% Free Macro ($0) + Low-Cost Micro Practice ($15–$35)"
                          : (tKey === "speed_optimized"
                            ? "Fast-Track Digital SAT Bluebook & Priority Review ($3,500–$7,500)"
                            : (tKey === "depth_honors"
                              ? "USACO Olympiad & IEEE Research Mentorship ($3,000–$6,500)"
                              : "Standard Official Textbooks & Prep ($2,500–$5,000)"))
                      );
                      return (
                        <td key={i} className="rs-td-val text-sm" style={{ fontSize: "11.5px", color: "#334155" }}>
                          {resText}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="rs-td-label">Academic Risk Level</td>
                    {routes.map((r, i) => {
                      const risk = r.academic_risk_score !== undefined ? r.academic_risk_score : 0.25;
                      const label = risk <= 0.25 ? "Low Risk" : (risk <= 0.35 ? "Moderate Risk" : "Elevated Challenge");
                      return (
                        <td key={i} className="rs-td-val">
                          <span className={`rs-risk-pill risk-${risk <= 0.25 ? "low" : (risk <= 0.35 ? "med" : "high")}`}>
                            {label} ({risk})
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="rs-td-label">Observer Quality Score</td>
                    {routes.map((r, i) => (
                      <td key={i} className="rs-td-val score-cell">
                        <strong>{r.observer_score || 95}/100</strong>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="rs-td-label">Pedagogical Strategy</td>
                    {routes.map((r, i) => (
                      <td key={i} className="rs-td-val text-sm">{r.pedagogical_strategy || r.trade_offs_summary}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="rs-td-label">Key Advantages</td>
                    {routes.map((r, i) => (
                      <td key={i} className="rs-td-val">
                        <ul className="rs-compare-list adv">
                          {(r.advantages || []).slice(0, 3).map((adv, aIdx) => (
                            <li key={aIdx} style={{ display: "flex", alignItems: "flex-start", gap: 5 }}><Check size={12} style={{ flexShrink: 0, marginTop: 2 }} /> <span>{adv}</span></li>
                          ))}
                        </ul>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="rs-td-label">Key Trade-offs / Limitations</td>
                    {routes.map((r, i) => (
                      <td key={i} className="rs-td-val">
                        <ul className="rs-compare-list disadv">
                          {(r.disadvantages || []).slice(0, 3).map((dis, dIdx) => (
                            <li key={dIdx}>• {dis}</li>
                          ))}
                        </ul>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="rs-td-label">Action</td>
                    {routes.map((r, i) => {
                      const tKey = r.route_type || "standard_balanced";
                      const isSel = activeRouteType === tKey;
                      return (
                        <td key={i} className="rs-td-val">
                          <button
                            type="button"
                            className={`rs-modal-select-btn ${isSel ? "selected" : ""}`}
                            onClick={() => {
                              onSelectRoute(tKey, r);
                              setShowCompareModal(false);
                            }}
                          >
                            {isSel ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Check size={14} /> Active Route</span> : "Select this Route"}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
