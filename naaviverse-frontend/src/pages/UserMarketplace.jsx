/* eslint-disable no-unused-vars */
import React, { useState, useMemo, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "./UserMarketplace.scss";
import axios from "axios";
import logActivity from "../utils/activityLogger";
import marketplaceReplacementService from "../services/marketplaceReplacementService";
import marketplaceApi from "../services/marketplaceApi";
import FindBetterMatchModal from "../components/MarketplaceReplacement/FindBetterMatchModal";
import AssistanceRequestModal from "../components/MarketplaceReplacement/AssistanceRequestModal";
import AssistanceChatDrawer from "../components/MarketplaceReplacement/AssistanceChatDrawer";
import { validatePersonName, getDialCodeOptions, sanitizePhoneInput, isPhoneKeyAllowed, validatePhoneDigits } from "../utils/emailValidator";
import { SvgClose, SvgCheck, SvgStarFilled, SvgStarEmpty } from "../utils/SvgIcons";
import ResponsiveDatePicker from "../components/ResponsiveDatePicker/ResponsiveDatePicker";

/* Helper: render N filled + (5-N) empty star SVGs */
const RenderStars = ({ count = 5, size = 12 }) => {
  const stars = [];
  for (let i = 0; i < count; i++) stars.push(<SvgStarFilled key={`f${i}`} size={size} />);
  for (let i = count; i < 5; i++) stars.push(<SvgStarEmpty key={`e${i}`} size={size} />);
  return <>{stars}</>;
};

const BASE_URL = process.env.REACT_APP_API_BASE_URL || process.env.REACT_APP_API_URL || "http://localhost:4545";
const API = BASE_URL;
const MONGO_ID_RE = /^[a-f\d]{24}$/i;

const LAYER_META = {
  macro: { label: "MACRO VIEW — FREE TOOLS", sub: "Free tools to get started.", badgeCls: "vsh-macro", cardCls: "vMacro" },
  micro: { label: "MICRO VIEW — SUBSCRIPTIONS", sub: "Structured progress tracking.", badgeCls: "vsh-micro", cardCls: "vMicro" },
  nano: { label: "NANO VIEW — 1-ON-1 SESSIONS", sub: "Book a personalised expert session.", badgeCls: "vsh-nano", cardCls: "vNano" },
};

const LAYER_ICON = {
  macro: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="12" width="4" height="8" rx="1" fill="#ede9fe" />
      <rect x="10" y="7" width="4" height="13" rx="1" fill="#c7d2fe" />
      <rect x="17" y="3" width="4" height="17" rx="1" fill="#6366f1" />
    </svg>
  ),
  micro: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0d9488" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
  ),
  nano: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
      <path d="M6 12v5c0 2 6 3 6 3s6-1 6-3v-5" />
    </svg>
  ),
};

const TIME_SLOTS = ["10:00 AM", "12:00 PM", "2:00 PM", "4:00 PM", "6:00 PM", "8:00 PM"];

const LAYER_PILLS = [
  { key: "macro", label: "Macro" },
  { key: "micro", label: "Micro" },
  { key: "nano", label: "Nano" },
];

const CATEGORY_PILLS = [
  { key: "all", label: "All" },
  { key: "vendor", label: "Vendors" },
  { key: "mentor", label: "Mentors" },
  { key: "distributor", label: "Distributors" },
  { key: "institution", label: "Institutions" },
];

const getItemCategory = (item) => {
  const cat = String(item?.category || item?.role || "vendor").toLowerCase().trim();
  if (cat.includes("mentor")) return "mentor";
  if (cat.includes("distribut")) return "distributor";
  if (cat.includes("institut") || cat.includes("universit") || cat.includes("course") || cat.includes("degree")) return "institution";
  if (cat.includes("vendor")) return "vendor";
  return cat;
};

const isFreeItem = (s) => {
  if (!s.cost) return true;
  const val = String(s.cost).trim().toLowerCase();
  return val === "0" || val === "free" || val === "";
};

const itemPrice = (s) => {
  if (isFreeItem(s)) return 0;
  const raw = String(s.cost).replace(/[^0-9]/g, "");
  return parseInt(raw, 10) || 0;
};

const getCostDisplay = (s) => {
  if (isFreeItem(s)) return "Free";
  const price = itemPrice(s);
  return `₹${price.toLocaleString("en-IN")}`;
};

const fmtPrice = (n) => (n === 0 ? "Free" : `₹${n.toLocaleString("en-IN")}`);

const getMarketplaceStarRating = (item) => {
  const avg = Number(item?.average_rating || item?.analytics?.average_rating || item?.rating || 0);
  if (avg > 0) return Math.min(5, Math.max(1, avg)).toFixed(1);

  const score = Number(item?.naavi_score || item?.marketplace_score || item?.analytics?.marketplace_score || 0);
  if (score > 0) {
    // Scaled realistically between 3.8 and 4.9 based on Naavi Score
    const derived = 3.8 + (score / 100) * 1.1;
    return Math.min(4.9, Math.max(3.8, derived)).toFixed(1);
  }

  // Deterministic fallback rating based on item ID hash (e.g. 4.0, 4.3, 4.7)
  const hash = String(item?._id || item?.name || "1").split("").reduce((acc, c) => acc + c.charCodeAt(0), 0);
  const hashRating = (4.0 + (hash % 10) * 0.1).toFixed(1);
  return hashRating;
};

const genOrderId = () => `#NV-${Math.floor(100000 + Math.random() * 900000)}`;
const fmtDate = (d) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

// ─── Compact Feedback Strip ──────────────────────────────────────────────────
const FeedbackStrip = ({ value = {}, onChange }) => {
  const [selected, setSelected] = useState(value.action || "");
  const [commentText, setCommentText] = useState(value.comment || "");
  const [showComment, setShowComment] = useState(false);

  useEffect(() => {
    if (value.action !== undefined) {
      setSelected(value.action);
      if (value.action === "comment") {
        setShowComment(true);
      }
    }
    if (value.comment !== undefined) {
      setCommentText(value.comment);
    }
  }, [value.action, value.comment]);

  const handleAction = (action) => {
    if (action === "comment") {
      setShowComment(!showComment);
    } else {
      const isSelected = selected === action;
      const nextAction = isSelected ? "" : action;
      setSelected(nextAction);
      setShowComment(false);
      onChange({
        action: nextAction,
        comment: "",
        skipped: nextAction === "skip",
      });
    }
  };

  const handleSubmitComment = (e) => {
    e.stopPropagation();
    onChange({
      action: "comment",
      comment: commentText,
      skipped: false,
    });
    setSelected("comment_submitted");
    setShowComment(false);
  };

  const clearFeedback = (e) => {
    e.stopPropagation();
    setSelected("");
    setCommentText("");
    setShowComment(false);
    onChange({ action: "", comment: "", skipped: false });
  };

  return (
    <div className="feedback-compact-container" onClick={(e) => e.stopPropagation()}>
      <div className="feedback-compact-row">
        <span className="feedback-prompt">Helpful?</span>
        <div className="feedback-actions">
          <button
            type="button"
            className={`feedback-icon-btn ${selected === "helpful" ? "active active--helpful" : ""}`}
            onClick={() => handleAction("helpful")}
            title="Mark Helpful"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" /></svg>
          </button>
          <button
            type="button"
            className={`feedback-icon-btn ${selected === "notRelevant" ? "active active--not-relevant" : ""}`}
            onClick={() => handleAction("notRelevant")}
            title="Mark Not Relevant"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3" /></svg>
          </button>
          <button
            type="button"
            className={`feedback-icon-btn ${selected === "comment" || selected === "comment_submitted" ? "active active--comment" : ""}`}
            onClick={() => handleAction("comment")}
            title="Add Comment"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
          </button>
          {(selected || commentText) && (
            <button
              type="button"
              className="feedback-clear-btn"
              onClick={clearFeedback}
              title="Clear Feedback"
            >
              <SvgClose size={14} />
            </button>
          )}
        </div>
      </div>

      {showComment && (
        <div className="feedback-comment-input-area">
          <textarea
            className="feedback-comment-textarea"
            placeholder="Type your feedback..."
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmitComment();
              }
            }}
          />
          <button
            type="button"
            className="feedback-comment-submit-btn"
            onClick={handleSubmitComment}
          >
            Submit
          </button>
        </div>
      )}

      {selected && selected !== "comment" && !showComment && (
        <div className="feedback-note-inline">
          {selected === "helpful" && "Marked as helpful"}
          {selected === "notRelevant" && "Marked as not relevant"}
          {selected === "comment_submitted" && "Comment submitted"}
        </div>
      )}
    </div>
  );
};

// ─── Naavi Ranking Algorithm ───────────────────────────────────────────────
const NAAVI_WEIGHTS = {
  intent: 0.25,
  path: 0.20,
  personalization: 0.12,
  quality: 0.10,
  popularity: 0.08,
  value: 0.08,
  trust: 0.07,
  avail: 0.04,
  fresh: 0.03,
  explore: 0.03,
};

function computeRatingScore(s) {
  const rating = Number(s.rating || s.average_rating || 4.0);
  const reviews = Number(s.reviews || s.rating_count || 120);
  return Math.min(1, (rating / 5) * Math.min(1, Math.log10(reviews + 10) / 3));
}

function computeNaaviScore(s) {
  const ratingScore = computeRatingScore(s);
  const intent = s.intent ?? (s.score_breakdown?.intentMatch ? s.score_breakdown.intentMatch / 100 : 0.85);
  const path = s.path ?? (s.score_breakdown?.pathStepMatch ? s.score_breakdown.pathStepMatch / 100 : 0.80);
  const personalization = s.personalization ?? 0.75;
  const quality = s.quality ?? (s.score_breakdown?.partnerQuality ? s.score_breakdown.partnerQuality / 100 : 0.80);
  const popularity = s.popularity ?? (s.score_breakdown?.popularity ? s.score_breakdown.popularity / 100 : 0.70);
  const value = s.value ?? (s.score_breakdown?.value ? s.score_breakdown.value / 100 : 0.75);
  const trust = s.trust ?? (s.score_breakdown?.partnerTrust ? s.score_breakdown.partnerTrust / 100 : 0.85);
  const avail = s.avail ?? (s.status === "inactive" ? 0 : 1.0);
  const fresh = s.fresh ?? 0.85;
  const explore = s.explore ?? 0.50;

  const raw = (
    intent * NAAVI_WEIGHTS.intent +
    path * NAAVI_WEIGHTS.path +
    personalization * NAAVI_WEIGHTS.personalization +
    (quality * 0.6 + ratingScore * 0.4) * NAAVI_WEIGHTS.quality +
    popularity * NAAVI_WEIGHTS.popularity +
    value * NAAVI_WEIGHTS.value +
    trust * NAAVI_WEIGHTS.trust +
    avail * NAAVI_WEIGHTS.avail +
    fresh * NAAVI_WEIGHTS.fresh +
    explore * NAAVI_WEIGHTS.explore
  );

  return Math.min(100, Math.max(1, Math.round(raw * 100)));
}

// Diversify pass (prevents 3+ of the same category in a row)
function diversify(list) {
  if (!list || list.length <= 2) return list;
  const buckets = {};
  list.forEach(s => {
    const c = s.cat || s.category || s.role || "University";
    (buckets[c] = buckets[c] || []).push(s);
  });
  const cats = Object.keys(buckets);
  const out = [];
  while (out.length < list.length) {
    let placed = false;
    for (const c of cats) {
      if (buckets[c].length) {
        const last = out[out.length - 1];
        const lastCat = last ? (last.cat || last.category || last.role || "") : "";
        if (!last || lastCat !== c) {
          out.push(buckets[c].shift());
          placed = true;
        }
      }
    }
    if (!placed) {
      for (const c of cats) {
        if (buckets[c].length) out.push(buckets[c].shift());
      }
    }
  }
  return out;
}

