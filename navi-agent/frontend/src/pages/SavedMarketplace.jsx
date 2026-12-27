import { useEffect, useState, useMemo } from "react";
import { Check } from "lucide-react";
import "./SavedMarketplace.scss";

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "");

const CATEGORY_TABS = [
  { key: "all", label: "All Categories" },
  { key: "mentors", label: "Mentors" },
  { key: "vendors", label: "Vendors" },
  { key: "institutions", label: "Institutions" },
  { key: "distributors", label: "Distributors" },
];

const VIEW_TABS = [
  { key: "all", label: "All Views" },
  { key: "macro", label: "Macro (Free)" },
  { key: "micro", label: "Micro (Structured)" },
  { key: "nano", label: "Nano (1:1 Expert)" },
];

const VIEW_STYLES = {
  macro: { label: "MACRO", bg: "#ecfdf5", color: "#047857", border: "#a7f3d0" },
  micro: { label: "MICRO", bg: "#eff6ff", color: "#1d4ed8", border: "#bfdbfe" },
  nano: { label: "NANO", bg: "#f5f3ff", color: "#6d28d9", border: "#ddd6fe" },
};

const CAT_STYLES = {
  mentors: { label: "Mentor", bg: "#fff1f2", color: "#be123c" },
  vendors: { label: "Vendor", bg: "#f0fdf4", color: "#15803d" },
  institutions: { label: "Institution", bg: "#f0f9ff", color: "#0369a1" },
  distributors: { label: "Distributor", bg: "#fffbeb", color: "#b45309" },
};

