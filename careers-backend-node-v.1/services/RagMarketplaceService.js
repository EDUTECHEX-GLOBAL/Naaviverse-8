const axios = require("axios");
const dns = require("dns");
const http = require("http");
const https = require("https");
const net = require("net");
const Groq = require("groq-sdk");

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
]);

function ipv4ToInt(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function isBlockedIpv4(ip) {
  const num = ipv4ToInt(ip);
  if (num === null) return true;
  const inRange = (cidrBase, prefixLen) => {
    const base = ipv4ToInt(cidrBase);
    const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
    return (num & mask) === (base & mask);
  };
  return (
    inRange("0.0.0.0", 8) ||        // "This" network
    inRange("10.0.0.0", 8) ||       // RFC 1918 private
    inRange("100.64.0.0", 10) ||    // Carrier-grade NAT
    inRange("127.0.0.0", 8) ||      // Loopback
    inRange("169.254.0.0", 16) ||   // Link-local & cloud IMDS (169.254.169.254)
    inRange("172.16.0.0", 12) ||    // RFC 1918 private
    inRange("192.0.0.0", 24) ||     // IETF protocol assignments
    inRange("192.0.2.0", 24) ||     // TEST-NET-1
    inRange("192.168.0.0", 16) ||   // RFC 1918 private
    inRange("198.18.0.0", 15) ||    // Benchmarking
    inRange("198.51.100.0", 24) ||  // TEST-NET-2
    inRange("203.0.113.0", 24) ||   // TEST-NET-3
    inRange("224.0.0.0", 4) ||      // Multicast
    inRange("240.0.0.0", 4)         // Reserved / broadcast
  );
}

/**
 * Checks whether an IPv4 or IPv6 address is loopback, private, link-local,
 * cloud metadata, or otherwise unsafe for outbound SSRF-protected requests.
 */
function isBlockedIp(rawIp) {
  if (!rawIp || typeof rawIp !== "string") return true;
  const ip = rawIp.trim().split("%")[0].toLowerCase(); // strip IPv6 zone index
  const version = net.isIP(ip);
  if (version === 4) return isBlockedIpv4(ip);
  if (version !== 6) return true;

  if (ip === "::" || ip === "::1") return true;

  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (ip.startsWith("::ffff:")) {
    const rest = ip.slice(7);
    if (net.isIPv4(rest)) return isBlockedIpv4(rest);
    const hexParts = rest.split(":");
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const mappedV4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isBlockedIpv4(mappedV4);
      }
    }
    return true;
  }

  // Unique local addresses (fc00::/7 -> fc00..fdff), link-local (fe80::/10 -> fe80..febf), multicast (ff00::/8)
  const firstHextet = parseInt(ip.split(":")[0] || "0", 16);
  if (!Number.isFinite(firstHextet)) return true;
  if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10
  if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8

  return false;
}
const { s3MarketplaceService, splitCoursesOffered } = require("./S3MarketplaceService");
const {
  calculateMarketplaceScore,
  attachAnalyticsToItems,
  applyDiversityRule,
} = require("./MarketplaceRankingService");
const { ragTelemetryService } = require("./RagTelemetryService");
const { marketplaceIntelligenceService } = require("./MarketplaceIntelligenceService");

/**
 * Domain concept dictionary for query/document semantic expansion and strict
 * subject-relevance gating. Ensures specialized subjects (e.g., Physics, IELTS)
 * do not match unrelated generic college admissions consultants.
 */
const DOMAIN_CONCEPTS = {
  physics: {
    terms: ["physics", "mechanics", "kinematics", "electromagnetism", "thermodynamics", "optics", "quantum", "ap physics", "ib physics", "jee physics", "cbse physics", "laboratory", "lab", "stem"],
    strictRequired: ["physics", "mechanics", "kinematics", "electromagnetism", "thermodynamics", "optics", "ap physics", "ib physics"],
  },
  sat: {
    terms: ["sat", "digital sat", "bluebook", "college board", "psat", "standardized test", "test prep", "sat math", "sat reading", "mock exam", "practice test"],
    strictRequired: ["sat", "digital sat", "college board", "psat", "standardized test"],
  },
  ielts: {
    terms: ["ielts", "ielts academic", "english proficiency", "british council", "idp", "speaking practice", "listening", "band score", "esl"],
    strictRequired: ["ielts", "british council", "idp", "band score"],
  },
  toefl: {
    terms: ["toefl", "toefl ibt", "ets toefl", "english proficiency", "ibt"],
    strictRequired: ["toefl", "toefl ibt", "ets"],
  },
  jee: {
    terms: ["jee", "jee main", "jee advanced", "iit jee", "iit", "nit", "engineering entrance"],
    strictRequired: ["jee", "jee main", "jee advanced", "iit"],
  },
  neet: {
    terms: ["neet", "neet ug", "medical entrance", "mbbs", "aiims", "nta neet"],
    strictRequired: ["neet", "mbbs", "aiims", "medical entrance"],
  },
  university_application: {
    terms: ["university application", "college application", "admissions", "admission", "common app", "uc application", "counseling", "consulting", "essay", "personal statement", "lor", "ivy league", "placement", "advisory"],
    strictRequired: ["application", "admission", "admissions", "common app", "counseling", "consulting", "advisory", "essay"],
  },
  mathematics: {
    terms: ["math", "mathematics", "calculus", "algebra", "geometry", "trigonometry", "statistics", "ap calculus", "linear algebra"],
    strictRequired: ["mathematics", "calculus", "algebra", "geometry", "trigonometry", "statistics"],
  },
  computer_science: {
    terms: ["computer science", "programming", "coding", "python", "java", "c++", "algorithms", "data structures", "usaco", "software engineering"],
    strictRequired: ["computer science", "programming", "coding", "python", "algorithms", "usaco", "software engineering"],
  },
  biology: {
    terms: ["biology", "ap biology", "ib biology", "genetics", "anatomy", "physiology", "ecology", "microbiology", "cell biology", "premed", "life sciences"],
    strictRequired: ["biology", "genetics", "anatomy", "ecology", "microbiology", "biochemistry", "life sciences"],
  },
  chemistry: {
    terms: ["chemistry", "ap chemistry", "organic chemistry", "inorganic chemistry", "stoichiometry", "thermochemistry", "biochemistry", "chemical"],
    strictRequired: ["chemistry", "organic chemistry", "stoichiometry", "biochemistry", "chemical"],
  },
  economics: {
    terms: ["economics", "ap economics", "microeconomics", "macroeconomics", "econometrics", "finance", "monetary policy", "fiscal", "business"],
    strictRequired: ["economics", "microeconomics", "macroeconomics", "econometrics", "finance"],
  },
  robotics: {
    terms: ["robotics", "mechatronics", "arduino", "raspberry pi", "vex", "first robotics", "embedded systems", "autonomous", "cad"],
    strictRequired: ["robotics", "mechatronics", "arduino", "vex", "first robotics", "embedded"],
  },
  arts: {
    terms: ["arts", "fine arts", "visual arts", "art portfolio", "design portfolio", "architecture portfolio", "illustration", "architecture", "music", "filmmaking", "photography", "graphic design"],
    strictRequired: ["fine arts", "visual arts", "art portfolio", "design portfolio", "architecture", "music", "filmmaking", "photography"],
  },
  humanities: {
    terms: ["history", "world history", "apush", "literature", "psychology", "sociology", "philosophy", "debate", "humanities", "political science"],
    strictRequired: ["history", "literature", "psychology", "sociology", "philosophy", "debate", "political science"],
  },
  visa: {
    terms: ["visa", "f-1 visa", "f1 visa", "ds-160", "sevis", "i-20", "consular", "embassy", "immigration", "pre-departure"],
    strictRequired: ["visa", "f-1", "ds-160", "sevis", "i-20", "consular", "embassy", "immigration"],
  },
};

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "he",
  "in", "is", "it", "its", "of", "on", "or", "that", "the", "to", "was", "were",
  "will", "with", "this", "these", "those", "your", "our", "their", "into",
  "step", "student", "students", "grade", "prep", "preparation", "resources",
  "resource", "recommend", "recommendations", "help", "support", "program",
]);

// Generic high-frequency words that should not by themselves qualify an unrelated resource
const GENERIC_LOW_SIGNAL_TOKENS = new Set([
  "management", "essentials", "coaching", "foundation", "foundations", "skills",
  "guide", "course", "courses", "study", "learning", "training", "basics",
  "introduction", "overview", "review", "assessment", "readiness", "practice",
  "complete", "general", "workshop", "masterclass", "session", "sessions",
  "programs", "class", "education", "career", "technology", "data",
  "science", "engineering", "development", "opportunities", "outcomes", "studies",
  "grade", "standards", "standard", "record", "records", "verification", "verify",
  "institute", "student", "students", "step", "steps", "construct", "optimize",
  "deploy", "implement", "roadmap", "pathway",
]);