// Category pastel tag styling map
const CATEGORY_TAG_STYLES = {
  university: { label: "University", color: "#3E7BFA", bg: "#EAF1FF" },
  universities: { label: "University", color: "#3E7BFA", bg: "#EAF1FF" },
  institute: { label: "Institute", color: "#D97706", bg: "#FFF6E4" },
  institutes: { label: "Institute", color: "#D97706", bg: "#FFF6E4" },
  institution: { label: "Institution", color: "#3E7BFA", bg: "#EAF1FF" },
  institutions: { label: "Institution", color: "#3E7BFA", bg: "#EAF1FF" },
  mentor: { label: "Mentor", color: "#059669", bg: "#ECFDF5" },
  mentors: { label: "Mentor", color: "#059669", bg: "#ECFDF5" },
  bootcamp: { label: "Bootcamp", color: "#E5473C", bg: "#FDEBEA" },
  certification: { label: "Certification", color: "#1FA655", bg: "#E9F8EE" },
  course: { label: "Course", color: "#1FA655", bg: "#E9F8EE" },
  vendor: { label: "Vendor", color: "#3E7BFA", bg: "#EAF1FF" },
  vendors: { label: "Vendor", color: "#3E7BFA", bg: "#EAF1FF" },
  distributor: { label: "Distributor", color: "#8B5CF6", bg: "#F1EEFB" },
  distributors: { label: "Distributor", color: "#8B5CF6", bg: "#F1EEFB" },
};

const getCategoryMeta = (item = {}) => {
  if (!item) {
    return { label: "DISTRIBUTOR", color: "#8B5CF6", bg: "#F1EEFB" };
  }
  const candidateKeys = [
    item.role,
    item.category,
    item.cat,
    item.partnerRole,
    item.partnerType,
  ].filter(Boolean);

  for (const rawKey of candidateKeys) {
    const k = String(rawKey).toLowerCase().trim();
    if (CATEGORY_TAG_STYLES[k]) {
      return CATEGORY_TAG_STYLES[k];
    }
  }

  const allText = candidateKeys.join(" ").toLowerCase();
  if (allText.includes("distribut")) return CATEGORY_TAG_STYLES.distributor;
  if (allText.includes("vendor")) return CATEGORY_TAG_STYLES.vendor;
  if (allText.includes("mentor")) return CATEGORY_TAG_STYLES.mentor;
  if (allText.includes("universit")) return CATEGORY_TAG_STYLES.university;
  if (allText.includes("institut")) return CATEGORY_TAG_STYLES.institute || CATEGORY_TAG_STYLES.institution;

  const fallbackLabel = candidateKeys[0] || "Distributor";
  return { label: String(fallbackLabel).toUpperCase(), color: "#8B5CF6", bg: "#F1EEFB" };
};

