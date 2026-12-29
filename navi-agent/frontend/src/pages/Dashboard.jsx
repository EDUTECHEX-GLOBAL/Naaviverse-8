import { useState, useEffect, useRef } from "react";
import './Dashboard.scss';
import {
  IconArrowRight, IconBrain, IconNavigation, IconRoute, IconCheck, IconEye, IconUser, IconSparkles,
} from "./Icons";

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8001" : "");

const LOADING_MSGS = [
  "Analyzing your profile...",
  "Building your roadmap...",
  "Refining milestones and checklists...",
  "Finding learning resources...",
  "Preparing final recommendations...",
  "Your career path is ready!",
];

const WORKFLOW_STEPS = [
  { key: "agent1", title: "Agent 1", message: "Creating pathway alternatives..." },
  { key: "agent2", title: "Agent 2", message: "Validating goals and readiness..." },
  { key: "agent3", title: "Agent 3", message: "Checking milestones and checklists..." },
  { key: "agent4", title: "Agent 4", message: "Checking learning resources..." },
  { key: "ready", title: "Path Ready", message: "Preparing final recommendations..." },
];

const STEP_COLORS = [
  { border: "#2CA852", bg: "#EEF9F1", text: "#1B6932", pill: "pill-teal" },
  { border: "#1D72F2", bg: "#E8F0FE", text: "#1A5DC8", pill: "pill-blue" },
  { border: "#EB4335", bg: "#FDF2F2", text: "#A8201A", pill: "pill-coral" },
  { border: "#F9B000", bg: "#FEF7E0", text: "#8A6000", pill: "pill-amber" },
];

import SegmentSelector from "../components/SegmentSelector";
import CategoryMismatchWarning from "../components/CategoryMismatchWarning";
import ObserverInspector from "../components/ObserverInspector";
import RouteSwitcher from "../components/RouteSwitcher";
import StudentProgressDashboard from "../components/StudentProgressDashboard";
import ReplanningPreviewModal from "../components/ReplanningPreviewModal";
import { analyzeCategoryConsistency } from "../utils/categoryConsistencyValidator";
import { cleanLocationText } from "../utils/textUtils";
import {
  SEGMENTS,
  SEGMENT_CONFIGS,
  getSegmentConfig,
  getDefaultSubSegment,
  getProfileKeyForSegment,
} from "../constants/segments";

function getSegmentKeyInProfile(segmentKey) {
  return getProfileKeyForSegment(segmentKey);
}

function getSegmentPositionAndGoal(profile, segmentKey) {
  if (!profile) return { current: "", goal: "" };

  const geo = profile.personalityGeography || {};
  const aca = profile.academics || {};
  const ps = profile.practicalSkills || {};
  const jc = profile.jobsCareers || {};
  const nac = profile.nonAcademicCounselling || {};

  const rawLocation = [geo.city, geo.state, geo.country].filter(Boolean).join(", ") || profile.city || profile.country || "";
  const locationStr = cleanLocationText(rawLocation);

  if (segmentKey === SEGMENTS.ACADEMICS) {
    const parts = [];
    if (aca.gradeLevel) parts.push(aca.gradeLevel);
    else if (aca.educationStage) parts.push(aca.educationStage);
    else if (profile.grade) parts.push(`Grade ${profile.grade}`);

    if (aca.academicStream) parts.push(`${aca.academicStream} Stream`);
    else if (profile.stream) parts.push(`${profile.stream} Stream`);

    if (aca.curriculum) parts.push(aca.curriculum);
    else if (profile.curriculum) parts.push(profile.curriculum);

    if (aca.schoolName || aca.schoolOrCollege || profile.school) parts.push(aca.schoolName || aca.schoolOrCollege || profile.school);
    if (locationStr) parts.push(locationStr);

    const current = cleanLocationText(parts.filter(Boolean).join(" • "));
    return { current, goal: "" };
  }

  if (segmentKey === SEGMENTS.PRACTICAL) {
    const parts = [];
    if (ps.targetSkill) parts.push(ps.targetSkill);
    if (ps.skillLevel) parts.push(`${ps.skillLevel} Level`);
    if (ps.learningMode) parts.push(ps.learningMode);
    if (locationStr) parts.push(locationStr);

    const current = cleanLocationText(parts.filter(Boolean).join(" • "));
    return { current, goal: "" };
  }

  if (segmentKey === SEGMENTS.JOBS_CAREERS) {
    const parts = [];
    if (jc.currentRole) parts.push(jc.currentRole);
    if (jc.yearsOfExperience) parts.push(`${jc.yearsOfExperience} Experience`);
    if (jc.industry) parts.push(jc.industry);
    if (locationStr) parts.push(locationStr);

    const current = cleanLocationText(parts.filter(Boolean).join(" • "));
    return { current, goal: "" };
  }

  if (segmentKey === SEGMENTS.NON_ACADEMIC_COUNSELLING) {
    const parts = [];
    if (nac.concernArea) parts.push(nac.concernArea);
    if (nac.currentChallenge) parts.push(nac.currentChallenge);
    if (locationStr) parts.push(locationStr);

    const current = cleanLocationText(parts.filter(Boolean).join(" • "));
    return { current, goal: "" };
  }

  return { current: "", goal: "" };
}

function getProfileValue(profile, key) {
  return profile?.[key]?.trim?.() || profile?.[key] || "Not provided";
}