function tokenize(text = "") {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function addBigrams(tokens = []) {
  const out = [...tokens];
  for (let i = 0; i < tokens.length - 1; i++) {
    out.push(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return out;
}

/**
 * Computes cosine similarity between two sparse L2-normalized vector Maps.
 */
function cosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.size === 0 || vecB.size === 0) return 0;
  const [smaller, larger] = vecA.size <= vecB.size ? [vecA, vecB] : [vecB, vecA];
  let dot = 0;
  for (const [term, weight] of smaller.entries()) {
    const other = larger.get(term);
    if (other) dot += weight * other;
  }
  return Math.min(1, Math.max(0, dot));
}

/**
 * Computes dense vector cosine similarity when neural embeddings are used.
 */
function denseCosineSimilarity(a = [], b = []) {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (!normA || !normB) return 0;
  return Math.min(1, Math.max(0, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

/**
 * Deterministic 128-dim local dense semantic embedding using signed feature hashing
 * over unigrams, bigrams, character trigrams, and domain-cluster semantic axes.
 */
const DENSE_DIMS = 128;
const DOMAIN_KEYS = Object.keys(DOMAIN_CONCEPTS);

function hashTerm(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function computeLocalDenseEmbedding(text = "") {
  const vec = new Float32Array(DENSE_DIMS);
  const clean = String(text).toLowerCase();
  const tokens = tokenize(clean);

  // 1. Domain semantic axes (first 16 dims capture high-level subject semantics)
  for (let dIdx = 0; dIdx < DOMAIN_KEYS.length && dIdx < 16; dIdx++) {
    const terms = DOMAIN_CONCEPTS[DOMAIN_KEYS[dIdx]].terms;
    let hits = 0;
    for (const term of terms) {
      if (clean.includes(term)) hits += 1;
    }
    if (hits > 0) {
      vec[dIdx] += 2.5 * Math.min(3, hits);
    }
  }

  // 2. Unigram + bigram + char-trigram projections into remaining 112 dims
  const features = [...addBigrams(tokens)];
  for (const tok of tokens) {
    if (tok.length >= 4) {
      for (let i = 0; i <= tok.length - 3; i++) {
        features.push(`#3:${tok.slice(i, i + 3)}`);
      }
    }
  }

  for (const feat of features) {
    const h = hashTerm(feat);
    const dim = 16 + (h % (DENSE_DIMS - 16));
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[dim] += sign * (feat.startsWith("#3:") ? 0.35 : 1.0);
  }

  // L2 normalize
  let normSq = 0;
  for (let i = 0; i < DENSE_DIMS; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < DENSE_DIMS; i++) vec[i] /= norm;
  }
  return vec;
}


/**
 * Dynamic Step-to-"Courses Offered" matcher.
 * Evaluates ONLY step-specific text (title, description, subject, examType) against each
 * organization's "Courses Offered" column so:
 *  - Every academic/admissions/exam/board/subject step matches organizations genuinely offering those courses.
 *  - Steps unrelated to any course offered in the directory return 0 matches so the UI can guide
 *    the student to call with Naavi experts.
 */
const COURSE_CONCEPT_RULES = [
  // Primary anchor concepts (high specificity — if present in step, org's Courses Offered must match at least one)
  { id: "cbse", primary: true, weight: 3.5, stepRe: /\bcbse\b/i, courseRe: /\bcbse\b/i },
  { id: "icse", primary: true, weight: 3.5, stepRe: /\b(icse|isc)\b/i, courseRe: /\b(icse|isc)\b/i },
  { id: "ib", primary: true, weight: 3.5, stepRe: /\b(ib|ibdp|myp|international baccalaureate)\b/i, courseRe: /\b(ib|ibdp|myp)\b/i },
  { id: "igcse", primary: true, weight: 3.5, stepRe: /\b(igcse|cambridge|a-?levels?)\b/i, courseRe: /\b(igcse|a-?levels?|cambridge)\b/i },
  { id: "state_board", primary: true, weight: 3.0, stepRe: /\b(state board|tsbie|bieap|msbshse|tnbse|kseab|puc|gseb|upmsp|wbchse|indian board)\b/i, courseRe: /\b(state board|cbse|icse|isc)\b/i },
  { id: "sat", primary: true, weight: 3.5, stepRe: /\b(sat|digital sat|psat|bluebook)\b/i, courseRe: /\b(sat|psat)\b/i },
  { id: "act", primary: true, weight: 3.5, stepRe: /\bact\b/i, courseRe: /\bact\b/i },
  { id: "ielts", primary: true, weight: 3.5, stepRe: /\bielts\b/i, courseRe: /\bielts\b/i },
  { id: "toefl", primary: true, weight: 3.5, stepRe: /\btoefl\b/i, courseRe: /\btoefl\b/i },
  { id: "det", primary: true, weight: 3.5, stepRe: /\b(duolingo|det)\b/i, courseRe: /\b(duolingo|det)\b/i },
  { id: "ap", primary: true, weight: 3.2, stepRe: /\b(ap |advanced placement|ap calculus|ap physics|ap chemistry|ap biology|ap computer science|ap statistics|ap economics|ap english)\b/i, courseRe: /\b(ap |ap\b|honors & ap)/i },
  { id: "jee", primary: true, weight: 3.5, stepRe: /\b(jee|iit-?jee)\b/i, courseRe: /\bjee\b/i },
  { id: "neet", primary: true, weight: 3.5, stepRe: /\bneet\b/i, courseRe: /\bneet\b/i },
  { id: "cuet", primary: true, weight: 3.5, stepRe: /\bcuet\b/i, courseRe: /\bcuet\b/i },
  { id: "visa_predeparture", primary: true, weight: 3.5, stepRe: /\b(f-?1 visa|visa interview|ds-160|sevis|i-20|pre-?departure|consular|embassy)\b/i, courseRe: /\b(f-?1 visa|pre-?departure|visa)\b/i },
  { id: "research_capstone", primary: true, weight: 3.2, stepRe: /\b(research paper|academic research|independent research|capstone|publication|symposium|passion project)\b/i, courseRe: /\b(research|capstone|publication|symposium)\b/i },
  { id: "essays_lor", primary: true, weight: 3.2, stepRe: /\b(essay|essays|personal statement|common app|supplemental|sop|lor|letter of recommendation|recommendation letter|piq)\b/i, courseRe: /\b(essay|common app|sop\/lor)\b/i },
  { id: "scholarship_aid", primary: true, weight: 3.2, stepRe: /\b(scholarship|scholarships|financial aid|css profile|fafsa|education loan|merit aid|tuition funding)\b/i, courseRe: /\b(scholarship|financial aid|education loan)\b/i },
  { id: "interviews", primary: true, weight: 3.0, stepRe: /\b(admissions interview|mock interview|alumni interview|interview prep|interview preparation)\b/i, courseRe: /\b(interview|interviews)\b/i },
  { id: "robotics_olympiads", primary: true, weight: 3.0, stepRe: /\b(robotics|olympiad|olympiads|amc|aime|usamo|usaco)\b/i, courseRe: /\b(robotics|olympiads|amc|aime|usamo)\b/i },

  // Secondary academic, subject & admissions pathway concepts
  { id: "us_high_school", primary: false, weight: 2.2, stepRe: /\b(us high school|honors curriculum|a-g curriculum|dual credit|dual enrollment|credit alignment|coursework rigor|curriculum mapping|syllabus|syllabi)\b/i, courseRe: /\b(us high school|honors curriculum|credit alignment|course selection|course planning|dual credit|dual enrollment|curriculum support|cbse|ib|ap)\b/i },
  { id: "english_proficiency", primary: false, weight: 2.4, stepRe: /\b(english proficiency|esl|eap|academic english)\b/i, courseRe: /\b(ielts|toefl|duolingo|academic english|esl|eap)\b/i },
  { id: "mock_tests", primary: false, weight: 2.0, stepRe: /\b(mock test|practice test|timed test|diagnostic test|standardized test)\b/i, courseRe: /\b(mock tests|digital sat|act|sat|psat)\b/i },
  { id: "math", primary: false, weight: 2.4, stepRe: /\b(math|mathematics|calculus|precalculus|algebra|geometry|trigonometry|statistics|quantitative|number theory)\b/i, courseRe: /\b(math|mathematics|calculus|precalculus|algebra|geometry|trigonometry|statistics|quantitative)\b/i },
  { id: "physics", primary: false, weight: 2.6, stepRe: /\b(physics|mechanics|kinematics|electromagnetism|thermodynamics|optics)\b/i, courseRe: /\bphysics\b/i },
  { id: "chemistry", primary: false, weight: 2.6, stepRe: /\b(chemistry|stoichiometry|organic chemistry|inorganic chemistry)\b/i, courseRe: /\bchemistry\b/i },
  { id: "biology", primary: false, weight: 2.6, stepRe: /\b(biology|genetics|biochemistry|pre-?med|bs\/md|life sciences)\b/i, courseRe: /\b(biology|pre-?med|bs\/md)\b/i },
  { id: "science_lab", primary: false, weight: 2.0, stepRe: /\b(science|laboratory|lab hours|stem)\b/i, courseRe: /\b(science|physics|chemistry|biology|stem|research labs)\b/i },
  { id: "cs", primary: false, weight: 2.6, stepRe: /\b(computer science|coding|programming|python|algorithms|data structures|artificial intelligence|machine learning|data science|deep learning|ict)\b/i, courseRe: /\b(computer science|coding|python|artificial intelligence|machine learning|data science|deep learning|ict)\b/i },
  { id: "economics_business", primary: false, weight: 2.4, stepRe: /\b(economics|microeconomics|macroeconomics|commerce|business studies|finance)\b/i, courseRe: /\b(economics|commerce|business)\b/i },
  { id: "english_humanities", primary: false, weight: 2.2, stepRe: /\b(english literature|reading & writing|humanities|world history|us history|social studies|world languages|fine arts)\b/i, courseRe: /\b(english|literature|humanities|history|social studies|world languages|arts)\b/i },
  { id: "shortlisting_admissions", primary: false, weight: 2.2, stepRe: /\b(shortlist|shortlisting|early decision|early action|regular decision|admissions standards|academic record|transcript|gpa|college application|university application|admissions dossier|direct admissions|transfer pathway|subject prerequisites|prerequisites|college counseling|college readiness)\b/i, courseRe: /\b(admissions|shortlisting|early decision|college counseling|college readiness|pathway programs|course selection|course planning|credit alignment)\b/i },
  { id: "profile_extracurricular", primary: false, weight: 2.4, stepRe: /\b(extracurricular|profile building|leadership portfolio|candidacy|activities list|internship|career exploration|stream counseling)\b/i, courseRe: /\b(extracurricular|profile building|portfolio|internship|career exploration|stream counseling|4-year academic)\b/i },
  { id: "study_skills", primary: false, weight: 2.2, stepRe: /\b(study skills|executive function|time management|study schedule|problem-?solving velocity|critical thinking)\b/i, courseRe: /\b(executive function|study skills|critical thinking|4-year academic)\b/i },
];

function extractStepCourseSignals(stepCtx = {}) {
  const stepSpecificText = [
    stepCtx.title || "",
    stepCtx.description || "",
    stepCtx.subject || "",
    stepCtx.examType || "",
  ].filter(Boolean).join(" ").trim();

  let activeConcepts = COURSE_CONCEPT_RULES.filter((rule) => rule.stepRe.test(stepSpecificText));

  // If the step is explicitly about F-1 Visa Interview, do not treat generic "interview" as a separate primary anchor
  const hasVisaAnchor = activeConcepts.some((c) => c.id === "visa_predeparture");
  if (hasVisaAnchor) {
    activeConcepts = activeConcepts.filter((c) => c.id !== "interviews");
  }

  return {
    stepSpecificText,
    stepSpecificLower: stepSpecificText.toLowerCase(),
    activeConcepts,
    activePrimaries: activeConcepts.filter((c) => c.primary),
  };
}

function matchStepToCoursesOffered(stepSignals, docMeta = {}) {
  const coursesOffered = String(docMeta.coursesOffered || "").trim();
  const coursesLower = String(docMeta.coursesLower || coursesOffered.toLowerCase());
  const coursesList = Array.isArray(docMeta.coursesList) ? docMeta.coursesList : [];

  if (!coursesOffered) {
    return { hasCoursesData: false, matched: false, score: 0, ratio: 0, matchedCourses: [], matchedConcepts: [] };
  }

  const { stepSpecificLower, activeConcepts, activePrimaries } = stepSignals;
  const matchedCourses = [];
  const seenCourses = new Set();
  const matchedConcepts = [];
  const matchedPrimaries = [];
  let score = 0;

  if (activeConcepts.length > 0) {
    for (const rule of activeConcepts) {
      if (rule.courseRe.test(coursesLower)) {
        score += rule.weight;
        matchedConcepts.push(rule.id);
        if (rule.primary) matchedPrimaries.push(rule.id);
        for (const course of coursesList) {
          if (rule.courseRe.test(course) && !seenCourses.has(course)) {
            seenCourses.add(course);
            matchedCourses.push(course);
          }
        }
      }
    }

    if (activePrimaries.length > 0 && matchedPrimaries.length === 0) {
      return { hasCoursesData: true, matched: false, score: 0, ratio: 0, matchedCourses: [], matchedConcepts: [] };
    }

    const totalPossible = activeConcepts.reduce((sum, c) => sum + c.weight, 0) || 1;
    return {
      hasCoursesData: true,
      matched: matchedConcepts.length > 0,
      score: Math.round(score * 100) / 100,
      ratio: Math.round((score / totalPossible) * 1000) / 1000,
      matchedCourses: matchedCourses.slice(0, 6),
      matchedConcepts,
    };
  }

  // Fallback for any custom/niche course explicitly named verbatim in Courses Offered
  if (stepSpecificLower.length >= 4) {
    for (const course of coursesList) {
      const parenIdx = course.indexOf("(");
      const cleanCourse = (parenIdx > 0 ? course.slice(0, parenIdx) : course).trim().toLowerCase();
      if (cleanCourse.length >= 5 && new RegExp(`\\b${cleanCourse.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(stepSpecificLower)) {
        if (!seenCourses.has(course)) {
          seenCourses.add(course);
          matchedCourses.push(course);
          score += 2.5;
        }
      }
    }
  }

  return {
    hasCoursesData: true,
    matched: matchedCourses.length > 0,
    score: Math.round(score * 100) / 100,
    ratio: matchedCourses.length > 0 ? 0.75 : 0,
    matchedCourses: matchedCourses.slice(0, 6),
    matchedConcepts: matchedCourses.length > 0 ? ["direct_course_match"] : [],
  };
}

class RagMarketplaceService {
  constructor(options = {}) {
    this._vectorIndex = null;
    this._indexedSignature = null;
    this._s3PreparedCache = null;
    this._groqClient = options.groqClient || null;
    this._httpClient = options.httpClient || axios;
    this._dnsLookup = options.dnsLookup || ((hostname) => dns.promises.lookup(hostname, { all: true }));
    this._intelligence = options.intelligence || marketplaceIntelligenceService;
  }

  _getGroqClient() {
    if (this._groqClient) return this._groqClient;
    const apiKey =
      process.env.GROQ_API_KEY ||
      process.env.GROQ_API_KEY_1 ||
      process.env.GROQ_API_KEY1 ||
      "";
    if (!apiKey.trim()) return null;
    this._groqClient = new Groq({ apiKey: apiKey.trim() });
    return this._groqClient;
  }

  /**
   * 1. Step Information Extraction
   * Extracts structured intent, subject/exam, grade, curriculum, goal, budget,
   * location, delivery preference, and layer from a pathway step + student profile.
   */
  extractStepContext(payload = {}) {
    const step = payload.step || payload;
    const profile = payload.studentProfile || payload.profile || {};

    const title = String(step.title || step.name || step.macro_name || step.micro_name || step.nano_name || "").trim();
    const description = String(step.description || step.macro_description || step.micro_description || step.nano_description || "").trim();
    const subject = String(step.subject || step.exam || step.topic || "").trim();
    const examType = String(step.examType || step.exam || "").trim();
    const grade = String(step.grade || profile.grade || "").trim();
    const curriculum = String(step.curriculum || profile.curriculum || "").trim();
    const goal = String(step.goal || "").trim();
    const destination = String(step.destination || profile.destination || profile.targetCountry || "").trim();
    const studentGoal = String(profile.goal || profile.targetGoal || "").trim();
    const requiredResourceType = String(step.requiredResourceType || step.category || payload.category || "").trim().toLowerCase();
    const contentCategory = String(payload.contentCategory || step.contentCategory || profile.activeSegment || "academic").trim().toLowerCase();
    const layer = String(payload.layer || step.layer || "macro").trim().toLowerCase();
    const budgetMaxUsd = payload.budgetMaxUsd !== undefined && payload.budgetMaxUsd !== null
      ? Number(payload.budgetMaxUsd)
      : (profile.budgetMaxUsd !== undefined ? Number(profile.budgetMaxUsd) : null);
    const isFreeOnly = Boolean(payload.isFreeOnly || (budgetMaxUsd !== null && budgetMaxUsd === 0));
    const location = String(payload.location || step.location || profile.location || profile.country || "").trim();
    const deliveryPreference = String(payload.deliveryPreference || step.deliveryPreference || "").trim().toLowerCase();

    const combinedText = [title, description, subject, examType, grade, curriculum, goal, destination, requiredResourceType]
      .filter(Boolean)
      .join(" ");

    const titleAndExamDomains = this._detectDomains([title, subject, examType].filter(Boolean).join(" "));
    const detectedDomains = titleAndExamDomains.length > 0 ? titleAndExamDomains : this._detectDomains(combinedText);

    return {
      title,
      description,
      subject,
      examType,
      grade,
      curriculum,
      goal,
      destination,
      studentGoal,
      studentProfile: {
        email: profile.email || payload.email || "",
        grade,
        curriculum,
        financialSituation: profile.financialSituation || "",
        budgetMaxUsd: Number.isFinite(budgetMaxUsd) ? budgetMaxUsd : null,
        subjectInterests: profile.subjectInterests || [],
        learningPreferences: profile.learningPreferences || [],
        learningPreference: profile.learningPreference || "",
        pathwayProgress: profile.pathwayProgress || null,
      },
      requiredResourceType,
      contentCategory,
      layer: ["macro", "micro", "nano"].includes(layer) ? layer : "macro",
      budgetMaxUsd: Number.isFinite(budgetMaxUsd) ? budgetMaxUsd : null,
      isFreeOnly,
      location,
      deliveryPreference,
      combinedText,
      detectedDomains,
      pathId: String(step.path_id || payload.pathId || "").trim(),
      stepId: String(step._id || step.step_id || payload.stepId || "").trim(),
    };
  }

  _detectDomains(text = "") {
    const lower = String(text).toLowerCase();
    const matched = [];
    for (const [domain, cfg] of Object.entries(DOMAIN_CONCEPTS)) {
      if (cfg.terms.some((term) => new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(lower))) {
        matched.push(domain);
      }
    }
    return matched;
  }

  /**
   * 2. Document Preparation & Chunking
   * Splits each marketplace record into 3 semantic chunks so embeddings capture
   * identity/services, target outcomes/curriculum, and logistics/cost separately.
   */
  prepareDocumentChunks(item, source = "s3_excel") {
    const raw = item.rawColumns || {};
    const name = item.name || raw["Organization Name"] || "";
    const category = item.originalCategory || item.category || item.role || "";
    const services = item.goal || raw["Services Offered"] || "";
    const outcomes = item.outcomes || raw["Target Universities"] || raw["Target US Universities"] || "";
    const notes = item.features || raw["Notes & Description"] || "";
    const gradeFocus = item.gradeFocus || raw["Grade Focus"] || item.duration || "";
    const hq = item.headquarters || raw["Headquarters (City, State)"] || "";
    const region = item.region || item.usRegion || raw["Region"] || raw["US Region"] || "";
    const country = item.country || raw["Country"] || "";
    const accreditation = item.accreditation || raw["Accreditation / Trust Signal"] || "";
    const coursesOffered = String(item.coursesOffered || raw["Courses Offered"] || "").trim();
    const coursesList = Array.isArray(item.coursesList) && item.coursesList.length > 0
      ? item.coursesList
      : (typeof splitCoursesOffered === "function" ? splitCoursesOffered(coursesOffered) : []);
    const currency = item.currency || raw["Currency"] || "USD";
    const costStr = item.price !== undefined
      ? (Number(item.price) === 0 ? "Free" : `${currency} ${item.price}`)
      : (item.estimatedCostUsd !== undefined ? `$${item.estimatedCostUsd}` : (item.cost || ""));

    const chunks = [
      {
        chunkId: `${item._id}::identity`,
        chunkType: "identity_services",
        text: `${name}. Country: ${country}. Category: ${category}. Services: ${services}.`,
      },
      ...(coursesOffered ? [{
        chunkId: `${item._id}::courses`,
        chunkType: "courses_offered",
        text: `Courses Offered: ${coursesOffered}.`,
      }] : []),
      {
        chunkId: `${item._id}::outcomes`,
        chunkType: "target_outcomes",
        text: `Grade Focus: ${gradeFocus}. Target Outcomes: ${outcomes}. Accreditation: ${accreditation}. Details: ${notes}.`,
      },
      {
        chunkId: `${item._id}::logistics`,
        chunkType: "logistics_cost",
        text: `Location: ${hq} ${region} ${country}. Access: ${item.access || "Paid"} ${costStr}.`,
      },
    ];

    const fullText = chunks.map((c) => c.text).join(" ");
    const fullTokens = tokenize(fullText);
    const fullBigrams = addBigrams(fullTokens);
    const bigramSet = new Set();
    for (let i = 0; i < fullTokens.length - 1; i++) {
      bigramSet.add(`${fullTokens[i]}_${fullTokens[i + 1]}`);
    }
    const precomputedChunkTokens = chunks.map((chunk) => ({
      chunkType: chunk.chunkType,
      tokens: addBigrams(tokenize(chunk.text)),
    }));
    const denseVector = computeLocalDenseEmbedding(fullText);

    return {
      id: String(item._id),
      source,
      item,
      chunks,
      fullText,
      lowerFullText: fullText.toLowerCase(),
      fullBigrams,
      precomputedChunkTokens,
      denseVector,
      tokenSet: new Set(fullTokens),
      bigramSet,
      metadata: {
        id: String(item._id),
        source,
        category: (item.category || item.role || "resource").toLowerCase(),
        layer: (item.layer || "macro").toLowerCase(),
        costUsd: Number(item.estimatedCostUsd ?? item.cost ?? 0) || 0,
        isFree: item.access === "Free" || Number(item.price ?? item.estimatedCostUsd ?? item.cost) === 0,
        country: country.toLowerCase(),
        region: region.toLowerCase(),
        headquarters: hq.toLowerCase(),
        gradeFocus: gradeFocus.toLowerCase(),
        coursesOffered,
        coursesLower: coursesOffered.toLowerCase(),
        coursesList,
        isVerifiedProvider: Boolean(item.isVerifiedProvider || /^verified\b/i.test(accreditation)),
        website: item.website || "",
      },
    };
  }

  /**
   * 3. Embedding Generation & In-Memory Vector Index
   * Builds a TF-IDF + Bigram normalized vector index over all chunked documents.
   * Cached by dataset signature so Excel is never re-downloaded or re-indexed needlessly.
   */
  _buildVectorIndex(preparedDocs, signature) {
    if (this._vectorIndex && this._indexedSignature === signature) {
      return this._vectorIndex;
    }

    const docFreq = new Map();
    const chunkTokensList = [];

    for (const doc of preparedDocs) {
      const docChunkTokens = Array.isArray(doc.precomputedChunkTokens)
        ? doc.precomputedChunkTokens
        : doc.chunks.map((chunk) => ({
            chunkType: chunk.chunkType,
            tokens: addBigrams(tokenize(chunk.text)),
          }));
      chunkTokensList.push({ doc, docChunkTokens });

      const uniqueTermsInDoc = new Set();
      for (const { tokens } of docChunkTokens) {
        for (const t of tokens) uniqueTermsInDoc.add(t);
      }
      for (const term of uniqueTermsInDoc) {
        docFreq.set(term, (docFreq.get(term) || 0) + 1);
      }
    }

    const N = Math.max(1, preparedDocs.length);
    const idf = new Map();
    for (const [term, df] of docFreq.entries()) {
      idf.set(term, Math.log((N + 1) / (df + 1)) + 1);
    }

    const toVector = (tokens) => {
      const tf = new Map();
      for (const t of tokens) {
        tf.set(t, (tf.get(t) || 0) + 1);
      }
      const vec = new Map();
      let normSq = 0;
      for (const [term, count] of tf.entries()) {
        const weight = (1 + Math.log(count)) * (idf.get(term) || 1.0);
        vec.set(term, weight);
        normSq += weight * weight;
      }
      const norm = Math.sqrt(normSq);
      if (norm > 0) {
        for (const [term, w] of vec.entries()) {
          vec.set(term, w / norm);
        }
      }
      return vec;
    };

    const indexedDocs = chunkTokensList.map(({ doc, docChunkTokens }) => {
      const chunkVectors = docChunkTokens.map(({ chunk, chunkType, tokens }) => ({
        chunkType: chunkType || chunk?.chunkType,
        vector: toVector(tokens),
      }));
      const fullVector = toVector(
        Array.isArray(doc.fullBigrams) ? doc.fullBigrams : addBigrams(tokenize(doc.fullText))
      );
      const denseVector = doc.denseVector || computeLocalDenseEmbedding(doc.fullText);
      return {
        ...doc,
        chunkVectors,
        fullVector,
        denseVector,
      };
    });

    this._vectorIndex = {
      indexedDocs,
      idf,
      toQueryVector: (text) => {
        const baseTokens = tokenize(text);
        const expanded = [...baseTokens];
        // Expand with domain synonyms if a domain is detected
        for (const domain of this._detectDomains(text)) {
          for (const term of DOMAIN_CONCEPTS[domain].terms) {
            expanded.push(...tokenize(term));
          }
        }
        return toVector(addBigrams(expanded));
      },
      toDenseQueryVector: (text) => {
        const expandedParts = [text];
        for (const domain of this._detectDomains(text)) {
          expandedParts.push(DOMAIN_CONCEPTS[domain].terms.join(" "));
        }
        return computeLocalDenseEmbedding(expandedParts.join(" "));
      },
    };
    this._indexedSignature = signature;

    return this._vectorIndex;
  }

  /**
   * 4. Strict Subject/Domain Relevance Gate
   * Prevents generic admissions consultants from matching specialized subject
   * steps like Physics or IELTS.
   */
  _passesDomainGate(doc, stepCtx) {
    if (!stepCtx.detectedDomains || stepCtx.detectedDomains.length === 0) {
      return true;
    }

    // Check if the step has specialized subject/exam domains
    for (const domain of stepCtx.detectedDomains) {
      const cfg = DOMAIN_CONCEPTS[domain];
      if (!cfg || !cfg.strictRequired) continue;
      const hasMatch = cfg.strictRequired.some((kw) => doc.lowerFullText.includes(kw));
      if (hasMatch) return true;
    }

    return false;
  }

  /**
   * 5. Metadata Filtering (Layer, Category, Budget, Location)
   */
  _passesMetadataFilters(doc, stepCtx) {
    const meta = doc.metadata;

    // Layer filter (Macro/Micro/Nano preservation)
    if (stepCtx.layer && meta.layer !== stepCtx.layer) {
      return false;
    }

    // Category filter if explicitly requested
    if (
      stepCtx.requiredResourceType &&
      stepCtx.requiredResourceType !== "all" &&
      ["mentor", "vendor", "distributor", "institution", "resource"].includes(stepCtx.requiredResourceType) &&
      meta.category !== stepCtx.requiredResourceType
    ) {
      return false;
    }

    // Budget filter
    if (stepCtx.isFreeOnly && !meta.isFree) {
      return false;
    }
    if (stepCtx.budgetMaxUsd !== null && meta.costUsd > stepCtx.budgetMaxUsd) {
      return false;
    }

    return true;
  }

  /**
   * 6. Semantic Retrieval + Hybrid Reranking
   * Supports retrievalMode: "tfidf" | "dense" | "hybrid" (default "hybrid").
   */
  async retrieveFromInternalIndex(
    stepCtx,
    { s3Items = [], dbItems = [], datasetVersion = "none", dbSignature = null, retrievalMode = "hybrid", rankingMode = "baseline", returnMeta = false, excludeIds = [] } = {}
  ) {
    const tRetrieveStart = Date.now();
    const computedDbSig = dbSignature || `${dbItems.length}`;
    const signature = `${datasetVersion}::db:${computedDbSig}::s3:${s3Items.length}`;

    let index;
    let vectorIndexHit = false;
    let vectorIndexingMs = 0;

    if (this._vectorIndex && this._indexedSignature === signature) {
      index = this._vectorIndex;
      vectorIndexHit = true;
    } else {
      const tIdxStart = Date.now();
      const s3PrepSig = `${datasetVersion}::${s3Items.length}`;
      let preparedS3;
      if (this._s3PreparedCache && this._s3PreparedCache.sig === s3PrepSig) {
        preparedS3 = this._s3PreparedCache.docs;
      } else {
        preparedS3 = s3Items.map((it) => this.prepareDocumentChunks(it, "s3_excel"));
        this._s3PreparedCache = { sig: s3PrepSig, docs: preparedS3 };
      }
      const preparedDb = dbItems.map((it) => this.prepareDocumentChunks(it, "mongodb"));

      // Deduplicate by id (MongoDB items take precedence over S3 items if same _id)
      const seen = new Set();
      const allPrepared = [];
      for (const doc of [...preparedDb, ...preparedS3]) {
        if (seen.has(doc.id)) continue;
        seen.add(doc.id);
        allPrepared.push(doc);
      }

      if (allPrepared.length === 0) {
        return returnMeta ? { items: [], meta: { vectorIndexHit: false, vectorIndexingMs: 0, retrievalMs: 0 } } : [];
      }
      index = this._buildVectorIndex(allPrepared, signature);
      vectorIndexingMs = Date.now() - tIdxStart;
    }

    const queryVec = index.toQueryVector(stepCtx.combinedText);
    const queryDenseVec = index.toDenseQueryVector(stepCtx.combinedText);
    const mode = ["tfidf", "dense", "hybrid"].includes(retrievalMode) ? retrievalMode : "hybrid";

    const candidates = [];

    const SPECIALIZED_NON_US_EXAMS = new Set(["jee", "neet", "ielts", "toefl"]);
    const stepCourseSignals = extractStepCourseSignals(stepCtx);
    const excludeIdSet = new Set(Array.isArray(excludeIds) ? excludeIds.map((id) => String(id)) : []);
    const queryTokens = tokenize(stepCtx.combinedText);
    const queryBigrams = new Set(addBigrams(queryTokens).filter((t) => t.includes("_")));
    const meaningfulQueryTokens = queryTokens.filter((t) => !GENERIC_LOW_SIGNAL_TOKENS.has(t));
    const stepLower = stepCtx.combinedText.toLowerCase();

    for (const doc of index.indexedDocs) {
      if (excludeIdSet.has(doc.id)) continue;
      if (!this._passesMetadataFilters(doc, stepCtx)) continue;

      const isS3AcademicPrep =
        doc.source === "s3_excel" &&
        (!stepCtx.contentCategory || stepCtx.contentCategory === "academic");

      let courseMatch = { hasCoursesData: false, matched: false, score: 0, ratio: 0, matchedCourses: [], matchedConcepts: [] };
      if (isS3AcademicPrep && doc.metadata.coursesOffered) {
        courseMatch = matchStepToCoursesOffered(stepCourseSignals, doc.metadata);
        // Strictly require a real Courses Offered match for this step; unrelated steps yield 0 matches
        if (!courseMatch.matched) continue;
      }

      const hasSpecializedExamOnly =
        (stepCtx.detectedDomains || []).length > 0 &&
        stepCtx.detectedDomains.every((d) => SPECIALIZED_NON_US_EXAMS.has(d));

      if (!isS3AcademicPrep || (hasSpecializedExamOnly && !courseMatch.matched)) {
        if (!this._passesDomainGate(doc, stepCtx)) continue;
      }

      // Sparse TF-IDF + bigram cosine similarity (Courses Offered chunk weighted highest)
      const chunkSims = doc.chunkVectors.map((cv) => {
        const sim = cosineSimilarity(queryVec, cv.vector);
        const weight =
          cv.chunkType === "courses_offered"
            ? 1.35
            : cv.chunkType === "identity_services"
              ? 1.15
              : cv.chunkType === "target_outcomes"
                ? 1.0
                : 0.75;
        return sim * weight;
      });
      const maxChunkSim = Math.max(...chunkSims, 0);
      const fullSim = cosineSimilarity(queryVec, doc.fullVector);
      const tfidfScore = Math.min(1, 0.6 * maxChunkSim + 0.4 * fullSim);

      // Dense 128-dim semantic cosine similarity
      const denseScore = denseCosineSimilarity(queryDenseVec, doc.denseVector);

      const semanticScore =
        mode === "tfidf"
          ? tfidfScore
          : mode === "dense"
            ? denseScore
            : Math.min(1, 0.55 * tfidfScore + 0.45 * denseScore);

      // Minimum semantic threshold & Phase 3 Step-to-Resource Relevance Tiering
      const docBigrams = doc.bigramSet || new Set();
      const exactTokenHits = queryTokens.filter((t) => doc.tokenSet ? doc.tokenSet.has(t) : doc.lowerFullText.includes(t)).length;
      const meaningfulTokenHits = meaningfulQueryTokens.filter((t) => doc.tokenSet ? doc.tokenSet.has(t) : doc.lowerFullText.includes(t)).length;
      let exactBigramHits = 0;
      for (const bg of queryBigrams) {
        if (docBigrams.has(bg)) exactBigramHits++;
      }

      // Apply strict lexical gates to non-S3 items; allow verified S3 US-prep directory items
      // matching the requested layer + partner category to rank smoothly on academic steps.
      if (!isS3AcademicPrep) {
        const minSemanticGate = mode === "dense" ? 0.50 : mode === "hybrid" ? 0.26 : 0.08;
        if (mode === "hybrid" && tfidfScore === 0 && exactTokenHits === 0) {
          continue;
        }
        // Do not treat a lone generic word (e.g. "management", "admissions", "university", "education") as sufficient evidence
        if (meaningfulQueryTokens.length > 0 && meaningfulTokenHits === 0 && exactBigramHits === 0) {
          continue;
        }
        // If all query tokens were generic (e.g. "Class 9 Science Learning Resources"), require strong multi-token or phrase match
        if (meaningfulQueryTokens.length === 0 && exactTokenHits < 2 && exactBigramHits === 0 && tfidfScore < 0.38) {
          continue;
        }
        // Title-only / empty-description records require stronger multi-token or TF-IDF evidence
        if (doc.tokenSet && doc.tokenSet.size <= 6 && meaningfulTokenHits < 2 && tfidfScore < 0.40) {
          continue;
        }
        if (semanticScore < minSemanticGate && (mode === "tfidf" ? exactTokenHits === 0 : exactTokenHits < 2)) {
          continue;
        }
      }

      // Narrow program/degree mismatch guard (e.g., "Economics Program ..." must not match general "Career Confusion Counselling")
      const itemTitleLower = String(doc.item?.name || doc.item?.title || "").toLowerCase();
      if (/\beconomics program\b/.test(itemTitleLower) && !/\beconomics\b/.test(stepLower)) {
        continue;
      }
      // Engineering readiness assessments should not appear on SAT/ACT/GRE test-prep steps
      if (/\b(sat|act|gre|gmat|ielts|toefl)\b/.test(stepLower) && /\breadiness assessment\b/.test(itemTitleLower) && !/\b(sat|act|gre|gmat|ielts|toefl)\b/.test(doc.lowerFullText)) {
        continue;
      }

      const rawDescLen = String(doc.item?.description || doc.item?.goal || "").replace(/s2\s*→\s*s6/gi, "").trim().length;
      const rawFeatLen = String(doc.item?.features || doc.item?.outcomes || "").trim().length;
      const hasRichMetadata = rawDescLen >= 12 || rawFeatLen >= 15;
      const meaningfulCoverage = meaningfulQueryTokens.length > 0 ? meaningfulTokenHits / meaningfulQueryTokens.length : 0;
      const matchTier = (exactBigramHits >= 1 || meaningfulCoverage >= 0.5) && semanticScore >= 0.33 && hasRichMetadata
        ? "strong"
        : "acceptable";

      // Location boost if specified
      let locationBonus = 0;
      if (stepCtx.location) {
        const locLower = stepCtx.location.toLowerCase();
        if (doc.metadata.headquarters.includes(locLower) || doc.metadata.region.includes(locLower)) {
          locationBonus = 0.1;
        }
      }

      // Boost Courses Offered match strength + verified HQ/Branch providers + tier fit
      let tierQualityBonus = 0;
      if (isS3AcademicPrep) {
        const rep = Number(doc.item?.reputationScore || doc.item?.placementRate || 0.9);
        const verifiedBoost = doc.metadata.isVerifiedProvider ? 0.12 : 0;
        const courseBoost = courseMatch.matched
          ? Math.min(0.28, 0.10 + 0.18 * (courseMatch.ratio || 0))
          : 0;
        if (stepCtx.layer === "nano") {
          tierQualityBonus = courseBoost + verifiedBoost + Math.min(0.16, Math.max(0, (rep - 0.85) * 1.0));
        } else if (stepCtx.layer === "macro") {
          const freeBoost = doc.metadata.isFree ? 0.05 : 0;
          tierQualityBonus = courseBoost + verifiedBoost + 0.04 + freeBoost;
        } else {
          tierQualityBonus = courseBoost + verifiedBoost + 0.04;
        }
      }

      candidates.push({
        doc,
        semanticSimilarity: Math.min(1, Math.max(isS3AcademicPrep ? 0.30 : 0, semanticScore) + locationBonus + tierQualityBonus),
        tfidfScore,
        denseScore,
        exactTokenHits,
        meaningfulTokenHits,
        exactBigramHits,
        matchTier: courseMatch.matched && courseMatch.ratio >= 0.5 ? "strong" : matchTier,
        courseMatchScore: courseMatch.score || 0,
        courseMatchRatio: courseMatch.ratio || 0,
        matchedCourses: courseMatch.matchedCourses || [],
        matchedConcepts: courseMatch.matchedConcepts || [],
      });
    }

    if (candidates.length === 0) {
      const retrievalMs = Date.now() - tRetrieveStart;
      return returnMeta ? { items: [], meta: { vectorIndexHit, vectorIndexingMs, retrievalMs } } : [];
    }

    // Sort by semantic similarity; retain balanced India + USA S3 candidates (up to 120) PLUS MongoDB items
    candidates.sort((a, b) => b.semanticSimilarity - a.semanticSimilarity);
    const indiaCands = candidates.filter((c) => c.doc.source === "s3_excel" && c.doc.metadata.country === "india");
    const nonIndiaS3Cands = candidates.filter((c) => c.doc.source === "s3_excel" && c.doc.metadata.country !== "india");
    const nonS3Cands = candidates.filter((c) => c.doc.source !== "s3_excel");
    let topPool;
    if (indiaCands.length > 0 && nonIndiaS3Cands.length > 0) {
      topPool = [
        ...indiaCands.slice(0, 60),
        ...nonIndiaS3Cands.slice(0, 60),
        ...nonS3Cands.slice(0, 30),
      ];
    } else {
      topPool = candidates.slice(0, 120);
    }
    const poolIds = new Set(topPool.map((c) => c.doc.id));
    for (const cand of candidates.slice(120)) {
      if (cand.doc.source === "mongodb" && !poolIds.has(cand.doc.id)) {
        topPool.push(cand);
        poolIds.add(cand.doc.id);
      }
    }

    const itemsWithAnalytics = await attachAnalyticsToItems(
      topPool.map((c) => c.doc.item),
      {
        searchQuery: stepCtx.combinedText,
        pathId: stepCtx.pathId,
        stepId: stepCtx.stepId,
      }
    );

    const sims = topPool.map((c) => c.semanticSimilarity);
    const minSim = Math.min(...sims);
    const maxSim = Math.max(...sims);
    const simSpan = Math.max(0.05, maxSim - minSim);

    const rMode = ["baseline", "personalized", "feedback_enhanced"].includes(rankingMode)
      ? rankingMode
      : "baseline";

    const reranked = topPool.map((cand, idx) => {
      const scoredItem = itemsWithAnalytics[idx];
      const naaviScore = scoredItem.naavi_score || 60;
      const normSem = Math.min(1, 0.35 + 0.65 * ((cand.semanticSimilarity - minSim) / simSpan));
      const semPct = Math.round(normSem * 100);

      const candidateWithSource = { ...scoredItem, source: cand.doc.source };
      const personalizationInfo = this._intelligence.computePersonalizationSignal(candidateWithSource, stepCtx);
      const qualityInfo = this._intelligence.computeResourceQualityScore(candidateWithSource, { normSem });
      const feedbackScore = qualityInfo.feedbackSignal.usefulnessScore;

      let relevanceScore;
      if (rMode === "personalized") {
        relevanceScore = Math.round((0.60 * semPct + 0.25 * naaviScore + 0.15 * personalizationInfo.personalizationScore) * 10) / 10;
      } else if (rMode === "feedback_enhanced") {
        relevanceScore = Math.round((0.55 * semPct + 0.20 * naaviScore + 0.10 * personalizationInfo.personalizationScore + 0.15 * feedbackScore) * 10) / 10;
      } else {
        // Production baseline: 65% calibrated semantic relevance + 35% 10-factor Naavi Score
        relevanceScore = Math.round((0.65 * semPct + 0.35 * naaviScore) * 10) / 10;
      }

      const confidence = Math.round(Math.min(0.99, Math.max(0.35, 0.55 * normSem + 0.45 * (naaviScore / 100))) * 100) / 100;
      const expl = this._intelligence.buildStructuredExplanation(candidateWithSource, stepCtx, {
        normSem,
        qualityInfo,
        personalizationInfo,
      });

      return {
        ...scoredItem,
        source: cand.doc.source,
        aiSuggested: false,
        verified: true,
        retrievalMode: mode,
        rankingMode: rMode,
        semanticSimilarity: Math.round(cand.semanticSimilarity * 1000) / 1000,
        normalizedSimilarity: Math.round(normSem * 1000) / 1000,
        personalizationScore: personalizationInfo.personalizationScore,
        qualityScore: qualityInfo.qualityScore,
        qualityBreakdown: qualityInfo.qualityBreakdown,
        provenance: qualityInfo.provenance,
        relevanceScore,
        confidence,
        matchTier: cand.matchTier || "acceptable",
        courseMatchScore: cand.courseMatchScore || 0,
        courseMatchRatio: cand.courseMatchRatio || 0,
        matchedCourses: cand.matchedCourses || [],
        matchedConcepts: cand.matchedConcepts || [],
        coursesOffered: cand.doc.metadata.coursesOffered || "",
        explanation: expl.explanation,
        explanationDetails: expl.explanationDetails,
      };
    });

    reranked.sort((a, b) => b.relevanceScore - a.relevanceScore);
    const finalItems = applyDiversityRule(reranked);
    const retrievalMs = Date.now() - tRetrieveStart;

    return returnMeta
      ? { items: finalItems, meta: { vectorIndexHit, vectorIndexingMs, retrievalMs } }
      : finalItems;
  }

  _buildExplanation(item, stepCtx, source, sim) {
    const parts = [];
    if (stepCtx.subject || stepCtx.title) {
      parts.push(`Matches "${stepCtx.subject || stepCtx.title}"`);
    }
    if (item.goal) {
      parts.push(`offers ${item.goal}`);
    }
    if (item.outcomes) {
      parts.push(`targets ${item.outcomes}`);
    }
    const sourceLabel = source === "s3_excel" ? "S3 Marketplace Directory" : source === "mongodb" ? "Naavi Partner Catalog" : "Verified External Source";
    return `${parts.join("; ")} (via ${sourceLabel}, similarity ${Math.round(sim * 100)}%).`;
  }

  /**
   * 7. Verified External Retrieval (LLM + Live HTTP Website Verification)
   * Used ONLY when S3 + MongoDB lack enough relevant matches.
   * Never fabricates websites, ratings, or prices, and never writes to S3/MongoDB.
   */
  async retrieveVerifiedExternalResources(stepCtx, limit = 5, telemetryOut = null) {
    const tExtStart = Date.now();
    const groq = this._getGroqClient();
    if (!groq) {
      return [];
    }

    const prompt = `You are a factual educational resource finder.
For the student pathway step below, suggest up to ${limit} REAL, well-known, verifiable educational organizations, official exam portals, or courses with their exact official homepage URL.
Rules:
- Only suggest real organizations you are certain exist (e.g., Khan Academy, MIT OpenCourseWare, PhET, College Board, British Council, Physics Classroom, edX, Coursera).
- If the step topic is nonsensical, impossible, or you are not certain of real verified providers, return {"candidates": []}.
- NEVER invent URLs, prices, or ratings. Return JSON only: {"candidates":[{"name":"...","website":"https://...","category":"vendor|institution|mentor|resource","services":"...","isFree":true,"why":"..."}]}.

Step Title: ${stepCtx.title}
Subject/Exam: ${stepCtx.subject}
Description: ${stepCtx.description}
Grade: ${stepCtx.grade}
Curriculum: ${stepCtx.curriculum}
Goal: ${stepCtx.goal}
Budget Max USD: ${stepCtx.budgetMaxUsd ?? "Any"}`;

    const candidateModels = process.env.GROQ_MODEL
      ? [process.env.GROQ_MODEL]
      : ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"];

    let candidates = [];
    let lastErr = null;
    for (const model of candidateModels) {
      try {
        const completion = await groq.chat.completions.create({
          model,
          messages: [{ role: "user", content: prompt }],
          temperature: 0.1,
          response_format: { type: "json_object" },
        });
        if (telemetryOut) {
          telemetryOut.groqModel = model;
          telemetryOut.groqInputTokens = Number(completion?.usage?.prompt_tokens || 0);
          telemetryOut.groqOutputTokens = Number(completion?.usage?.completion_tokens || 0);
        }
        const rawContent = completion?.choices?.[0]?.message?.content || "{}";
        const parsed = JSON.parse(rawContent);
        candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (lastErr) {
      console.warn("[RagMarketplace] External LLM candidate lookup failed:", lastErr.message);
      if (telemetryOut) telemetryOut.externalVerificationMs = Date.now() - tExtStart;
      return [];
    }

    const slice = candidates
      .slice(0, limit)
      .filter((c) => {
        if (!c?.name || !c?.website || !/^https?:\/\//i.test(c.website)) return false;
        // Reject search-engine result URLs and fabricated query links
        if (/^https?:\/\/(?:www\.)?(?:google\.|bing\.com\/search|duckduckgo\.com|search\.yahoo\.com)/i.test(c.website)) {
          return false;
        }
        return true;
      });
    if (telemetryOut) {
      telemetryOut.externalDiscoveredCount = candidates.length;
      telemetryOut.externalRejectionReasons = telemetryOut.externalRejectionReasons || {};
    }
    const recordExtReject = (reason) => {
      if (!telemetryOut) return;
      telemetryOut.externalRejectionReasons[reason] = (telemetryOut.externalRejectionReasons[reason] || 0) + 1;
    };

    // Bounded concurrency pool (max 5 simultaneous outbound HTTP verifications)
    const maxConcurrency = Math.max(1, Math.min(5, Number(process.env.MAX_EXTERNAL_VERIFY_CONCURRENCY) || 5));
    const verifications = new Array(slice.length);
    let cursor = 0;
    const worker = async () => {
      while (cursor < slice.length) {
        const idx = cursor++;
        try {
          const val = await this._verifyExternalUrl(slice[idx].website, stepCtx);
          verifications[idx] = { status: "fulfilled", value: val };
        } catch (reason) {
          verifications[idx] = { status: "rejected", reason };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(maxConcurrency, slice.length) }, () => worker()));

    const queryTokens = tokenize(stepCtx.combinedText);
    const verified = [];

    for (let i = 0; i < slice.length; i++) {
      const cand = slice[i];
      const settle = verifications[i];
      if (!settle || settle.status !== "fulfilled") {
        recordExtReject("http_request_failed");
        continue;
      }
      const verification = settle.value;
      if (!verification?.reachable || verification.isParked || verification.isSoft404) {
        recordExtReject(verification?.isParked ? "parked_domain" : verification?.isSoft404 ? "soft_404" : (verification?.blockedReason || "unreachable_url"));
        continue;
      }

      // Verify provider identity against hostname, page title, or body text
      const providerTokens = tokenize(cand.name).filter((t) => t.length >= 3);
      const pageComposite = `${verification.hostname || ""} ${verification.pageTitle || ""} ${verification.bodySnippet || ""}`.toLowerCase();
      const identityMatched =
        providerTokens.length === 0 ||
        providerTokens.some((tok) => pageComposite.includes(tok));
      if (!identityMatched) {
        recordExtReject("identity_mismatch");
        continue;
      }

      // Verify domain & service relevance against fetched page content (never trust LLM claims alone over irrelevant page content)
      const fetchedPageText = `${verification.pageTitle || ""} ${verification.bodySnippet || ""}`.trim().toLowerCase();
      const candText = fetchedPageText || `${cand.name} ${cand.services || ""} ${cand.why || ""}`.toLowerCase();
      if (stepCtx.detectedDomains.length > 0) {
        const domainOk = stepCtx.detectedDomains.some((d) => {
          const req = DOMAIN_CONCEPTS[d]?.strictRequired || [];
          return req.some((kw) => candText.includes(kw));
        });
        if (!domainOk) {
          recordExtReject("irrelevant_page_content");
          continue;
        }
      }

      // Compute dynamic external relevance score (no hardcoded 78) using 65/35 weighting
      const candTokens = new Set(tokenize(`${cand.name} ${cand.services || ""} ${cand.why || ""} ${verification.pageTitle || ""}`));
      const overlapCount = queryTokens.filter((t) => candTokens.has(t)).length;
      const tokenOverlapRatio = queryTokens.length > 0 ? overlapCount / queryTokens.length : 0.4;
      const titleBonus = verification.pageTitle && queryTokens.some((t) => verification.pageTitle.toLowerCase().includes(t)) ? 0.15 : 0;
      const extSemNorm = Math.min(0.95, Math.max(0.42, 0.42 + 0.45 * tokenOverlapRatio + titleBonus));
      const externalTrustBaseline = 70; // Neutral HTTP-verified external baseline (no fabricated ratings)
      const relevanceScore = Math.round((0.65 * (extSemNorm * 100) + 0.35 * externalTrustBaseline) * 10) / 10;
      const confidence = Math.round(Math.min(0.95, Math.max(0.45, 0.6 * extSemNorm + 0.4 * (externalTrustBaseline / 100))) * 100) / 100;

      const category = ["mentor", "vendor", "distributor", "institution", "resource"].includes(
        String(cand.category || "").toLowerCase()
      )
        ? String(cand.category).toLowerCase()
        : "resource";

      const extItem = {
        _id: `ext_rag_${verified.length + 1}`,
        name: String(cand.name).trim(),
        role: category,
        category,
        layer: stepCtx.layer,
        website: String(cand.website).trim(),
        goal: String(cand.services || "").trim(),
        access: cand.isFree ? "Free" : "Unknown",
        cost: cand.isFree ? "0" : "Check Provider Website",
        average_rating: null, // Never fabricate ratings for external suggestions
        checkoutType: "external",
        source: "verified_external",
        sourceType: "verified_external",
        aiSuggested: true,
        verified: true,
        verificationStatus: {
          httpStatus: verification.status,
          verifiedAt: new Date().toISOString(),
          pageTitle: verification.pageTitle || null,
          identityMatched: true,
        },
        relevanceScore,
        confidence,
        matchTier: cand.matchTier || "acceptable",
      };
      const qualityInfo = this._intelligence.computeResourceQualityScore(extItem, { normSem: extSemNorm });
      const personalizationInfo = this._intelligence.computePersonalizationSignal(extItem, stepCtx);
      const expl = this._intelligence.buildStructuredExplanation(extItem, stepCtx, {
        normSem: extSemNorm,
        qualityInfo,
        personalizationInfo,
      });
      extItem.qualityScore = qualityInfo.qualityScore;
      extItem.qualityBreakdown = qualityInfo.qualityBreakdown;
      extItem.provenance = qualityInfo.provenance;
      extItem.personalizationScore = personalizationInfo.personalizationScore;
      extItem.explanation = expl.explanation;
      extItem.explanationDetails = expl.explanationDetails;

      verified.push(extItem);
    }

    verified.sort((a, b) => b.relevanceScore - a.relevanceScore);
    if (telemetryOut) telemetryOut.externalVerificationMs = Date.now() - tExtStart;
    return verified;
  }

  /**
   * 7b. Step-Specific Naavi AI-Generated Learning Resource Fallback
   * Supports Macro (Free), Micro (2 Naavi Credits), and Nano (4 Naavi Credits).
   * Never fabricates third-party providers, URLs, prices, ratings, or purchases.
   */
  validateGeneratedResource(raw, stepCtx = {}, view = "macro") {
    if (!raw || typeof raw !== "object") {
      return { valid: false, reason: "malformed_structure" };
    }
    const v = String(view || "macro").toLowerCase().trim();
    if (!["macro", "micro", "nano"].includes(v)) {
      return { valid: false, reason: "invalid_view_for_generation" };
    }
    const title = String(raw.title || "").trim();
    const description = String(raw.description || "").trim();
    const learningOutcome = String(raw.learningOutcome || raw.learning_outcome || "").trim();
    const actionableSteps = Array.isArray(raw.actionableSteps || raw.actionable_steps)
      ? (raw.actionableSteps || raw.actionable_steps).map((s) => String(s || "").trim()).filter(Boolean)
      : [];

    if (!title || description.length < 20 || !learningOutcome || actionableSteps.length === 0) {
      return { valid: false, reason: "incomplete_generated_fields" };
    }

    const composite = `${title} ${description} ${learningOutcome} ${actionableSteps.join(" ")}`;
    const lowerComposite = composite.toLowerCase();
    const stepText = `${stepCtx.title || ""} ${stepCtx.description || ""} ${stepCtx.subject || ""} ${stepCtx.curriculum || ""} ${stepCtx.examType || ""}`.toLowerCase();

    // Reject fabricated URLs, third-party prices, ratings, or accreditation/enrollment claims
    if (/https?:\/\/|www\./i.test(composite)) {
      return { valid: false, reason: "fabricated_url_claim" };
    }
    if (/(?:\$|₹|\bUSD\b|\bINR\b|\bEUR\b|\bGBP\b)\s*\d/i.test(composite) || /\b(?:tuition|enroll now|accredited certification|certified diploma|4\.\d\s*\/\s*5|5 stars|buy now|purchase course)\b/i.test(composite)) {
      return { valid: false, reason: "fabricated_price_or_provider_claim" };
    }
    if (/\b(data science|machine learning)\b/i.test(composite) && !/\b(data science|machine learning)\b/i.test(stepText)) {
      return { valid: false, reason: "off_topic_generated_content" };
    }
    if (/\b(diagnos(?:e|is)|clinical therapy|prescrib(?:e|ing)|medical treatment|cure anxiety|cure depression)\b/i.test(composite)) {
      return { valid: false, reason: "unsafe_clinical_claim" };
    }

    // Topic alignment: require at least one meaningful step token in generated output
    const stepTokens = tokenize(`${stepCtx.title || ""} ${stepCtx.subject || ""} ${stepCtx.examType || ""}`)
      .filter((t) => !GENERIC_LOW_SIGNAL_TOKENS.has(t));
    if (stepTokens.length > 0 && !stepTokens.some((tok) => lowerComposite.includes(tok))) {
      return { valid: false, reason: "generic_or_off_topic_content" };
    }

    // Exam & curriculum mismatch checks
    if (/\bsat\b/.test(stepText) && !/\b(ielts|toefl)\b/.test(stepText) && /\b(ielts|toefl)\b/.test(lowerComposite)) {
      return { valid: false, reason: "exam_mismatch" };
    }
    if (/\bielts\b/.test(stepText) && !/\b(toefl|sat)\b/.test(stepText) && /\b(toefl|sat)\b/.test(lowerComposite)) {
      return { valid: false, reason: "exam_mismatch" };
    }
    if (/\btoefl\b/.test(stepText) && !/\b(ielts|sat)\b/.test(stepText) && /\b(ielts|sat)\b/.test(lowerComposite)) {
      return { valid: false, reason: "exam_mismatch" };
    }
    if (/\bjee\b/.test(stepText) && !/\bneet\b/.test(stepText) && /\bneet\b/.test(lowerComposite)) {
      return { valid: false, reason: "exam_mismatch" };
    }
    if (/\bneet\b/.test(stepText) && !/\bjee\b/.test(stepText) && /\bjee\b/.test(lowerComposite)) {
      return { valid: false, reason: "exam_mismatch" };
    }
    if (/\bcbse\b/.test(stepText) && /\b(icse|igcse)\b/.test(lowerComposite) && !/\bcbse\b/.test(lowerComposite)) {
      return { valid: false, reason: "curriculum_mismatch" };
    }
    if (/\bicse\b/.test(stepText) && /\b(cbse|igcse)\b/.test(lowerComposite) && !/\bicse\b/.test(lowerComposite)) {
      return { valid: false, reason: "curriculum_mismatch" };
    }

    return {
      valid: true,
      item: {
        title,
        description,
        learningOutcome,
        actionableSteps: actionableSteps.slice(0, 5),
        safetyNote: raw.safetyNote ? String(raw.safetyNote).trim() : null,
      },
    };
  }

  async _invokeGroqWithTimeout(groq, model, prompt, perAttemptMs) {
    let timerId = null;
    try {
      return await Promise.race([
        groq.chat.completions.create({
          model,
          messages: [{ role: "user", content: prompt }],
          temperature: 0.2,
          max_tokens: 950,
          response_format: { type: "json_object" },
        }),
        new Promise((_, reject) => {
          timerId = setTimeout(() => reject(new Error("GENERATION_ATTEMPT_TIMEOUT")), perAttemptMs);
        }),
      ]);
    } finally {
      if (timerId) clearTimeout(timerId);
    }
  }

  _buildGenerationPrompt(stepCtx, view, count, excludeTitles = []) {
    const viewRoleDesc = view === "macro"
      ? "Macro (Free): introductory guidance, clear explanations, checklists, and safe everyday learning activities."
      : view === "micro"
        ? "Micro (2 Naavi Credits): structured topic-specific study packs, worked practice plans, preparation roadmaps, and guided exercises."
        : "Nano (4 Naavi Credits): detailed personalized diagnostic assessments, individualized milestone roadmaps, step-by-step coaching plans, and focused mastery plans.";
    const avoidClause = excludeTitles.length > 0
      ? `\n- Do NOT repeat or paraphrase these already-generated titles: ${excludeTitles.map((t) => `"${t}"`).join(", ")}.`
      : "";

    return `Create ${count} distinct, original, step-specific Naavi AI learning resource(s) for the student Path Engine step below.
View Level: ${viewRoleDesc}

Rules:
- Tailor strictly to the exact step title, description, subject, exam type, curriculum/board, grade, destination, and goal below.
- Generate ${count} non-duplicate resources with distinct titles and actionable steps.${avoidClause}
- Do NOT invent any URLs, websites, third-party organizations/mentors/vendors, dollar/rupee prices, ratings, certifications, or enrollment claims.
- For science steps, include safe hands-on or structured experiments using everyday materials.
- For math steps, include topic-specific worked examples and practice sets aligned with the exact board/grade.
- For exam steps (SAT, IELTS, TOEFL, JEE, NEET), target ONLY the requested exam and never mix exams.
- For mental-wellbeing/stress steps, provide practical study/stress-management techniques, do NOT claim clinical therapy/diagnosis, and include a safetyNote encouraging help from a trusted adult or qualified counselor for serious distress.
- Return JSON ONLY: {"resources":[{"title":"...","description":"...","learningOutcome":"...","actionableSteps":["...","..."],"safetyNote":"optional or empty"}]}.

Step Title: ${stepCtx.title || ""}
Step Description: ${stepCtx.description || ""}
Subject: ${stepCtx.subject || ""}
Exam Type: ${stepCtx.examType || ""}
Grade: ${stepCtx.grade || ""}
Curriculum/Board: ${stepCtx.curriculum || ""}
Academic Stage: ${stepCtx.stage || ""}
Destination: ${stepCtx.destination || ""}
Goal: ${stepCtx.goal || ""}
Content Category: ${stepCtx.contentCategory || stepCtx.studentProfile?.activeSegment || ""}
Sub-Segment: ${stepCtx.subSegment || stepCtx.studentProfile?.subSegment || ""}`;
  }

  async generateStepSpecificResources(stepCtx = {}, options = {}) {
    const tGenStart = Date.now();
    const view = String(options.view || stepCtx.layer || "macro").toLowerCase().trim();
    if (!["macro", "micro", "nano"].includes(view)) {
      return {
        status: "invalid_view_for_generation",
        items: [],
        ms: Date.now() - tGenStart,
        retries: 0,
        timedOut: false,
        model: null,
        reason: "Unsupported Marketplace view for AI generation.",
      };
    }

    const groq = this._getGroqClient();
    if (!groq) {
      return {
        status: "generation_unavailable",
        items: [],
        ms: Date.now() - tGenStart,
        retries: 0,
        timedOut: false,
        model: null,
        reason: "GROQ_API_KEY is not configured.",
      };
    }

    const count = Math.max(1, Math.min(3, Number(options.count) || 2));
    const dedupKey = `${String(stepCtx.title || "").toLowerCase()}::${String(stepCtx.subject || "").toLowerCase()}::${String(stepCtx.curriculum || "").toLowerCase()}::${view}::${count}`;
    if (!this._inFlightGeneration) this._inFlightGeneration = new Map();
    if (this._inFlightGeneration.has(dedupKey)) {
      return this._inFlightGeneration.get(dedupKey);
    }

    const runPromise = (async () => {
      const creditCost = view === "macro" ? 0 : view === "micro" ? 2 : 4;
      const costDisplay = view === "macro" ? "Free" : `${creditCost} Naavi Credits`;
      const totalBudgetMs = Math.max(1500, Number(options.timeoutMs ?? process.env.RAG_GENERATION_TIMEOUT_MS ?? 7000));
      const perAttemptMs = Math.max(800, Math.min(4000, Number(options.perAttemptTimeoutMs || Math.floor(totalBudgetMs * 0.6))));
      const candidateModels = process.env.GROQ_MODEL
        ? [process.env.GROQ_MODEL]
        : ["llama-3.1-8b-instant", "llama-3.3-70b-versatile"];

      let retries = 0;
      let usedModel = null;
      let lastErr = null;
      let timedOut = false;
      const validItems = [];
      const seenGenTitles = new Set();
      const rejectionReasons = [];
      const nowIso = new Date().toISOString();

      const executePass = async (neededCount, excludeTitles = []) => {
        const prompt = this._buildGenerationPrompt(stepCtx, view, neededCount, excludeTitles);
        for (const model of candidateModels) {
          for (let attempt = 0; attempt <= 1; attempt++) {
            const remainingMs = totalBudgetMs - (Date.now() - tGenStart);
            if (remainingMs < 500) {
              timedOut = true;
              return [];
            }
            try {
              const completion = await this._invokeGroqWithTimeout(
                groq,
                model,
                prompt,
                Math.min(perAttemptMs, remainingMs)
              );
              usedModel = model;
              const rawContent = completion?.choices?.[0]?.message?.content || "{}";
              const parsed = JSON.parse(rawContent);
              lastErr = null;
              return Array.isArray(parsed.resources) ? parsed.resources : [];
            } catch (err) {
              lastErr = err;
              const msg = String(err?.message || "");
              const isTimeout = msg.includes("TIMEOUT");
              const isRateLimit = msg.includes("429") || /rate limit/i.test(msg);
              const isTransient = isRateLimit || /\b50[0234]\b|econnreset|etimedout/i.test(msg);
              if (isTimeout) timedOut = true;
              if (isTransient && attempt === 0 && (totalBudgetMs - (Date.now() - tGenStart)) >= 1200) {
                retries += 1;
                await new Promise((r) => setTimeout(r, 150));
                continue;
              }
              break;
            }
          }
        }
        return [];
      };

      const collectValid = (rawList) => {
        for (let i = 0; i < rawList.length && validItems.length < count; i++) {
          const check = this.validateGeneratedResource(rawList[i], stepCtx, view);
          if (!check.valid) {
            rejectionReasons.push(check.reason);
            continue;
          }
          const g = check.item;
          const titleKey = g.title.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
          if (seenGenTitles.has(titleKey)) {
            rejectionReasons.push("duplicate_generated_title");
            continue;
          }
          seenGenTitles.add(titleKey);
          validItems.push({
            _id: `gen_${view}_${Date.now()}_${validItems.length + 1}`,
            name: g.title,
            title: g.title,
            description: g.description,
            learningOutcome: g.learningOutcome,
            actionableSteps: g.actionableSteps,
            safetyNote: g.safetyNote,
            role: "Naavi AI-Generated Resource",
            category: null,
            layer: view,
            access: view === "macro" ? "Free" : "Naavi Credits",
            cost: view === "macro" ? "0" : costDisplay,
            price: view === "macro" ? 0 : null,
            creditCost,
            costDisplay,
            currency: null,
            url: null,
            website: null,
            average_rating: null,
            source: "generated",
            sourceType: "generated",
            source_type: "generated",
            aiGenerated: true,
            verified: false,
            generatedAt: nowIso,
            generationModel: usedModel,
            stepContextUsed: {
              title: stepCtx.title || "",
              subject: stepCtx.subject || "",
              examType: stepCtx.examType || "",
              grade: stepCtx.grade || "",
              curriculum: stepCtx.curriculum || "",
              destination: stepCtx.destination || "",
              contentCategory: stepCtx.contentCategory || "",
              subSegment: stepCtx.subSegment || "",
              view,
            },
            why: g.learningOutcome,
            next_step: g.actionableSteps.join(" -> "),
          });
        }
      };

      const firstBatch = await executePass(count, []);
      collectValid(firstBatch);

      // Targeted top-up if first pass yielded partial valid items and budget remains
      const remainingAfterFirst = totalBudgetMs - (Date.now() - tGenStart);
      if (validItems.length > 0 && validItems.length < count && remainingAfterFirst >= 1500) {
        const topUpBatch = await executePass(
          count - validItems.length,
          validItems.map((it) => it.title)
        );
        collectValid(topUpBatch);
      }

      if (validItems.length > 0) {
        return {
          status: validItems.length < count ? "generated_partial" : "generated_ok",
          items: validItems,
          ms: Date.now() - tGenStart,
          retries,
          timedOut,
          partialPreserved: validItems.length < count,
          model: usedModel,
          rejectionReasons,
          reason: validItems.length < count ? "Partial valid results preserved within time budget." : null,
        };
      }

      const errMsg = String(lastErr?.message || "");
      const isRateLimit = errMsg.includes("429") || /rate limit/i.test(errMsg);
      const status = timedOut
        ? "generation_timeout"
        : isRateLimit
          ? "generation_rate_limited"
          : (rejectionReasons.length > 0 ? "generation_validation_failed" : "generation_failed");

      return {
        status,
        items: [],
        ms: Date.now() - tGenStart,
        retries,
        timedOut,
        partialPreserved: false,
        model: usedModel,
        rejectionReasons,
        reason: timedOut
          ? "AI generation exceeded timeout budget."
          : isRateLimit
            ? "AI generation rate limited."
            : (rejectionReasons.length > 0 ? `Generated output failed validation: ${rejectionReasons.join(", ")}` : "AI generation unavailable."),
      };
    })();

    this._inFlightGeneration.set(dedupKey, runPromise);
    try {
      return await runPromise;
    } finally {
      this._inFlightGeneration.delete(dedupKey);
    }
  }

  /**
   * Validates that a URL uses HTTP/HTTPS, has no embedded credentials, does not
   * target blocked hostnames, and resolves exclusively to public IP addresses.
   */
  async _validateSafeUrl(rawUrl) {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch (_) {
      return { safe: false, reason: "INVALID_URL" };
    }

    if (!["http:", "https:"].includes(parsed.protocol)) {
      return { safe: false, reason: "UNSUPPORTED_PROTOCOL" };
    }
    if (parsed.username || parsed.password) {
      return { safe: false, reason: "CREDENTIALS_IN_URL" };
    }

    const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (
      !hostname ||
      BLOCKED_HOSTNAMES.has(hostname) ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") ||
      hostname.endsWith(".internal")
    ) {
      return { safe: false, reason: "BLOCKED_HOSTNAME" };
    }

    // If hostname is a literal IP, validate directly without DNS
    if (net.isIP(hostname)) {
      if (isBlockedIp(hostname)) {
        return { safe: false, reason: "BLOCKED_IP" };
      }
      return {
        safe: true,
        parsed,
        resolvedIp: hostname,
        family: net.isIPv6(hostname) ? 6 : 4,
      };
    }

    // Resolve DNS and ensure every returned address is public
    let addresses = [];
    try {
      addresses = await this._dnsLookup(hostname);
    } catch (_) {
      return { safe: false, reason: "DNS_RESOLUTION_FAILED" };
    }

    if (!Array.isArray(addresses) || addresses.length === 0) {
      return { safe: false, reason: "NO_DNS_RECORDS" };
    }

    for (const entry of addresses) {
      if (!entry?.address || isBlockedIp(entry.address)) {
        return { safe: false, reason: "BLOCKED_DNS_IP" };
      }
    }

    const chosen = addresses[0];
    return {
      safe: true,
      parsed,
      resolvedIp: chosen.address,
      family: chosen.family || (net.isIPv6(chosen.address) ? 6 : 4),
    };
  }

  /**
   * Verifies an external URL safely with SSRF protection, DNS-rebinding pinning,
   * and per-hop redirect validation (max 3 redirects).
   */
  async _verifyExternalUrl(url, _stepCtx) {
    let currentUrl = url;
    const maxHops = 3;

    try {
      for (let hop = 0; hop <= maxHops; hop++) {
        const check = await this._validateSafeUrl(currentUrl);
        if (!check.safe) {
          return { reachable: false, status: null, pageTitle: null, blockedReason: check.reason };
        }

        // Pin socket lookup to the already-validated IP to prevent DNS rebinding
        const pinnedLookup = (_host, opts, cb) => {
          if (opts && opts.all) {
            return cb(null, [{ address: check.resolvedIp, family: check.family }]);
          }
          return cb(null, check.resolvedIp, check.family);
        };
        const httpAgent = new http.Agent({ lookup: pinnedLookup });
        const httpsAgent = new https.Agent({ lookup: pinnedLookup, servername: check.parsed.hostname });

        const resp = await this._httpClient.get(currentUrl, {
          timeout: 5000,
          maxRedirects: 0,
          httpAgent,
          httpsAgent,
          validateStatus: (status) => status >= 200 && status < 400,
          headers: { "User-Agent": "NaaviMarketplaceVerifier/1.0" },
        });

        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers?.location;
          if (!location || hop === maxHops) {
            return { reachable: false, status: resp.status, pageTitle: null, blockedReason: "REDIRECT_LIMIT_OR_MISSING_LOCATION" };
          }
          currentUrl = new URL(location, currentUrl).toString();
          continue;
        }

        if (resp.status < 200 || resp.status >= 400) {
          return { reachable: false, status: resp.status, pageTitle: null, blockedReason: `HTTP_${resp.status}` };
        }

        const rawHtml = typeof resp.data === "string" ? resp.data.slice(0, 16000) : "";
        const titleMatch = rawHtml.match(/<title[^>]*>([^<]+)<\/title>/i);
        const pageTitle = titleMatch ? titleMatch[1].trim() : null;
        const bodySnippet = rawHtml
          .replace(/<script[\s\S]*?<\/script>/gi, " ")
          .replace(/<style[\s\S]*?<\/style>/gi, " ")
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 3000);

        const lowerTitleAndBody = `${pageTitle || ""} ${bodySnippet}`.toLowerCase();
        const isParked = [
          "domain is for sale",
          "buy this domain",
          "parked free",
          "sedoparking",
          "hugedomains",
          "afternic",
          "dan.com",
        ].some((sig) => lowerTitleAndBody.includes(sig));

        const lowerTitle = (pageTitle || "").toLowerCase();
        const isSoft404 =
          ["404 not found", "page not found", "error 404"].some((sig) => lowerTitle.includes(sig)) ||
          lowerTitleAndBody.includes("this page does not exist");

        return {
          reachable: !isParked && !isSoft404,
          status: resp.status,
          hostname: check.parsed.hostname,
          pageTitle,
          bodySnippet,
          isParked,
          isSoft404,
        };
      }
      return { reachable: false, status: null, pageTitle: null };
    } catch (_) {
      return { reachable: false, status: null, pageTitle: null };
    }
  }

  /**
   * 8. Main End-to-End RAG Recommendation Pipeline
   */
  _buildTopicSynonyms(stepCtx = {}) {
    const text = `${stepCtx.title || ""} ${stepCtx.description || ""} ${stepCtx.subject || ""}`.toLowerCase();
    const extras = [];
    if (/\bquadratic\b/.test(text)) extras.push("quadratic formula factorization discriminant roots algebra polynomial");
    if (/\bforce\b|\bpressure\b/.test(text)) extras.push("newton laws mechanics atmospheric pressure contact non-contact physics");
    if (/\bstress\b|\banxiety\b|\bburnout\b/.test(text)) extras.push("mindfulness coping relaxation mental wellbeing counseling resilience");
    if (/\bresume\b|\bcv\b/.test(text)) extras.push("ats portfolio software engineering interview career prep");
    if (/\bsat\b/.test(text)) extras.push("digital sat bluebook college board practice test");
    if (/\bielts\b/.test(text)) extras.push("ielts academic british council idp band score speaking");
    if (/\btoefl\b/.test(text)) extras.push("toefl ibt ets speaking listening academic english");
    if (/\bjee\b/.test(text)) extras.push("jee main jee advanced iit physics chemistry mathematics");
    if (/\bneet\b/.test(text)) extras.push("neet ug biology chemistry physics medical mbbs");
    if (/\bbachelor\b|\badmission\b/.test(text) && /\bcomputer science\b/.test(text)) {
      extras.push("common app undergraduate cs admissions university shortlisting essay");
    }
    return extras.join(" ").trim();
  }

  async retrieveMultiPullCandidates(stepCtx, options = {}, candidatePoolLimit = 24) {
    const synonymText = this._buildTopicSynonyms(stepCtx);
    const pulls = [
      {
        strategy: "exact_topic",
        query: [stepCtx.title, stepCtx.description].filter(Boolean).join(" ").trim(),
      },
      {
        strategy: "topic_synonyms",
        query: [stepCtx.title, synonymText].filter(Boolean).join(" ").trim(),
      },
      {
        strategy: "curriculum_grade_subject",
        query: [stepCtx.curriculum, stepCtx.grade, stepCtx.subject, stepCtx.title].filter(Boolean).join(" ").trim(),
      },
      {
        strategy: "exam_goal",
        query: [stepCtx.examType, stepCtx.goal, stepCtx.destination, stepCtx.subject].filter(Boolean).join(" ").trim(),
      },
    ].filter((p) => p.query.length > 0);

    const seenQueries = new Set();
    const uniquePulls = [];
    for (const p of pulls) {
      const key = p.query.toLowerCase();
      if (seenQueries.has(key)) continue;
      seenQueries.add(key);
      uniquePulls.push(p);
    }

    const dedupMap = new Map();
    let totalRawHits = 0;
    let duplicatesRemovedAcrossPulls = 0;
    let lastMeta = { vectorIndexHit: false, vectorIndexingMs: 0, retrievalMs: 0 };

    const runPull = async (pull) => {
      const pullCtx = { ...stepCtx, combinedText: pull.query };
      const { items, meta } = await this.retrieveFromInternalIndex(pullCtx, {
        ...options,
        returnMeta: true,
      });
      if (meta) {
        lastMeta = {
          vectorIndexHit: lastMeta.vectorIndexHit || meta.vectorIndexHit,
          vectorIndexingMs: lastMeta.vectorIndexingMs + (meta.vectorIndexingMs || 0),
          retrievalMs: lastMeta.retrievalMs + (meta.retrievalMs || 0),
        };
      }
      for (const item of items || []) {
        totalRawHits += 1;
        const id = String(item._id || item.id || item.resourceId || "");
        if (!id) continue;
        const existing = dedupMap.get(id);
        if (!existing) {
          dedupMap.set(id, { ...item, pullStrategy: pull.strategy });
        } else {
          duplicatesRemovedAcrossPulls += 1;
          if (Number(item.relevanceScore || 0) > Number(existing.relevanceScore || 0)) {
            dedupMap.set(id, { ...item, pullStrategy: pull.strategy });
          }
        }
      }
    };

    for (const pull of uniquePulls) {
      await runPull(pull);
    }

    let pullsExecuted = uniquePulls.length;
    if (dedupMap.size < candidatePoolLimit && stepCtx.combinedText) {
      pullsExecuted += 1;
      await runPull({ strategy: "broad_relevant", query: stepCtx.combinedText });
    }

    const merged = Array.from(dedupMap.values()).sort(
      (a, b) => Number(b.relevanceScore || 0) - Number(a.relevanceScore || 0)
    );

    return {
      items: merged,
      meta: lastMeta,
      pullStats: {
        pullsExecuted,
        totalRawHits,
        uniqueCandidates: merged.length,
        duplicatesRemovedAcrossPulls,
      },
    };
  }

  async recommendForStep(payload = {}, options = {}) {
    const tApiStart = Date.now();
    const retrievalMode = payload.retrievalMode || options.retrievalMode || process.env.RAG_RETRIEVAL_MODE || "hybrid";
    const rankingMode = payload.rankingMode || options.rankingMode || process.env.RAG_RANKING_MODE || "baseline";
    const embeddingProvider = process.env.RAG_EMBEDDING_PROVIDER || "local_dense";
    const stepCtx = this.extractStepContext(payload);

    if (!stepCtx.combinedText.trim()) {
      const telemetry = ragTelemetryService.recordEvent({
        retrievalMode,
        embeddingProvider,
        totalApiMs: Date.now() - tApiStart,
        resultCount: 0,
        emptyResult: true,
      });
      return {
        stepContext: stepCtx,
        recommendations: [],
        counts: { total: 0, s3: 0, mongodb: 0, verifiedExternal: 0 },
        noReliableMatches: true,
        telemetry,
        message: "Insufficient step details to generate relevant recommendations.",
      };
    }

    const limit = Math.min(20, Math.max(1, Number(payload.limit || options.limit || 8)));
    const rawTopK = Number(payload.topK || options.topK || 0);
    const candidatePoolLimit = rawTopK > 0
      ? Math.min(100, Math.max(limit, rawTopK))
      : limit;
    const allowExternal = payload.allowExternal !== false && options.allowExternal !== false;

    // Load cached S3 dataset (never downloads Excel per request when cache is warm)
    let s3Items = [];
    let datasetMetadata = null;
    let s3Error = null;
    let s3CacheHit = null;
    try {
      const s3Res = await s3MarketplaceService.getMarketplaceDataset();
      s3Items = s3Res.items || [];
      datasetMetadata = s3Res.metadata || null;
      s3CacheHit = Boolean(datasetMetadata?.cacheHit);
    } catch (err) {
      s3Error = { code: err.code || "S3_ERROR", message: err.message };
    }

    const dbItems = Array.isArray(options.dbItems) ? options.dbItems : [];
    const dbSignature = options.dbSignature || null;
    const excludeIds = Array.isArray(payload.excludeIds)
      ? payload.excludeIds
      : (Array.isArray(options.excludeIds) ? options.excludeIds : []);

    // Retrieve & rerank from S3 + MongoDB via multiple targeted pulls
    const { items: internalRecs, meta: retrieveMeta, pullStats } = await this.retrieveMultiPullCandidates(stepCtx, {
      s3Items,
      dbItems,
      datasetVersion: datasetMetadata?.datasetVersion || "none",
      dbSignature,
      retrievalMode,
      rankingMode,
      excludeIds,
    }, candidatePoolLimit);

    let finalRecs = internalRecs.slice(0, candidatePoolLimit);
    let externalRecs = [];
    const extTelemetry = {
      groqModel: null,
      groqInputTokens: 0,
      groqOutputTokens: 0,
      externalVerificationMs: 0,
    };

    // Trigger verified external retrieval ONLY if internal datasets lack enough relevant matches
    // Enforce a strict configurable time budget so slow external LLM/URL verification never blocks interactive recommendations
    const externalBudgetMs = Number(
      payload.externalVerifyBudgetMs ?? options.externalVerifyBudgetMs ?? process.env.RAG_EXTERNAL_VERIFY_BUDGET_MS ?? 2000
    );
    if (allowExternal && finalRecs.length < Math.min(3, limit) && externalBudgetMs > 0) {
      const tExt = Date.now();
      let timerId = null;
      try {
        const timeoutPromise = new Promise((resolve) => {
          timerId = setTimeout(() => resolve({ timedOut: true, items: [] }), externalBudgetMs);
        });
        const extPromise = this.retrieveVerifiedExternalResources(stepCtx, limit - finalRecs.length, extTelemetry)
          .then((items) => ({ timedOut: false, items: Array.isArray(items) ? items : [] }));
        const raceRes = await Promise.race([extPromise, timeoutPromise]);
        if (raceRes.timedOut) {
          extTelemetry.externalVerificationMs = Date.now() - tExt;
          extTelemetry.externalVerificationTimedOut = true;
          console.warn(`[RagMarketplace] External verification exceeded ${externalBudgetMs}ms budget; returning ${finalRecs.length} dataset matches.`);
        } else {
          externalRecs = raceRes.items;
          finalRecs = [...finalRecs, ...externalRecs].slice(0, limit);
        }
      } finally {
        if (timerId) clearTimeout(timerId);
      }
    }

    const counts = {
      total: finalRecs.length,
      s3: finalRecs.filter((r) => r.source === "s3_excel").length,
      mongodb: finalRecs.filter((r) => r.source === "mongodb").length,
      verifiedExternal: finalRecs.filter((r) => r.source === "verified_external").length,
    };

    const telemetry = ragTelemetryService.recordEvent({
      retrievalMode,
      embeddingProvider,
      groqModel: extTelemetry.groqModel,
      groqInputTokens: extTelemetry.groqInputTokens,
      groqOutputTokens: extTelemetry.groqOutputTokens,
      embeddingTokens: 0,
      s3CacheHit,
      mongoCacheHit: options.mongoCacheHit ?? null,
      vectorIndexHit: retrieveMeta.vectorIndexHit,
      vectorIndexingMs: retrieveMeta.vectorIndexingMs,
      retrievalMs: retrieveMeta.retrievalMs,
      externalVerificationMs: extTelemetry.externalVerificationMs,
      totalApiMs: Date.now() - tApiStart,
      resultCount: finalRecs.length,
      emptyResult: finalRecs.length === 0,
      failed: Boolean(s3Error && finalRecs.length === 0),
      errorCode: s3Error?.code || null,
    });
    if (extTelemetry.externalVerificationTimedOut && telemetry) {
      telemetry.externalVerificationTimedOut = true;
    }

    // Record non-blocking recommendation history
    try {
      this._intelligence.recordRecommendationHistory({
        studentEmail: stepCtx.studentProfile?.email || "",
        pathId: stepCtx.pathId,
        stepId: stepCtx.stepId,
        domain: stepCtx.detectedDomains?.[0] || "general",
        rankingMode,
        recommendations: finalRecs,
      });
    } catch (_) { }

    return {
      stepContext: {
        title: stepCtx.title,
        subject: stepCtx.subject,
        grade: stepCtx.grade,
        curriculum: stepCtx.curriculum,
        layer: stepCtx.layer,
        detectedDomains: stepCtx.detectedDomains,
        retrievalMode,
        rankingMode,
      },
      recommendations: finalRecs,
      counts,
      noReliableMatches: finalRecs.length === 0,
      telemetry,
      pullStats,
      ...(datasetMetadata ? { datasetMetadata } : {}),
      ...(s3Error ? { s3Error } : {}),
    };
  }

  /**
   * 9. Full-Pathway Multi-Step RAG Recommendation Pipeline
   * Evaluates each eligible pathway step independently using its own intent,
   * while reusing a single S3 + MongoDB index pass across 100+ steps.
   */
  async recommendForPathway(payload = {}, options = {}) {
    const tPathwayStart = Date.now();
    const steps = Array.isArray(payload.steps) ? payload.steps : [];
    const studentProfile = payload.studentProfile || payload.profile || {};
    const layer = String(payload.layer || "macro").toLowerCase().trim();
    const limitPerStep = Math.min(10, Math.max(1, Number(payload.limitPerStep || 5)));
    const deduplicateAcrossSteps = Boolean(payload.deduplicateAcrossSteps);
    const allowExternal = payload.allowExternal !== false && options.allowExternal !== false;

    const seenResourceIds = new Set();
    const stepResults = [];
    let totalRecommendations = 0;
    let emptySteps = 0;
    let crossStepDuplicates = 0;
    let externalStepsCount = 0;

    for (let idx = 0; idx < steps.length; idx++) {
      const step = steps[idx];
      if (!step || step.status === "inactive" || step.status === "delete") continue;

      if (step.layerLocked) {
        stepResults.push({
          stepId: String(step._id || step.step_id || idx + 1),
          stepTitle: step.title || step.name || step.macro_name || `Step ${idx + 1}`,
          layerLocked: true,
          recommendations: [],
          counts: { total: 0, s3: 0, mongodb: 0, verifiedExternal: 0 },
          noReliableMatches: false,
        });
        continue;
      }

      const stepRes = await this.recommendForStep(
        {
          step,
          studentProfile,
          layer,
          limit: deduplicateAcrossSteps ? Math.min(15, limitPerStep * 2) : limitPerStep,
          allowExternal,
          pathId: payload.pathId || step.path_id || "",
          budgetMaxUsd: payload.budgetMaxUsd,
          location: payload.location,
        },
        options
      );

      let recs = stepRes.recommendations || [];
      let stepDups = 0;
      const freshRecs = [];
      for (const r of recs) {
        if (seenResourceIds.has(String(r._id))) {
          stepDups++;
          if (!deduplicateAcrossSteps) freshRecs.push(r);
        } else {
          freshRecs.push(r);
        }
      }
      crossStepDuplicates += stepDups;

      const selected = freshRecs.slice(0, limitPerStep);
      for (const r of selected) seenResourceIds.add(String(r._id));

      if (selected.length === 0) emptySteps++;
      if (selected.some((r) => r.source === "verified_external")) externalStepsCount++;
      totalRecommendations += selected.length;

      stepResults.push({
        stepId: String(step._id || step.step_id || idx + 1),
        stepTitle: step.title || step.name || step.macro_name || `Step ${idx + 1}`,
        layerLocked: false,
        stepContext: stepRes.stepContext,
        recommendations: selected,
        counts: {
          total: selected.length,
          s3: selected.filter((r) => r.source === "s3_excel").length,
          mongodb: selected.filter((r) => r.source === "mongodb").length,
          verifiedExternal: selected.filter((r) => r.source === "verified_external").length,
        },
        noReliableMatches: selected.length === 0,
      });
    }

    return {
      pathId: payload.pathId || null,
      layer,
      stepResults,
      summary: {
        totalSteps: stepResults.length,
        stepsWithRecommendations: stepResults.filter((s) => s.recommendations.length > 0).length,
        emptySteps,
        totalRecommendations,
        crossStepDuplicates,
        externalStepsCount,
        totalPathwayMs: Date.now() - tPathwayStart,
      },
    };
  }

  /**
   * Pre-warms the Excel dataset and precomputed S3 document vectors in the background
   * when Node.js boots so the first Marketplace open never hits a cold-start timeout.
   */
  async warmupIndex() {
    if (this._warmupPromise) return this._warmupPromise;
    this._warmupPromise = (async () => {
      const t0 = Date.now();
      try {
        const s3Res = await s3MarketplaceService.getMarketplaceDataset();
        const s3Items = s3Res?.items || [];
        if (s3Items.length === 0) return;
        const datasetVersion = s3Res?.metadata?.datasetVersion || "none";
        const s3PrepSig = `${datasetVersion}::${s3Items.length}`;
        if (!this._s3PreparedCache || this._s3PreparedCache.sig !== s3PrepSig) {
          const preparedS3 = s3Items.map((it) => this.prepareDocumentChunks(it, "s3_excel"));
          this._s3PreparedCache = { sig: s3PrepSig, docs: preparedS3 };
        }
        const sig = `${datasetVersion}::db:0::s3:${s3Items.length}`;
        if (!this._vectorIndex) {
          this._buildVectorIndex(this._s3PreparedCache.docs, sig);
        }
        console.info(`[RagMarketplace] Startup warmup ready: ${s3Items.length} rows indexed in ${Date.now() - t0}ms`);
      } catch (err) {
        console.warn(`[RagMarketplace] Startup warmup skipped: ${err.message}`);
      } finally {
        this._warmupPromise = null;
      }
    })();
    return this._warmupPromise;
  }
}

const ragMarketplaceService = new RagMarketplaceService();

if (process.env.NODE_ENV !== "test" && process.env.DISABLE_RAG_WARMUP !== "true") {
  const warmupTimer = setTimeout(() => {
    ragMarketplaceService.warmupIndex().catch(() => {});
  }, 1500);
  if (typeof warmupTimer.unref === "function") warmupTimer.unref();
}

module.exports = {
  RagMarketplaceService,
  ragMarketplaceService,
  cosineSimilarity,
  denseCosineSimilarity,
  tokenize,
  isBlockedIp,
  DOMAIN_CONCEPTS,
  extractStepCourseSignals,
  matchStepToCoursesOffered,
};