function formatDate(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function SavedMarketplace() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedView, setSelectedView] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState("");

  useEffect(() => {
    fetchSavedItems();
  }, []);

  async function fetchSavedItems() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/saved-marketplace`);
      if (!res.ok) throw new Error("Failed to load saved marketplace library");
      const data = await res.json();
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(id) {
    try {
      const res = await fetch(`${API}/api/saved-marketplace/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to remove saved item");
      setItems((prev) => prev.filter((item) => item.id !== id && item._id !== id));
    } catch (err) {
      console.error(err);
    }
  }

  function handleCopyResource(item) {
    const id = item.id || item._id;
    const summary = [
      item.name,
      item.type ? `Type: ${item.type}` : "",
      item.why || item.value || item.expected_outcomes || "",
      item.next_step || item.session_details || "",
      item.url || "",
    ].filter(Boolean).join("\n");
    navigator.clipboard?.writeText(summary).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(""), 1800);
  }

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      const cat = (it.category || "vendors").toLowerCase();
      const vw = (it.view || "macro").toLowerCase();
      if (selectedCategory !== "all" && cat !== selectedCategory) return false;
      if (selectedView !== "all" && vw !== selectedView) return false;
      if (!q) return true;
      return (
        (it.name || "").toLowerCase().includes(q) ||
        (it.type || "").toLowerCase().includes(q) ||
        (it.why || "").toLowerCase().includes(q) ||
        (it.value || "").toLowerCase().includes(q) ||
        (it.expected_outcomes || "").toLowerCase().includes(q) ||
        (it.step_title || "").toLowerCase().includes(q)
      );
    });
  }, [items, selectedCategory, selectedView, searchQuery]);

  const categoryCounts = useMemo(() => {
    const counts = { all: items.length, mentors: 0, vendors: 0, institutions: 0, distributors: 0 };
    items.forEach((it) => {
      const cat = (it.category || "vendors").toLowerCase();
      if (counts[cat] !== undefined) counts[cat] += 1;
    });
    return counts;
  }, [items]);

  return (
    <div className="saved-marketplace">
      <div className="saved-mp-header">
        <div className="saved-mp-title-row">
          <h1 className="saved-mp-title">Saved Marketplace Library</h1>
          <span className="saved-mp-count">{filtered.length} reusable resource{filtered.length !== 1 ? "s" : ""}</span>
        </div>
        <p className="saved-mp-subtitle">
          Resources saved from Marketplace or Admin Review are stored here so Admins can reuse them in any future pathway via <strong>Reuse Saved</strong>.
        </p>
      </div>

      {/* Controls: Search + Category Pills + View Filter + Refresh */}
      <div className="saved-mp-controls-card">
        <div className="saved-mp-top-controls">
          <div className="saved-mp-search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              placeholder="Search saved mentors, vendors, institutions, or steps..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="saved-mp-view-pills">
            {VIEW_TABS.map((vt) => (
              <button
                key={vt.key}
                type="button"
                className={`saved-mp-view-pill ${selectedView === vt.key ? "active" : ""}`}
                onClick={() => setSelectedView(vt.key)}
              >
                {vt.label}
              </button>
            ))}
          </div>

          <button className="saved-mp-refresh-btn" onClick={fetchSavedItems} title="Refresh">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="23 4 23 10 17 10" />
              <polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
            </svg>
          </button>
        </div>

        <div className="saved-mp-cat-pills">
          {CATEGORY_TABS.map((ct) => (
            <button
              key={ct.key}
              type="button"
              className={`saved-mp-cat-pill ${selectedCategory === ct.key ? "active" : ""}`}
              onClick={() => setSelectedCategory(ct.key)}
            >
              <span>{ct.label}</span>
              <span className="cat-pill-num">{categoryCounts[ct.key] ?? 0}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="saved-mp-loading">
          <div className="saved-mp-spinner" />
          <span>Loading saved marketplace library...</span>
        </div>
      ) : error ? (
        <div className="saved-mp-error">
          <p>{error}</p>
          <button onClick={fetchSavedItems}>Retry</button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="saved-mp-empty">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
          <p>No saved marketplace resources match this filter</p>
          <span className="saved-mp-empty-hint">
            Click <strong>Save Resource</strong> on any card in Marketplace or <strong>Save</strong> in Admin Review to store reusable resources here.
          </span>
        </div>
      ) : (
        <div className="saved-mp-grid">
          {filtered.map((item) => {
            const id = item.id || item._id;
            const catKey = (item.category || "vendors").toLowerCase();
            const viewKey = (item.view || "macro").toLowerCase();
            const catStyle = CAT_STYLES[catKey] || CAT_STYLES.vendors;
            const viewStyle = VIEW_STYLES[viewKey] || VIEW_STYLES.macro;
            const desc = item.why || item.value || item.expected_outcomes || "";
            const nextAction = item.next_step || item.session_details || "";
            const costText = item.price || item.cost || (viewKey === "macro" ? "Free" : "");

            return (
              <div className="saved-mp-card saved-mp-card--v2" key={id}>
                <div className="saved-mp-card-header">
                  <div className="saved-mp-badges-left">
                    <span className="saved-mp-card-badge" style={{ background: viewStyle.bg, color: viewStyle.color, borderColor: viewStyle.border }}>
                      {viewStyle.label}
                    </span>
                    <span className="saved-mp-cat-tag" style={{ background: catStyle.bg, color: catStyle.color }}>
                      {catStyle.label}
                    </span>
                  </div>
                  {costText && <span className="saved-mp-cost-pill">{costText}</span>}
                </div>

                <h3 className="saved-mp-card-name">{item.name}</h3>
                <p className="saved-mp-card-type">{item.type || "Verified Resource"}{item.duration ? ` • ${item.duration}` : ""}</p>

                {desc && <p className="saved-mp-card-desc">{desc}</p>}
                {nextAction && (
                  <div className="saved-mp-next-box">
                    <strong>Next Step:</strong> {nextAction}
                  </div>
                )}

                <div className="saved-mp-card-meta">
                  {item.step_title && (
                    <div className="saved-mp-card-meta-item">
                      <span className="saved-mp-meta-label">Source Step</span>
                      <span className="saved-mp-meta-value" title={item.step_title}>{item.step_title}</span>
                    </div>
                  )}
                  <div className="saved-mp-card-meta-item">
                    <span className="saved-mp-meta-label">Saved By</span>
                    <span className="saved-mp-meta-value">{item.saved_by || "Admin"}</span>
                  </div>
                  <div className="saved-mp-card-meta-item">
                    <span className="saved-mp-meta-label">Saved On</span>
                    <span className="saved-mp-meta-value">{formatDate(item.timestamp)}</span>
                  </div>
                </div>

                <div className="saved-mp-card-footer">
                  <div className="saved-mp-footer-left">
                    {item.url && (
                      <a href={item.url} target="_blank" rel="noopener noreferrer" className="saved-mp-visit-link">
                        Visit ↗
                      </a>
                    )}
                    <button type="button" className="saved-mp-copy-btn" onClick={() => handleCopyResource(item)}>
                      {copiedId === id ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>Copied <Check size={13} /></span> : "Copy Details"}
                    </button>
                  </div>
                  <button className="saved-mp-delete-btn" onClick={() => handleDelete(id)}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    </svg>
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