function analyzeGoalParts(goalText) {
  if (!goalText || !goalText.trim()) {
    return {
      degreeType: "",
      program: "",
      university: "",
      country: "",
      missing: ["degreeType", "program", "university", "country"]
    };
  }

  // Split by bullet, pipe, comma, or newline — DO NOT split by standalone period to preserve Ph.D. or U.S.A.
  let rawParts = [];
  if (goalText.includes("•")) {
    rawParts = goalText.split(/\s*•\s*/).map(p => p.trim()).filter(Boolean);
  } else if (goalText.includes("|")) {
    rawParts = goalText.split(/\s*\|\s*/).map(p => p.trim()).filter(Boolean);
  } else if (goalText.includes(",")) {
    rawParts = goalText.split(/\s*,\s*/).map(p => p.trim()).filter(Boolean);
  } else {
    rawParts = goalText.split(/\s*[\n\r]+\s*/).map(p => p.trim()).filter(Boolean);
    if (rawParts.length <= 1) {
      // Fallback: split on multiple spaces or dash
      rawParts = goalText.split(/\s+-\s+|\s{2,}/).map(p => p.trim()).filter(Boolean);
    }
  }

  let degreeType = "";
  let program = "";
  let university = "";
  let country = "";

  const degreeKeywords = [
    "phd", "ph.d", "ph.d.", "doctorate", "doctoral", "doctor",
    "master's", "masters", "master", "m.s", "ms", "m.tech", "mtech", "mba", "m.sc", "msc",
    "bachelor's", "bachelors", "bachelor", "b.s", "bs", "b.tech", "btech", "b.sc", "bsc", "bba",
    "undergraduate", "graduate", "postgraduate", "associate", "associates", "diploma", "certificate", "transfer",
    "k-12", "grade 11-12", "ug", "pg"
  ];

  const countryKeywords = [
    "usa", "us", "uk", "united states", "united kingdom", "india", "canada",
    "germany", "australia", "singapore", "france", "japan", "switzerland",
    "netherlands", "sweden", "italy", "spain", "china", "hong kong", "ireland", "new zealand",
    "uae", "dubai", "finland", "norway", "denmark", "south korea", "korea",
    "ind", "can", "aus", "deu", "sgp", "fra", "jpn", "nld", "che", "swe", "esp", "ita", "chn", "hkg", "irl", "nzl"
  ];

  const universityKeywords = [
    "university", "college", "uni", "institute", "school", "tech", "iit",
    "mit", "yale", "stanford", "harvard", "oxford", "cambridge", "princeton",
    "columbia", "cornell", "caltech", "berkeley", "ucla", "nyu", "hec", "bits",
    "academy", "defence", "defense", "military", "naval", "navy", "army", "nda", "ima", "usna", "usma"
  ];

  const isDegreeType = (str) => {
    const raw = str.toLowerCase().trim();
    const clean = raw.replace(/[.\s']/g, "");
    return degreeKeywords.some(keyword => {
      const cleanKw = keyword.replace(/[.\s']/g, "");
      return clean === cleanKw || raw === keyword || raw.startsWith(keyword + " ") || raw.endsWith(" " + keyword);
    });
  };

  const isCountry = (str) => {
    const s = str.toLowerCase().trim();
    return countryKeywords.includes(s);
  };

  const isUniversity = (str) => {
    const s = str.toLowerCase().trim();
    return universityKeywords.some(keyword => s.includes(keyword));
  };

  const unassigned = [...rawParts];

  // 0. Extract country from parentheses if present (e.g. University of Toronto (Canada))
  const parenCountryMatch = goalText.match(/\(([^)]+)\)/);
  if (parenCountryMatch) {
    const candidateCountry = parenCountryMatch[1].trim().toLowerCase();
    if (countryKeywords.includes(candidateCountry)) {
      country = parenCountryMatch[1].trim();
      for (let i = 0; i < unassigned.length; i++) {
        unassigned[i] = unassigned[i].replace(/\s*\([^)]*\)/g, "").trim();
      }
    }
  }

  // 1. Identify Degree Type FIRST (so PhD, MBA, etc. are never swallowed by country or program)
  const degreeIdx = unassigned.findIndex(p => isDegreeType(p));
  if (degreeIdx !== -1) {
    degreeType = unassigned[degreeIdx];
    unassigned.splice(degreeIdx, 1);
  }

  // 2. Identify Country SECOND
  const countryIdx = unassigned.findIndex(p => isCountry(p));
  if (countryIdx !== -1) {
    country = unassigned[countryIdx];
    unassigned.splice(countryIdx, 1);
  }

  // 3. Identify University THIRD
  const uniIdx = unassigned.findIndex(p => isUniversity(p));
  if (uniIdx !== -1) {
    university = unassigned[uniIdx];
    unassigned.splice(uniIdx, 1);
  }

  // 4. Remaining goes to program or institution
  if (unassigned.length > 0) {
    if (!university && unassigned.length > 1) {
      program = unassigned[0];
      university = unassigned.slice(1).join(" ");
    } else {
      program = unassigned.join(" ");
    }
  }

  const missing = [];
  if (!degreeType) missing.push("degreeType");
  if (!program) missing.push("program");
  if (!university) missing.push("university");
  if (!country) missing.push("country");

  return { degreeType, program, university, country, missing };
}

function analyzeRefinement(text) {
  if (!text || !text.trim()) {
    return {
      isValid: false,
      message: "Please describe the changes you want to make to this pathway."
    };
  }

  const val = text.toLowerCase().trim();

  // Noise / irrelevant keywords/prompts check
  const noiseKeywords = [
    "tell me a story", "tell a story", "write a story", "write a poem", "write a song",
    "tell me a joke", "tell a joke", "joke", "weather", "capital of", "who is",
    "what is the meaning of life", "hi", "hello", "hey", "how are you", "what's up",
    "sing a song", "write code", "help me chat", "how are you doing"
  ];

  if (noiseKeywords.some(noise => val.includes(noise)) || val.length < 4) {
    return {
      isValid: false,
      message: "Information is not accurate or irrelevant. Please provide path-related refinement instructions."
    };
  }

  // Keywords that must be present to count as relevant refinement
  const validKeywords = [
    "step", "milestone", "path", "road", "course", "market", "description", "objective",
    "duration", "add", "change", "remove", "delete", "update", "make", "give", "focus",
    "study", "prep", "sat", "ielts", "act", "toefl", "exam", "career", "university",
    "college", "school", "curriculum", "grade", "subject", "class", "detail", "more",
    "resource", "mentor", "timeline", "month", "year", "academics", "score", "placement",
    "portfolio", "admission", "ielts", "gpa", "internship", "project",
    "increase", "expand", "extend", "reduce", "fewer", "nano", "micro", "macro",
    "vendor", "vendors", "institution", "distributor", "coach", "bootcamp",
    "certification", "platform", "milestone", "phase", "deeper", "longer", "shorter"
  ];

  const hasValidKeyword = validKeywords.some(kw => val.includes(kw));

  if (!hasValidKeyword) {
    return {
      isValid: false,
      message: "Information is not accurate or irrelevant. E.g. try: 'change step 1 description' or 'add more steps'."
    };
  }

  return {
    isValid: true,
    message: "Instruction looks good! Click Refine Pathway to apply changes."
  };
}

function parseSurgicalRefinement(prompt, steps) {
  if (!prompt || !steps || steps.length === 0) return null;

  const text = prompt.toLowerCase();

  // GUARD: Step-count change intents should NOT be handled surgically — they need full Agent 1 regeneration
  const isStepCountIntent = (
    /(?:increase|more|expand|extend|add|extra|additional|deeper|longer|reduce|fewer|less|decrease|shorten)\s*(?:step|milestone|phase)/i.test(text) ||
    /(?:step|milestone|phase)s?\s*(?:increase|more|expand|add|reduce|decrease)/i.test(text) ||
    /\d+\s*(?:step|milestone|phase)/i.test(text) && /(?:make|change|set|want|need|give)/i.test(text) ||
    /add\s+\d+\s+(?:more\s+)?(?:step|milestone|phase)/i.test(text) ||
    /(?:step|milestone|phase)s?\s+(?:to|=)\s*\d+/i.test(text)
  );
  if (isStepCountIntent) return null; // Let full refine agent handle this

  // Look for step/milestone/phase and number
  const stepMatch = text.match(/(?:step|milestone|phase)\s*(\d+)/i);
  if (!stepMatch) return null;

  const stepId = parseInt(stepMatch[1], 10);
  const targetStep = steps.find(s => s.id === stepId);
  if (!targetStep) return null;

  let field = null;
  let marketplaceSection = null;
  let marketplaceCategory = null;

  // ── PRIORITY 1: Marketplace / vendor keywords (must come before "macro" check
  //    because users often say "marketplace for the macro section" and the word
  //    "macro" appears as context, NOT as the target field).
  if (
    text.includes("marketplace") ||
    text.includes("vendor") ||
    text.includes("vendors") ||
    text.includes("market") ||
    text.includes("resource") ||
    text.includes("provider") ||
    text.includes("platform") ||
    text.includes("mentor") ||
    text.includes("bootcamp") ||
    text.includes("certification")
  ) {
    field = "marketplace";

    // Marketplace scope is explicit and deterministic. Category words describe
    // WHAT changes; macro/micro/nano words describe WHERE it changes.
    if (text.includes("mentor") || text.includes("coach") || text.includes("coaching")) {
      marketplaceCategory = "mentors";
    } else if (text.includes("institution") || text.includes("university") || text.includes("college") || text.includes("school")) {
      marketplaceCategory = "institutions";
    } else if (text.includes("distributor") || text.includes("youtube") || text.includes("book") || text.includes("docs") || text.includes("community")) {
      marketplaceCategory = "distributors";
    } else {
      marketplaceCategory = "vendors";
    }

    if (text.includes("nano") || text.includes("expert session")) {
      marketplaceSection = "nano_expert";
    } else if (text.includes("micro") || text.includes("paid") || text.includes("structured")) {
      marketplaceSection = "micro_structured";
    } else {
      marketplaceSection = "macro_free";
    }

    // ── PRIORITY 2: micro_steps (before generic "micro" check)
  } else if (
    text.includes("micro_steps") ||
    text.includes("micro steps") ||
    text.includes("micro-steps") ||
    text.includes("microstep") ||
    text.includes("checklist") ||
    text.includes("todo")
  ) {
    field = "micro_steps";

    // ── PRIORITY 3: micro_view (generic micro, but NOT marketplace context)
  } else if (
    text.includes("micro_view") ||
    text.includes("micro view") ||
    text.includes("micro-view") ||
    text.includes("microview") ||
    text.includes("micro")
  ) {
    field = "micro_view";

    // ── PRIORITY 4: macro_view — only when "macro" is clearly the target
  } else if (
    text.includes("macro_view") ||
    text.includes("macro view") ||
    text.includes("macro-view") ||
    text.includes("macro")
  ) {
    field = "macro_view";

  } else if (text.includes("nano")) {
    field = "nano_view";

  } else if (text.includes("description") || text.includes("desc")) {
    field = "description";

    // ── PRIORITY 5: remaining marketplace synonyms (course, link)
  } else if (
    text.includes("course") ||
    text.includes("link")
  ) {
    field = "marketplace";
  }

  if (!field) return null;

  return {
    stepId,
    field,
    targetStep,
    instruction: prompt,
    marketplaceSection,
    marketplaceCategory,
  };
}

function RotateCwIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 4v6h-6" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </svg>
  );
}

