import { useEffect, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import {
  IconBuilding,
  IconPackage,
  IconSearch,
  IconStar,
  IconUser,
  IconUsers,
  IconSparkles,
  IconRefresh,
  IconEye,
} from "./Icons";

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "");

const CATEGORIES = [
  { key: "mentors", label: "Mentors", Icon: IconUser, tag: "pill-coral" },
  { key: "vendors", label: "Vendors", Icon: IconPackage, tag: "pill-teal" },
  { key: "institutions", label: "Institutions", Icon: IconBuilding, tag: "pill-blue" },
  { key: "distributors", label: "Distributors", Icon: IconUsers, tag: "pill-lavender" },
];

// view: "macro" = free only, "micro"/"nano" = paid options shown
export const MOCK_DATA = {
  mentors: [],
  vendors: [],
  institutions: [],
  distributors: [],
};

export function getPriceForView(item, view) {
  if (view === "macro") return item.macro_price;
  if (view === "micro") return item.micro_price;
  return item.nano_price;
}

function getCtaLabel(category, view) {
  if (category === "mentors") {
    if (view === "macro") return "Get Free Tips";
    return "Book Session";
  }
  if (category === "institutions") {
    if (view === "macro") return "Explore Free";
    return "Learn More";
  }
  if (view === "macro") return "Access Free";
  return "Visit Platform";
}

function classifyMarketplaceItem(item) {
  if (!item) return "vendors";
  const explicitCategory = (item.category || "").toLowerCase().trim();
  if (CATEGORIES.some(category => category.key === explicitCategory)) return explicitCategory;

  // Map sub-categories from academic catalog
  if (explicitCategory.includes("mentor") || explicitCategory.includes("essay") || explicitCategory.includes("advising") || explicitCategory.includes("counsel") || explicitCategory.includes("portfolio")) return "mentors";
  if (explicitCategory.includes("institution") || explicitCategory.includes("visa") || explicitCategory.includes("university") || explicitCategory.includes("consular") || explicitCategory.includes("official_exam")) return "institutions";
  if (explicitCategory.includes("distributor") || explicitCategory.includes("free_educational") || explicitCategory.includes("community")) return "distributors";
  if (explicitCategory.includes("prep") || explicitCategory.includes("tutoring") || explicitCategory.includes("vendor") || explicitCategory.includes("course") || explicitCategory.includes("programming") || explicitCategory.includes("robotics")) return "vendors";

  const type = (item.type || item.provider_type || item.structure || "").toLowerCase();
  const name = (item.name || item.title || "").toLowerCase();
  if (type.includes("mentor") || type.includes("coach") || type.includes("expert") || type.includes("advisor") || type.includes("tutor") || type.includes("specialist") || type.includes("counselor") || type.trim() === "expert review") return "mentors";
  if (type.includes("course") || type.includes("platform") || type.includes("certification") || type.includes("bootcamp") || type.includes("prep") || type.includes("provider")) return "vendors";
  if (type.includes("youtube") || type.includes("docs") || type.includes("community") || type.includes("book") || type.includes("library") || type.includes("articles") || type.includes("github") || type.includes("publication") || type.includes("channel") || type.includes("guide")) return "distributors";
  if (type.includes("university") || type.includes("college") || type.includes("school") || type.includes("institute") || type.includes("academy") || type.includes("official_exam_body") || type.includes("consular")) return "institutions";
  if (name.includes("mentor") || name.includes("coach") || name.includes("counselor") || name.includes("advisor")) return "mentors";
  if (name.includes("youtube") || name.includes("docs") || name.includes("community") || name.includes("book") || name.includes("library") || name.includes("articles") || name.includes("github") || name.includes("publication") || name.includes("channel") || name.includes("guide")) return "distributors";
  if (name.includes("university") || name.includes("college") || name.includes("institute") || name.includes("board")) return "institutions";
  return "vendors";
}

function getSectionForView(view) {
  if (view === "macro") return "macro_free";
  if (view === "micro") return "micro_structured";
  return "nano_expert";
}

function RotateCwIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 4v6h-6" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </svg>
  );
}

function getViewMarketplaceItems(step, view, category) {
  if (!step) return [];

  const section = getSectionForView(view);

  // 1. Direct step.marketplace category lookup (strict view filtering — no cross-view fallback)
  if (step.marketplace && typeof step.marketplace === "object") {
    if (category && Array.isArray(step.marketplace[category]) && step.marketplace[category].length > 0) {
      const catList = step.marketplace[category];
      return catList.filter(item => item.section === section || item.view === view);
    }
  }

  // 2. Nested view marketplaces (e.g. macro_view.marketplace)
  let viewItems = [];
  const itemsFromViewMarketplace = (marketplace) => {
    if (Array.isArray(marketplace)) return marketplace;
    if (marketplace && typeof marketplace === "object") {
      if (category && Array.isArray(marketplace[category])) return marketplace[category];
      return Object.values(marketplace).flatMap(items => Array.isArray(items) ? items : []);
    }
    return [];
  };

  if (view === "macro" && step.macro_view?.marketplace) {
    viewItems = itemsFromViewMarketplace(step.macro_view.marketplace);
  } else if (view === "micro" && step.micro_view?.marketplace) {
    viewItems = itemsFromViewMarketplace(step.micro_view.marketplace);
  } else if (view === "nano" && step.nano_view?.marketplace) {
    viewItems = itemsFromViewMarketplace(step.nano_view.marketplace);
  }

  if (viewItems.length > 0) {
    if (category) {
      return viewItems.filter(item => classifyMarketplaceItem(item) === category);
    }
    return viewItems;
  }

  // 3. Section-specific array in step.marketplace (no cross-view fallback)
  if (step.marketplace && typeof step.marketplace === "object") {
    if (Array.isArray(step.marketplace[section]) && step.marketplace[section].length > 0) {
      const sItems = step.marketplace[section];
      if (category) {
        return sItems.filter(item => classifyMarketplaceItem(item) === category);
      }
      return sItems;
    }
    if (Array.isArray(step.marketplace.all_recommendations) && step.marketplace.all_recommendations.length > 0) {
      const viewMatched = step.marketplace.all_recommendations.filter(
        item => item.section === section || item.view === view
      );
      if (category) {
        return viewMatched.filter(item => classifyMarketplaceItem(item) === category);
      }
      return viewMatched;
    }
  }

  return [];
}


const CANONICAL_URLS = {
  "khan academy": "https://www.khanacademy.org",
  "coursera": "https://www.coursera.org",
  "edx": "https://www.edx.org",
  "udemy": "https://www.udemy.com",
  "mit opencourseware": "https://ocw.mit.edu",
  "mit": "https://web.mit.edu",
  "stanford online": "https://online.stanford.edu",
  "harvard online": "https://online-learning.harvard.edu",
  "nptel": "https://nptel.ac.in",
  "swayam": "https://swayam.gov.in",
  "freecodecamp": "https://www.freecodecamp.org",
  "codecademy": "https://www.codecademy.com",
  "leetcode": "https://leetcode.com",
  "hackerrank": "https://www.hackerrank.com",
  "github": "https://github.com",
  "kaggle": "https://www.kaggle.com",
  "youtube": "https://www.youtube.com",
  "ncert": "https://ncert.nic.in",
  "duolingo": "https://www.duolingo.com",
  "british council": "https://www.britishcouncil.org",
  "ielts": "https://www.ielts.org",
  "toefl": "https://www.ets.org/toefl",
  "gre": "https://www.ets.org/gre",
  "sat": "https://satsuite.collegeboard.org",
  "college board": "https://www.collegeboard.org",
  "linkedin learning": "https://www.linkedin.com/learning",
  "brilliant": "https://brilliant.org",
  "datacamp": "https://www.datacamp.com",
  "udacity": "https://www.udacity.com",
  "pluralsight": "https://www.pluralsight.com",
  "vellore institute of technology": "https://vit.ac.in",
  "vit": "https://vit.ac.in",
  "bits pilani": "https://www.bits-pilani.ac.in",
  "yale": "https://www.yale.edu",
  "oxford": "https://www.ox.ac.uk",
  "cambridge": "https://www.cam.ac.uk"
};