// ─── Component 2: <MarketplaceCard /> ─────────────────────────────────────────
const MarketplaceCard = ({
  service,
  isFirstRelevanceMatch,
  inCart,
  onToggleCart,
  onCardView,
  isPurchased,
  replacementCount = 0,
  whyRecommended = [],
  onFindBetterMatch,
  onRequestAssistance,
  isEscalated = false,
}) => {
  const free = isFreeItem(service);
  const isExternal = service?.checkoutType === "external";
  const catMeta = getCategoryMeta(service) || { label: "Distributor", color: "#8B5CF6", bg: "#F1EEFB" };
  const ratingVal = getMarketplaceStarRating(service);
  const scorePct = service?.naaviScore || computeNaaviScore(service);

  // Breakdown metrics for hover tooltip
  const intentPct = Math.round((service?.intent ?? (service?.score_breakdown?.intentMatch ? service.score_breakdown.intentMatch / 100 : 0.85)) * 100);
  const pathPct = Math.round((service?.path ?? (service?.score_breakdown?.pathStepMatch ? service.score_breakdown.pathStepMatch / 100 : 0.80)) * 100);
  const personalizationPct = Math.round((service?.personalization ?? 0.75) * 100);
  const qualityPct = Math.round((service?.quality ?? (service?.score_breakdown?.partnerQuality ? service.score_breakdown.partnerQuality / 100 : 0.80)) * 100);
  const popularityPct = Math.round((service?.popularity ?? (service?.score_breakdown?.popularity ? service.score_breakdown.popularity / 100 : 0.70)) * 100);

  const reviewCount = service?.reviews || service?.rating_count || (120 + ((service?.name?.length || 0) * 17) % 850);

  return (
    <div
      className={`mkt-card ${isExternal ? "mkt-card--external" : ""} ${isPurchased ? "mkt-card--purchased" : ""} ${replacementCount > 0 ? "mkt-card--replacement" : ""
        }`}
      onClick={() => onCardView && onCardView(service)}
    >
      <div className="mkt-card__body">
        {/* Top Header Row: Category Tag Pill + Replacement Badge or Best Match Badge / Rating */}
        <div className="mkt-card__header">
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span
              className="mkt-card__cat-pill"
              style={{ color: catMeta?.color || "#8B5CF6", backgroundColor: catMeta?.bg || "#F1EEFB" }}
            >
              {catMeta?.label || "Distributor"}
            </span>

            {replacementCount > 0 && (
              <span className="mkt-card__replacement-badge" title="Recommendation Replacement">
                Replacement {replacementCount} of 3
              </span>
            )}
          </div>

          {isFirstRelevanceMatch && replacementCount === 0 ? (
            <span className="mkt-card__best-match-badge" title="Highest Naavi Match Score">
              ⭑ Best match
            </span>
          ) : (
            <span className="mkt-card__rating" title="Rating">
              <span className="mkt-card__stars"><RenderStars count={5} size={12} /></span>
              <span className="mkt-card__rating-num">{ratingVal}</span>
            </span>
          )}
        </div>

        {/* Title */}
        <h3 className="mkt-card__title">{service.name || "Unnamed Service"}</h3>

        {/* 2-line clamped Description */}
        <p className="mkt-card__desc">
          {service.desc || service.goal || "Provides comprehensive guidance, structured modules, and personalized tracking."}
        </p>

        {/* Why Recommended Transparency tags */}
        {whyRecommended && whyRecommended.length > 0 && (
          <div className="mkt-card__why-rec-list" onClick={(e) => e.stopPropagation()}>
            {whyRecommended.slice(0, 2).map((w, idx) => (
              <span key={idx} className="why-rec-chip">
                {w}
              </span>
            ))}
          </div>
        )}

        {/* Meta Row: Duration & Reviews */}
        <div className="mkt-card__meta-row">
          <span className="mkt-card__meta-item" style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
            {service.duration || "Self-Paced"}
          </span>
          <span className="mkt-card__meta-dot">•</span>
          <span className="mkt-card__meta-item" style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
            {reviewCount.toLocaleString()} reviews
          </span>
        </div>

        {/* Match Meter (SIGNATURE ELEMENT) */}
        <div className="mkt-card__match-meter-wrap">
          <div className="mkt-card__match-label-row">
            <span className="mkt-card__match-text">{scorePct}% Match</span>
            <div className="mkt-card__info-icon-wrap">
              <span className="mkt-card__info-icon">ⓘ</span>
              <div className="mkt-card__tooltip" onClick={(e) => e.stopPropagation()}>
                <div className="mkt-card__tooltip-title">Naavi Factor Breakdown</div>
                <div className="mkt-card__tooltip-row">
                  <span>Intent Match</span>
                  <span>{intentPct}%</span>
                </div>
                <div className="mkt-card__tooltip-row">
                  <span>Path & Step</span>
                  <span>{pathPct}%</span>
                </div>
                <div className="mkt-card__tooltip-row">
                  <span>Personalization</span>
                  <span>{personalizationPct}%</span>
                </div>
                <div className="mkt-card__tooltip-row">
                  <span>Partner Quality</span>
                  <span>{qualityPct}%</span>
                </div>
                <div className="mkt-card__tooltip-row">
                  <span>Popularity</span>
                  <span>{popularityPct}%</span>
                </div>
              </div>
            </div>
          </div>
          <div className="mkt-card__meter-track">
            <div
              className="mkt-card__meter-fill"
              style={{ width: `${Math.min(100, Math.max(5, scorePct))}%` }}
            />
          </div>
        </div>

        {/* Secondary Action: Find a Better Match or Maximum Limit Reached */}
        <div className="mkt-card__better-match-row" onClick={(e) => e.stopPropagation()}>
          {replacementCount >= 3 || isEscalated ? (
            <button
              type="button"
              className="btn-escalate-admin"
              onClick={() => onRequestAssistance && onRequestAssistance(service)}
              title="Maximum number of better match used. Click to request assistance."
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ marginRight: 4, flexShrink: 0 }}>
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
              <span>Maximum number of better match used</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn-find-better-match"
              onClick={() => onFindBetterMatch && onFindBetterMatch(service)}
            >
              <span>Not what you're looking for? <strong>Find a Better Match</strong></span>
            </button>
          )}
        </div>
      </div>

      <div className="mkt-card__divider" />

      {/* Bottom Row: Price & Green + Add Button */}
      <div className="mkt-card__footer">
        <div className="mkt-card__price-wrap">
          <span className="mkt-card__price">
            {free ? "Free" : `₹${itemPrice(service).toLocaleString("en-IN")}`}
          </span>
        </div>

        {isPurchased ? (
          <div className="mkt-card__purchased-badge"><SvgCheck size={13} style={{ marginRight: 4, verticalAlign: "middle" }} /> Purchased</div>
        ) : (
          <button
            className={`mkt-card__add-btn ${inCart ? "added" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleCart(service);
            }}
          >
            {inCart ? <><SvgCheck size={13} style={{ marginRight: 4, verticalAlign: "middle" }} /> Added</> : "+ Add"}
          </button>
        )}
      </div>

    </div>
  );
};

// ─── Component 1: <MarketplaceFilterBar /> ───────────────────────────────────────
const MarketplaceFilterBar = ({
  filterState,
  onFilterChange,
  activeLayer,
  onLayerChange,
  categoryCounts,
  totalResults,
  onClearFilters,
  hasActiveFilters,
}) => {
  const [openDropdown, setOpenDropdown] = useState(null);
  const barRef = useRef(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (barRef.current && !barRef.current.contains(e.target)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const handleCategoryToggle = (catKey) => {
    const current = filterState.categories || [];
    let updated;
    if (catKey === "all") {
      updated = [];
    } else if (current.includes(catKey)) {
      updated = current.filter((c) => c !== catKey);
    } else {
      updated = [...current, catKey];
    }
    onFilterChange({ ...filterState, categories: updated });
  };

  const isCatActive = (catKey) => {
    if (catKey === "all") return !filterState.categories || filterState.categories.length === 0;
    return filterState.categories?.includes(catKey);
  };

  const selectedCatCount = filterState.categories?.length || 0;

  return (
    <div className="mkt-filter-bar-sticky" ref={barRef}>
      <div className="mkt-filter-pills-row">
        {/* Sort Pill */}
        <div className="mkt-pill-wrap mkt-pill-wrap--dropdown mkt-pill-wrap--sort">
          <button
            className={`mkt-pill-btn ${filterState.sort !== "relevance" ? "active" : ""}`}
            onClick={() => setOpenDropdown(openDropdown === "sort" ? null : "sort")}
          >
            <span className="mkt-btn-label">Sort</span>
            <span className="mkt-btn-arrow">▾</span>
          </button>
          {openDropdown === "sort" && (
            <div className="mkt-pill-popover">
              {[
                { key: "relevance", label: "Relevance (Naavi Score)" },
                { key: "rating_desc", label: "Highest Rated" },
                { key: "price_asc", label: "Price: Low to High" },
                { key: "price_desc", label: "Price: High to Low" },
                { key: "newest", label: "Newest Arrivals" },
              ].map((opt) => (
                <div
                  key={opt.key}
                  className={`mkt-popover-item ${filterState.sort === opt.key ? "is-selected selected" : ""}`}
                  onClick={() => {
                    onFilterChange({ ...filterState, sort: opt.key });
                    setOpenDropdown(null);
                  }}
                >
                  {opt.label}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Category Pill (Multi-select) */}
        <div className="mkt-pill-wrap mkt-pill-wrap--dropdown mkt-pill-wrap--category">
          <button
            className={`mkt-pill-btn ${selectedCatCount > 0 ? "active" : ""}`}
            onClick={() => setOpenDropdown(openDropdown === "category" ? null : "category")}
          >
            <span className="mkt-btn-label">
              Category {selectedCatCount > 0 ? `(${selectedCatCount})` : ""}
            </span>
            <span className="mkt-btn-arrow">▾</span>
          </button>
          {openDropdown === "category" && (
            <div className="mkt-pill-popover">
              <div
                className={`mkt-popover-item ${selectedCatCount === 0 ? "is-selected selected" : ""}`}
                onClick={() => handleCategoryToggle("all")}
              >
                <span className="mkt-popover-title">All Categories</span>
                <span className="mkt-popover-count">{categoryCounts.all || 0}</span>
              </div>
              {[
                { key: "institution", label: "Institutions" },
                { key: "mentor", label: "Mentors" },
                { key: "vendor", label: "Vendors" },
                { key: "distributor", label: "Distributors" },
              ].map((cat) => (
                <div
                  key={cat.key}
                  className={`mkt-popover-item ${isCatActive(cat.key) ? "is-selected selected" : ""}`}
                  onClick={() => handleCategoryToggle(cat.key)}
                >
                  <span className="mkt-popover-chk">
                    <span className="mkt-chk-box">{isCatActive(cat.key) ? <SvgCheck size={12} /> : ""}</span>
                    <span className="mkt-popover-title">{cat.label}</span>
                  </span>
                  <span className="mkt-popover-count">{categoryCounts[cat.key] || 0}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Rating Pill (Google Maps Style) */}
        <div className="mkt-pill-wrap mkt-pill-wrap--dropdown mkt-pill-wrap--rating">
          <button
            className={`mkt-pill-btn ${filterState.minRating > 0 ? "active" : ""}`}
            onClick={() => setOpenDropdown(openDropdown === "rating" ? null : "rating")}
          >
            <span className="mkt-btn-label">
              Rating {filterState.minRating > 0 ? <>&nbsp;({filterState.minRating}+ <SvgStarFilled size={12} />)</> : ""}
            </span>
            <span className="mkt-btn-arrow">▾</span>
          </button>
          {openDropdown === "rating" && (
            <div className="mkt-pill-popover">
              {[
                { val: 0, label: "Any rating", stars: "" },
                { val: 2.0, label: "2.0", starCount: 2 },
                { val: 2.5, label: "2.5", starCount: 3 },
                { val: 3.0, label: "3.0", starCount: 3 },
                { val: 3.5, label: "3.5", starCount: 4 },
                { val: 4.0, label: "4.0", starCount: 4 },
                { val: 4.5, label: "4.5", starCount: 5 },
              ].map((r) => (
                <div
                  key={r.val}
                  className={`mkt-popover-item mkt-popover-item--rating ${filterState.minRating === r.val ? "is-selected selected" : ""}`}
                  onClick={() => {
                    onFilterChange({ ...filterState, minRating: r.val });
                    setOpenDropdown(null);
                  }}
                >
                  {r.val === 0 ? (
                    <span className="mkt-rating-any-label">{r.label}</span>
                  ) : (
                    <div className="mkt-rating-option-row">
                      <span className="mkt-rating-num">{r.label}</span>
                      <span className="mkt-rating-stars-gold"><RenderStars count={r.starCount} size={12} /></span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Price Pill */}
        <div className="mkt-pill-wrap mkt-pill-wrap--dropdown mkt-pill-wrap--price">
          <button
            className={`mkt-pill-btn ${filterState.priceRange !== "all" ? "active" : ""}`}
            onClick={() => setOpenDropdown(openDropdown === "price" ? null : "price")}
          >
            <span className="mkt-btn-label">
              Price {filterState.priceRange !== "all" ? `(${filterState.priceRange})` : ""}
            </span>
            <span className="mkt-btn-arrow">▾</span>
          </button>
          {openDropdown === "price" && (
            <div className="mkt-pill-popover">
              {[
                { key: "all", label: "All Prices" },
                { key: "free", label: "Free Only" },
                { key: "under1000", label: "Under ₹1,000" },
                { key: "under10000", label: "Under ₹10,000" },
                { key: "paid", label: "Paid Only" },
              ].map((p) => (
                <div
                  key={p.key}
                  className={`mkt-popover-item ${filterState.priceRange === p.key ? "is-selected selected" : ""}`}
                  onClick={() => {
                    onFilterChange({ ...filterState, priceRange: p.key });
                    setOpenDropdown(null);
                  }}
                >
                  {p.label}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Path Match Pill */}
        <div className="mkt-pill-wrap">
          <button
            className={`mkt-pill-btn ${filterState.pathStrong ? "active" : ""}`}
            onClick={() => {
              onFilterChange({ ...filterState, pathStrong: !filterState.pathStrong });
            }}
          >
            <span>Path match: {filterState.pathStrong ? "Strong only" : "All"}</span>
          </button>
        </div>

        {/* Clear Filters Button */}
        {hasActiveFilters && (
          <button className="mkt-clear-pill-btn" onClick={onClearFilters}>
            <SvgClose size={14} /> Clear filters
          </button>
        )}
      </div>

      <div className="mkt-filter-meta-right">
        <span className="mkt-total-counter">{totalResults} Services</span>
      </div>

    </div>
  );
};

// ─── Component 3: <MarketplaceGrid /> ──────────────────────────────────────────
const MarketplaceGrid = ({
  services,
  sortMode,
  inCart,
  onToggleCart,
  onCardView,
  purchasedIds = [],
  replacementCount = 0,
  whyRecommended = [],
  onFindBetterMatch,
  onRequestAssistance,
  escalatedIds = [],
  activeReplacementId = null,
}) => {
  if (!services || services.length === 0) {
    return (
      <div className="mkt-status-box">
        <div style={{ marginBottom: 12, display: "flex", justifyContent: "center" }}>
          <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="7.5" />
            <line x1="21" y1="21" x2="16.5" y2="16.5" strokeWidth="2.2" />
          </svg>
        </div>
        <h3 style={{ fontSize: 16, fontWeight: 600, color: "#1e293b", margin: "0 0 6px" }}>
          No Marketplace Services Found
        </h3>
        <p style={{ fontSize: 13, color: "#64748b", margin: 0 }}>
          No services have been listed for this view yet.
        </p>
      </div>
    );
  }

  return (
    <div className="mkt-grid">
      {services.map((service, index) => {
        const isPurchased = purchasedIds.includes(service._id);
        const serviceId = String(service._id || service.id || "");
        const isFirstRelevance = index === 0 && sortMode === "relevance";

        // Only the item that was actually replaced displays the replacement badge & count
        const isThisReplacementItem = activeReplacementId
          ? serviceId === String(activeReplacementId)
          : (isFirstRelevance && replacementCount > 0);

        const cardReplacementCount = isThisReplacementItem ? replacementCount : 0;
        const isEscalated = escalatedIds.includes(serviceId);

        return (
          <div key={service._id || index} className="mkt-grid-item-fade">
            <MarketplaceCard
              service={service}
              isFirstRelevanceMatch={isFirstRelevance}
              inCart={inCart(service._id)}
              onToggleCart={onToggleCart}
              onCardView={onCardView}
              isPurchased={isPurchased}
              replacementCount={cardReplacementCount}
              whyRecommended={isThisReplacementItem ? whyRecommended : []}
              onFindBetterMatch={onFindBetterMatch}
              onRequestAssistance={onRequestAssistance}
              isEscalated={isEscalated}
            />
          </div>
        );
      })}

    </div>
  );
};

// ─── Cart Drawer ──────────────────────────────────────────────────────────────
const CartDrawer = ({ cart, onRemove, onClose, onCheckout }) => {
  const subtotal = cart.reduce((a, s) => a + itemPrice(s), 0);
  const tax = Math.round(subtotal * 0.18);
  const total = subtotal + tax;
  return (
    <div className="cart-drawer-overlay" onClick={onClose}>
      <div className="cart-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="cd-header">
          <h2>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 8, verticalAlign: "middle" }}>
              <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 01-8 0" />
            </svg>
            Your Cart
          </h2>
          <button className="cd-close" onClick={onClose} aria-label="Close cart" title="Close cart">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        {cart.length === 0 ? (
          <div className="cd-empty">
            <div className="cd-empty-icon">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 01-8 0" />
              </svg>
            </div>
            <p className="cd-empty-title">Cart is empty</p>
            <p className="cd-empty-sub">Browse the marketplace to add services.</p>
          </div>
        ) : (
          <>
            <div className="cd-items">
              {cart.map((s) => {
                const layer = s.layer?.toLowerCase() || "macro";
                return (
                  <div className="cart-item" key={s._id}>
                    <div className="ci-ico">
                      {LAYER_ICON[layer] || LAYER_ICON.macro}
                    </div>
                    <div className="ci-inf" style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: "2px" }}>
                      <div className="ci-name" style={{ lineHeight: 1.2, margin: 0, padding: 0 }}>{s.name}</div>
                      <div className="ci-meta" style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", marginTop: 0, lineHeight: 1.2 }}>
                        <span className={`ci-layer ci-${layer}`}>{layer.charAt(0).toUpperCase() + layer.slice(1)}</span>
                        {s.role && <span>{s.role}</span>}
                        {s.partner_email && <span>by {s.partner_email}</span>}
                      </div>
                    </div>
                    <div className="ci-price">{fmtPrice(itemPrice(s))}</div>
                    <button className="ci-rm" onClick={() => onRemove(s._id || s.id)}><SvgClose size={14} /></button>
                  </div>
                );
              })}
            </div>
            <div className="cart-sum">
              <div className="cs-r"><span>Subtotal ({cart.length} items)</span><span>₹{subtotal.toLocaleString("en-IN")}</span></div>
              <div className="cs-r"><span>GST (18%)</span><span>₹{tax.toLocaleString("en-IN")}</span></div>
              <div className="cs-r tot"><span>Total Payable</span><span>₹{total.toLocaleString("en-IN")}</span></div>
              <button className="chk-btn" onClick={onCheckout}>Proceed to Checkout →</button>
            </div>
          </>
        )}
      </div>

    </div>
  );
};

// ─── Step Progress Bar matching screenshot ──────────────────────────────────────
const StepBar = ({ currentPage, onStepChange }) => {
  const steps = [
    { key: "currentStep", label: "Current Step", n: 1 },
    { key: "marketplace", label: "Marketplace", n: 2 },
    { key: "cart", label: "Cart", n: 3 },
    { key: "checkout", label: "Checkout", n: 4 },
    { key: "confirmed", label: "Confirmed", n: 5 },
  ];
  const order = steps.map((s) => s.key);
  const ci = order.indexOf(currentPage);
  return (
    <div className="step-bar">
      {steps.map((s, i) => {
        const done = i < ci;
        const active = i === ci;
        return (
          <React.Fragment key={s.key}>
            <div
              className={`sp ${done ? "done" : ""} ${active ? "active" : ""}`}
              onClick={() => done && onStepChange && onStepChange(s.key)}
              style={{ cursor: done ? "pointer" : "default" }}
            >
              <span className="sp-n">{done ? <SvgCheck size={14} color="#15803d" /> : s.n}</span>
              <span className="sp-lbl">{s.label}</span>
            </div>
            {i < steps.length - 1 && <span className="sp-arr">›</span>}
          </React.Fragment>
        );
      })}

    </div>
  );
};

// ─── Checkout Page ────────────────────────────────────────────────────────────
const CheckoutPage = ({ cart, onConfirm, onBack }) => {
  const getUserFromStorage = () => {
    try {
      const raw = localStorage.getItem("user");
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.user || parsed;
    } catch {
      return null;
    }
  };

  const userRaw = getUserFromStorage();
  const initialEmail =
    userRaw?.email ||
    userRaw?.user?.email ||
    localStorage.getItem("loginEmail") ||
    "";
  const initialName =
    userRaw?.name ||
    userRaw?.fullName ||
    userRaw?.displayName ||
    userRaw?.username ||
    localStorage.getItem("userName") ||
    "";
  const initialPhone =
    userRaw?.phoneNumber ||
    userRaw?.phone ||
    userRaw?.mobile ||
    "";

  const [fullName, setFullName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState(initialPhone);
  const [prefDate, setPrefDate] = useState("");
  const [timeSlot, setTimeSlot] = useState("10:00 AM");
  const [submitting, setSubmitting] = useState(false);
  const [payError, setPayError] = useState("");

  // Country dial code / ISD options
  const dialCodeOptions = useMemo(() => getDialCodeOptions(), []);
  const [selectedPhoneIso, setSelectedPhoneIso] = useState("IN");
  const [phoneCodeDropdownOpen, setPhoneCodeDropdownOpen] = useState(false);
  const [phoneCodeSearch, setPhoneCodeSearch] = useState("");
  const phoneDropdownRef = useRef(null);

  const currentPhoneCountry = useMemo(() => {
    return (
      dialCodeOptions.find((c) => c.isoCode === selectedPhoneIso) ||
      dialCodeOptions.find((c) => c.isoCode === "IN") ||
      dialCodeOptions[0] ||
      {
        code: "+91",
        isoCode: "IN",
        name: "India",
        lengths: [10],
        minLength: 10,
        maxLength: 10,
        placeholder: "98765-43210",
      }
    );
  }, [dialCodeOptions, selectedPhoneIso]);

  const filteredDialCodes = useMemo(() => {
    if (!phoneCodeSearch.trim()) return dialCodeOptions;
    const q = phoneCodeSearch.toLowerCase();
    return dialCodeOptions.filter(
      (opt) =>
        opt.name.toLowerCase().includes(q) ||
        opt.code.includes(q) ||
        opt.isoCode.toLowerCase().includes(q)
    );
  }, [dialCodeOptions, phoneCodeSearch]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (phoneDropdownRef.current && !phoneDropdownRef.current.contains(e.target)) {
        setPhoneCodeDropdownOpen(false);
        setPhoneCodeSearch("");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  const [fieldErrors, setFieldErrors] = useState(() => {
    if (initialName) {
      const res = validatePersonName(initialName, "Full name");
      if (!res.isValid) return { fullName: res.message };
    }
    return {};
  });

  useEffect(() => {
    const targetEmail = email || initialEmail;
    if (targetEmail) {
      axios
        .get(`${BASE_URL}/api/users/get/${encodeURIComponent(targetEmail)}`)
        .then((res) => {
          if (res.data?.status && res.data?.data) {
            const uData = res.data.data;
            const fetchedName = uData.name || uData.fullName || uData.username;
            if (fetchedName) {
              setFullName(fetchedName);
              const nameCheck = validatePersonName(fetchedName, "Full name");
              setFieldErrors((p) => ({ ...p, fullName: nameCheck.isValid ? "" : nameCheck.message }));
            }
            if (uData.email) {
              setEmail(uData.email);
            }
            if (uData.country) {
              const match = dialCodeOptions.find(
                (c) => c.name.toLowerCase() === uData.country.toLowerCase()
              );
              if (match) setSelectedPhoneIso(match.isoCode);
            }
            const rawPhone = uData.phoneNumber || uData.phone || uData.mobile;
            if (rawPhone) {
              const trimmed = String(rawPhone).trim();
              if (trimmed.startsWith("+")) {
                const matchDial = dialCodeOptions.find((d) => trimmed.startsWith(d.code));
                if (matchDial) {
                  setSelectedPhoneIso(matchDial.isoCode);
                  setPhone(sanitizePhoneInput(trimmed.slice(matchDial.code.length), matchDial.maxLength));
                } else {
                  setPhone(sanitizePhoneInput(trimmed, 15));
                }
              } else {
                setPhone(sanitizePhoneInput(trimmed, 15));
              }
            }
          }
        })
        .catch((err) => {
          console.warn("Could not fetch profile details for checkout:", err?.message);
        });
    }
  }, [email, initialEmail, dialCodeOptions]);

  const subtotal = cart.reduce((a, s) => a + itemPrice(s), 0);
  const tax = Math.round(subtotal * 0.18);
  const total = subtotal + tax;

  const handlePayClick = () => {
    const errors = {};
    const nameVal = validatePersonName(fullName, "Full name");
    if (!nameVal.isValid) errors.fullName = nameVal.message;
    if (!email.trim()) errors.email = "Email address is required";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter a valid email address";
    
    const countryName = currentPhoneCountry?.name || "the selected country";
    const phoneVal = validatePhoneDigits(phone, currentPhoneCountry, countryName, true);
    if (!phoneVal.isValid) errors.phone = phoneVal.message;

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setPayError(errors.fullName || errors.phone || "Please fill in all required fields correctly before proceeding.");
      return;
    }

    setFieldErrors({});
    setPayError("");

    const fullPhoneNumber = phone.startsWith("+") ? phone : `${currentPhoneCountry.code} ${phone.trim()}`;

    const externalItem = cart.find(
      (item) =>
        item.checkoutType === "external" ||
        item.partnerType === "external" ||
        item.isExternal === true ||
        item.external === true
    );

    if (externalItem) {
      const extSubtotal = itemPrice(externalItem);
      const extTax = Math.round(extSubtotal * 0.18);
      const extTotal = extSubtotal + extTax;
      const itemToPersist = {
        ...externalItem,
        subtotal: extSubtotal,
        tax: extTax,
        total: extTotal,
      };
      sessionStorage.setItem("naaviExclusiveItem", JSON.stringify(itemToPersist));
      sessionStorage.setItem("naaviExclusiveReturnPath", "/dashboard/users/Marketplace");
      sessionStorage.setItem(
        "naaviExclusiveStudentDetails",
        JSON.stringify({
          fullName,
          email,
          phone: fullPhoneNumber,
        })
      );
      localStorage.setItem("naaviExclusiveItemId", externalItem._id);
      marketplaceApi.recordExternalDirectTransaction({
        resourceId: externalItem._id,
        stepId: localStorage.getItem("selectedStepId") || undefined,
        amount: itemPrice(externalItem),
        providerUrl: externalItem.websiteUrl || externalItem.external_url || "",
        idempotencyKey: `ext_${externalItem._id}_${Date.now()}`,
      }).catch(() => { });
      window.open(`/naavi-exclusive/${externalItem.partnerId || ""}`, "_blank");
      onBack();
      return;
    }


    // FREE SERVICE ENROLLMENT (no payment required)
    if (total <= 0) {
      setSubmitting(true);
      axios
        .post(`${process.env.REACT_APP_API_BASE_URL || ""}/api/payment/marketplace-order`, {
          userEmail: email,
          items: cart.map((item) => ({
            _id: item._id,
            name: item.name,
            layer: item.layer,
            cost: item.cost,
            partnerId: item.partnerId || null,
            partner_email: item.partner_email || null,
          })),
          total: 0,
          currency: "INR",
        })
        .then((orderRes) => {
          setSubmitting(false);
          if (orderRes.data?.success) {
            onConfirm({
              orderId: orderRes.data.orderId || orderRes.data.order?.id || `FREE_${Date.now()}`,
              total: 0,
              itemCount: cart.length,
              date: new Date(),
              studentEmail: email,
              item: cart[0],
            });
          } else {
            setPayError(orderRes.data?.error || "Failed to complete enrollment.");
          }
        })
        .catch((err) => {
          console.warn("Free enrollment fallback:", err?.message);
          setSubmitting(false);
          onConfirm({
            orderId: `FREE_${Date.now()}`,
            total: 0,
            itemCount: cart.length,
            date: new Date(),
            studentEmail: email,
            item: cart[0],
          });
        });
      return;
    }

    // INTERNAL PARTNER — REAL RAZORPAY PAYMENT
    setSubmitting(true);

    const loadRazorpayScript = () =>
      new Promise((resolve) => {
        if (window.Razorpay) return resolve(true);
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.body.appendChild(script);
      });

    loadRazorpayScript().then(async (loaded) => {
      if (!loaded) {
        setSubmitting(false);
        setPayError("Could not load Razorpay SDK. Please check your internet connection.");
        return;
      }

      try {
        const primaryItem = cart[0] || {};
        const useP7Tx = Boolean(localStorage.getItem("authToken") && primaryItem._id && MONGO_ID_RE.test(String(primaryItem._id)));
        let order = null;

        if (useP7Tx) {
          const p7Res = await marketplaceApi.createTransactionOrder({
            resourceId: primaryItem._id,
            stepId: localStorage.getItem("selectedStepId") || undefined,
            layer: primaryItem.layer || "micro",
            amount: total,
            currency: "INR",
            idempotencyKey: `mkt_${primaryItem._id}_${Date.now()}`,
          });
          if (!p7Res?.status) {
            setSubmitting(false);
            setPayError(p7Res?.message || "Failed to create payment order.");
            return;
          }
          order = p7Res.data?.razorpayOrder || p7Res.data?.order || {
            id: p7Res.data?.razorpayOrderId || p7Res.data?.orderId,
            amount: Math.round(total * 100),
            currency: "INR",
          };
        } else {
          const orderRes = await axios.post(`${process.env.REACT_APP_API_BASE_URL || ""}/api/payment/marketplace-order`, {
            userEmail: email,
            items: cart.map((item) => ({
              _id: item._id,
              name: item.name,
              layer: item.layer,
              cost: item.cost,
              partnerId: item.partnerId || null,
              partner_email: item.partner_email || null,
            })),
            total,
            currency: "INR",
          });

          if (!orderRes.data?.success) {
            setSubmitting(false);
            setPayError(orderRes.data?.error || "Failed to create payment order.");
            return;
          }
          order = orderRes.data.order;
        }

        const options = {
          key: process.env.REACT_APP_RAZORPAY_KEY_ID,
          amount: order.amount,
          currency: order.currency || "INR",
          name: "Naavi Marketplace",
          description: cart.map((i) => i.name).join(", "),
          order_id: order.id,
          prefill: {
            name: fullName,
            email: email,
            contact: phone ? (phone.startsWith("+") ? phone : `${currentPhoneCountry.code} ${phone.trim()}`) : "",
          },
          theme: { color: "#4f46e5" },
          handler: async (response) => {
            try {
              const verifyRes = useP7Tx
                ? await marketplaceApi.verifyTransactionPayment({
                  razorpayOrderId: response.razorpay_order_id,
                  razorpayPaymentId: response.razorpay_payment_id,
                  razorpaySignature: response.razorpay_signature,
                })
                : (await axios.post(`${process.env.REACT_APP_API_BASE_URL || ""}/api/payment/marketplace-verify`, {
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                  items: cart,
                  userEmail: email,
                })).data;

              setSubmitting(false);
              if (verifyRes?.success || verifyRes?.status) {
                onConfirm({
                  orderId: response.razorpay_order_id,
                  total,
                  itemCount: cart.length,
                  date: new Date(),
                  studentEmail: email,
                  item: cart[0],
                });
              } else {
                setPayError(verifyRes?.message || "Payment verification failed.");
              }
            } catch (err) {
              setSubmitting(false);
              setPayError("Payment verification failed. Please contact support.");
            }
          },
          modal: {
            ondismiss: () => {
              setSubmitting(false);
            },
          },
        };

        const rzp = new window.Razorpay(options);
        rzp.on("payment.failed", async (response) => {
          console.warn("[warning]️ Marketplace payment failed:", response?.error);
          const err = response?.error || {};
          const failureReason = err.description || err.reason || "Marketplace payment was declined or failed";
          try {
            await axios.post(`${process.env.REACT_APP_API_BASE_URL || ""}/api/payment/failure`, {
              razorpay_order_id: order.id,
              razorpay_payment_id: err.metadata?.payment_id || null,
              error_code: err.code || null,
              error_description: err.description || null,
              error_reason: err.reason || null,
              error_source: err.source || null,
              error_step: err.step || null,
              failureReason,
              userEmail: email,
              amount: total,
              productId: "naavi-marketplace",
              productName: `Marketplace — ${cart.map((i) => i.name).join(", ")}`,
              billingMethod: "monthly",
              tier: cart.some((i) => (i.layer || "").toLowerCase() === "nano") ? "nano" : "micro",
              planTier: "standard",
            });
            window.dispatchEvent(new CustomEvent("naavi:payment-updated", { detail: { status: "failed" } }));
          } catch (postErr) {
            console.error("[error] Failed to report marketplace payment failure:", postErr);
          }
          setSubmitting(false);
          setPayError(`Payment failed: ${failureReason}. Please try again.`);
        });
        rzp.open();
      } catch (err) {
        console.error("Marketplace Razorpay Order error:", err);
        setSubmitting(false);
        setPayError(err?.response?.data?.error || err.message || "Order creation failed.");
      }
    });
  };

  return (
    <div className="checkout-page">
      <form
        className="chk-layout"
        onSubmit={(e) => {
          e.preventDefault();
          if (!submitting) handlePayClick();
        }}>
        <div className="chk-left">
          <h1 className="chk-title">Checkout</h1>
          <div className="chk-section">
            <div className="chk-section-lbl">
              Personal Details <span className="req-note">* All fields required</span>
            </div>
            <div className={`chk-field ${fieldErrors.fullName ? "field-error" : ""}`}>
              <label>
                Full Name <span className="req-star">*</span>
              </label>
              <input
                value={fullName}
                onChange={(e) => {
                  const val = e.target.value;
                  setFullName(val);
                  const res = validatePersonName(val, "Full name");
                  setFieldErrors((p) => ({ ...p, fullName: res.isValid ? "" : res.message }));
                }}
                onBlur={() => {
                  const res = validatePersonName(fullName, "Full name");
                  setFieldErrors((p) => ({ ...p, fullName: res.isValid ? "" : res.message }));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (!submitting) handlePayClick();
                  }
                }}
                placeholder="Your full name"
                className={fieldErrors.fullName ? "input-err" : ""}
              />
              {fieldErrors.fullName && <span className="err-msg">{fieldErrors.fullName}</span>}
            </div>
            <div className={`chk-field ${fieldErrors.email ? "field-error" : ""}`}>
              <label>
                Email Address <span className="req-star">*</span>
              </label>
              <input
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setFieldErrors((p) => ({ ...p, email: "" }));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (!submitting) handlePayClick();
                  }
                }}
                placeholder="your@email.com"
                className={fieldErrors.email ? "input-err" : ""}
              />
              {fieldErrors.email && <span className="err-msg">{fieldErrors.email}</span>}
            </div>
            <div className={`chk-field ${fieldErrors.phone ? "field-error" : ""}`}>
              <label>
                Phone Number <span className="req-star">*</span>
              </label>
              <div
                className={`chk-phone-input-group ${fieldErrors.phone ? "input-err" : ""}`}
                ref={phoneDropdownRef}
              >
                <div
                  className="chk-phone-trigger"
                  onClick={() => setPhoneCodeDropdownOpen((p) => !p)}
                  role="button"
                  tabIndex={0}
                  title="Click to select country calling code"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setPhoneCodeDropdownOpen((p) => !p);
                    }
                  }}
                >
                  <img
                    src={`https://flagcdn.com/w40/${currentPhoneCountry.isoCode.toLowerCase()}.png`}
                    alt={currentPhoneCountry.name}
                    className="chk-phone-flag"
                    onError={(e) => { e.target.style.display = "none"; }}
                  />
                  <span className="chk-phone-code">{currentPhoneCountry.code}</span>
                  <span className={`chk-phone-arrow ${phoneCodeDropdownOpen ? "open" : ""}`}>▼</span>
                </div>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => {
                    const val = sanitizePhoneInput(e.target.value, currentPhoneCountry.maxLength);
                    setPhone(val);
                    setFieldErrors((p) => ({ ...p, phone: "" }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (!submitting) handlePayClick();
                      return;
                    }
                    if (!isPhoneKeyAllowed(e, phone, currentPhoneCountry.maxLength)) {
                      e.preventDefault();
                    }
                  }}
                  onPaste={(e) => {
                    e.preventDefault();
                    const pasted = (e.clipboardData || window.clipboardData).getData("text") || "";
                    const target = e.target;
                    const start = target.selectionStart || 0;
                    const end = target.selectionEnd || 0;
                    const current = phone || "";
                    const merged = current.slice(0, start) + pasted + current.slice(end);
                    setPhone(sanitizePhoneInput(merged, currentPhoneCountry.maxLength));
                    setFieldErrors((p) => ({ ...p, phone: "" }));
                  }}
                  placeholder={currentPhoneCountry.placeholder}
                  className="chk-phone-input"
                />
                {phoneCodeDropdownOpen && (
                  <div className="chk-phone-dropdown" onClick={(e) => e.stopPropagation()}>
                    <div className="chk-phone-search-wrap">
                      <input
                        type="text"
                        className="chk-phone-search-input"
                        placeholder="Search country or code..."
                        value={phoneCodeSearch}
                        onChange={(e) => setPhoneCodeSearch(e.target.value)}
                        autoFocus
                      />
                      {phoneCodeSearch && (
                        <button
                          type="button"
                          className="chk-phone-search-clear"
                          onClick={() => setPhoneCodeSearch("")}
                        >
                          ✕
                        </button>
                      )}
                    </div>
                    <div className="chk-phone-list" role="listbox">
                      {filteredDialCodes.map((item) => (
                        <div
                          key={`${item.isoCode}-${item.code}`}
                          className={`chk-phone-item ${item.isoCode === selectedPhoneIso ? "active" : ""}`}
                          onClick={() => {
                            setSelectedPhoneIso(item.isoCode);
                            setPhone((prev) => sanitizePhoneInput(prev, item.maxLength));
                            setPhoneCodeDropdownOpen(false);
                            setPhoneCodeSearch("");
                          }}
                          role="option"
                          aria-selected={item.isoCode === selectedPhoneIso}
                        >
                          <img
                            src={`https://flagcdn.com/w40/${item.isoCode.toLowerCase()}.png`}
                            alt={item.name}
                            className="chk-phone-item-flag"
                            onError={(e) => { e.target.style.display = "none"; }}
                          />
                          <span className="chk-phone-item-name">{item.name}</span>
                          <span className="chk-phone-item-code">{item.code}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              {fieldErrors.phone && <span className="err-msg">{fieldErrors.phone}</span>}
            </div>

          </div>
          <div className="chk-section">
            <div className="chk-section-lbl">Schedule Session</div>
            <div className="chk-field">
              <label>Preferred Date</label>
              <ResponsiveDatePicker
                id="chk-pref-date"
                name="prefDate"
                value={prefDate}
                onChange={(e) => setPrefDate(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (!submitting) handlePayClick();
                  }
                }}
              />
            </div>
            <div className="chk-field">
              <label>Select Time Slot</label>
              <div className="time-slots">
                {TIME_SLOTS.map((t) => (
                  <div key={t} className={`time-slot ${timeSlot === t ? "active" : ""}`} onClick={() => setTimeSlot(t)}>
                    {t}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="chk-section">
            <div className="chk-section-lbl">Payment</div>
            <div className="rzp-pay-note" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, display: "block" }}>
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span style={{ lineHeight: 1.3 }}>
                {total <= 0
                  ? "Free Item — No payment required. Click below to confirm enrollment."
                  : "100% Secure Checkout via Razorpay. Choose Pay Button Below To Proceed."}
              </span>
            </div>
            {payError && <div className="rzp-pay-error">{payError}</div>}
          </div>
        </div>
        <div className="chk-right">
          <div className="order-summary">
            <div className="os-title">Order Summary</div>
            <div className="os-items">
              {cart.map((s) => (
                <div className="os-row" key={s._id}>
                  <span className="os-ico">{LAYER_ICON[s.layer?.toLowerCase() || "macro"]}</span>
                  <span className="os-name">{s.name}</span>
                  <span className="os-price">{getCostDisplay(s)}</span>
                </div>
              ))}
            </div>
            <div className="os-divider" />
            <div className="os-sum-row">
              <span>Subtotal</span>
              <span>₹{subtotal === 0 ? "0" : subtotal.toLocaleString("en-IN")}</span>
            </div>
            <div className="os-sum-row">
              <span>GST (18%)</span>
              <span>₹{tax === 0 ? "0" : tax.toLocaleString("en-IN")}</span>
            </div>
            <div className="os-sum-row os-total">
              <span>Total Payable</span>
              <span>₹{total === 0 ? "0" : total.toLocaleString("en-IN")}</span>
            </div>
            <button type="submit" className="os-pay-btn rzp-pay-btn" disabled={submitting}>
              {submitting ? (
                <span className="rzp-btn-inner">
                  <span className="rzp-mini-spinner" /> {total <= 0 ? "Enrolling…" : "Processing Payment…"}
                </span>
              ) : (
                <span className="rzp-btn-inner">{total <= 0 ? "Enroll for Free" : `Pay ₹${total.toLocaleString("en-IN")}`}</span>
              )}
            </button>
            <p className="rzp-secure-text">
              {total <= 0 ? "Instant confirmation & course access." : "100% Secure Encrypted Razorpay Checkout."}
            </p>
          </div>
        </div>
      </form>

    </div>
  );
};

// ─── Confirmed Page ───────────────────────────────────────────────────────────
const ConfirmedPage = ({ orderInfo, onBackToJourney }) => (
  <div className="confirmed-page">
    <div className="conf-card">
      <div className="conf-check"><SvgCheck size={32} color="#15803d" /></div>
      <h2 className="conf-title">Booking Confirmed!</h2>
      <p className="conf-sub">Your services have been booked successfully. You'll receive a confirmation email with session details and next steps.</p>
      <div className="conf-details">
        <div className="conf-row">
          <span>Order ID</span>
          <span className="conf-val">{orderInfo.orderId}</span>
        </div>
        <div className="conf-row">
          <span>Services Booked</span>
          <span className="conf-val">
            {orderInfo.itemCount} item{orderInfo.itemCount !== 1 ? "s" : ""}
          </span>
        </div>
        <div className="conf-row">
          <span>Amount Paid</span>
          <span className="conf-val">₹{orderInfo.total === 0 ? "0" : orderInfo.total.toLocaleString("en-IN")}</span>
        </div>
        <div className="conf-row">
          <span>Date</span>
          <span className="conf-val">{fmtDate(orderInfo.date)}</span>
        </div>
      </div>
      <button className="conf-back-btn" onClick={onBackToJourney}>
        ← Back to My Journey
      </button>
    </div>
  </div>
);

const getMarketplaceUserEmail = () => {
  try {
    const rawUser = localStorage.getItem("user");
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      const email = parsed?.user?.email || parsed?.email;
      if (email && typeof email === "string" && email.trim()) return email.trim().toLowerCase();
    }
  } catch (e) {}

  try {
    const rawLoginData = localStorage.getItem("loginData");
    if (rawLoginData) {
      const parsed = JSON.parse(rawLoginData);
      const email = parsed?.user?.email || parsed?.email;
      if (email && typeof email === "string" && email.trim()) return email.trim().toLowerCase();
    }
  } catch (e) {}

  try {
    const rawRedux = localStorage.getItem("redux");
    if (rawRedux) {
      const parsed = JSON.parse(rawRedux);
      const email = parsed?.loginData?.user?.email || parsed?.user?.email || parsed?.email;
      if (email && typeof email === "string" && email.trim()) return email.trim().toLowerCase();
    }
  } catch (e) {}

  const direct =
    localStorage.getItem("loginEmail") ||
    localStorage.getItem("userEmail") ||
    localStorage.getItem("email");
  if (direct && typeof direct === "string" && direct.trim()) {
    return direct.trim().toLowerCase();
  }

  return "guest@naaviverse.com";
};

const getCartStorageKey = (email) => {
  if (
    email &&
    typeof email === "string" &&
    email.trim() &&
    email.trim().toLowerCase() !== "guest@naaviverse.com"
  ) {
    return `naavi_marketplace_cart_${email.trim().toLowerCase()}`;
  }
  return "naavi_marketplace_cart_guest";
};

const loadCartForAccount = (email) => {
  try {
    const key = getCartStorageKey(email);
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } else if (key !== "naavi_marketplace_cart_guest") {
      // Legacy cart migration: assign to the active user and remove unkeyed legacy to avoid cross-user contamination
      const legacyRaw = localStorage.getItem("naavi_marketplace_cart");
      if (legacyRaw) {
        localStorage.removeItem("naavi_marketplace_cart");
        const parsed = JSON.parse(legacyRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          localStorage.setItem(key, JSON.stringify(parsed));
          return parsed;
        }
      }
    }
  } catch (e) {
    console.warn("Could not load cart for account:", email, e);
  }
  return [];
};

// ─── Main Component ───────────────────────────────────────────────────────────
const UserMarketplace = ({ onStepChange }) => {
  const location = useLocation();
  const navigate = useNavigate();

  const userEmail = getMarketplaceUserEmail();
  const userRaw = (() => {
    try {
      return JSON.parse(localStorage.getItem("user"));
    } catch {
      return null;
    }
  })();
  const userName =
    userRaw?.user?.displayName ||
    userRaw?.displayName ||
    userRaw?.user?.name ||
    userRaw?.name ||
    userRaw?.fullName ||
    localStorage.getItem("userName") ||
    "Student";
  const [activeStepId, setActiveStepId] = useState(() => {
    const fromState = location.state?.stepId;
    const fromStorage = localStorage.getItem("selectedStepId");
    if (fromState && MONGO_ID_RE.test(fromState)) return fromState;
    if (fromStorage && MONGO_ID_RE.test(fromStorage)) return fromStorage;
    return "";
  });
  const stepId = activeStepId;
  const pathId = localStorage.getItem("selectedPathId") || "default_path";
  const pathName = localStorage.getItem("selectedPathName") || "Career Path";
  const stepName = localStorage.getItem("selectedStepName") || "Learning Step";

  // Auto-resolve stepId from location state or active path if not set
  useEffect(() => {
    if (location.state?.stepId && MONGO_ID_RE.test(location.state.stepId)) {
      setActiveStepId(location.state.stepId);
      localStorage.setItem("selectedStepId", location.state.stepId);
    }
  }, [location.state?.stepId]);

  useEffect(() => {
    if (!activeStepId) {
      const storedPathId = localStorage.getItem("selectedPathId");
      if (storedPathId && MONGO_ID_RE.test(storedPathId)) {
        axios
          .get(`${API}/api/userpaths/steps?pathId=${storedPathId}`)
          .then((res) => {
            const steps = res?.data?.data?.steps || [];
            if (steps.length > 0 && steps[0]?._id) {
              const targetStep = steps[0];
              localStorage.setItem("selectedStepId", targetStep._id);
              if (targetStep.name || targetStep.macro_name) {
                localStorage.setItem("selectedStepName", targetStep.name || targetStep.macro_name);
              }
              setActiveStepId(targetStep._id);
            }
          })
          .catch((err) => console.warn("Could not auto-resolve step for path in marketplace:", err));
      }
    }
  }, [activeStepId]);

  // ── Component state ────────────────────────────────────────────────────────
  const [page, setPage] = useState("marketplace");
  const searchParams = new URLSearchParams(location.search);
  const urlLayer = searchParams.get("view") || searchParams.get("layer");

  const [unlockedLayers, setUnlockedLayers] = useState({
    macro: true,
    micro: location.state?.creditUnlocked?.micro || false,
    nano: location.state?.creditUnlocked?.nano || false,
  });

  const initialRequestedLayer = (
    urlLayer ||
    location.state?.defaultTab ||
    location.state?.view ||
    "macro"
  ).toLowerCase();

  const [activeLayer, setActiveLayer] = useState(
    ["macro", "micro", "nano"].includes(initialRequestedLayer) ? initialRequestedLayer : "macro"
  );

  const visibleLayerPills = LAYER_PILLS;

  const [activeCategory, setActiveCategory] = useState("all");
  const [searchQ, setSearchQ] = useState("");

  const [openDropdown, setOpenDropdown] = useState(null);
  const [currentUserEmail, setCurrentUserEmail] = useState(userEmail);
  const [cart, setCart] = useState(() => loadCartForAccount(userEmail));

  // If user account switches during session, re-synchronize cart state to that user's cart
  if (userEmail !== currentUserEmail) {
    setCurrentUserEmail(userEmail);
    setCart(loadCartForAccount(userEmail));
  }

  // Persist cart items whenever cart updates for the active account
  useEffect(() => {
    if (userEmail !== currentUserEmail) return;
    try {
      const key = getCartStorageKey(userEmail);
      localStorage.setItem(key, JSON.stringify(cart));
      window.dispatchEvent(new Event("naavi:cart-updated"));
    } catch (e) {
      console.warn("Could not save cart to storage:", e);
    }
  }, [cart, userEmail, currentUserEmail]);

  useEffect(() => {
    const handleCartSync = () => {
      try {
        const freshEmail = getMarketplaceUserEmail();
        const key = getCartStorageKey(freshEmail);
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setCart((current) => {
              if (JSON.stringify(current) !== JSON.stringify(parsed)) {
                return parsed;
              }
              return current;
            });
          }
        }
      } catch (e) {
        // ignore
      }
    };
    window.addEventListener("storage", handleCartSync);
    window.addEventListener("naavi:cart-updated", handleCartSync);
    return () => {
      window.removeEventListener("storage", handleCartSync);
      window.removeEventListener("naavi:cart-updated", handleCartSync);
    };
  }, [userEmail]);

  const [showCart, setShowCart] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [orderInfo, setOrderInfo] = useState(null);
  const [marketplaceFeedback, setMarketplaceFeedback] = useState({});
  const [exclusiveSuccessToast, setExclusiveSuccessToast] = useState(null);
  const [purchasedIds, setPurchasedIds] = useState(new Set());
  const trackedViewsRef = useRef(new Set());
  const dropdownRef = useRef(null);

  // ── Replacement & Assistance State ──
  const [replacementState, setReplacementState] = useState(() =>
    marketplaceReplacementService.getReplacementState(stepId, userEmail)
  );
  const [betterMatchModalOpen, setBetterMatchModalOpen] = useState(false);
  const [assistanceModalOpen, setAssistanceModalOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [selectedServiceForMatch, setSelectedServiceForMatch] = useState(null);
  const [assistanceTickets, setAssistanceTickets] = useState([]);
  const [escalatedServiceIds, setEscalatedServiceIds] = useState(() => new Set());

  useEffect(() => {
    const st = marketplaceReplacementService.getReplacementState(stepId, userEmail);
    const actualCount = Math.min(3, st.feedbackHistory?.length ?? st.count ?? 0);
    setReplacementState({
      ...st,
      count: actualCount,
    });
    setEscalatedServiceIds(new Set());
    marketplaceReplacementService.getUserAssistanceRequests(userEmail).then((res) => {
      setAssistanceTickets(res || []);
    });
  }, [stepId, userEmail]);

  // Hide mobile hamburger/menu button when Cart or Assistance is open
  useEffect(() => {
    const isCartOrAssistanceOpen = Boolean(showCart || chatDrawerOpen || page === "checkout");
    if (isCartOrAssistanceOpen) {
      document.body.classList.add("mkt-drawer-open");
    } else {
      document.body.classList.remove("mkt-drawer-open");
    }
    return () => {
      document.body.classList.remove("mkt-drawer-open");
    };
  }, [showCart, chatDrawerOpen, page]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const trackMarketplaceAnalytics = async (item, action, existingKey = null) => {
    if (!item?._id || !MONGO_ID_RE.test(String(item._id))) return;
    const idempotencyKey =
      existingKey ||
      (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `ui:${crypto.randomUUID()}`
        : `ui:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`);
    const body = {
      service_id: item._id,
      action,
      idempotencyKey,
    };
    const cfg = {
      headers: { "x-idempotency-key": idempotencyKey },
    };
    try {
      await axios.post(`${API}/api/marketplace/analytics`, body, cfg);
    } catch (err) {
      const status = err?.response?.status;
      if (!status || status >= 500) {
        try {
          await axios.post(`${API}/api/marketplace/analytics`, body, cfg);
          return;
        } catch (retryErr) {
          console.error("Marketplace analytics retry failed:", retryErr);
          return;
        }
      }
      console.error("Marketplace analytics update failed:", err);
    }
  };

  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    const ul = sp.get("view") || sp.get("layer");
    const requested = (ul || location.state?.view || location.state?.defaultTab || "").toLowerCase();
    if (requested) {
      if (requested === "macro" || unlockedLayers[requested]) {
        setActiveLayer(requested);
      } else {
        setActiveLayer("macro");
      }
    }
  }, [location.search, location.state?.view, location.state?.defaultTab, unlockedLayers]);

  // Check unlock status & credit balance for step layers (credits or active subscription)
  const [creditBalance, setCreditBalance] = useState(null);
  const [unlockingLayer, setUnlockingLayer] = useState("");
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [recHistory, setRecHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const refreshUnlockAndCredits = () => {
    if (!userEmail || userEmail === "guest@naaviverse.com" || !stepId) return;

    Promise.all([
      axios.get(`${API}/api/subscriptions/step-unlock/check`, {
        params: { email: userEmail, step_id: stepId },
      }),
      axios.get(`${API}/api/subscriptions/status`, {
        params: { email: userEmail },
      }),
    ])
      .then(([unlockRes, subRes]) => {
        const creditUnlocked = unlockRes.data?.unlocked || { micro: false, nano: false };
        const subData = subRes.data?.data;
        const isSubscribed = subData?.status === "active";
        const tier = subData?.tier;

        if (typeof subData?.vaultBalance === "number") {
          setCreditBalance(subData.vaultBalance);
        } else if (typeof subData?.credits === "number") {
          setCreditBalance(subData.credits);
        }

        const hasMicro = (isSubscribed && (tier === "micro" || tier === "nano")) || !!creditUnlocked.micro;
        const hasNano = (isSubscribed && tier === "nano") || !!creditUnlocked.nano;

        setUnlockedLayers({
          macro: true,
          micro: hasMicro,
          nano: hasNano,
        });
      })
      .catch((err) => {
        console.warn("Could not check unlock status in marketplace:", err);
      });
  };

  useEffect(() => {
    refreshUnlockAndCredits();
  }, [userEmail, stepId]);

  const handleUnlockWithCredits = async (layer) => {
    const cost = layer === "nano" ? 4 : 2;
    if (!window.confirm(`Unlock ${layer.toUpperCase()} view for this step using ${cost} Naavi credits?`)) return;
    setUnlockingLayer(layer);
    try {
      const res = await marketplaceApi.unlockStepWithCredits({
        stepId,
        layer,
        idempotencyKey: `unlock_${stepId}_${layer}_${Date.now()}`,
      });
      if (res?.status) {
        setUnlockedLayers((prev) => ({ ...prev, [layer]: true }));
        if (typeof res?.data?.remainingCredits === "number") {
          setCreditBalance(res.data.remainingCredits);
        }
        setActiveLayer(layer);
      } else {
        alert(res?.message || "Could not unlock layer with credits.");
      }
    } catch (err) {
      alert(marketplaceApi.extractErrorMessage(err, "Credit unlock failed."));
    } finally {
      setUnlockingLayer("");
    }
  };

  const handleOpenHistory = async () => {
    setShowHistoryModal(true);
    setHistoryLoading(true);
    try {
      const res = await marketplaceApi.getRecommendationHistory({ limit: 20 });
      setRecHistory(res?.data?.history || res?.data || []);
    } catch (err) {
      console.warn("Failed to load recommendation history:", err);
      setRecHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (location.state?.exclusiveSuccess) {
      setExclusiveSuccessToast({
        orderId: location.state.orderId || "",
        itemName: location.state.purchasedItem?.name || "Service",
      });
      setCart([]);
      const t = setTimeout(() => setExclusiveSuccessToast(null), 8000);
      return () => clearTimeout(t);
    }
  }, [location.state?.exclusiveSuccess, location.state?.orderId, location.state?.purchasedItem?.name]);

  useEffect(() => {
    const handleSuccess = (raw) => {
      try {
        const data = JSON.parse(raw);
        setExclusiveSuccessToast({ orderId: data.orderId || "", itemName: data.itemName || "Service" });
        setCart([]);
        localStorage.removeItem("naaviExclusiveSuccess");
        setTimeout(() => setExclusiveSuccessToast(null), 8000);
      } catch (e) {
        /* ignore */
      }
    };

    const onStorage = (e) => {
      if (e.key === "naaviExclusiveSuccess" && e.newValue) {
        handleSuccess(e.newValue);
      }
    };
    window.addEventListener("storage", onStorage);

    const interval = setInterval(() => {
      const raw = localStorage.getItem("naaviExclusiveSuccess");
      if (raw) {
        handleSuccess(raw);
      }
    }, 500);

    return () => {
      window.removeEventListener("storage", onStorage);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!userEmail) return;
    axios
      .get(`${API}/api/payment/user-purchases`, { params: { email: userEmail } })
      .then((res) => {
        const purchases = res.data?.purchases || [];
        setPurchasedIds(new Set(purchases.map((p) => p.productId)));
      })
      .catch((err) => console.error("Failed to load user purchases:", err));
  }, [userEmail]);

  // Fetch marketplace items from DB + P2/P4/P5 RAG recommendations for active step
  useEffect(() => {
    if (!stepId || !MONGO_ID_RE.test(stepId)) {
      setItems([]);
      return;
    }
    setLoading(true);
    const hasAuth = Boolean(localStorage.getItem("authToken"));
    Promise.allSettled([
      axios.get(`${API}/api/marketplace/step/${stepId}`, { params: { email: userEmail } }),
      hasAuth
        ? marketplaceApi.getStepRecommendations({
          stepId,
          stepTitle: stepName,
          layer: activeLayer,
          limit: 12,
        })
        : Promise.resolve(null),
    ])
      .then(([dbRes, ragRes]) => {
        const dbItems = dbRes.status === "fulfilled" ? dbRes.value?.data?.data || [] : [];
        const ragData = ragRes.status === "fulfilled" ? ragRes.value?.data : null;
        const ragItems = Array.isArray(ragData?.recommendations)
          ? ragData.recommendations.map((r) => ({
            ...r,
            _id: r.resourceId || r._id || r.id,
            name: r.title || r.name || r.role || "Recommended Resource",
            desc: r.description || r.goal || "",
            layer: r.layer || activeLayer,
            category: r.category || "resource",
            checkoutType: r.access_type === "External" || r.external_url ? "external" : "internal",
            websiteUrl: r.external_url || r.websiteUrl || "",
            naaviScore: r.naaviScore || r.score || undefined,
            whyRecommended: r.reasons || (r.explanation ? [r.explanation] : []),
          }))
          : [];

        const seen = new Set();
        const merged = [];
        [...ragItems, ...dbItems].forEach((it) => {
          const key = String(it._id || it.id || it.name || "");
          if (!key || seen.has(key)) return;
          seen.add(key);
          merged.push(it);
        });
        setItems(merged);
      })
      .catch((err) => {
        console.error("Marketplace fetch error:", err);
        setItems([]);
      })
      .finally(() => setLoading(false));
  }, [stepId, userEmail, activeLayer, stepName]);

  // New Filter state matching prompt requirements
  const [filterState, setFilterState] = useState({
    sort: "relevance",
    categories: [],
    minRating: 0,
    priceRange: "all",
    pathStrong: false,
  });

  const isCurrentViewUnlocked = useMemo(() => {
    if (activeLayer === "macro") return true;
    return !!unlockedLayers[activeLayer];
  }, [activeLayer, unlockedLayers]);

  // Filter & Sort Pipeline (Excluding rejected items)
  const categoryBaseItems = useMemo(() => {
    const q = searchQ.toLowerCase().trim();
    const rejectedSet = new Set((replacementState.rejectedItemIds || []).map((id) => String(id)));
    return items.filter((s) => {
      const sId = String(s._id || s.id || "");
      if (sId && rejectedSet.has(sId)) return false; // Exclude rejected items
      const itemLayer = String(s.layer || "macro").toLowerCase();
      const isLayerMatched = itemLayer === activeLayer.toLowerCase();
      const isSearchMatched =
        !q ||
        s.name?.toLowerCase().includes(q) ||
        s.partner_email?.toLowerCase().includes(q) ||
        s.goal?.toLowerCase().includes(q) ||
        s.role?.toLowerCase().includes(q);
      return isLayerMatched && isSearchMatched;
    });
  }, [items, activeLayer, searchQ, replacementState.rejectedItemIds]);

  // Apply Hard Filters → Score → Diversify → Sort order
  const filtered = useMemo(() => {
    let result = categoryBaseItems;

    // 1. Hard filters first (categories, minRating, priceRange, pathStrong)
    if (filterState.categories && filterState.categories.length > 0) {
      result = result.filter((s) => {
        const cat = String(s.cat || s.category || s.role || "").toLowerCase();
        return filterState.categories.some((c) => cat.includes(c.toLowerCase()));
      });
    }

    if (filterState.minRating > 0) {
      result = result.filter((s) => Number(getMarketplaceStarRating(s)) >= filterState.minRating);
    }

    if (filterState.priceRange === "free") {
      result = result.filter((s) => isFreeItem(s));
    } else if (filterState.priceRange === "paid") {
      result = result.filter((s) => !isFreeItem(s));
    } else if (filterState.priceRange === "under1000") {
      result = result.filter((s) => itemPrice(s) <= 1000);
    } else if (filterState.priceRange === "under10000") {
      result = result.filter((s) => itemPrice(s) <= 10000);
    }

    if (filterState.pathStrong) {
      result = result.filter((s) => {
        const pathVal = s.path ?? (s.score_breakdown?.pathStepMatch ? s.score_breakdown.pathStepMatch / 100 : 0.80);
        return pathVal >= 0.45;
      });
    }

    // Legacy Category filter fallback if set
    if (activeCategory !== "all") {
      result = result.filter((s) => getItemCategory(s) === activeCategory);
    }

    // 2. Compute naaviScore for filtered items
    const scored = result.map((s) => ({
      ...s,
      naaviScore: computeNaaviScore(s),
    }));

    // 3. Sort & Diversify
    if (filterState.sort === "relevance") {
      scored.sort((a, b) => b.naaviScore - a.naaviScore);
      let list = diversify(scored);
      if (replacementState.activeReplacementItem) {
        const activeId = String(replacementState.activeReplacementItem._id || replacementState.activeReplacementItem.id);
        const activeIdx = list.findIndex((i) => String(i._id || i.id) === activeId);
        if (activeIdx > 0) {
          const [activeItem] = list.splice(activeIdx, 1);
          list.unshift(activeItem);
        } else if (activeIdx === -1 && replacementState.activeReplacementItem.layer === activeLayer) {
          list.unshift(replacementState.activeReplacementItem);
        }
      }
      return list;
    } else if (filterState.sort === "price_asc") {
      scored.sort((a, b) => itemPrice(a) - itemPrice(b));
    } else if (filterState.sort === "price_desc") {
      scored.sort((a, b) => itemPrice(b) - itemPrice(a));
    } else if (filterState.sort === "rating_desc") {
      scored.sort((a, b) => Number(getMarketplaceStarRating(b)) - Number(getMarketplaceStarRating(a)));
    } else if (filterState.sort === "newest") {
      scored.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    }

    return scored;
  }, [categoryBaseItems, filterState, activeCategory, activeLayer, replacementState.activeReplacementItem]);

  // Compute category counts
  const categoryCounts = useMemo(() => {
    const counts = { all: categoryBaseItems.length };
    categoryBaseItems.forEach((item) => {
      const cat = String(item.cat || item.category || item.role || "University").toLowerCase();
      counts[cat] = (counts[cat] || 0) + 1;
    });
    return counts;
  }, [categoryBaseItems]);

  const hasActiveFilters =
    searchQ !== "" ||
    activeCategory !== "all" ||
    filterState.categories?.length > 0 ||
    filterState.sort !== "relevance" ||
    filterState.minRating > 0 ||
    filterState.priceRange !== "all" ||
    filterState.pathStrong;

  const clearAllFilters = () => {
    setSearchQ("");
    setActiveCategory("all");
    setFilterState({
      sort: "relevance",
      categories: [],
      minRating: 0,
      priceRange: "all",
      pathStrong: false,
    });
    setOpenDropdown(null);
  };

  useEffect(() => {
    filtered.forEach((item) => {
      if (!item?._id || !MONGO_ID_RE.test(String(item._id))) return;
      const key = `${activeLayer}:${activeCategory}:${item._id}`;
      if (trackedViewsRef.current.has(key)) return;
      trackedViewsRef.current.add(key);
      trackMarketplaceAnalytics(item, "view");
    });
  }, [filtered, activeLayer, activeCategory]);

  const toggleCart = (item) => {
    if (!item) return;
    const itemId = String(item._id || item.id || `custom-${item.name}`);
    const normalizedItem = {
      ...item,
      _id: itemId,
      id: itemId,
      name: item.name || "Marketplace Service",
      cost: item.cost !== undefined ? item.cost : "0",
      layer: item.layer || (String(item.category || item.role || "").toLowerCase().includes("mentor") ? "nano" : "micro"),
    };
    const alreadyIn = cart.some((s) => String(s._id || s.id) === itemId);
    setCart((prev) => (alreadyIn ? prev.filter((s) => String(s._id || s.id) !== itemId) : [...prev, normalizedItem]));
    if (!alreadyIn) {
      trackMarketplaceAnalytics(normalizedItem, "cart_addition");
      const layerLabel =
        normalizedItem.layer === "macro" ? "Macro" : normalizedItem.layer === "micro" ? "Micro" : normalizedItem.layer === "nano" ? "Nano" : "";
      logActivity({
        type: "market",
        title: `Added to cart: ${normalizedItem.name} (${layerLabel})`,
        desc: `User added "${normalizedItem.name}" from ${layerLabel} view to cart`,
        pathId: localStorage.getItem("selectedPathId") || "",
        pathName: localStorage.getItem("selectedPathName") || "",
        stepId: localStorage.getItem("selectedStepId") || "",
        stepName: localStorage.getItem("selectedStepName") || "",
        itemName: normalizedItem.name || "",
        itemCost: isFreeItem(normalizedItem) ? "Free" : `₹${Number(normalizedItem.cost).toLocaleString("en-IN")}`,
        status: "in_progress",
      });
    }
  };

  const handleCardView = (item) => {
    trackMarketplaceAnalytics(item, "click");
    if (item.checkoutType === "external") {
      logActivity({
        type: "market",
        title: `Redirect to External Site: ${item.name}`,
        desc: `User redirected to third-party website: ${item.websiteUrl}`,
        pathId: localStorage.getItem("selectedPathId") || "",
        pathName: localStorage.getItem("selectedPathName") || "",
        stepId: localStorage.getItem("selectedStepId") || "",
        stepName: localStorage.getItem("selectedStepName") || "",
        itemName: item.name || "",
        itemCost: getCostDisplay(item),
        status: "redirected",
      });
      return;
    }

    const layerLabel =
      item.layer === "macro"
        ? "Macro (Free Tools)"
        : item.layer === "micro"
          ? "Micro (Subscriptions)"
          : item.layer === "nano"
            ? "Nano (1-on-1 Sessions)"
            : item.layer || "";

    logActivity({
      type: "market",
      title: `Browsed ${layerLabel}: ${item.name}`,
      desc: `User viewed "${item.name}" in ${layerLabel} view`,
      pathId: localStorage.getItem("selectedPathId") || "",
      pathName: localStorage.getItem("selectedPathName") || "",
      stepId: localStorage.getItem("selectedStepId") || "",
      stepName: localStorage.getItem("selectedStepName") || "",
      itemName: item.name || "",
      itemCost: isFreeItem(item) ? "Free" : `₹${Number(item.cost).toLocaleString("en-IN")}`,
      status: "viewed",
    });
  };

  // ── Replacement & Assistance Handlers ──
  const handleFindBetterMatch = (service) => {
    setSelectedServiceForMatch(service);
    if (replacementState.count >= 3) {
      if (service?._id || service?.id) {
        const sId = String(service._id || service.id);
        setEscalatedServiceIds((prev) => new Set([...prev, sId]));
      }
      setAssistanceModalOpen(true);
    } else {
      setBetterMatchModalOpen(true);
    }
  };

  const handleRequestAssistance = (service) => {
    const targetService = service || filtered[0];
    setSelectedServiceForMatch(targetService);
    if (targetService?._id || targetService?.id) {
      const sId = String(targetService._id || targetService.id);
      setEscalatedServiceIds((prev) => new Set([...prev, sId]));
    }
    setAssistanceModalOpen(true);
  };

  const handleFindBetterMatchSubmit = async ({ reasons, message }) => {
    if (!selectedServiceForMatch) return;
    const res = await marketplaceReplacementService.submitReplacement({
      userEmail,
      userName,
      stepId,
      stepName,
      pathId,
      pathName,
      rejectedItem: selectedServiceForMatch,
      reasons,
      message,
      availableItems: items,
    });
    if (res?.status) {
      const updated = marketplaceReplacementService.getReplacementState(stepId, userEmail);
      setReplacementState({
        ...updated,
        count: res.replacementCount ?? updated.count,
        rejectedItemIds: res.rejectedItemIds ?? updated.rejectedItemIds,
        activeReplacementItem: res.replacementItem ?? updated.activeReplacementItem,
        whyRecommended: res.whyRecommended ?? updated.whyRecommended,
        feedbackHistory: res.feedbackHistory ?? updated.feedbackHistory,
      });
      logActivity({
        type: "market",
        title: `Requested Marketplace Replacement (${res.replacementCount || updated.count}/3)`,
        desc: `User rejected "${selectedServiceForMatch.name}". Reasons: ${reasons.join(", ")}`,
        pathId,
        pathName,
        stepId,
        stepName,
        itemName: selectedServiceForMatch.name,
        status: "replaced",
      });
    }
  };

  const handleAssistanceRequestSubmit = async ({ additionalNotes }) => {
    const prevHistory = (replacementState.feedbackHistory || []).map((f) => ({
      id: f.rejectedItemId,
      name: f.rejectedItemName,
      reasons: f.reasons,
    }));

    try {
      await marketplaceReplacementService.createAssistanceRequest({
        userEmail,
        userName,
        pathId,
        pathName,
        stepId,
        stepName,
        originalMarketplaceItemId: selectedServiceForMatch?._id || "original_item",
        originalItemName: selectedServiceForMatch?.name || "Marketplace Recommendation",
        reasons: replacementState.feedbackHistory?.flatMap((f) => f.reasons) || [],
        message: additionalNotes,
        previousRecommendations: prevHistory,
      });

      const userTickets = await marketplaceReplacementService.getUserAssistanceRequests(userEmail);
      setAssistanceTickets(userTickets);
      setChatDrawerOpen(true);
    } catch (err) {
      console.error("Failed to submit assistance request:", err);
      alert("Failed to submit assistance request. Please check your connection and try again.");
    }
  };

  const removeFromCart = (id) => {
    const targetId = String(id);
    setCart((prev) => prev.filter((s) => String(s._id || s.id) !== targetId));
  };
  const inCart = (id) => {
    const targetId = String(id);
    return cart.some((s) => String(s._id || s.id) === targetId);
  };

  const handleConfirm = (info) => {
    setPurchasedIds((prev) => {
      const next = new Set(prev);
      cart.forEach((c) => next.add(String(c._id || c.id)));
      return next;
    });
    const isMobile = typeof window !== "undefined" && window.innerWidth <= 768;
    navigate("/purchase/success", {
      replace: isMobile,
      state: {
        orderId: info.orderId,
        purchasedItem: info.item || null,
        studentEmail: info.studentEmail || "",
      },
    });
    setCart([]);
  };

  const currentPageKey = page === "marketplace" ? "marketplace" : page === "checkout" ? "checkout" : "confirmed";

  return (
    <div className="user-marketplace">
      <StepBar
        currentPage={currentPageKey}
        onStepChange={(key) => {
          if (key === "currentStep") {
            onStepChange && onStepChange("currentStep");
          } else if (key === "marketplace") setPage("marketplace");
        }}
      />

      {/* ── Success Banner ───────────────────────────────── */}
      {exclusiveSuccessToast && (
        <div className="mkt-toast-banner">
          <div className="mkt-toast-inner">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" /></svg>
            <div>
              <div className="mkt-toast-title">Marketplace Enrollment Successful!</div>
              <div className="mkt-toast-sub">
                <strong>{exclusiveSuccessToast.itemName}</strong> has been activated.
                {exclusiveSuccessToast.orderId && <> &nbsp;·&nbsp; Order: {exclusiveSuccessToast.orderId}</>}
              </div>
            </div>
          </div>
          <button className="mkt-toast-dismiss" onClick={() => setExclusiveSuccessToast(null)}>
            <SvgClose size={14} />
          </button>
        </div>
      )}

      {page === "marketplace" && (
        <div className="mkt-body">
          <div className="mkt-layout">
            <div className="mkt-main">
              {/* ── Top Bar: Search, Macro/Micro/Nano Toggle, Super Admin Assistance, Cart Button ────────── */}
              <div className="mkt-topbar">
                {/* Search Input */}
                <div className="mkt-sw">
                  <svg className="mkt-si-icon" viewBox="0 0 20 20" fill="none">
                    <circle cx="8.5" cy="8.5" r="5.25" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M13 13l3.2 3.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                  <input
                    className="mkt-si-input"
                    type="text"
                    placeholder="Search services, roles, partners..."
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                  />
                  {searchQ && (
                    <button className="mkt-si-clear" onClick={() => setSearchQ("")}>
                      <SvgClose size={14} />
                    </button>
                  )}
                </div>

                {/* Layer pills: Macro, Micro, Nano based on unlocked status */}
                <div className="vpills">
                  {visibleLayerPills.map(({ key, label }) => (
                    <button
                      key={key}
                      className={`vpill ${activeLayer === key ? "active" : ""}`}
                      onClick={() => {
                        setActiveLayer(key);
                        setActiveCategory("all");
                      }}
                    >
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                <div className="mkt-topbar-actions">
                  {creditBalance !== null && (
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "6px 12px",
                        borderRadius: 999,
                        background: "#eef2ff",
                        color: "#3730a3",
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                      title="Available Naavi Credits"
                    >
                      {creditBalance} Credits
                    </span>
                  )}

                  {!unlockedLayers.micro && stepId && (
                    <button
                      type="button"
                      className="mkt-assist-btn"
                      disabled={unlockingLayer === "micro"}
                      onClick={() => handleUnlockWithCredits("micro")}
                      title="Unlock Micro View for this step (2 Credits)"
                    >
                      <span>{unlockingLayer === "micro" ? "Unlocking..." : "Unlock Micro (2 Cr)"}</span>
                    </button>
                  )}

                  {!unlockedLayers.nano && stepId && (
                    <button
                      type="button"
                      className="mkt-assist-btn"
                      disabled={unlockingLayer === "nano"}
                      onClick={() => handleUnlockWithCredits("nano")}
                      title="Unlock Nano View for this step (4 Credits)"
                    >
                      <span>{unlockingLayer === "nano" ? "Unlocking..." : "Unlock Nano (4 Cr)"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="mkt-assist-btn"
                    onClick={handleOpenHistory}
                    title="View Marketplace Recommendation History"
                  >
                    <span>History</span>
                  </button>

                  {/* Super Admin Assistance Trigger Button */}
                  <button
                    type="button"
                    className="mkt-assist-btn"
                    onClick={() => setChatDrawerOpen(true)}
                    title="Super Admin Assistance & Live Chat"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                    <span>Assistance</span>
                    {assistanceTickets.length > 0 && (
                      <span className="assist-btn-badge">{assistanceTickets.length}</span>
                    )}
                  </button>

                  {/* Cart Button */}
                  <button className="cart-top-btn" onClick={() => setShowCart(true)}>
                    <svg className="cart-icon" viewBox="0 0 24 24" fill="none">
                      <path
                        d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <line x1="3" y1="6" x2="21" y2="6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                      <path d="M16 10a4 4 0 01-8 0" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <span>Cart</span>
                    {cart.length > 0 && <span className="cart-top-badge">{cart.length}</span>}
                  </button>
                </div>
              </div>

              {/* ── Max Replacements Reached Banner ── */}
              {replacementState.count >= 3 && (
                <div className="mkt-max-replacements-banner">
                  <div className="mmrb-left">
                    <span className="mmrb-icon">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b45309" strokeWidth="2.2">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      </svg>
                    </span>
                    <div>
                      <h4 className="mmrb-title">Still haven't found the right match?</h4>
                      <p className="mmrb-desc">
                        You've used your 3 recommendation changes for this step. Our team can review your custom requirement and help you find a tailored option.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* ── Sticky Filter Bar (<MarketplaceFilterBar />) ────────────────────────── */}
              <MarketplaceFilterBar
                filterState={filterState}
                onFilterChange={setFilterState}
                activeLayer={activeLayer}
                onLayerChange={setActiveLayer}
                categoryCounts={categoryCounts}
                totalResults={filtered.length}
                onClearFilters={clearAllFilters}
                hasActiveFilters={hasActiveFilters}
              />

              {/* ── Services Grid Section (<MarketplaceGrid />) ──────────────────────── */}
              <div className="services-container">
                {loading ? (
                  <div className="mkt-loading">
                    <div className="mkt-spinner" />
                    <p>Loading services…</p>
                  </div>
                ) : (
                  <MarketplaceGrid
                    services={filtered}
                    sortMode={filterState.sort}
                    inCart={inCart}
                    onToggleCart={toggleCart}
                    onCardView={handleCardView}
                    purchasedIds={Array.from(purchasedIds)}
                    replacementCount={replacementState.count}
                    whyRecommended={replacementState.whyRecommended}
                    onFindBetterMatch={handleFindBetterMatch}
                    onRequestAssistance={handleRequestAssistance}
                    escalatedIds={Array.from(escalatedServiceIds)}
                    activeReplacementId={
                      replacementState.activeReplacementItem
                        ? (replacementState.activeReplacementItem._id || replacementState.activeReplacementItem.id)
                        : (replacementState.count > 0 && filtered[0] ? (filtered[0]._id || filtered[0].id) : null)
                    }
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {page === "checkout" && (
        <div className="mkt-body">
          <CheckoutPage cart={cart} onConfirm={handleConfirm} onBack={() => setPage("marketplace")} />
        </div>
      )}

      {page === "confirmed" && orderInfo && (
        <div className="mkt-body">
          <ConfirmedPage orderInfo={orderInfo} onBackToJourney={() => onStepChange && onStepChange("myJourney")} />
        </div>
      )}

      {showCart && (
        <CartDrawer
          cart={cart}
          onRemove={removeFromCart}
          onClose={() => setShowCart(false)}
          onCheckout={() => {
            setShowCart(false);
            const externalItem = cart.find((item) => item.checkoutType === "external");
            if (externalItem) {
              const extSubtotal = itemPrice(externalItem);
              const extTax = Math.round(extSubtotal * 0.18);
              const extTotal = extSubtotal + extTax;
              const itemToPersist = {
                ...externalItem,
                subtotal: extSubtotal,
                tax: extTax,
                total: extTotal,
              };
              sessionStorage.setItem("naaviExclusiveItem", JSON.stringify(itemToPersist));
              sessionStorage.setItem("naaviExclusiveReturnPath", "/dashboard/users/Marketplace");
              localStorage.setItem("naaviExclusiveItemId", externalItem._id);
              window.open(`/naavi-exclusive/${externalItem.partnerId || ""}`, "_blank");
              return;
            }
            setPage("checkout");
          }}
        />
      )}

      {/* ── Better Match Refinement Dialog ── */}
      <FindBetterMatchModal
        isOpen={betterMatchModalOpen}
        onClose={() => setBetterMatchModalOpen(false)}
        service={selectedServiceForMatch}
        currentCount={replacementState.count}
        onSubmit={handleFindBetterMatchSubmit}
      />

      {/* ── Super Admin Assistance Escalation Dialog ── */}
      <AssistanceRequestModal
        isOpen={assistanceModalOpen}
        onClose={() => setAssistanceModalOpen(false)}
        service={selectedServiceForMatch}
        previousItems={replacementState.feedbackHistory?.map((f) => ({
          id: f.rejectedItemId,
          name: f.rejectedItemName,
        }))}
        onSubmit={handleAssistanceRequestSubmit}
      />

      {/* ── User ↔ Super Admin Chat Drawer ── */}
      <AssistanceChatDrawer
        isOpen={chatDrawerOpen}
        onClose={() => setChatDrawerOpen(false)}
        userEmail={userEmail}
        userName={userName}
        stepId={stepId}
        stepName={stepName}
        pathId={pathId}
        pathName={pathName}
        onAddToCart={toggleCart}
        onOpenCart={() => {
          setChatDrawerOpen(false);
          setShowCart(true);
        }}
        cartItems={cart}
        purchasedIds={Array.from(purchasedIds)}
      />
      {showHistoryModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1200,
            padding: 16,
          }}
          onClick={() => setShowHistoryModal(false)}
        >
          <div
            style={{
              background: "#ffffff",
              borderRadius: 16,
              maxWidth: 640,
              width: "100%",
              maxHeight: "80vh",
              overflowY: "auto",
              padding: 24,
              boxShadow: "0 20px 45px rgba(15, 23, 42, 0.18)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>Marketplace Recommendation History</h3>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                style={{ border: "none", background: "transparent", cursor: "pointer", padding: 4 }}
              >
                <SvgClose size={16} />
              </button>
            </div>
            {historyLoading ? (
              <div style={{ padding: "24px 0", color: "#64748b", fontSize: 14 }}>Loading history...</div>
            ) : recHistory.length === 0 ? (
              <div style={{ padding: "24px 0", color: "#64748b", fontSize: 14 }}>
                No past marketplace recommendation records found yet.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {recHistory.map((h, idx) => (
                  <div
                    key={h._id || idx}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      border: "1px solid #e2e8f0",
                      background: "#f8fafc",
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 14, color: "#1e293b" }}>
                      {h.stepTitle || h.resourceTitle || h.query || "Step Recommendation"}
                    </div>
                    <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
                      Layer: {String(h.layer || "macro").toUpperCase()} ·{" "}
                      {h.createdAt ? new Date(h.createdAt).toLocaleDateString() : "Recent"}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default UserMarketplace;