export default function Dashboard({ profile, pathData, userInput, initialCurrent = "", onPathGenerated, onStepClick, onGenerationStart, onProfileUpdated, selectedAltIdx, setSelectedAltIdx, onStepPatched }) {
  // PART 2: Category must be explicitly selected — no hardcoded default
  const [activeSegment, setActiveSegmentLocal] = useState(profile?.activeSegment || "");
  const [activeSubSegment, setActiveSubSegmentLocal] = useState(profile?.subSegment || "");

  // PART 4 & 5: Start empty, or populate from userInput if an existing roadmap is already active
  const [current, setCurrent] = useState(() => (pathData && userInput?.current ? cleanLocationText(userInput.current) : ""));
  const [goal, setGoal] = useState(() => (pathData && userInput?.goal ? cleanLocationText(userInput.goal) : ""));

  const [loading, setLoading] = useState(false);
  const [loadMsg, setLoadMsg] = useState("");
  const [error, setError] = useState("");
  const [activeStep, setActiveStep] = useState(null);
  const [refinePrompt, setRefinePrompt] = useState("");
  const [refineResult, setRefineResult] = useState(null);
  const [savingPath, setSavingPath] = useState(false);
  const [regeneratingAltIdx, setRegeneratingAltIdx] = useState(null);
  const [regeneratingStepId, setRegeneratingStepId] = useState(null);
  const [stepRegenError, setStepRegenError] = useState("");
  const [showObserverAudit, setShowObserverAudit] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [customAuditReport, setCustomAuditReport] = useState(null);
  const [customAuditKey, setCustomAuditKey] = useState(null);
  const [healedStepIds, setHealedStepIds] = useState(new Set());
  const [multiRouteData, setMultiRouteData] = useState(null);
  const [generatingMultiRoutes, setGeneratingMultiRoutes] = useState(false);
  const [showReplanModal, setShowReplanModal] = useState(false);
  const [activeReplanProposal, setActiveReplanProposal] = useState(null);
  const [replanDecisionEvent, setReplanDecisionEvent] = useState(null);

  const altIdx = (selectedAltIdx !== undefined && selectedAltIdx !== null && selectedAltIdx >= 0) ? selectedAltIdx : 0;
  const activePath = pathData?.alternatives
    ? (pathData.alternatives[altIdx] || pathData.alternatives[0] || null)
    : (pathData || null);
  const steps = activePath?.steps || [];
  const segmentConfig = getSegmentConfig(activeSegment) || { label: activeSegment || "Selected Category", shortLabel: activeSegment || "Category" };
  const selectedFocus = `${segmentConfig.label} - ${activeSubSegment || getDefaultSubSegment(activeSegment)}`;

  const handleFetchReplanProposal = async (proposalOverride = null) => {
    if (proposalOverride && proposalOverride.proposal_id) {
      setActiveReplanProposal(proposalOverride);
      setShowReplanModal(true);
      return;
    }
    const curPathId = activePath?._id || activePath?.db_id || activePath?.id || pathData?._id || pathData?.db_id || pathData?.id || "default_path";
    const curRouteType = activePath?.route_type || activePath?.selected_route_type || "standard_balanced";
    const destName = userInput?.goal || goal || activePath?.target_institution || "Target Degree";
    try {
      const res = await fetch(`${API}/api/student-progress/${curPathId}/summary`);
      if (res.ok) {
        const sumData = await res.json();
        if (sumData.replan_proposal) {
          setActiveReplanProposal(sumData.replan_proposal);
          setShowReplanModal(true);
          return;
        }
      }
      // Fallback / generate fresh detour preview using current active roadmap
      const repRes = await fetch(`${API}/api/path/replan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path_id: curPathId,
          trigger_type: "manual_student_request",
          trigger_rationale: "Student requested adaptive detour analysis",
          roadmap_data: activePath,
          active_route_type: curRouteType,
          destination_name: destName
        })
      });
      if (repRes.ok) {
        const prop = await repRes.json();
        setActiveReplanProposal(prop);
        setShowReplanModal(true);
      }
    } catch (e) {
      console.warn("Could not fetch replan proposal:", e);
    }
  };

  const handleApplyDetourRoadmap = (approvedProposal, approveRes) => {
    const newRm = approveRes?.data?.updated_roadmap || approveRes?.updated_roadmap || approvedProposal?.proposed_roadmap_data;
    if (newRm && Array.isArray(newRm.steps) && onPathGenerated && pathData) {
      const proposedRoute = approvedProposal?.proposed_route_type || newRm.selected_route_type || newRm.route_type || activePath?.route_type || "standard_balanced";
      const updatedPath = {
        ...activePath,
        ...newRm,
        _id: activePath?._id || pathData?._id,
        db_id: activePath?.db_id || pathData?.db_id,
        id: activePath?.id || pathData?.id,
        route_type: proposedRoute,
        selected_route_type: proposedRoute,
        option_name: proposedRoute === "standard_balanced"
          ? "Standard Balanced Track (Calibrated Detour)"
          : (activePath?.option_name || proposedRoute),
        steps: newRm.steps,
        total_steps: newRm.steps.length,
        total_duration: approvedProposal?.proposed_duration_display || newRm.total_duration || activePath?.total_duration,
        total_duration_months: newRm.total_duration_months || activePath?.total_duration_months,
        authoritative_duration_months: newRm.authoritative_duration_months || newRm.total_duration_months || activePath?.authoritative_duration_months,
        accuracy_score: approvedProposal?.observer_quality_score || activePath?.accuracy_score
      };

      if (pathData.alternatives) {
        const newAlts = [...pathData.alternatives];
        newAlts[altIdx] = updatedPath;
        onPathGenerated({ ...pathData, alternatives: newAlts }, userInput, true);
      } else {
        onPathGenerated(updatedPath, userInput, true);
      }
      setMultiRouteData((prev) => {
        if (!prev?.available_routes) return prev;
        const nextRoutes = { ...prev.available_routes };
        const targetKey = nextRoutes[proposedRoute] ? proposedRoute : (activePath?.route_type || proposedRoute);
        if (nextRoutes[targetKey]) {
          nextRoutes[targetKey] = {
            ...nextRoutes[targetKey],
            route_type: proposedRoute,
            steps: newRm.steps,
            duration_display: updatedPath.total_duration,
            duration_months: updatedPath.total_duration_months || nextRoutes[targetKey].duration_months,
            observer_score: updatedPath.accuracy_score || nextRoutes[targetKey].observer_score
          };
        }
        return { ...prev, available_routes: nextRoutes };
      });
      setActiveStep(null);
    }
    setActiveReplanProposal(null);
    setShowReplanModal(false);
    setReplanDecisionEvent({ type: "approved", proposal: approvedProposal, ts: Date.now() });
  };

  const handleActivityStatusUpdate = async (activityId, newStatus) => {
    const curPathId = activePath?._id || activePath?.db_id || activePath?.id || pathData?._id || pathData?.db_id || pathData?.id || "default_path";
    try {
      await fetch(`${API}/api/student-progress/activity/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path_id: curPathId,
          activity_id: String(activityId),
          status: newStatus,
          student_reported_outcome: `Status transitioned to ${newStatus}`
        })
      });
    } catch (err) {
      console.error("Activity progress update error:", err);
    }
  };

  const handleGenerateMultiRoutes = async () => {
    const cur = current || (userInput?.current || "") || activePath?.current_position || (profile?.current_grade ? `Grade ${profile.current_grade} CBSE` : "Grade 11 CBSE");
    const tgt = goal || (userInput?.goal || "") || activePath?.target_goal || "Bachelor in Computer Science";
    if (!cur && !tgt) return;
    try {
      setGeneratingMultiRoutes(true);
      const res = await fetch(`${API}/api/path/routes/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_position: cur || "Grade 11 CBSE",
          target_goal: tgt || "Bachelor in Computer Science",
          profile: profile || {},
          roadmap_data: activePath || null
        })
      });
      if (res.ok) {
        const data = await res.json();
        setMultiRouteData(data);
      }
    } catch (err) {
      console.error("[Dashboard] Generate Multi-Routes Error:", err);
    } finally {
      setGeneratingMultiRoutes(false);
    }
  };

  const handleSelectMultiRoute = async (routeType, routeOption) => {
    console.log("[Dashboard] Selected route alternative:", routeType, routeOption);
    const graphNodes = routeOption?.graph_data?.nodes || {};
    const order = routeOption?.graph_data?.topological_order || Object.keys(graphNodes);
    const extractedSteps = order.map(nid => graphNodes[nid]?.raw_data).filter(Boolean);
    const newSteps = (routeOption?.steps && routeOption.steps.length > 0)
      ? routeOption.steps
      : (extractedSteps.length > 0 ? extractedSteps : (activePath?.steps || []));

    const updatedPath = {
      ...activePath,
      option_name: routeOption?.route_title || routeOption?.route_name || routeType,
      route_type: routeType,
      steps: newSteps,
      total_duration: routeOption?.duration_display || (routeOption?.duration_months ? `${routeOption.duration_months} months` : activePath?.total_duration),
      accuracy_score: routeOption?.observer_score || 94,
      total_steps: newSteps.length,
      financial_cost_display: routeOption?.financial_cost_display
    };

    if (onPathGenerated && pathData) {
      if (pathData.alternatives) {
        const newAlts = [...pathData.alternatives];
        newAlts[selectedAltIdx] = updatedPath;
        onPathGenerated({ ...pathData, alternatives: newAlts }, userInput, true);
      } else {
        onPathGenerated(updatedPath, userInput, true);
      }
    }

    try {
      const userEmail = sessionStorage.getItem("nv_session") || "anonymous@naavi.com";
      fetch(`${API}/api/path/routes/select`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          student_email: typeof userEmail === "string" ? userEmail.replace(/^"|"$/g, "") : "anonymous@naavi.com",
          path_id: activePath?._id || activePath?.id || null,
          selected_route_type: routeType,
          route_option: routeOption,
          all_route_options: multiRouteData?.available_routes || {}
        })
      }).catch(e => console.warn("[Dashboard] Background route select sync notice:", e));
    } catch { }
  };

  const handleReAudit = async () => {
    if (!activePath) return;
    try {
      setAuditLoading(true);
      const res = await fetch(`${API}/api/observer/observe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roadmap_data: activePath,
          current_position: current || (userInput?.current || ""),
          target_goal: goal || (userInput?.goal || ""),
          profile: profile || {},
          category: activeSegment,
          sub_segment: activeSubSegment,
        }),
      });
      if (res.ok) {
        const auditData = await res.json();
        setCustomAuditReport(auditData);
        setCustomAuditKey(`${activePath?._id || activePath?.id || selectedAltIdx}`);
        setShowObserverAudit(true);
      }
    } catch (auditErr) {
      console.error("[Dashboard] Observer Audit Error:", auditErr);
    } finally {
      setAuditLoading(false);
    }
  };

  const handleApplyAuditCorrections = async (singleIssue = null) => {
    if (!activePath) return;
    try {
      setAuditLoading(true);
      const payload = {
        roadmap_data: activePath,
        current_position: current || (userInput?.current || ""),
        target_goal: goal || (userInput?.goal || ""),
        profile: profile || {},
        category: activeSegment || "academic",
        sub_segment: activeSubSegment,
      };
      if (singleIssue) {
        payload.single_issue = singleIssue;
      } else {
        const curReport = customAuditReport || activePath?.observer_evaluation || activePath?.observer_report || {};
        if (curReport.issues || curReport.warnings) {
          payload.issues = [...(curReport.issues || []), ...(curReport.warnings || [])];
        }
      }

      const res = await fetch(`${API}/api/observer/heal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const data = await res.json();
        const repaired = data.repaired_roadmap;
        const newObs = data.observer_evaluation;

        // Track healed step IDs
        setHealedStepIds(prev => {
          const next = new Set(prev);
          if (singleIssue?.step_id) next.add(Number(singleIssue.step_id));
          if (data.healed_step_ids) {
            data.healed_step_ids.forEach(id => next.add(Number(id)));
          }
          if (data.actions_taken) {
            data.actions_taken.forEach(act => {
              if (typeof act === "string") {
                const match = act.match(/Step\s+(\d+)/i);
                if (match) next.add(Number(match[1]));
              }
            });
          }
          return next;
        });

        setCustomAuditReport(newObs);
        setCustomAuditKey(`${activePath?._id || activePath?.id || selectedAltIdx}-${Date.now()}`);

        if (onPathGenerated && pathData) {
          if (pathData.alternatives) {
            const newAlts = [...pathData.alternatives];
            newAlts[selectedAltIdx] = repaired;
            onPathGenerated({ ...pathData, alternatives: newAlts }, userInput);
          } else {
            onPathGenerated(repaired, userInput);
          }
        }
      }
    } catch (err) {
      console.error("[Dashboard] Apply Audit Corrections Error:", err);
    } finally {
      setAuditLoading(false);
    }
  };

  const handleApplyUniquenessRepair = async () => {
    if (!activePath) return;
    try {
      setAuditLoading(true);
      const res = await fetch(`${API}/api/path/uniqueness/repair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roadmap_data: activePath })
      });
      if (res.ok) {
        const data = await res.json();
        const repaired = data.repaired_roadmap;
        const uniqReport = data.uniqueness_report;

        // Re-audit with observer agent
        const obsRes = await fetch(`${API}/api/observer/observe`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roadmap_data: repaired,
            current_position: current || (userInput?.current || ""),
            target_goal: goal || (userInput?.goal || ""),
            profile: profile || {},
            category: activeSegment,
            sub_segment: activeSubSegment,
          }),
        });
        if (obsRes.ok) {
          const obsData = await obsRes.json();
          obsData.uniqueness_report = uniqReport;
          repaired.observer_evaluation = obsData;
          repaired.observer_report = obsData;
          repaired.accuracy_score = obsData.overall_quality_score;
          repaired.accuracy_label = obsData.status_label;
          setCustomAuditReport(obsData);
        } else {
          repaired.uniqueness_report = uniqReport;
          setCustomAuditReport(prev => ({ ...(prev || {}), uniqueness_report: uniqReport }));
        }

        // Track healed steps from uniqueness repair
        setHealedStepIds(prev => {
          const next = new Set(prev);
          (uniqReport?.candidate_pairs || []).forEach(p => {
            if (p.retained_task_id) next.add(Number(p.retained_task_id));
            if (p.task_a_id) {
              const num = Number(String(p.task_a_id).replace(/\D/g, ""));
              if (num) next.add(num);
            }
          });
          (uniqReport?.historical_resolved_duplicates || []).forEach(p => {
            if (p.retained_task_id) next.add(Number(p.retained_task_id));
            if (p.task_a_id) {
              const num = Number(String(p.task_a_id).replace(/\D/g, ""));
              if (num) next.add(num);
            }
          });
          (uniqReport?.description_defects || []).forEach(d => {
            if (d.numeric_id) next.add(Number(d.numeric_id));
          });
          return next;
        });

        setCustomAuditKey(`${activePath?._id || activePath?.id || selectedAltIdx}-${Date.now()}`);

        if (onPathGenerated && pathData) {
          if (pathData.alternatives) {
            const newAlts = [...pathData.alternatives];
            newAlts[selectedAltIdx] = repaired;
            onPathGenerated({ ...pathData, alternatives: newAlts }, userInput);
          } else {
            onPathGenerated(repaired, userInput);
          }
        }
      }
    } catch (err) {
      console.error("[Dashboard] Apply Uniqueness Repair Error:", err);
    } finally {
      setAuditLoading(false);
    }
  };

  // Sync segment & autofill initial inputs from profile on mount
  useEffect(() => {
    if (profile?.activeSegment && !activeSegment) {
      setActiveSegmentLocal(profile.activeSegment);
    }
    if (profile?.subSegment && !activeSubSegment) {
      setActiveSubSegmentLocal(profile.subSegment);
    }
    if (pathData && userInput) {
      if (userInput.current && !current) setCurrent(cleanLocationText(userInput.current));
      if (userInput.goal && !goal) setGoal(cleanLocationText(userInput.goal));
    } else if (profile && !current) {
      const targetSeg = activeSegment || profile.activeSegment || SEGMENTS.ACADEMICS;
      const autofill = getSegmentPositionAndGoal(profile, targetSeg);
      if (autofill.current) setCurrent(cleanLocationText(autofill.current));
      if (autofill.goal) setGoal(cleanLocationText(autofill.goal));
    }
  }, [profile, pathData, userInput]);

  // Auto-generate alternative routes (Speed, Budget, Honors) when active pathway is loaded
  useEffect(() => {
    if (activePath && !multiRouteData && !generatingMultiRoutes) {
      handleGenerateMultiRoutes();
    }
  }, [activePath ? (activePath._id || activePath.id || activePath.path_title || activePath.total_steps || "active") : null]);

  const handleSegmentChange = async (newSegment, defaultSub) => {
    setActiveSegmentLocal(newSegment);
    const sub = defaultSub || getDefaultSubSegment(newSegment);
    setActiveSubSegmentLocal(sub);

    // Autofill Current Position and Goal from Student Signals for this category
    const autofill = getSegmentPositionAndGoal(profile, newSegment);
    if (autofill.current) setCurrent(cleanLocationText(autofill.current));
    if (autofill.goal) setGoal(cleanLocationText(autofill.goal));

    // Clear existing path when category changes
    if (onPathGenerated) {
      onPathGenerated(null, { current: cleanLocationText(autofill.current || current), goal: cleanLocationText(autofill.goal || goal), content_category: newSegment, sub_segment: sub });
    }

    if (profile && onProfileUpdated) {
      const updatedProfile = {
        ...profile,
        activeSegment: newSegment,
        subSegment: defaultSub || getDefaultSubSegment(newSegment),
      };
      onProfileUpdated(updatedProfile);
      if (profile.email) {
        try {
          await fetch(`${API}/api/profile`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(updatedProfile),
          });
        } catch (err) {
          console.warn("Failed to persist segment change to backend:", err);
        }
      }
    }
  };

  const handleSubSegmentChange = async (newSub) => {
    setActiveSubSegmentLocal(newSub);
    if (onPathGenerated && userInput) {
      onPathGenerated(pathData, { ...userInput, sub_segment: newSub });
    }
    if (profile && onProfileUpdated) {
      const updatedProfile = {
        ...profile,
        subSegment: newSub,
      };
      onProfileUpdated(updatedProfile);
      if (profile.email) {
        try {
          await fetch(`${API}/api/profile`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(updatedProfile),
          });
        } catch (err) {
          console.warn("Failed to persist subsegment to backend:", err);
        }
      }
    }
  };

  const [allowCrossCategory, setAllowCrossCategory] = useState(false);
  const currentTextareaRef = useRef(null);
  const goalTextareaRef = useRef(null);

  // Validate category consistency against Current Position & Destination Goal
  const categoryConsistency = analyzeCategoryConsistency(activeSegment, current, goal);

  const handleSwitchToDetectedCategory = (detectedKey) => {
    handleSegmentChange(detectedKey);
    setAllowCrossCategory(false);
    setError("");
  };

  const handleFocusInputs = () => {
    if (currentTextareaRef.current) {
      currentTextareaRef.current.focus();
      currentTextareaRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  // Regenerate a single step's description + all views (macro/micro/nano)
  const handleRegenerateStep = async (e, step) => {
    e.stopPropagation();
    if (regeneratingStepId !== null) return;
    setRegeneratingStepId(step.id);
    setStepRegenError("");

    let descTimeout;
    try {
      // 1) Patch main step description + heading + views in one fast synchronized call
      const descCtrl = new AbortController();
      descTimeout = setTimeout(() => {
        descCtrl.abort(new DOMException("Step regeneration timed out", "AbortError"));
      }, 75000);

      const res = await fetch(`${API}/api/path/patch-step`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: descCtrl.signal,
        body: JSON.stringify({
          step_id: step.id,
          field: "description",
          instruction: `Regenerate a fresh, detailed, accurate description for this step. Keep it relevant to the student's current position and target goal.`,
          current_step: step,
          current_position: userInput?.current || "",
          target_goal: userInput?.goal || "",
          profile: profile || {},
          content_category: activeSegment,
          sub_segment: activeSubSegment,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || "Failed to regenerate step description");
      }
      const result = await res.json();
      let updatedStep = { ...step };

      if (result?.updated_step) {
        updatedStep = { ...updatedStep, ...result.updated_step };
        if (onStepPatched) onStepPatched(step.id, "__step__", { ...updatedStep });
      }

      setStepRegenError("");
      setRegeneratingStepId(null);

      // 2) Check if all views were already synchronized in the primary response
      const hasAllViews =
        Boolean(updatedStep?.macro_view?.description || (typeof updatedStep?.macro_view === "string" && updatedStep.macro_view)) &&
        Boolean(updatedStep?.micro_view?.description || (typeof updatedStep?.micro_view === "string" && updatedStep.micro_view)) &&
        Boolean(updatedStep?.nano_view?.description || (typeof updatedStep?.nano_view === "string" && updatedStep.nano_view));

      if (!hasAllViews) {
        const viewFields = ["macro_view", "micro_view", "nano_view"];
        const viewPromises = viewFields.map(async (field) => {
          let viewTimeout;
          try {
            const viewCtrl = new AbortController();
            viewTimeout = setTimeout(() => {
              viewCtrl.abort(new DOMException("View patch timed out", "AbortError"));
            }, 45000);

            const viewRes = await fetch(`${API}/api/path/patch-step`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: viewCtrl.signal,
              body: JSON.stringify({
                step_id: step.id,
                field,
                instruction: `Regenerate a fresh, rich ${field.replace("_view", "")} view description for this step. Make it specific and actionable.`,
                current_step: updatedStep,
                current_position: userInput?.current || "",
                target_goal: userInput?.goal || "",
                profile: profile || {},
                content_category: activeSegment,
                sub_segment: activeSubSegment,
              }),
            });

            if (viewRes.ok) {
              const viewResult = await viewRes.json();
              return viewResult?.updated_step || null;
            }
          } catch (vErr) {
            console.warn(`[Step Patch] ${field} view patch skipped:`, vErr.message);
          } finally {
            if (viewTimeout) clearTimeout(viewTimeout);
          }
          return null;
        });

        const viewResults = await Promise.allSettled(viewPromises);
        viewResults.forEach((r) => {
          if (r.status === "fulfilled" && r.value) {
            updatedStep = { ...updatedStep, ...r.value };
          }
        });

        if (onStepPatched) onStepPatched(step.id, "__step__", { ...updatedStep });
      }

    } catch (err) {
      console.error("[Regenerate Step Error]:", err);
      const isAbort =
        err.name === "AbortError" ||
        (err.message && err.message.toLowerCase().includes("abort"));
      const errMsg = isAbort
        ? "Generation timed out. The AI model took longer than expected. Please try again."
        : (err.message || "Regeneration failed");
      setStepRegenError(`Step ${step.id}: ${errMsg}`);
    } finally {
      if (descTimeout) clearTimeout(descTimeout);
      setRegeneratingStepId(null);
    }
  };

  const handleSavePath = async () => {
    if (!activePath) {
      console.warn("[Naavi Dashboard] Save Path called but no active path exists.");
      return;
    }
    console.log("[Naavi Dashboard] Saving path to review. ActivePath details:", {
      title: activePath.path_title,
      duration: activePath.total_duration,
      readiness: activePath.readiness_score,
      stepsCount: activePath.steps?.length
    });
    setSavingPath(true);
    try {
      const res = await fetch(`${API}/api/paths/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_position: userInput.current,
          target_goal: userInput.goal,
          profile: generationProfile,
          roadmap_data: activePath,
          generation_id: activePath.generation_id || null,
          alternative_name: activePath.option_name || null
        })
      });
      if (!res.ok) throw new Error("Failed to save path");
      const data = await res.json();
      console.log("[Naavi Dashboard] Save Path API success response:", data);

      // Update the pathData with the new db_id and status
      const updatedActivePath = {
        ...activePath,
        db_id: data.db_id,
        status: "under_admin_review"
      };

      let mergedData;
      if (pathData?.alternatives) {
        const newAlternatives = [...pathData.alternatives];
        newAlternatives[selectedAltIdx] = updatedActivePath;
        mergedData = {
          ...pathData,
          alternatives: newAlternatives
        };
      } else {
        mergedData = updatedActivePath;
      }

      console.log("[Naavi Dashboard] Updating path state with saved database reference.");
      onPathGenerated(mergedData, userInput);
    } catch (err) {
      console.error("[Naavi Dashboard] Save Path error:", err);
      alert(err.message || "Failed to save pathway");
    } finally {
      setSavingPath(false);
    }
  };

  const handleDeletePath = () => {
    console.log("[Naavi Dashboard] Delete Path triggered. Target path option:", activePath?.option_name, "Index:", selectedAltIdx);
    const confirmDelete = window.confirm(`Are you sure you want to delete the "${activePath?.option_name || 'this'}" pathway option?`);
    if (!confirmDelete) {
      console.log("[Naavi Dashboard] Delete canceled by user.");
      return;
    }

    if (pathData?.alternatives) {
      const remainingAlts = pathData.alternatives.filter((_, idx) => idx !== selectedAltIdx);
      console.log(`[Naavi Dashboard] Alternatives deleted. Remaining alternative options:`, remainingAlts.map(a => a.option_name));
      if (remainingAlts.length > 0) {
        setSelectedAltIdx(0);
        setActiveStep(null);
        onPathGenerated({
          ...pathData,
          alternatives: remainingAlts
        }, userInput);
      } else {
        console.log("[Naavi Dashboard] No remaining alternatives. Clearing path completely.");
        onPathGenerated(null, null);
      }
    } else {
      console.log("[Naavi Dashboard] No alternatives wrapper. Clearing path completely.");
      onPathGenerated(null, null);
    }
  };

  const goalAnalysis = analyzeGoalParts(goal);
  const profileDegreeType = profile?.degreeType || profile?.degree_type || "";
  const selectedDegreeType = goalAnalysis.degreeType || profileDegreeType;
  const effectiveMissing = goalAnalysis.missing.filter(m => !(m === "degreeType" && selectedDegreeType));

  const currentSegKey = getSegmentKeyInProfile(activeSegment);
  const generationProfile = {
    ...(profile || {}),
    activeSegment,
    subSegment: activeSubSegment,
    degreeType: selectedDegreeType,
    targetProgram: goalAnalysis.program || "",
    targetUniversity: goalAnalysis.university || "",
    targetCountry: goalAnalysis.country || profile?.country || "",
    [currentSegKey]: {
      ...(profile?.[currentSegKey] || {}),
      currentPosition: current,
      futureGoal: goal,
    },
  };
  const refineAnalysis = analyzeRefinement(refinePrompt);
  const isAcademicSegment = activeSegment === SEGMENTS.ACADEMICS;
  // PART 2: Category must be explicitly selected
  const isCategorySelected = !!activeSegment;
  const isSubCategorySelected = !!activeSubSegment;
  const isGoalValid = goal.trim() !== "" && (!isAcademicSegment || effectiveMissing.length === 0);
  const formattedMissing = effectiveMissing.map(m => m === "degreeType" ? "degree type" : m);
  const missingFieldsText = formattedMissing.join(", ").replace(/, ([^,]*)$/, ' and $1');

  const goalPlaceholder = isAcademicSegment
    ? "Degree Type • Program • University • Country"
    : activeSegment === SEGMENTS.JOBS_CAREERS
      ? "e.g. Senior Machine Learning Engineer • Google • USA"
      : activeSegment === SEGMENTS.NON_ACADEMIC_COUNSELLING
        ? "e.g. Build stress resilience, improve focus and study-life balance"
        : activeSegment === SEGMENTS.PRACTICAL
          ? "e.g. Build a full-stack portfolio with 5 deployed projects"
          : "e.g. 95% in Grade 10 CBSE Board Exams • Science Stream";

  const currentPlaceholder = isAcademicSegment
    ? "e.g. Grade 12, IGCSE Science, Hyderabad"
    : activeSegment === SEGMENTS.JOBS_CAREERS
      ? "e.g. Junior Software Developer, 2 yrs experience, Tech"
      : activeSegment === SEGMENTS.NON_ACADEMIC_COUNSELLING
        ? "e.g. Facing high exam anxiety and lack of career clarity"
        : activeSegment === SEGMENTS.PRACTICAL
          ? "e.g. Beginner Python learner, 2 months self-study"
          : "e.g. Grade 10 CBSE Student, Delhi Public School";

  // Progress follows backend stages plus bounded heartbeats during long model calls.
  const [loaderProgress, setLoaderProgress] = useState(0);
  const [workflowStatus, setWorkflowStatus] = useState({
    agent1: "pending",
    agent2: "pending",
    agent3: "pending",
    agent4: "pending",
    ready: "pending",
  });

  function applyStatusEvent(data) {
    console.log("[Naavi Dashboard] Status Event - Msg:", data.message, "Progress:", data.progress, "Statuses:", data.statuses);
    if (data.statuses) setWorkflowStatus(data.statuses);
    if (typeof data.progress === "number") setLoaderProgress(data.progress);
    if (data.message) setLoadMsg(data.message);
  }

  function handleStreamEvent(eventType, eventData, resultRef) {
    console.log(`[Naavi Dashboard] Stream Event - Type: "${eventType}"`);
    if (eventType === "status") {
      applyStatusEvent(eventData);
      return;
    }
    if (eventType === "result") {
      console.log("[Naavi Dashboard] Stream Event Result Payload received:", eventData);
      resultRef.current = eventData;
      return;
    }
    if (eventType === "error") {
      console.error("[Naavi Dashboard] Stream Event error received:", eventData);
      throw new Error(eventData.message || "Path generation failed");
    }
  }

  async function readPathStream(response) {
    if (!response.body) throw new Error("Backend did not return a progress stream");
    console.log("[Naavi Dashboard] Reading event-stream response stream...");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const resultRef = { current: null };
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        console.log("[Naavi Dashboard] Event stream reader complete.");
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      // SSE may use LF or CRLF depending on the server/proxy.
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || "";

      for (const rawEvent of events) {
        const lines = rawEvent.split(/\r?\n/);
        const eventType = lines.find(line => line.startsWith("event:"))?.replace("event:", "").trim() || "message";
        const dataLines = lines.filter(line => line.startsWith("data:"));
        if (!dataLines.length) continue;

        const eventData = JSON.parse(dataLines.map(line => line.slice(5).trimStart()).join("\n"));
        handleStreamEvent(eventType, eventData, resultRef);
      }
    }

    if (buffer.trim()) {
      const lines = buffer.split(/\r?\n/);
      const eventType = lines.find(line => line.startsWith("event:"))?.replace("event:", "").trim() || "message";
      const dataLines = lines.filter(line => line.startsWith("data:"));
      if (dataLines.length) {
        const eventData = JSON.parse(dataLines.map(line => line.slice(5).trimStart()).join("\n"));
        handleStreamEvent(eventType, eventData, resultRef);
      }
    }

    if (!resultRef.current) {
      console.error("[Naavi Dashboard] Stream ended, but no result payload was extracted from stream.");
      throw new Error("Path generation finished without returning a roadmap");
    }
    return resultRef.current;
  }

  async function generate(customPrompt = "", isTabRegen = false) {
    const promptText = typeof customPrompt === "string" ? customPrompt : "";
    const activeCurrent = current.trim() || (pathData && userInput?.current ? userInput.current.trim() : "") || "";
    const activeGoal = goal.trim() || (pathData && userInput?.goal ? userInput.goal.trim() : "") || "";

    if (!current.trim() && activeCurrent) setCurrent(activeCurrent);
    if (!goal.trim() && activeGoal) setGoal(activeGoal);

    if (!activeCurrent || !activeGoal) {
      console.warn("[Naavi Dashboard] Cannot generate pathway. Inputs invalid or empty:", { current: activeCurrent, goal: activeGoal, isGoalValid });
      return;
    }

    if (categoryConsistency.status === "strong_mismatch" && !allowCrossCategory && !promptText) {
      setError(`Category Mismatch: You selected "${categoryConsistency.selectedCategory.label}", but your inputs appear to belong to "${categoryConsistency.detectedCategory.label}". Please switch categories or check "Allow intentional cross-category path" to continue.`);
      if (currentTextareaRef.current) {
        currentTextareaRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }

    const isRegen = isTabRegen && pathData !== null && pathData !== undefined;
    console.log("[Naavi Dashboard] generate() invoked:", {
      current: activeCurrent,
      goal: activeGoal,
      isRegen,
      isTabRegen,
      refinePrompt: promptText || "(none)"
    });

    // SMART ROUTING: Check if prompt is targeting a specific step
    const surgicalInfo = parseSurgicalRefinement(promptText, steps);
    if (surgicalInfo) {
      console.log("[Naavi Dashboard] Smart Router: Detected surgical step update request:", surgicalInfo);
      setLoading(true);
      setError("");
      setRefineResult(null);
      setLoadMsg(`Updating Step ${surgicalInfo.stepId} ${surgicalInfo.field} with AI...`);

      try {
        const payload = {
          step_id: surgicalInfo.stepId,
          field: surgicalInfo.field,
          instruction: surgicalInfo.instruction,
          current_step: surgicalInfo.targetStep,
          current_position: activeCurrent,
          target_goal: activeGoal,
          profile: generationProfile,
          content_category: activeSegment,
          sub_segment: activeSubSegment
        };
        if (surgicalInfo.field === "marketplace") {
          payload.marketplace_section = surgicalInfo.marketplaceSection;
          payload.marketplace_category = surgicalInfo.marketplaceCategory;
        }

        console.log("[Naavi Dashboard] Routing to surgical Step Patch Agent:", `${API}/api/path/patch-step`, payload);
        const patchRes = await fetch(`${API}/api/path/patch-step`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });

        if (!patchRes.ok) {
          const errData = await patchRes.json().catch(() => ({}));
          throw new Error(errData.detail || "Step patch refinement failed");
        }

        const patchResult = await patchRes.json();
        console.log("[Naavi Dashboard] Surgical Step Patch success:", patchResult);

        // Merge the surgically updated step back into local steps
        const updatedSteps = steps.map(s =>
          s.id === surgicalInfo.stepId
            ? (patchResult.updated_step || { ...s, [surgicalInfo.field]: patchResult.updated_value })
            : s
        );

        let newPathData;
        if (pathData?.alternatives) {
          const newAlternatives = [...pathData.alternatives];
          newAlternatives[selectedAltIdx] = {
            ...activePath,
            steps: updatedSteps
          };
          newPathData = {
            ...pathData,
            alternatives: newAlternatives
          };
        } else {
          newPathData = {
            ...pathData,
            steps: updatedSteps
          };
        }

        onPathGenerated(newPathData, userInput);
        const sectionLabels = {
          macro_free: "Macro Marketplace",
          micro_structured: "Micro Marketplace",
          nano_expert: "Nano Marketplace",
        };
        const categoryLabel = (patchResult.marketplace_category || surgicalInfo.marketplaceCategory || "marketplace")
          .replace(/^./, character => character.toUpperCase());
        const sectionLabel = sectionLabels[patchResult.marketplace_section || surgicalInfo.marketplaceSection];
        setRefineResult({
          type: "success",
          title: `Step ${surgicalInfo.stepId} updated successfully`,
          message: surgicalInfo.field === "marketplace"
            ? `${sectionLabel} → ${categoryLabel} was updated. All other Marketplace categories, views, and pathway steps were preserved.`
            : `Only the ${surgicalInfo.field.replaceAll("_", " ")} field was updated. All other pathway content was preserved.`,
        });
        setRefinePrompt("");
        setLoading(false);
        return;
      } catch (err) {
        console.error("[Naavi Dashboard] Surgical Step Patch error:", err);
        setError(err.message || "Surgical step refinement failed. Please try again.");
        setRefineResult({
          type: "error",
          title: "Refinement was not applied",
          message: err.message || "The requested update failed. Please try again.",
        });
        setLoading(false);
        return;
      }
    }

    if (onGenerationStart) {
      onGenerationStart({
        current: activeCurrent,
        goal: activeGoal,
        content_category: activeSegment,
        sub_segment: activeSubSegment,
      }, isRegen);
    }
    setLoading(true);
    setError("");

    if (isRegen) {
      setRegeneratingAltIdx(selectedAltIdx);
    } else {
      setRegeneratingAltIdx(null);
    }

    applyStatusEvent({
      statuses: {
        agent1: "active",
        agent2: "pending",
        agent3: "pending",
        agent4: "pending",
        ready: "pending",
      },
      progress: 20,
      message: promptText ? "Refining pathway..." : LOADING_MSGS[0],
    });

    try {
      const payload = {
        current_position: activeCurrent,
        target_goal: activeGoal,
        profile: generationProfile,
        degree_type: selectedDegreeType,
        refine_prompt: promptText || null,
        existing_roadmap: isRegen && promptText ? activePath : null,
        focus: isRegen && activePath ? activePath.option_name : selectedFocus,
        content_category: activeSegment,
        sub_segment: activeSubSegment
      };
      console.log("[Naavi Dashboard] Calling Stream API endpoint:", `${API}/api/path/stream`, "Payload:", payload);

      const streamRes = await fetch(`${API}/api/path/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!streamRes.ok) {
        const errorData = await streamRes.json().catch(() => ({}));
        console.error("[Naavi Dashboard] Stream API responded with error:", errorData);
        throw new Error(errorData.detail || "Path generation failed");
      }

      const finalData = await readPathStream(streamRes);
      console.log("[Naavi Dashboard] Successfully parsed final roadmap data from stream:", finalData);
      setLoading(false);
      setRegeneratingAltIdx(null);
      setError("");

      let mergedData = finalData;
      if (finalData.alternatives && finalData.alternatives.length === 1) {
        if (pathData?.alternatives) {
          console.log("[Naavi Dashboard] Merging single alternative replacement back into alternatives array at index:", selectedAltIdx);
          const newAlternatives = [...pathData.alternatives];
          newAlternatives[selectedAltIdx] = {
            ...finalData.alternatives[0],
            option_name: activePath?.option_name || finalData.alternatives[0].option_name
          };
          mergedData = {
            ...pathData,
            alternatives: newAlternatives
          };
        } else {
          mergedData = finalData.alternatives[0];
        }
      } else {
        if (finalData.alternatives && finalData.alternatives.length > 1) {
          console.log("[Naavi Dashboard] Sorting alternatives by accuracy score descending...");
          finalData.alternatives.sort((a, b) => (b.accuracy_score || 0) - (a.accuracy_score || 0));
        }
        console.log("[Naavi Dashboard] Full set of alternatives generated. Resetting selected index to 0.");
        setSelectedAltIdx(0);
      }

      try {
        onPathGenerated(mergedData, {
          current: activeCurrent,
          goal: activeGoal,
          content_category: activeSegment,
          sub_segment: activeSubSegment,
        });
      } catch (storeErr) {
        console.warn("[Naavi Dashboard] Notice on local state sync:", storeErr);
      }
      if (promptText) {
        setRefinePrompt("");
      }

    } catch (e) {
      console.error("[Naavi Dashboard] Generation Exception:", e);
      setLoading(false);
      setRegeneratingAltIdx(null);
      const isQuota = e?.name === "QuotaExceededError" ||
        (typeof e?.message === "string" && (e.message.toLowerCase().includes("quota") || e.message.toLowerCase().includes("setitem")));
      if (isQuota) {
        console.warn("[Naavi Dashboard] Storage quota warning suppressed:", e.message);
      } else {
        setError(e.message.includes("fetch")
          ? "Cannot connect to backend. Run: uvicorn main:app --reload --port 8001"
          : e.message);
      }
    }
  }

  return (
    <div className={`db-root ${pathData ? "has-path" : ""}`}>

      {/* ── LEFT PANEL ── */}
      <div className="db-left">
        <div className="db-left-scroll">

          {/* Route input card */}
          <div className="db-input-card">
            {/* PART 2 & 3: Dynamic Category + Sub-Category Dropdowns */}
            <SegmentSelector
              activeSegment={activeSegment}
              activeSubSegment={activeSubSegment}
              onSelectSegment={handleSegmentChange}
              onSelectSubSegment={handleSubSegmentChange}
              showSubSegments={true}
              useDropdown={true}
              disabled={loading}
            />

            <div className="db-input-label-row">
              <div className="db-input-label-icon green-dot" />
              <span className="db-input-kicker">Current position</span>
            </div>
            <textarea
              ref={currentTextareaRef}
              className="db-textarea"
              rows={3}
              placeholder={currentPlaceholder}
              value={current}
              onChange={e => {
                setCurrent(e.target.value);
                setAllowCrossCategory(false);
                setError("");
              }}
              disabled={loading}
            />

            <div className="db-route-dots">
              <span /><span /><span />
            </div>

            <div className="db-input-label-row">
              <div className="db-input-label-icon red-dot" />
              <span className="db-input-kicker">Future goal</span>
            </div>
            <textarea
              ref={goalTextareaRef}
              className="db-textarea"
              rows={3}
              placeholder={goalPlaceholder}
              value={goal}
              onChange={e => {
                let val = e.target.value;
                // Replace dot with middle dot, avoiding decimals
                let formatted = val.replace(/(?<!\d)\.(?!\d)/g, ' • ');
                // Avoid double middle dots
                formatted = formatted.replace(/\s*•\s*•\s*/g, ' • ');
                setGoal(formatted);
                setAllowCrossCategory(false);
                setError("");
              }}
              disabled={loading}
              onKeyDown={e => e.key === "Enter" && e.ctrlKey && isGoalValid && generate()}
            />

            {/* Category Consistency Validation Warning */}
            <CategoryMismatchWarning
              validation={categoryConsistency}
              allowCrossCategory={allowCrossCategory}
              onToggleCrossCategory={checked => {
                setAllowCrossCategory(checked);
                if (checked) setError("");
              }}
              onSwitchCategory={handleSwitchToDetectedCategory}
              onFocusInputs={handleFocusInputs}
            />

            {/* Naavi Goal Validation Widget */}
            <div className={`db-agent-validation ${isGoalValid ? 'valid' : goal.trim() ? 'invalid' : 'empty'}`}>
              <div className="db-agent-avatar">
                <div className="db-agent-pulse-ring" />
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2a3 3 0 0 0-3 3v2a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
                  <path d="M18 8a3 3 0 0 0-3-3h-1.5M6 8a3 3 0 0 1 3-3h1.5" />
                  <rect x="4" y="8" width="16" height="12" rx="2" />
                  <circle cx="9" cy="13" r="1.2" fill="currentColor" />
                  <circle cx="15" cy="13" r="1.2" fill="currentColor" />
                  <path d="M9 17h6" />
                </svg>
              </div>
              <div className="db-agent-body">
                <span className="db-agent-title">Naavi Agent</span>
                <p className="db-agent-text">
                  {!isCategorySelected ? (
                    <>Please select a <strong>Content Category</strong> and <strong>Sub-Category</strong> to begin.</>
                  ) : !isSubCategorySelected ? (
                    <>Please select a <strong>Sub-Category</strong> for {segmentConfig?.label || "your category"}.</>
                  ) : !current.trim() ? (
                    <>Please enter your <strong>Current position</strong> &amp; <strong>Future goal</strong> to generate your AI pathway.</>
                  ) : goal.trim() === "" ? (
                    isAcademicSegment
                      ? <>Please enter your goal using the format: <strong>Degree Type • Program • University • Country</strong></>
                      : <>Please enter the target outcome you want for <strong>{activeSubSegment || getDefaultSubSegment(activeSegment)}</strong>.</>
                  ) : isAcademicSegment && effectiveMissing.length > 0 ? (
                    <>You missed the <strong>{missingFieldsText}</strong>. Please include {effectiveMissing.length === 1 ? 'it' : 'them'} (e.g. {
                      effectiveMissing.includes("degreeType") ? "Bachelor's" : ""
                    }{
                        effectiveMissing.includes("degreeType") && effectiveMissing.includes("program") ? " • " : ""
                      }{
                        effectiveMissing.includes("program") ? "Computer Science" : ""
                      }{
                        (effectiveMissing.includes("degreeType") || effectiveMissing.includes("program")) && effectiveMissing.includes("university") ? " • " : ""
                      }{
                        effectiveMissing.includes("university") ? "Yale University" : ""
                      }{
                        (effectiveMissing.includes("degreeType") || effectiveMissing.includes("program") || effectiveMissing.includes("university")) && effectiveMissing.includes("country") ? " • " : ""
                      }{
                        effectiveMissing.includes("country") ? "USA" : ""
                      }).</>
                  ) : (
                    <>Ready for <strong>{segmentConfig?.label || "Category"}</strong> ({activeSubSegment || getDefaultSubSegment(activeSegment)})! Click <strong>Find My Path</strong> to generate.</>
                  )}
                </p>
              </div>
            </div>

            {error && !error.toLowerCase().includes("quota") && !error.toLowerCase().includes("setitem") && (
              <div className="db-error">
                <span>{error}</span>
                <button type="button" className="db-error-close" onClick={() => setError("")} title="Dismiss">✕</button>
              </div>
            )}

            <button
              className="db-generate-btn"
              onClick={() => generate("", false)}
              disabled={loading || !isCategorySelected || !isSubCategorySelected || !current.trim() || !isGoalValid}
            >
              {loading ? (
                <span className="db-loading-inner">
                  <span className="dot-pulse"><span /><span /><span /></span>
                  {loadMsg}
                </span>
              ) : (
                <><IconNavigation size={16} /> Find My Path</>
              )}
            </button>
          </div>

          {/* Refine with AI Agent Card */}
          {pathData && (
            <div className="db-refine-card card">
              <div className="db-refine-head">
                <div className="db-refine-head-left">
                  <div className="db-agent-avatar small active" style={{ animation: "none", width: 22, height: 22 }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 2a3 3 0 0 0-3 3v2a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
                      <rect x="4" y="8" width="16" height="12" rx="2" />
                      <path d="M9 17h6" />
                    </svg>
                  </div>
                  <span className="db-refine-title">Refine with Naavi Agent</span>
                </div>
              </div>
              <textarea
                className="db-textarea"
                rows={3}
                placeholder="Describe required changes..."
                value={refinePrompt}
                onChange={e => {
                  setRefinePrompt(e.target.value);
                  if (refineResult) setRefineResult(null);
                }}
                disabled={loading}
              />
              {refinePrompt.trim() !== "" && (
                <div className={`db-agent-validation ${refineAnalysis.isValid ? 'valid' : 'invalid'}`} style={{ marginTop: 12, marginBottom: 4 }}>
                  <div className="db-agent-avatar">
                    <div className="db-agent-pulse-ring" />
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 2a3 3 0 0 0-3 3v2a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
                      <rect x="4" y="8" width="16" height="12" rx="2" />
                      <path d="M9 17h6" />
                    </svg>
                  </div>
                  <div className="db-agent-body">
                    <span className="db-agent-title">Naavi Agent</span>
                    <p className="db-agent-text">
                      {refineAnalysis.message}
                    </p>
                  </div>
                </div>
              )}
              <button
                className="db-refine-btn"
                onClick={() => generate(refinePrompt, true)}
                disabled={loading || !refineAnalysis.isValid}
              >
                <IconNavigation size={14} /> {loading ? "Applying update..." : "Refine Pathway"}
              </button>
              {refineResult && (
                <div className={`db-refine-result ${refineResult.type}`} role="status" aria-live="polite">
                  <span className="db-refine-result-icon">
                    {refineResult.type === "success" ? <IconCheck size={15} /> : "!"}
                  </span>
                  <div>
                    <strong>{refineResult.title}</strong>
                    <p>{refineResult.message}</p>
                  </div>
                </div>
              )}
            </div>
          )}

        </div>
      </div>

      {/* ── RIGHT PANEL ── */}
      <div className="db-right">
        {!pathData && !loading ? (
          <div className="db-empty-state">
            <img
              src="/career_route.png"
              alt="Career Route Navigation Map"
              className="db-empty-illustration"
            />
            <h3 className="db-empty-title">Ready to Generate Your Personalized Pathway</h3>
            <p className="db-empty-sub">
              Select your category and sub-category on the left, enter your current situation and target goal, then click <strong>Find My Path</strong>.
            </p>
            <div className="db-empty-selection-strip">
              <span className="db-empty-chip category">
                Track: <strong>{segmentConfig?.label || "Category"}</strong>
              </span>
              <span className="db-empty-chip subcategory">
                Focus: <strong>{activeSubSegment || getDefaultSubSegment(activeSegment)}</strong>
              </span>
            </div>
          </div>
        ) : (
          <div className="db-path-view">
            {/* Selected category strip */}
            <div className="db-selected-category-strip">
              <div className="db-track-badge">
                <span className="db-track-dot" />
                <span className="db-track-label">Track:</span>
                <span className="db-track-name">{segmentConfig?.label || "Category"}</span>
              </div>
              <div className="db-subtrack-badge">
                <span className="db-subtrack-label">Focus:</span>
                <span className="db-subtrack-name">{activeSubSegment || getDefaultSubSegment(activeSegment)}</span>
              </div>
            </div>

            {/* Single path focus: only display alternative selector tabs when multiple distinct routes exist */}
            {pathData?.alternatives && pathData.alternatives.length > 1 && (
              <div className="db-alt-tabs">
                {pathData.alternatives.map((alt, idx) => {
                  const name = typeof alt === "string" ? alt : (alt.option_name || `Option ${idx + 1}`);
                  return (
                    <button
                      key={idx}
                      className={`db-alt-tab-btn ${selectedAltIdx === idx ? 'active' : ''}`}
                      onClick={() => { setSelectedAltIdx(idx); setActiveStep(null); }}
                    >
                      <span className="tab-indicator" />
                      {name}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Phase 2: Google Maps Multi-Route Alternative Switcher */}
            {activePath && (
              <RouteSwitcher
                routes={
                  multiRouteData?.available_routes
                    ? Object.entries(multiRouteData.available_routes).map(([k, r]) => ({ ...r, route_type: k }))
                    : (pathData?.alternatives && pathData.alternatives.length > 1
                      ? pathData.alternatives.map((alt, i) => ({
                        route_id: alt._id || alt.id || `alt-${i}`,
                        route_name: alt.option_name || `Route ${i + 1}`,
                        route_type: alt.route_type || (i === 0 ? "standard_balanced" : (i === 1 ? "speed_optimized" : (i === 2 ? "budget_optimized" : "depth_honors"))),
                        duration_display: alt.total_duration,
                        accuracy_score: alt.accuracy_score || 94,
                        steps: alt.steps,
                        is_pareto_optimal: true
                      }))
                      : [])
                }
                unavailableRoutes={
                  multiRouteData?.unavailable_routes
                    ? Object.entries(multiRouteData.unavailable_routes).map(([k, u]) => ({ ...u, route_type: k }))
                    : []
                }
                activeRouteType={activePath?.route_type}
                activeRouteId={activePath?._id || activePath?.id || selectedAltIdx}
                onSelectRoute={handleSelectMultiRoute}
                onGenerateAlternatives={handleGenerateMultiRoutes}
                generating={generatingMultiRoutes}
                destinationName={userInput?.goal || goal || "Target Degree"}
              />
            )}

            {/* Phase 2.3 & 2.4: Real-Time Student Progress Tracking, Navigation & Notifications */}
            {activePath && (
              <StudentProgressDashboard
                pathId={activePath?._id || activePath?.db_id || activePath?.id || pathData?._id || pathData?.db_id || pathData?.id || "default_path"}
                activeRouteType={activePath?.route_type || activePath?.selected_route_type || "standard_balanced"}
                destinationName={userInput?.goal || goal || activePath?.target_institution || "Target Degree"}
                currentPosition={userInput?.current || current || activePath?.current_position || ""}
                userInput={userInput}
                studentEmail={(() => {
                  const s = sessionStorage.getItem("nv_session");
                  return typeof s === "string" ? s.replace(/^"|"$/g, "") : "cbse_pcm_student";
                })()}
                profile={profile}
                steps={steps}
                roadmapData={activePath}
                onOpenReplanModal={handleFetchReplanProposal}
                onDetourApproved={handleApplyDetourRoadmap}
                onActivityStatusUpdate={handleActivityStatusUpdate}
                replanDecisionEvent={replanDecisionEvent}
              />
            )}

            {/* Route header */}
            <div className="db-route-header">
              <div className="db-route-header-left">
                <div className="db-route-from-to">
                  <div className="db-rt-row">
                    <span className="db-rt-dot green" />
                    <div>
                      <div className="db-rt-label">From</div>
                      <div className="db-rt-val">{userInput?.current || current}</div>
                    </div>
                  </div>
                  <div className="db-rt-vline" />
                  <div className="db-rt-row">
                    <span className="db-rt-dot red" />
                    <div>
                      <div className="db-rt-label">To</div>
                      <div className="db-rt-val">{userInput?.goal || goal}</div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="db-route-header-right">
                <div className="db-route-stat">
                  <span className="db-route-stat-val green-text">{activePath?.readiness_score || "--"}</span>
                  <span className="db-route-stat-lbl">Readiness</span>
                </div>
                <div className="db-route-stat" title={Array.isArray(activePath?.duration_calculation) ? activePath.duration_calculation.map(s => `${s.stage}: ${s.months}m`).join(" + ") : undefined}>
                  <span className="db-route-stat-val">{activePath?.total_duration || "--"}</span>
                  <span className="db-route-stat-lbl">Duration</span>
                </div>
                <div className="db-route-stat">
                  <span className="db-route-stat-val">{steps?.length || 0}</span>
                  <span className="db-route-stat-lbl">Steps</span>
                </div>
              </div>
            </div>

            {/* Centralized Verified Duration Stage Breakdown */}
            {Array.isArray(activePath?.duration_calculation) && activePath.duration_calculation.length > 0 && (
              <div className="db-duration-breakdown-bar" style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", padding: "8px 16px", background: "rgba(16, 185, 129, 0.05)", borderRadius: "8px", border: "1px solid rgba(16, 185, 129, 0.15)", marginBottom: "16px", fontSize: "12px", color: "#374151" }}>
                <span style={{ fontWeight: 600, color: "#059669", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                  <IconCheck size={14} color="#059669" /> Verified Path Timeline:
                </span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
                  {activePath.duration_calculation.map((stg, sIdx) => (
                    <span key={sIdx} style={{ display: "inline-flex", alignItems: "center", gap: "4px", background: "#ffffff", padding: "2px 8px", borderRadius: "12px", border: "1px solid #e5e7eb", fontSize: "11px", fontWeight: 500, boxShadow: "0 1px 2px rgba(0,0,0,0.03)" }}>
                      <span>{stg.stage}</span>
                      <strong style={{ color: "#059669" }}>{stg.months}m</strong>
                      {sIdx < activePath.duration_calculation.length - 1 && <span style={{ color: "#9ca3af", marginLeft: "2px" }}>→</span>}
                    </span>
                  ))}
                </div>
                <span style={{ marginLeft: "auto", fontWeight: 700, color: "#111827", fontSize: "12px" }}>
                  Total: {activePath.total_duration}
                </span>
              </div>
            )}

            {/* Content Space */}
            {((loading && !pathData) || (loading && regeneratingAltIdx === selectedAltIdx)) ? (
              <div className="db-loading-state" style={{ padding: 0, background: 'transparent', boxShadow: 'none', minHeight: 'auto', height: 'auto' }}>
                <div className="loader-container">
                  <div className="loader-header">
                    <div className="loader-radar-wrapper">
                      <div className="loader-radar" />
                      <span className="loader-brain-icon"><IconBrain size={28} /></span>
                    </div>
                    <h3>Generating Your Career Path</h3>
                    <p>{loadMsg}</p>
                  </div>

                  {/* Progress bar */}
                  <div className="loader-progress-bar-wrapper">
                    <div className="loader-progress-bar" style={{ width: `${loaderProgress}%` }} />
                    <span className="loader-progress-text">{loaderProgress}%</span>
                  </div>

                  {/* Agent workflow */}
                  <div className="loader-pipeline">
                    {WORKFLOW_STEPS.map((step, index) => {
                      const status = workflowStatus[step.key];
                      return (
                        <div key={step.key} className={`loader-pipeline-step ${status}`}>
                          <div className="step-indicator">
                            {status === "completed" ? <IconCheck size={14} /> : status === "active" ? <div className="spinner-inner" /> : index + 1}
                          </div>
                          <div className="step-content">
                            <span className="step-title">{step.title}</span>
                            <span className="step-desc">{step.message}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {loaderProgress === 100 && (
                    <div className="loader-success">
                      <div className="loader-success-icon"><IconCheck size={18} /></div>
                      <div>
                        <strong>Path Generated Successfully</strong>
                        <span>Your personalized roadmap is ready to explore.</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              activePath && (
                <>
                  {/* Pathway Overall Name & Description Card */}
                  {(activePath.path_title || activePath.path_description) && (
                    <div className="db-path-intro-card">
                      <div className="db-path-intro-header">
                        <span className="db-path-intro-icon-wrapper">
                          <IconRoute size={20} />
                        </span>
                        <h2 className="db-path-title">{activePath.path_title || `Pathway to ${userInput?.goal || goal}`}</h2>
                      </div>
                      {activePath.path_description && (
                        <p className="db-path-desc">{activePath.path_description}</p>
                      )}
                    </div>
                  )}

                  {/* ── PATH ACCURACY EVALUATION (HUMAN REVIEW VS OBSERVER AGENT) ── */}
                  {(() => {
                    const pathUniqueKey = `${activePath?._id || activePath?.id || selectedAltIdx}`;
                    const activeReport = (customAuditReport && (!customAuditKey || customAuditKey === pathUniqueKey || customAuditKey.startsWith(pathUniqueKey)))
                      ? customAuditReport
                      : (activePath?.observer_report || activePath?.observer_evaluation);
                    const obsScore = activeReport ? activeReport.overall_quality_score : (activePath?.accuracy_score || activePath?.readiness_score || 0);
                    const obsLabel = activeReport ? activeReport.status_label : (activePath?.accuracy_label || "Verified");
                    const obsColor = activeReport ? activeReport.status_color : "#137333";

                    const humanRev = activePath?.human_review || (activeReport && activeReport.human_review);
                    const hasHumanReview = humanRev && humanRev.status === "reviewed" && humanRev.overall_score !== null && humanRev.overall_score !== undefined;
                    const humanScore = hasHumanReview ? humanRev.overall_score : null;
                    const scoreDiff = hasHumanReview ? Math.abs(humanScore - obsScore) : null;

                    return (
                      <div className="db-accuracy-card">
                        <div className="db-accuracy-card-header">
                          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                            <span className="db-accuracy-card-title">Pathway Accuracy Evaluation</span>

                            {/* Human Review Score */}
                            <span className={`db-eval-pill ${hasHumanReview ? "human-reviewed" : "not-reviewed"}`}>
                              <IconUser size={12} />
                              <span>Human Review: {hasHumanReview ? `${humanScore}/100` : "Not Reviewed"}</span>
                            </span>

                            {/* Observer Agent AI Score */}
                            <span className="db-eval-pill ai-verified" style={{ borderColor: obsColor }}>
                              <IconBrain size={12} />
                              <span>Observer AI: {obsScore}/100</span>
                              <span style={{ opacity: 0.85, fontSize: "10px" }}>· {obsLabel}</span>
                            </span>

                            {/* Difference */}
                            {hasHumanReview && (
                              <span className={`db-eval-pill diff ${scoreDiff <= 5 ? "match" : "diff"}`}>
                                <span>{scoreDiff === 0 ? "Exact Match" : `${scoreDiff} pts diff`}</span>
                              </span>
                            )}
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <button
                              type="button"
                              onClick={() => setShowObserverAudit(p => !p)}
                              style={{
                                background: showObserverAudit ? "#0f172a" : "var(--bg-hover, #f3f4f6)",
                                border: "1px solid var(--border, #d1d5db)",
                                color: showObserverAudit ? "#ffffff" : "var(--text, #374151)",
                                fontSize: "11px",
                                fontWeight: 700,
                                padding: "6px 12px",
                                borderRadius: "8px",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "6px",
                                transition: "all 0.15s ease"
                              }}
                            >
                              <IconSparkles size={13} />
                              <span>{showObserverAudit ? "Hide Audit Details" : "Inspect 9-Dimension Audit"}</span>
                              <span style={{ fontSize: "10px", opacity: 0.8 }}>{showObserverAudit ? "▲" : "▼"}</span>
                            </button>
                          </div>
                        </div>

                        {showObserverAudit && (
                          <ObserverInspector
                            report={activeReport}
                            onReAudit={handleReAudit}
                            onApplyUniquenessRepair={handleApplyUniquenessRepair}
                            onApplyAuditCorrections={handleApplyAuditCorrections}
                            auditLoading={auditLoading}
                            pathTitle={activePath.path_title}
                            totalDuration={activePath.total_duration}
                            pathId={activePath._id || activePath.id}
                            steps={steps}
                            healedStepIds={healedStepIds}
                            onHumanReviewUpdated={(newRev) => {
                              if (onPathGenerated && pathData) {
                                if (pathData.alternatives) {
                                  const newAlts = [...pathData.alternatives];
                                  newAlts[selectedAltIdx] = {
                                    ...newAlts[selectedAltIdx],
                                    human_review: newRev,
                                  };
                                  onPathGenerated({ ...pathData, alternatives: newAlts }, userInput);
                                } else {
                                  onPathGenerated({ ...pathData, human_review: newRev }, userInput);
                                }
                              }
                            }}
                          />
                        )}
                      </div>
                    );
                  })()}

                  {/* Steps — Google Maps direction style */}
                  <div className="db-steps-label">
                    {steps.length} steps · click any step to explore
                  </div>

                  <div className="db-steps-list">
                    {steps.map((step, i) => {
                      const c = STEP_COLORS[i % STEP_COLORS.length];
                      const isActive = activeStep?.id === step.id;
                      const isHealed = healedStepIds.has(Number(step.id));
                      return (
                        <div key={step.id} className={`db-step-row ${isHealed ? "db-step-row--healed" : ""}`}>
                          {/* Connector line */}
                          <div className="db-step-spine">
                            <div
                              className={`db-step-node ${isHealed ? "is-healed" : ""}`}
                              style={{
                                background: isHealed ? "#16a34a" : c.border,
                                boxShadow: isHealed ? "0 0 0 4px #dcfce7" : (isActive ? `0 0 0 5px ${c.bg}` : "none")
                              }}
                              title={isHealed ? `Step ${step.id} · Verified & Fixed` : `Step ${step.id}`}
                            >
                              <span>{step.id}</span>
                            </div>
                            {i < steps.length - 1 && (
                              <div
                                className="db-step-spine-line"
                                style={{ borderColor: isHealed ? "#86efac" : c.border + "40" }}
                              />
                            )}
                          </div>

                          {/* Step card */}
                          {(() => {
                            const stepDesc = step.description || step.desc || step.details || (step.macro_view && (step.macro_view.strategic_context || step.macro_view.description)) || "";
                            const fullStep = step.description ? step : { ...step, description: stepDesc };
                            return (
                              <div
                                className={`db-step-card ${isActive ? "db-step-card--active" : ""} ${isHealed ? "db-step-card--healed" : ""}`}
                                style={isHealed ? { borderColor: "#86efac", background: "#f0fdf4" } : (isActive ? { borderColor: c.border, background: c.bg + "60" } : {})}
                                onClick={() => setActiveStep(isActive ? null : fullStep)}
                              >
                                <div className="db-step-card-top">
                                  <div className="db-step-title-group">
                                    <span className="db-step-title">{step.title}</span>
                                    {isHealed && (
                                      <span className="db-step-fixed-pill">✓ AI Fixed</span>
                                    )}
                                  </div>
                                  <span
                                    className="db-step-dur"
                                    style={{
                                      color: isHealed ? "#15803d" : c.text,
                                      background: isHealed ? "#dcfce7" : c.bg
                                    }}
                                  >
                                    {step.duration}
                                  </span>
                                </div>
                                <p className="db-step-desc">{stepDesc}</p>
                                {isHealed && (
                                  <div className="db-step-healed-indicator">
                                    <IconCheck size={12} /> Step {step.id} · Verified &amp; Fixed by AI
                                  </div>
                                )}

                                {isActive && (
                                  <div className="db-step-expanded">
                                    {stepRegenError && step.id === Number(stepRegenError.split(":")[0]?.replace("Step ", "")) && (
                                      <div style={{ fontSize: 12, color: "#C05A3A", marginBottom: 8 }}>{stepRegenError}</div>
                                    )}
                                    <div className="db-step-actions">
                                      <button className="db-step-explore-btn"
                                        style={{ background: c.border }}
                                        onClick={e => { e.stopPropagation(); onStepClick(fullStep); }}>
                                        Explore step <IconArrowRight size={14} />
                                      </button>
                                      <button
                                        className="db-step-regen-btn"
                                        onClick={e => handleRegenerateStep(e, fullStep)}
                                        disabled={regeneratingStepId !== null}
                                        title="Regenerate this step's content"
                                      >
                                        <RotateCwIcon size={13} />
                                        {String(regeneratingStepId) === String(step.id) ? "Regenerating…" : "Regenerate"}
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>

                  {/* Save/Delete pathway button at the bottom right */}
                  <div className="db-path-actions">
                    {!activePath.db_id && (
                      <button
                        className="db-regenerate-btn"
                        onClick={() => generate("", true)}
                        disabled={loading}
                      >
                        <RotateCwIcon size={14} className={loading && regeneratingAltIdx === selectedAltIdx ? "spinning" : ""} />
                        {loading && regeneratingAltIdx === selectedAltIdx ? "Regenerating..." : "Regenerate"}
                      </button>
                    )}

                    <button
                      className="db-delete-path-btn"
                      onClick={handleDeletePath}
                      disabled={loading || savingPath}
                    >
                      Delete Pathway
                    </button>

                    {activePath.db_id ? (
                      <button className="db-save-path-btn saved" disabled>
                        <IconCheck size={14} /> Saved to Review
                      </button>
                    ) : (
                      <button
                        className="db-save-path-btn"
                        onClick={handleSavePath}
                        disabled={savingPath}
                      >
                        {savingPath ? "Saving..." : "Save Pathway"}
                      </button>
                    )}
                  </div>
                </>
              )
            )}
          </div>
        )}
      </div>

      {/* Phase 2.3: Adaptive Detour & Replanning Preview Modal */}
      {showReplanModal && activeReplanProposal && (
        <ReplanningPreviewModal
          isOpen={showReplanModal}
          proposal={activeReplanProposal}
          onClose={() => setShowReplanModal(false)}
          onApproveSuccess={(approvedProp, approveRes) => {
            handleApplyDetourRoadmap(approvedProp, approveRes);
          }}
          onRejectSuccess={(rejectedProp) => {
            setShowReplanModal(false);
            setActiveReplanProposal(null);
            setReplanDecisionEvent({ type: "rejected", proposal: rejectedProp, ts: Date.now() });
          }}
        />
      )}
    </div>
  );
}

//worked 