function resolveProviderUrl(item) {
  if (!item) return null;
  const rawUrl = item.url || item.source_url || item.website || item.link;
  if (rawUrl && (String(rawUrl).trim().startsWith("http://") || String(rawUrl).trim().startsWith("https://"))) {
    return String(rawUrl).trim();
  }
  return null;
}

function getSourceBadgeText(sourceType, datasetSource) {
  if (datasetSource === "groq" || sourceType === "generated") return "Groq AI Generated";
  if (sourceType === "dataset") {
    if (datasetSource === "s3") return "Dataset • S3 Directory";
    if (datasetSource === "local") return "Dataset • Local Excel";
    if (datasetSource === "mongodb") return "Dataset • MongoDB";
    return "Dataset";
  }
  if (sourceType === "external") return "External Verified";
  return "Groq AI Generated";
}

function getSourcePillClass(sourceType, datasetSource) {
  if (datasetSource === "groq" || sourceType === "generated") return "mp-src-pill mp-src-pill--groq";
  if (sourceType === "dataset") {
    return datasetSource === "s3" ? "mp-src-pill mp-src-pill--s3" : "mp-src-pill mp-src-pill--mongo";
  }
  if (sourceType === "external") return "mp-src-pill mp-src-pill--ext";
  return "mp-src-pill mp-src-pill--groq";
}

function formatDisplayPrice(item, view = "macro") {
  if (view === "macro") return "Free";
  const currencyPrefix = item.currency ? `${item.currency} ` : "₹";
  const normalizeNum = (val) => {
    const cleaned = String(val || "").replace(/\(currency unspecified\)/gi, "").trim();
    if (!cleaned) return "";
    if (/^\d[\d,.]*$/.test(cleaned)) {
      return Number(cleaned.replace(/,/g, "")) === 0 ? "Free" : `${currencyPrefix}${cleaned}`;
    }
    return cleaned;
  };

  const candidates = [item.costDisplay, item.cost_display, item.price, item.cost, item.discount];
  for (const c of candidates) {
    if (c !== undefined && c !== null && String(c).trim() !== "") {
      const formatted = normalizeNum(c);
      if (formatted && formatted.toLowerCase() !== "free") return formatted;
    }
  }
  return view === "micro" ? "2 Naavi Credits (Low-Cost)" : "4 Naavi Credits (1:1 Expert)";
}

function cleanUniqueWhy(item) {
  const candidates = [
    item.description,
    item.why,
    item.why_recommended,
    item.value,
    item.expected_outcomes,
    item.relevance_explanation,
    item.learningOutcome,
    item.explanation,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    let txt = String(raw).trim();
    txt = txt.replace(/\s*\(Source:[^)]+\)\.?/gi, "").trim();
    txt = txt.replace(/\s*Compatible with step layer and general eligibility\.?/gi, "").trim();
    if (txt && txt.length > 8) return txt;
  }
  return "";
}

function formatCardItem(item, sourceIndex, view, category, fromRecommendationCatalog = false) {
  if (!item) return null;
  const isGroq = item.dataset_source === "groq" || item.source_type === "generated";
  const hasExplicitDatasetSource = item.source_type === "dataset" || item.dataset_source === "s3" || item.dataset_source === "mongodb" || item.dataset_source === "local";
  const sourceType = item.source_type || (isGroq ? "generated" : (fromRecommendationCatalog && hasExplicitDatasetSource ? "dataset" : "generated"));
  const isGenerated = sourceType === "generated";
  const datasetSource = item.dataset_source || (isGenerated ? "groq" : null);
  const name = item.name || item.title || "Resource";
  const price = formatDisplayPrice(item, view);
  const url = isGenerated ? null : resolveProviderUrl(item);
  const why = cleanUniqueWhy(item);
  const next_step = Array.isArray(item.actionableSteps) && item.actionableSteps.length > 0
    ? item.actionableSteps.join(" • ")
    : (item.next_step || item.session_details || "");
  const catFallback = category === "mentors" ? "Mentor" : (category === "institutions" ? "Institution" : (category === "distributors" ? "Distributor" : "Vendor"));
  const rawRole = item.structure || item.type || item.provider_type || "";
  const role = isGenerated
    ? `Groq AI • ${catFallback}`
    : (rawRole && rawRole.toLowerCase() !== "resource" ? rawRole : catFallback);
  const tags = Array.isArray(item.tags) ? item.tags.slice(0, 4) : (Array.isArray(item.target_keywords) ? item.target_keywords.slice(0, 4) : []);
  const rating = isGenerated ? null : (item.rating ? String(item.rating) : null);
  const sessions = isGenerated ? null : (item.sessions || item.reviews_count || item.review_count || null);

  return {
    id: item.id || item.resourceId || item._id || null,
    sourceIndex,
    name: name,
    role: role,
    description: item.description || "",
    why: why,
    next_step: next_step,
    actionableSteps: Array.isArray(item.actionableSteps) ? item.actionableSteps : null,
    safetyNote: item.safetyNote || null,
    tags: tags,
    price: price,
    rating: rating,
    sessions: sessions,
    source_type: sourceType,
    dataset_source: datasetSource,
    sourceBadge: getSourceBadgeText(sourceType, datasetSource),
    sourcePillClass: getSourcePillClass(sourceType, datasetSource),
    verified: isGenerated ? false : Boolean(item.verified),
    avatar: name.split(" ").filter(Boolean).map(w => w[0]).join("").substring(0, 2).toUpperCase() || "NV",
    url: url,
    website: url,
    isRecommended: !isGenerated && (sourceType === "dataset" || Boolean(item.verified)),
    fromRecommendationCatalog,
    _raw: item,
  };
}

function getHistoryPillLabel(hi, total) {
  if (total <= 1) return "Current";
  if (total === 2) {
    return hi === 0 ? "Previous Best" : "Current Best";
  }
  if (hi === total - 1) return "Current Best";
  if (hi === total - 2) return "Previous Best";
  if (hi === 0) return "Original";
  return `Option ${hi + 1}`;
}

// Module-level cache so loaded Marketplace tabs stay cached across tab switches and page navigation
const GLOBAL_MARKETPLACE_CACHE = new Map();
const GLOBAL_DISPLAYED_IDS = new Map();

export default function Marketplace({ step, view, pathId, userInput, profile, onStepPatched }) {
  const [activeCategory, setActiveCategory] = useState("mentors");
  const [activeView, setActiveView] = useState(view || "macro");
  const [search, setSearch] = useState("");
  const [regeneratingItemKey, setRegeneratingItemKey] = useState("");
  const [regenError, setRegenError] = useState("");
  const [regenSuccess, setRegenSuccess] = useState("");
  // History: { [itemKey]: [ item0, item1, ... ] } — stores all versions (original + alts)
  const [generationHistory, setGenerationHistory] = useState({});
  // Which version pill is active per card: { [itemKey]: index }
  const [activeHistoryVersion, setActiveHistoryVersion] = useState({});

  // Asynchronous API fallback & loading state
  const [apiItems, setApiItems] = useState([]);
  const [apiLoading, setApiLoading] = useState(false);
  const [apiError, setApiError] = useState("");
  const [reloadTrigger, setReloadTrigger] = useState(0);
  const lastReloadTriggerRef = useRef(0);
  const apiCacheRef = useRef(GLOBAL_MARKETPLACE_CACHE);
  const pathDisplayedIdsRef = useRef(GLOBAL_DISPLAYED_IDS);
  const activePathScopeRef = useRef("");
  const [savedResourceKeys, setSavedResourceKeys] = useState(new Set());
  const [savingItemKey, setSavingItemKey] = useState("");
  const [retryingEmpty, setRetryingEmpty] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API}/api/saved-marketplace`)
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => {
        if (cancelled || !Array.isArray(list)) return;
        const keys = new Set(
          list.map((it) => `${(it.name || "").toLowerCase()}|${(it.category || "vendors").toLowerCase()}|${(it.view || "macro").toLowerCase()}`)
        );
        setSavedResourceKeys(keys);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  async function handleSaveMarketplaceItem(displayItem) {
    if (!displayItem?.name) return;
    const cat = (displayItem.category || currentCategory || "vendors").toLowerCase();
    const viewName = (activeView || "macro").toLowerCase();
    const key = `${displayItem.name.trim().toLowerCase()}|${cat}|${viewName}`;
    setSavingItemKey(key);
    try {
      const res = await fetch(`${API}/api/saved-marketplace`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: displayItem.name,
          type: displayItem.type || displayItem.role || "Resource",
          category: cat,
          view: viewName,
          why: displayItem.why || displayItem.description || "",
          next_step: displayItem.next_step || "",
          cost: displayItem.cost || (displayItem.price === "Free" ? "Free" : ""),
          price: displayItem.price || "",
          duration: displayItem.duration || "",
          value: displayItem.value || "",
          expected_outcomes: displayItem.expected_outcomes || "",
          session_details: displayItem.session_details || "",
          url: displayItem.url || "",
          tags: Array.isArray(displayItem.tags) ? displayItem.tags : [],
          step_title: step?.title || "",
          path_name: userInput?.goal || "",
          saved_by: userScope !== "anonymous" ? userScope : "Admin",
        }),
      });
      if (!res.ok) throw new Error("Failed to save marketplace resource");
      setSavedResourceKeys((prev) => new Set([...prev, key]));
      setRegenSuccess(`Saved "${displayItem.name}" to Saved Marketplace.`);
    } catch (err) {
      setRegenError(err.message || "Could not save resource.");
    } finally {
      setSavingItemKey("");
    }
  }

  // Synchronize view state if prop changes
  useEffect(() => {
    if (view && (view === "macro" || view === "micro" || view === "nano")) {
      setActiveView(view);
    }
  }, [view]);

  // Reset transient search/error on step change
  useEffect(() => {
    setSearch("");
    setRegenError("");
    setRegenSuccess("");
  }, [step?.id]);

  const contentCategory = userInput?.content_category || profile?.activeSegment || "academic";
  const subSegment = userInput?.sub_segment || profile?.subSegment || "";
  const userScope = profile?.email || userInput?.email || "anonymous";

  // Fetch dataset-backed recommendations from Node via Python bridge
  useEffect(() => {
    if (!step?.id) return;

    const targetPathId = pathId || "default";
    const pathScope = `${userScope}::${targetPathId}`;
    if (activePathScopeRef.current !== pathScope) {
      activePathScopeRef.current = pathScope;
      pathDisplayedIdsRef.current.clear();
      apiCacheRef.current.clear();
    }

    const currentStepKey = String(step.id);
    const excludeSet = new Set();
    for (const [otherStepKey, ids] of pathDisplayedIdsRef.current.entries()) {
      if (otherStepKey !== currentStepKey && Array.isArray(ids)) {
        ids.forEach((id) => {
          if (id) excludeSet.add(String(id));
        });
      }
    }
    const excludeIds = Array.from(excludeSet);
    const excludeParam = excludeIds.length > 0 ? `&exclude_ids=${encodeURIComponent(excludeIds.join(","))}` : "";

    const stepDescription = step.description || "";
    const stepSubject = step.subject || "";
    const stepCurriculum = step.curriculum || profile?.curriculum || "";
    const stepGrade = step.grade || profile?.grade || "";
    const stepStage = step.academic_stage || step.stage || "";
    const stepGoal = step.goal || userInput?.goal || "";

    const budgetParam = activeView === "macro" ? "free" : activeView === "micro" ? "low_cost" : "premium";
    const cacheKey = `${pathScope}:${currentStepKey}:${step.title || ""}:${stepDescription}:${stepSubject}:${stepCurriculum}:${stepGrade}:${stepStage}:${stepGoal}:${activeView}:${activeCategory}:${contentCategory}:${subSegment}:${budgetParam}:${excludeIds.join(",")}`;

    const isManualRetry = reloadTrigger !== lastReloadTriggerRef.current;
    if (isManualRetry) {
      lastReloadTriggerRef.current = reloadTrigger;
      apiCacheRef.current.delete(cacheKey);
    }

    if (!isManualRetry && apiCacheRef.current.has(cacheKey)) {
      setApiItems(apiCacheRef.current.get(cacheKey));
      setApiError("");
      setApiLoading(false);
      return;
    }

    const controller = new AbortController();
    setApiLoading(true);
    setApiError("");

    const params = new URLSearchParams();
    params.set("title", step.title || "");
    if (stepDescription) params.set("description", stepDescription);
    if (stepSubject) params.set("subject", stepSubject);
    if (stepCurriculum) params.set("curriculum", stepCurriculum);
    if (stepGrade) params.set("grade", stepGrade);
    if (stepStage) params.set("stage", stepStage);
    if (stepGoal) params.set("goal", stepGoal);
    params.set("view", activeView);
    params.set("budget_tier", budgetParam);
    params.set("content_category", contentCategory);
    if (activeCategory) params.set("category", activeCategory);
    if (subSegment) params.set("sub_segment", subSegment);
    if (excludeIds.length > 0) params.set("exclude_ids", excludeIds.join(","));

    fetch(`${API}/api/marketplace/recommendations/${encodeURIComponent(targetPathId)}/${encodeURIComponent(step.id)}?${params.toString()}`, {
      signal: controller.signal
    })
      .then(res => {
        if (!res.ok) throw new Error("Could not load recommendations");
        return res.json();
      })
      .then(data => {
        if (data && ["error", "timeout", "unavailable"].includes(String(data.status || "").toLowerCase())) {
          throw new Error(data.reason || "Unable to fetch marketplace recommendations.");
        }
        const list = Array.isArray(data.recommendations) ? data.recommendations : [];
        const displayedIds = list
          .map((it) => String(it?.id || it?.resourceId || "").trim())
          .filter(Boolean);
        pathDisplayedIdsRef.current.set(currentStepKey, displayedIds);
        apiCacheRef.current.set(cacheKey, list);
        setApiItems(list);
        setApiError("");
      })
      .catch(err => {
        if (err.name === "AbortError") return;
        console.warn("[Marketplace] API fetch notice:", err.message);
        setApiItems([]);
        setApiError(err.message || "Unable to fetch marketplace recommendations.");
      })
      .finally(() => {
        setApiLoading(false);
      });

    return () => controller.abort();
  }, [step?.id, step?.title, step?.description, step?.subject, step?.curriculum, step?.grade, step?.academic_stage, step?.stage, step?.goal, profile?.curriculum, profile?.grade, userInput?.goal, activeView, activeCategory, contentCategory, subSegment, reloadTrigger, pathId]);

  const availableCats = CATEGORIES;

  // Coerce category state to first available if activeCategory is not in the list
  const currentCategory = useMemo(() => {
    if (availableCats.some(c => c.key === activeCategory)) {
      return activeCategory;
    }
    return availableCats[0]?.key || "vendors";
  }, [availableCats, activeCategory]);

  const handleViewChange = (newView) => {
    setActiveView(newView);
    setSearch("");
    setRegenError("");
    setRegenSuccess("");
  };

  const items = useMemo(() => {
    const rawEmbedded = getViewMarketplaceItems(step, activeView, currentCategory);
    const filteredApi = apiItems
      .filter(item => item?.source_type !== "generated")
      .filter(item => classifyMarketplaceItem(item) === currentCategory);

    // Prefer dataset-backed/external API items over legacy embedded static items, deduplicating by ID/name
    const seen = new Set();
    const merged = [];
    for (const candidate of [...filteredApi, ...rawEmbedded]) {
      const key = String(candidate.id || candidate.resourceId || candidate._id || candidate.name || candidate.title || "").toLowerCase().trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(candidate);
    }

    const apiKeySet = new Set(
      filteredApi.map(it => String(it.id || it.resourceId || it._id || it.name || it.title || "").toLowerCase().trim())
    );
    const matchedDynamic = merged.map((item, sourceIndex) => {
      const itemKey = String(item.id || item.resourceId || item._id || item.name || item.title || "").toLowerCase().trim();
      const fromCatalog = apiKeySet.has(itemKey);
      return formatCardItem(item, sourceIndex, activeView, currentCategory, fromCatalog);
    });

    // Apply search filter
    return matchedDynamic.filter(item => {
      if (!item) return false;
      if (!search.trim()) return true;
      const hay = `${item.name} ${item.role} ${(item.tags || []).join(" ")} ${item.why} ${item.next_step}`.toLowerCase();
      return hay.includes(search.toLowerCase());
    });
  }, [step, currentCategory, activeView, search, apiItems]);

  const generatedItems = useMemo(() => {
    return apiItems
      .filter(item => item?.source_type === "generated")
      .map((item, idx) => formatCardItem(item, idx, activeView, "guidance"))
      .filter(item => {
        if (!item) return false;
        if (!search.trim()) return true;
        const hay = `${item.name} ${item.description} ${item.why} ${item.next_step}`.toLowerCase();
        return hay.includes(search.toLowerCase());
      });
  }, [apiItems, activeView, search]);

  const activeCat = CATEGORIES.find(c => c.key === currentCategory);

  const handleRetryOrGenerateEmpty = async () => {
    if (!step || retryingEmpty) return;
    setRetryingEmpty(true);
    setRegenError("");
    setRegenSuccess("");
    setApiError("");

    const categoryLabel = activeCat?.label || currentCategory;
    const targetPathId = pathId || "default";
    const budgetParam = activeView === "macro" ? "free" : activeView === "micro" ? "low_cost" : "premium";

    try {
      // 1. First retry fetching from database/catalog specifically for this category (preserve other tabs' cache)
      const stepPrefix = `${userScope}::${targetPathId}:${step.id}:`;
      const tabMarker = `:${activeView}:${currentCategory}:`;
      for (const k of Array.from(apiCacheRef.current.keys())) {
        if (k.startsWith(stepPrefix) && k.includes(tabMarker)) {
          apiCacheRef.current.delete(k);
        }
      }

      const params = new URLSearchParams();
      params.set("title", step.title || "");
      if (step.description) params.set("description", step.description);
      if (step.subject) params.set("subject", step.subject);
      if (step.curriculum || profile?.curriculum) params.set("curriculum", step.curriculum || profile?.curriculum);
      if (step.grade || profile?.grade) params.set("grade", step.grade || profile?.grade);
      if (step.goal || userInput?.goal) params.set("goal", step.goal || userInput?.goal);
      params.set("view", activeView);
      params.set("budget_tier", budgetParam);
      params.set("content_category", contentCategory);
      if (subSegment) params.set("sub_segment", subSegment);
      params.set("category", currentCategory);

      const recRes = await fetch(
        `${API}/api/marketplace/recommendations/${encodeURIComponent(targetPathId)}/${encodeURIComponent(step.id)}?${params.toString()}`
      );
      if (recRes.ok) {
        const recData = await recRes.json();
        const list = Array.isArray(recData.recommendations) ? recData.recommendations : [];
        const catMatches = list.filter(it => it?.source_type !== "generated" && classifyMarketplaceItem(it) === currentCategory);
        if (catMatches.length > 0) {
          const retryCacheKey = `${userScope}::${targetPathId}:${step.id}:${step.title || ""}:${step.description || ""}:${step.subject || ""}:${step.curriculum || profile?.curriculum || ""}:${step.grade || profile?.grade || ""}:${step.academic_stage || step.stage || ""}:${step.goal || userInput?.goal || ""}:${activeView}:${currentCategory}:${contentCategory}:${subSegment}:${budgetParam}:`;
          apiCacheRef.current.set(retryCacheKey, list);
          setApiItems(list);
          setRegenSuccess(`Loaded ${catMatches.length} ${categoryLabel} resource(s) from database.`);
          return;
        }
      }

      // 2. If database has 0 items for this category, generate 1-2 fresh category resources via patch-step
      const patchRes = await fetch(`${API}/api/path/patch-step`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step_id: step.id,
          field: "marketplace",
          instruction: `Add 2 authentic, step-relevant ${categoryLabel} recommendations for this ${activeView} step view. Return 2 distinct items.`,
          current_step: step,
          current_position: userInput?.current || "",
          target_goal: userInput?.goal || "",
          profile: profile || {},
          marketplace_section: getSectionForView(activeView),
          marketplace_category: currentCategory,
          content_category: userInput?.content_category || profile?.activeSegment || "",
          sub_segment: userInput?.sub_segment || profile?.subSegment || "",
        }),
      });
      if (!patchRes.ok) {
        const err = await patchRes.json().catch(() => null);
        throw new Error(err?.detail || `Could not generate ${categoryLabel} resources`);
      }
      const patchResult = await patchRes.json();
      if (patchResult.updated_step && onStepPatched) {
        onStepPatched(step.id, "__step__", patchResult.updated_step);
      }
      setRegenSuccess(`Generated fresh ${categoryLabel} resources for this step.`);
    } catch (err) {
      setRegenError(err.message || `Failed to load or generate ${categoryLabel} resources.`);
    } finally {
      setRetryingEmpty(false);
    }
  };

  const handleRegenerateMarketplaceItem = async (item) => {
    if (!step || regeneratingItemKey) return;
    const itemKey = `${activeView}_${currentCategory}_${item.sourceIndex}`;
    setRegeneratingItemKey(itemKey);
    setRegenError("");
    setRegenSuccess("");

    // Baseline: ensure the current card is recorded before generating next best
    const existingHistory = generationHistory[itemKey] && generationHistory[itemKey].length > 0
      ? generationHistory[itemKey]
      : [item];

    try {
      const categoryLabel = activeCat?.label || currentCategory;
      if (item.fromRecommendationCatalog) {
        const excludedIds = existingHistory
          .map(version => version?._raw?.resource_id || version?._raw?.id || version?.id)
          .filter(Boolean);
        const params = new URLSearchParams({
          title: step.title || "",
          stage: step.academic_stage || "",
          budget_tier: activeView === "macro" ? "low_cost" : "standard",
          category: currentCategory,
        });
        [...new Set(excludedIds)].forEach(id => params.append("exclude_resource_id", id));
        const response = await fetch(
          `${API}/api/marketplace/recommendations/${pathId || "default"}/${step.id}?${params.toString()}`
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.detail || "Could not load another catalog recommendation.");
        }

        const nextRaw = (data.recommendations || []).find(candidate =>
          !excludedIds.includes(candidate.resource_id || candidate.id)
        );
        if (!nextRaw) {
          throw new Error(`No more ${categoryLabel.toLowerCase()} options are available for this step.`);
        }

        const formattedNext = formatCardItem(
          nextRaw,
          item.sourceIndex,
          activeView,
          currentCategory,
          true
        );
        const nextHistory = [...existingHistory, formattedNext];
        setGenerationHistory(prev => ({ ...prev, [itemKey]: nextHistory }));
        setActiveHistoryVersion(prev => ({ ...prev, [itemKey]: nextHistory.length - 1 }));
        setSearch("");
        setRegenSuccess(`New next-best ${categoryLabel} option generated from the catalog.`);
        return;
      }

      const res = await fetch(`${API}/api/path/patch-step`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step_id: step.id,
          field: "marketplace",
          instruction: `Generate one next-best replacement for "${item.name}" in the ${categoryLabel} marketplace cards for this ${activeView} step view. Replace only this card with a fresh alternative that is more relevant and useful.`,
          current_step: step,
          current_position: userInput?.current || "",
          target_goal: userInput?.goal || "",
          profile: profile || {},
          marketplace_section: getSectionForView(activeView),
          marketplace_category: currentCategory,
          marketplace_item_index: item.sourceIndex,
          marketplace_item_name: item.name,
          content_category: userInput?.content_category || profile?.activeSegment || "",
          sub_segment: userInput?.sub_segment || profile?.subSegment || "",
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.detail || "Marketplace regeneration failed");
      }

      const patchResult = await res.json();
      if (patchResult.updated_step && onStepPatched) {
        onStepPatched(step.id, "__step__", patchResult.updated_step);
      }

      // Extract newly generated item from the patched step
      let formattedNew = null;
      if (patchResult.updated_step) {
        const freshRawItems = getViewMarketplaceItems(patchResult.updated_step, activeView, currentCategory);
        const freshRaw = freshRawItems[item.sourceIndex];
        if (freshRaw) {
          formattedNew = formatCardItem(freshRaw, item.sourceIndex, activeView, currentCategory);
        }
      }

      const nextHistory = formattedNew ? [...existingHistory, formattedNew] : existingHistory;

      setGenerationHistory(prev => ({
        ...prev,
        [itemKey]: nextHistory,
      }));

      // Focus on the newly generated best option
      setActiveHistoryVersion(prev => ({
        ...prev,
        [itemKey]: nextHistory.length - 1,
      }));

      setSearch("");
      setRegenSuccess(`New next-best ${categoryLabel} option generated! You can compare all versions using the pills.`);
    } catch (err) {
      setRegenError(err.message || "Marketplace regeneration failed. Please try again.");
    } finally {
      setRegeneratingItemKey("");
    }
  };

  const { recommendedItems, standardItems } = useMemo(() => {
    const recommended = [];
    const standard = [];

    items.forEach(item => {
      if (item.isRecommended) {
        recommended.push(item);
      } else {
        standard.push(item);
      }
    });

    return { recommendedItems: recommended, standardItems: standard };
  }, [items]);

  return (
    <div className="page">

      {/* Header */}
      <div className="mp-header">
        <h2 className="display-title" style={{ fontSize: 32 }}>Marketplace</h2>
        {step && (
          <p style={{ fontSize: 14, color: "var(--text2)", marginTop: 8, lineHeight: 1.6 }}>
            Resources for <strong>{step.title}</strong>
          </p>
        )}
      </div>

      {/* View tabs: macro / micro / nano */}
      <div className="mp-view-tabs">
        {[
          { key: "macro", label: "Free resources", desc: "No cost options" },
          { key: "micro", label: "Structured", desc: "Paid courses & tools" },
          { key: "nano", label: "Expert 1:1", desc: "Mentors & coaching" },
        ]
          .filter(v => !view || v.key === view)
          .map(v => (
            <button
              key={v.key}
              className={`mp-view-btn ${activeView === v.key ? "mp-view-btn--active" : ""}`}
              onClick={() => handleViewChange(v.key)}
            >
              <span className="mp-view-label">{v.label}</span>
              <span className="mp-view-desc">{v.desc}</span>
            </button>
          ))}
      </div>

      {/* Category tabs */}
      <div className="mp-cats">
        {availableCats.map(cat => (
          <button
            key={cat.key}
            className={`mp-cat-btn ${currentCategory === cat.key ? "mp-cat-btn--active" : ""}`}
            onClick={() => { setActiveCategory(cat.key); setSearch(""); setRegenError(""); setRegenSuccess(""); }}
          >
            <span className="mp-cat-icon"><cat.Icon size={16} /></span>
            <span>{cat.label}</span>
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="mp-search-row">
        <div className="mp-search-wrap">
          <IconSearch size={15} color="var(--text3)" />
          <input
            className="mp-search-input"
            placeholder={`Search ${activeCat?.label.toLowerCase()}...`}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>

      {(regenError || regenSuccess) && (
        <div className={`mp-regen-status ${regenError ? "error" : "success"}`}>
          {regenError || regenSuccess}
        </div>
      )}

      {/* Count */}
      <div className="section-label" style={{ marginBottom: 16 }}>
        {apiLoading ? "Searching..." : `${items.length} ${activeCat?.label.toLowerCase()} · ${activeView === "macro" ? "free options" : activeView === "micro" ? "structured options" : "expert options"}`}
      </div>

      {apiLoading && items.length === 0 && (
        <div className="mp-loading-card card">
          <div className="mp-spinner" />
          <div style={{ fontWeight: 600, color: "var(--text)", marginBottom: 6 }}>
            Searching verified academic resources...
          </div>
          <div style={{ fontSize: 13, color: "var(--text2)" }}>
            Checking official courseware, Bluebook tests, and accredited partners for {step?.title || "this step"}
          </div>
        </div>
      )}

      {apiError && !apiLoading && items.length === 0 && (
        <div className="mp-error-card card" role="alert">
          <div style={{ color: "#ef4444", fontWeight: 600, marginBottom: 8 }}>
            {apiError}
          </div>
          <button
            type="button"
            className="btn-primary"
            style={{ padding: "8px 18px", fontSize: 13, display: "inline-flex", alignItems: "center", gap: "6px" }}
            onClick={() => {
              apiCacheRef.current.clear();
              setApiError("");
              setReloadTrigger(c => c + 1);
            }}
          >
            <RotateCwIcon size={14} /> Retry Loading Marketplace
          </button>
        </div>
      )}

      {/* Recommended Section */}
      {recommendedItems.length > 0 && (
        <div className="mp-section" style={{ marginBottom: 28 }}>
          <div className="mp-section-title" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <IconSparkles size={16} color="var(--primary, #3b82f6)" /> Recommended for this Step
          </div>
          <div className="mp-recommended-grid">
            {recommendedItems.map((item, i) => {
              const itemKey = `${activeView}_${currentCategory}_${item.sourceIndex}`;
              const history = generationHistory[itemKey] || [];
              const hasHistory = history.length > 1;
              const activeVersion = activeHistoryVersion[itemKey];
              // Determine which item to display: if a previous version is selected, show it; otherwise show current
              const isViewingPrevious = hasHistory && typeof activeVersion === "number" && activeVersion < history.length - 1;
              const displayItem = isViewingPrevious ? history[activeVersion] : item;
              const price = displayItem.price;
              const isFree = price?.toLowerCase().includes("free") || price?.toLowerCase().includes("free");
              return (
                <div key={i} className="mp-card card card-clickable mp-card--recommended">
                  <div className="mp-card-badges-row">
                    <span className={displayItem.sourcePillClass || "mp-src-pill mp-src-pill--mongo"}>
                      {displayItem.sourceBadge}
                    </span>
                    <span className="mp-tier-pill">
                      {activeView === "macro" ? "Free Tier" : activeView === "micro" ? "Low-Cost Tier" : "1:1 Expert Tier"}
                    </span>
                  </div>

                  {/* ── History comparison pills ── */}
                  {hasHistory && (
                    <div className="mp-history-bar">
                      <div className="mp-history-label" style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                        <IconRefresh size={12} /> {history.length} Options Generated
                      </div>
                      <div className="mp-history-pills">
                        {history.map((h, hi) => {
                          const isSelected = (typeof activeVersion === "number" ? activeVersion : history.length - 1) === hi;
                          const isLatest = hi === history.length - 1;
                          return (
                            <button
                              key={hi}
                              className={`mp-history-pill ${isSelected ? "mp-history-pill--active" : ""} ${isLatest ? "mp-history-pill--latest" : ""}`}
                              onClick={() => setActiveHistoryVersion(prev => ({ ...prev, [itemKey]: hi }))}
                              type="button"
                            >
                              {getHistoryPillLabel(hi, history.length)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="mp-card-top">
                    <div className="mp-avatar">{displayItem.avatar}</div>
                    <div className="mp-card-info">
                      <div className="mp-card-name">{displayItem.name}</div>
                      <div className="mp-card-role">{displayItem.role}</div>
                    </div>
                  </div>

                  {displayItem.tags && displayItem.tags.length > 0 && (
                    <div className="mp-card-tags">
                      {displayItem.tags.map((t, j) => (
                        <span key={j} className={`pill ${["pill-teal", "pill-blue", "pill-lavender"][j % 3]}`}>{t}</span>
                      ))}
                    </div>
                  )}

                  <div className="mp-card-details">
                    {displayItem.why && (
                      <div className="mp-detail-row">
                        <span className="mp-detail-lbl">Why it fits</span>
                        <span className="mp-detail-val">{displayItem.why}</span>
                      </div>
                    )}
                    {displayItem.next_step && (
                      <div className="mp-detail-row">
                        <span className="mp-detail-lbl">Next Action</span>
                        <span className="mp-detail-val">{displayItem.next_step}</span>
                      </div>
                    )}
                  </div>

                  <div className="mp-card-bottom">
                    <div className="mp-card-rating">
                      {displayItem.rating && (
                        <>
                          <IconStar size={13} fill="var(--amber)" color="var(--amber)" />
                          <span>{displayItem.rating}</span>
                        </>
                      )}
                      {displayItem.sessions && <span className="mp-sessions">· {displayItem.sessions} sessions</span>}
                    </div>
                    <div className="mp-card-price-line">
                      <span className="mp-price-lbl">Investment</span>
                      <span className={`mp-card-price ${isFree ? "mp-price-free" : ""}`}>{price}</span>
                    </div>
                  </div>

                  {isViewingPrevious && (
                    <div className="mp-viewing-previous-badge" style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                      <IconEye size={13} /> Comparing with: <strong>{getHistoryPillLabel(activeVersion, history.length)}</strong>
                    </div>
                  )}

                  {displayItem.url ? (
                    <a
                      href={displayItem.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary mp-connect-btn"
                      style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "6px" }}
                    >
                      <span>{getCtaLabel(currentCategory, activeView)}</span>
                      <span style={{ fontSize: "14px" }}>↗</span>
                    </a>
                  ) : (
                    <span className="mp-no-url-note" style={{ fontSize: "12px", color: "#64748b", textAlign: "center", padding: "6px 0" }}>
                      No external provider link available
                    </span>
                  )}
                  <button
                    className="mp-card-regenerate-btn"
                    onClick={() => handleRegenerateMarketplaceItem(item)}
                    disabled={!!regeneratingItemKey || !step}
                    type="button"
                  >
                    <RotateCwIcon size={14} />
                    {regeneratingItemKey === `${activeView}_${currentCategory}_${item.sourceIndex}` ? "Generating..." : "Generate Next Best"}
                  </button>
                  {(() => {
                    const saveKey = `${(displayItem.name || "").trim().toLowerCase()}|${(displayItem.category || currentCategory || "vendors").toLowerCase()}|${activeView}`;
                    const isSaved = savedResourceKeys.has(saveKey);
                    return (
                      <button
                        type="button"
                        className={`mp-card-save-btn ${isSaved ? "is-saved" : ""}`}
                        onClick={() => handleSaveMarketplaceItem(displayItem)}
                        disabled={savingItemKey === saveKey}
                      >
                        {savingItemKey === saveKey ? "Saving..." : isSaved ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Check size={13} /> Saved in Library</span> : "Save Resource"}
                      </button>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Directory Section */}
      {standardItems.length > 0 && (
        <div className="mp-section">
          {recommendedItems.length > 0 && (
            <div className="mp-section-title" style={{ marginTop: 24 }}>All Providers</div>
          )}
          <div className="mp-grid">
            {standardItems.map((item, i) => {
              const itemKey = `${activeView}_${currentCategory}_${item.sourceIndex}`;
              const history = generationHistory[itemKey] || [];
              const hasHistory = history.length > 1;
              const activeVersion = activeHistoryVersion[itemKey];
              const isViewingPrevious = hasHistory && typeof activeVersion === "number" && activeVersion < history.length - 1;
              const displayItem = isViewingPrevious ? history[activeVersion] : item;
              const price = displayItem.price;
              const isFree = price?.toLowerCase().includes("free") || price?.toLowerCase().includes("free");
              return (
                <div key={i} className="mp-card card card-clickable">
                  <div className="mp-card-badges-row">
                    <span className={displayItem.sourcePillClass || "mp-src-pill mp-src-pill--mongo"}>
                      {displayItem.sourceBadge}
                    </span>
                    <span className="mp-tier-pill">
                      {activeView === "macro" ? "Free Tier" : activeView === "micro" ? "Low-Cost Tier" : "1:1 Expert Tier"}
                    </span>
                  </div>

                  {/* ── History comparison pills ── */}
                  {hasHistory && (
                    <div className="mp-history-bar">
                      <div className="mp-history-label" style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                        <IconRefresh size={12} /> {history.length} Options Generated
                      </div>
                      <div className="mp-history-pills">
                        {history.map((h, hi) => {
                          const isSelected = (typeof activeVersion === "number" ? activeVersion : history.length - 1) === hi;
                          const isLatest = hi === history.length - 1;
                          return (
                            <button
                              key={hi}
                              className={`mp-history-pill ${isSelected ? "mp-history-pill--active" : ""} ${isLatest ? "mp-history-pill--latest" : ""}`}
                              onClick={() => setActiveHistoryVersion(prev => ({ ...prev, [itemKey]: hi }))}
                              type="button"
                            >
                              {getHistoryPillLabel(hi, history.length)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="mp-card-top">
                    <div className="mp-avatar">{displayItem.avatar}</div>
                    <div className="mp-card-info">
                      <div className="mp-card-name">{displayItem.name}</div>
                      <div className="mp-card-role">{displayItem.role}</div>
                    </div>
                  </div>

                  {displayItem.tags && displayItem.tags.length > 0 && (
                    <div className="mp-card-tags">
                      {displayItem.tags.map((t, j) => (
                        <span key={j} className={`pill ${["pill-teal", "pill-blue", "pill-lavender"][j % 3]}`}>{t}</span>
                      ))}
                    </div>
                  )}

                  <div className="mp-card-bottom">
                    <div className="mp-card-rating">
                      {displayItem.rating && (
                        <>
                          <IconStar size={13} fill="var(--amber)" color="var(--amber)" />
                          <span>{displayItem.rating}</span>
                        </>
                      )}
                      {displayItem.sessions && <span className="mp-sessions">· {displayItem.sessions} sessions</span>}
                    </div>
                    <div className="mp-card-price-line">
                      <span className="mp-price-lbl">Investment</span>
                      <span className={`mp-card-price ${isFree ? "mp-price-free" : ""}`}>{price}</span>
                    </div>
                  </div>

                  {isViewingPrevious && (
                    <div className="mp-viewing-previous-badge" style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                      <IconEye size={13} /> Comparing with: <strong>{getHistoryPillLabel(activeVersion, history.length)}</strong>
                    </div>
                  )}

                  {displayItem.url ? (
                    <a
                      href={displayItem.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary mp-connect-btn"
                      style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "6px" }}
                    >
                      <span>{getCtaLabel(currentCategory, activeView)}</span>
                      <span style={{ fontSize: "14px" }}>↗</span>
                    </a>
                  ) : (
                    <span className="mp-no-url-note" style={{ fontSize: "12px", color: "#64748b", textAlign: "center", padding: "6px 0" }}>
                      No external provider link available
                    </span>
                  )}
                  <button
                    className="mp-card-regenerate-btn"
                    onClick={() => handleRegenerateMarketplaceItem(item)}
                    disabled={!!regeneratingItemKey || !step}
                    type="button"
                  >
                    <RotateCwIcon size={14} />
                    {regeneratingItemKey === `${activeView}_${currentCategory}_${item.sourceIndex}` ? "Generating..." : "Generate Next Best"}
                  </button>
                  {(() => {
                    const saveKey = `${(displayItem.name || "").trim().toLowerCase()}|${(displayItem.category || currentCategory || "vendors").toLowerCase()}|${activeView}`;
                    const isSaved = savedResourceKeys.has(saveKey);
                    return (
                      <button
                        type="button"
                        className={`mp-card-save-btn ${isSaved ? "is-saved" : ""}`}
                        onClick={() => handleSaveMarketplaceItem(displayItem)}
                        disabled={savingItemKey === saveKey}
                      >
                        {savingItemKey === saveKey ? "Saving..." : isSaved ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Check size={13} /> Saved in Library</span> : "Save Resource"}
                      </button>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {generatedItems.length > 0 && (
        <div className="mp-section" style={{ marginBottom: 28 }}>
          <div className="mp-section-title" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <IconSparkles size={16} color="var(--primary, #3b82f6)" /> Naavi AI-Generated Step Resources
          </div>
          <div className="mp-recommended-grid">
            {generatedItems.map((gItem, gi) => (
              <div key={gItem.id || gi} className="mp-card card mp-card--generated">
                <div className="mp-card-top">
                  <div className="mp-avatar">{gItem.avatar}</div>
                  <div className="mp-card-info">
                    <div className="mp-card-name">{gItem.name}</div>
                    <div className="mp-card-role">{gItem.role}</div>
                  </div>
                </div>
                {gItem.description && (
                  <p style={{ fontSize: 13, color: "var(--text2)", lineHeight: 1.5, margin: "8px 0" }}>
                    {gItem.description}
                  </p>
                )}
                <div className="mp-card-details">
                  {gItem.why && (
                    <div className="mp-detail-row">
                      <span className="mp-detail-lbl">Learning Outcome</span>
                      <span className="mp-detail-val">{gItem.why}</span>
                    </div>
                  )}
                  {gItem.next_step && (
                    <div className="mp-detail-row">
                      <span className="mp-detail-lbl">Actionable Steps</span>
                      <span className="mp-detail-val">{gItem.next_step}</span>
                    </div>
                  )}
                </div>
                {gItem.safetyNote && (
                  <div style={{ fontSize: 12, color: "#64748b", background: "#f8fafc", padding: "8px 10px", borderRadius: 8, marginTop: 8 }}>
                    {gItem.safetyNote}
                  </div>
                )}
                <div className="mp-card-bottom">
                  <div className="mp-card-rating">
                    <span className="pill pill-lavender" style={{ fontSize: "10px", marginRight: "6px" }}>{gItem.sourceBadge}</span>
                    <span style={{ fontSize: 11, color: "#64748b" }}>Naavi AI guidance · Not a third-party partner</span>
                  </div>
                  <div className="mp-card-price-line">
                    <span className="mp-price-lbl">Investment</span>
                    <span className={`mp-card-price ${gItem.price === "Free" ? "mp-price-free" : ""}`}>{gItem.price}</span>
                  </div>
                  {(() => {
                    const saveKey = `${(gItem.name || "").trim().toLowerCase()}|${(gItem.category || currentCategory || "vendors").toLowerCase()}|${activeView}`;
                    const isSaved = savedResourceKeys.has(saveKey);
                    return (
                      <button
                        type="button"
                        className={`mp-card-save-btn ${isSaved ? "is-saved" : ""}`}
                        onClick={() => handleSaveMarketplaceItem(gItem)}
                        disabled={savingItemKey === saveKey}
                      >
                        {savingItemKey === saveKey ? "Saving..." : isSaved ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Check size={13} /> Saved in Library</span> : "Save Resource"}
                      </button>
                    );
                  })()}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {items.length === 0 && generatedItems.length === 0 && !apiLoading && !apiError && (
        <div className="mp-empty card">
          <div className="mp-empty-icon"><IconSearch size={32} /></div>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>No {activeCat?.label} for this filter</div>
          <div style={{ fontSize: 13, color: "var(--text2)", marginBottom: 14 }}>
            Try selecting another category tab above (Mentors, Vendors, Institutions, Distributors) or switching between Free, Structured, and Expert 1:1 views.
          </div>
          <button
            type="button"
            className="btn-primary"
            style={{ padding: "8px 18px", fontSize: 13, display: "inline-flex", alignItems: "center", gap: "6px" }}
            disabled={retryingEmpty}
            onClick={handleRetryOrGenerateEmpty}
          >
            <RotateCwIcon size={14} /> {retryingEmpty ? `Loading / Generating ${activeCat?.label}...` : `Retry / Generate ${activeCat?.label}`}
          </button>
        </div>
      )}

      <style>{`
        .mp-loading-card, .mp-error-card { text-align: center; padding: 48px; margin-bottom: 24px; }
        .mp-spinner {
          margin: 0 auto 16px; width: 32px; height: 32px;
          border: 3px solid #cbd5e1; border-top-color: var(--accent);
          border-radius: 50%; animation: mp-spin 0.8s linear infinite;
        }
        @keyframes mp-spin {
          to { transform: rotate(360deg); }
        }
        .mp-header { margin-bottom: 24px; }

        /* ── History comparison bar ── */
        .mp-history-bar {
          display: flex;
          flex-direction: column;
          gap: 8px;
          padding: 10px 12px;
          background: linear-gradient(135deg, #f0f4ff, #f5f0ff);
          border: 1px solid rgba(99, 102, 241, 0.15);
          border-radius: 10px;
          margin-bottom: 4px;
        }
        .mp-history-label {
          font-size: 10px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: #6366f1;
        }
        .mp-history-pills {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }
        .mp-history-pill {
          padding: 5px 12px;
          border-radius: 20px;
          border: 1.5px solid var(--border);
          background: var(--bg2);
          font-size: 11px;
          font-weight: 600;
          font-family: var(--font-body);
          color: var(--text2);
          cursor: pointer;
          transition: all 0.2s;
        }
        .mp-history-pill:hover {
          border-color: #6366f1;
          color: #6366f1;
          background: #eef2ff;
        }
        .mp-history-pill--active {
          border-color: #6366f1;
          background: #6366f1;
          color: #fff;
        }
        .mp-history-pill--active:hover {
          background: #4f46e5;
          color: #fff;
        }
        .mp-history-pill--latest {
          border-color: var(--accent);
        }
        .mp-history-pill--latest.mp-history-pill--active {
          background: var(--accent);
          border-color: var(--accent);
          color: #fff;
        }
        .mp-viewing-previous-badge {
          font-size: 11px;
          font-weight: 600;
          color: #6366f1;
          background: #eef2ff;
          border: 1px solid rgba(99, 102, 241, 0.2);
          padding: 5px 10px;
          border-radius: 8px;
          text-align: center;
        }

        .mp-view-tabs {
          display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 18px;
          align-items: stretch;
        }
        .mp-view-btn {
          display: flex; flex-direction: column; gap: 2px;
          padding: 10px 18px; border-radius: var(--radius);
          border: 1.5px solid var(--border); background: var(--bg2);
          cursor: pointer; font-family: var(--font-body);
          text-align: left; transition: all 0.2s; flex: 1; min-width: 120px;
          margin: 0; box-sizing: border-box; outline: none;
          align-self: stretch;
        }
        .mp-view-btn:hover { border-color: var(--accent); }
        .mp-view-btn--active { border-color: var(--accent); background: var(--accent-soft); }
        .mp-view-label { font-size: 13px; font-weight: 600; color: var(--text); margin: 0; }
        .mp-view-btn--active .mp-view-label { color: var(--accent2); }
        .mp-view-desc { font-size: 11px; color: var(--text3); margin: 0; }

        .mp-cats {
          display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 20px;
        }
        .mp-cat-btn {
          display: flex; align-items: center; gap: 7px;
          padding: 10px 20px; border-radius: 30px;
          border: 1.5px solid var(--border); background: var(--bg2);
          font-family: var(--font-body); font-size: 14px; font-weight: 500;
          color: var(--text2); cursor: pointer; transition: all 0.2s;
        }
        .mp-cat-icon { display: flex; align-items: center; }
        .mp-cat-btn:hover { border-color: var(--accent); color: var(--accent); }
        .mp-cat-btn--active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent2); }

        .mp-search-row {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
          margin-bottom: 12px;
        }
        .mp-search-wrap {
          display: flex; align-items: center; gap: 10px;
          max-width: 400px; padding: 10px 14px;
          border: 1.5px solid var(--border); border-radius: var(--radius-sm);
          background: var(--bg2); transition: border-color 0.2s;
          flex: 1 1 280px;
        }
        .mp-search-wrap:focus-within { border-color: var(--accent); }
        .mp-search-input {
          border: none; outline: none; background: transparent;
          font-family: var(--font-body); font-size: 14px;
          color: var(--text); width: 100%;
        }
        .mp-search-input::placeholder { color: var(--text3); }

        .mp-card-regenerate-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          width: 100%;
          min-height: 40px;
          padding: 9px 14px;
          border-radius: var(--radius-sm);
          border: 1.5px solid var(--accent);
          background: #fff;
          color: var(--accent2);
          font-family: var(--font-body);
          font-size: 12.5px;
          font-weight: 700;
          cursor: pointer;
          transition: transform 0.16s, box-shadow 0.16s, opacity 0.16s;
          white-space: nowrap;
        }
        .mp-card-regenerate-btn svg { transition: transform 0.28s ease; }
        .mp-card-regenerate-btn:hover:not(:disabled) {
          background: var(--accent-soft);
          transform: translateY(-1px);
          box-shadow: 0 6px 14px rgba(44, 168, 82, 0.14);
        }
        .mp-card-regenerate-btn:hover:not(:disabled) svg { transform: rotate(60deg); }
        .mp-card-regenerate-btn:disabled {
          opacity: 0.65;
          cursor: not-allowed;
          transform: none;
          box-shadow: none;
        }
        .mp-card-save-btn {
          width: 100%;
          padding: 7px 12px;
          border-radius: 8px;
          border: 1px solid #cbd5e1;
          background: #ffffff;
          color: #334155;
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.16s ease;
          margin-top: 6px;
        }
        .mp-card-save-btn:hover:not(:disabled) {
          border-color: #16a34a;
          color: #15803d;
          background: #f0fdf4;
        }
        .mp-card-save-btn.is-saved {
          border-color: #86efac;
          background: #ecfdf5;
          color: #15803d;
        }
        .mp-card-badges-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .mp-src-pill {
          display: inline-flex;
          align-items: center;
          padding: 3px 10px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.02em;
        }
        .mp-src-pill--groq {
          background: #eef2ff;
          color: #4338ca;
          border: 1px solid #c7d2fe;
        }
        .mp-src-pill--mongo {
          background: #eff6ff;
          color: #1d4ed8;
          border: 1px solid #bfdbfe;
        }
        .mp-src-pill--s3 {
          background: #ecfdf5;
          color: #047857;
          border: 1px solid #a7f3d0;
        }
        .mp-src-pill--ext {
          background: #fffbeb;
          color: #b45309;
          border: 1px solid #fde68a;
        }
        .mp-tier-pill {
          font-size: 10.5px;
          font-weight: 600;
          color: #475569;
          background: #f1f5f9;
          padding: 3px 9px;
          border-radius: 999px;
        }
        .mp-regen-status {
          margin: 0 0 16px;
          padding: 9px 12px;
          border-radius: var(--radius-sm);
          font-size: 12.5px;
          font-weight: 600;
        }
        .mp-regen-status.success {
          color: var(--accent2);
          background: var(--green-soft);
          border: 1px solid rgba(44, 168, 82, 0.22);
        }
        .mp-regen-status.error {
          color: var(--red);
          background: var(--red-soft);
          border: 1px solid rgba(232, 49, 42, 0.22);
        }

        .mp-section-title {
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          color: var(--text3);
          letter-spacing: 0.08em;
          margin-bottom: 14px;
          margin-top: 10px;
        }

        .mp-recommended-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
          gap: 18px;
          margin-bottom: 24px;
        }

        .mp-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
          gap: 18px;
        }
        .mp-card { display: flex; flex-direction: column; gap: 14px; padding: 22px; }
        .mp-card--recommended {
          background: linear-gradient(135deg, #ffffff, #f2faf3);
          border: 1.5px solid var(--green);
          position: relative;
          box-shadow: 0 4px 12px rgba(44, 168, 82, 0.08);
        }
        .mp-card--recommended:hover {
          box-shadow: 0 6px 16px rgba(44, 168, 82, 0.15);
        }
        .mp-recommended-badge {
          position: absolute;
          top: 6px;
          right: 12px;
          font-size: 9px;
          font-weight: 700;
          color: var(--green);
          background: #e6f6ec;
          padding: 3px 8px;
          border-radius: 20px;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          z-index: 2;
        }
        .mp-card-details {
          font-size: 12px;
          line-height: 1.5;
          color: var(--text2);
          display: flex;
          flex-direction: column;
          gap: 6px;
          margin-top: 2px;
        }
        .mp-detail-row {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .mp-detail-lbl {
          font-size: 9px;
          font-weight: 700;
          text-transform: uppercase;
          color: var(--text3);
          letter-spacing: 0.04em;
        }
        .mp-detail-val {
          font-size: 12px;
          color: var(--text);
        }
        .mp-card-top { display: flex; align-items: center; gap: 14px; }
        .mp-avatar {
          width: 46px; height: 46px; border-radius: 12px;
          background: linear-gradient(135deg, var(--accent-soft), var(--blue-soft));
          color: var(--accent2); font-weight: 700; font-size: 14px;
          display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        }
        .mp-card-name { font-size: 15px; font-weight: 600; color: var(--text); }
        .mp-card-role { font-size: 12px; color: var(--text2); margin-top: 2px; line-height: 1.4; }
        .mp-card-tags { display: flex; flex-wrap: wrap; gap: 6px; min-height: 44px; align-content: flex-start; }
        .mp-card-bottom {
          display: flex; flex-direction: column; gap: 6px;
          padding-top: 10px; border-top: 1px solid var(--border);
          margin-top: auto;
        }
        .mp-card-rating { display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--text2); }
        .mp-sessions { color: var(--text3); }
        .mp-card-price-line { display: flex; align-items: center; justify-content: space-between; font-size: 13px; }
        .mp-price-lbl { color: var(--text3); font-size: 12px; font-weight: 500; }
        .mp-card-price { font-size: 13px; font-weight: 600; color: var(--accent2); }
        .mp-price-free { color: var(--accent); background: var(--green-soft); padding: 2px 8px; border-radius: 6px; }
        .mp-connect-btn { width: 100%; justify-content: center; padding: 11px; font-size: 14px; margin-top: 4px; }

        .mp-card-actions {
          display: flex;
          gap: 6px;
          margin-top: 10px;
          width: 100%;
        }
        .btn-action {
          flex: 1;
          padding: 8px 10px;
          border-radius: 6px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          font-family: var(--font-body);
          border: 1.5px solid var(--border);
          background: var(--bg3);
          color: var(--text2);
          transition: all 0.2s;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        .btn-action.enroll {
          background: var(--accent);
          color: white;
          border-color: var(--accent);
        }
        .btn-action.enroll:hover {
          background: var(--accent-hover);
        }
        .btn-action.save {
          background: var(--bg2);
          color: var(--text1);
        }
        .btn-action.save:hover {
          border-color: var(--accent);
        }
        .btn-action.not-relevant {
          background: transparent;
          color: var(--red);
          border-color: rgba(239, 68, 68, 0.2);
        }
        .btn-action.not-relevant:hover {
          background: rgba(239, 68, 68, 0.1);
          border-color: var(--red);
        }
        .btn-action.active {
          opacity: 0.6;
          pointer-events: none;
        }
        .mp-action-toast {
          margin-top: 8px;
          font-size: 11px;
          color: var(--accent);
          text-align: center;
          padding: 4px;
          background: var(--accent-soft);
          border-radius: 4px;
          width: 100%;
          box-sizing: border-box;
          animation: fadeIn 0.2s ease-in-out;
        }
        .mp-action-toast.error {
          color: var(--red);
          background: rgba(239, 68, 68, 0.1);
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-5px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .mp-empty { text-align: center; padding: 48px; }
        .mp-empty-icon { display: flex; justify-content: center; color: var(--text3); margin-bottom: 12px; }

        @media (max-width: 760px) {
          .mp-view-tabs,
          .mp-card-bottom,
          .mp-card-top,
          .mp-card-price-line,
          .mp-card-rating {
            flex-direction: column;
            align-items: stretch;
          }

          .btn-primary.mp-connect-btn,
          .mp-search-wrap,
          .mp-card-regenerate-btn {
            width: 100%;
          }

          .mp-header { margin-bottom: 16px; }
          .mp-header .display-title { font-size: 25px; }

          .mp-view-tabs,
          .mp-cats {
            flex-direction: row;
            flex-wrap: nowrap;
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
            scrollbar-width: none;
            padding-bottom: 3px;
          }
          .mp-view-tabs::-webkit-scrollbar,
          .mp-cats::-webkit-scrollbar { display: none; }

          .mp-view-btn {
            flex: 0 0 150px;
            min-width: 150px;
            padding: 9px 12px;
          }

          .mp-cat-btn {
            flex: 0 0 auto;
            width: auto;
            padding: 9px 14px;
            white-space: nowrap;
          }

          .mp-grid,
          .mp-recommended-grid {
            grid-template-columns: 1fr;
          }

          .mp-card {
            padding: 18px;
          }

          .mp-card-tag,
          .mp-card-tags {
            gap: 8px;
          }

          .mp-card-top {
            align-items: flex-start;
          }

          .mp-search-wrap {
            max-width: 100%;
          }
        }
      `}</style>
    </div>
  );
}
