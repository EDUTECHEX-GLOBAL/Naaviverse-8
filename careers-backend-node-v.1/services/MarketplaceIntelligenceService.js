const fs = require("fs");
const path = require("path");

/**
 * P5 Marketplace Intelligence Service
 * Provides:
 *  1. Student Personalization (without overriding strict step-level subject relevance)
 *  2. Feedback-Driven Learning (with minimum threshold & duplicate protection)
 *  3. Transparent Resource Quality & Trust Scoring (separating internal vs external)
 *  4. Structured Recommendation Explainability
 *  5. Student-Scoped History & Aggregate Marketplace Analytics
 *  6. Experimental Ranking Modes ("baseline" 65/35 | "personalized" | "feedback_enhanced")
 */

const DEFAULT_HISTORY_PATH = path.join(__dirname, "..", "logs", "rag_history.jsonl");
const MIN_FEEDBACK_THRESHOLD = 5;

class MarketplaceIntelligenceService {
  constructor(options = {}) {
    this._minFeedbackThreshold = Number(options.minFeedbackThreshold) || MIN_FEEDBACK_THRESHOLD;
    this._historyPath = options.historyPath !== undefined
      ? options.historyPath
      : (process.env.RAG_HISTORY_LOG_PATH || DEFAULT_HISTORY_PATH);
    this._persistEnabled = options.persistEnabled !== undefined
      ? Boolean(options.persistEnabled)
      : process.env.RAG_HISTORY_PERSIST !== "false";

    this._history = [];
    this._feedbackRecords = [];
    this._feedbackStats = {
      byResource: new Map(),
      byCategory: new Map(),
      byDomain: new Map(),
      byStep: new Map(),
      byStudentResource: new Map(),
    };
    this._auditLog = [];

    if (this._persistEnabled && this._historyPath) {
      this._hydrateHistory();
    }
  }

  _hydrateHistory() {
    try {
      if (!fs.existsSync(this._historyPath)) return;
      const lines = fs.readFileSync(this._historyPath, "utf8").split(/\r?\n/).filter(Boolean);
      for (const line of lines.slice(-1000)) {
        try {
          const rec = JSON.parse(line);
          if (rec && rec.timestamp) this._history.push(rec);
        } catch (_) {}
      }
    } catch (_) {}
  }

  _appendHistory(record) {
    if (!this._persistEnabled || !this._historyPath) return;
    try {
      const dir = path.dirname(this._historyPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(this._historyPath, `${JSON.stringify(record)}\n`, "utf8");
    } catch (_) {}
  }

  // ── 1. Student Personalization ─────────────────────────────────────────────
  /**
   * Computes a 0..100 personalization score using ONLY explicitly provided
   * student profile fields. Never invents missing preferences.
   */
  computePersonalizationSignal(item = {}, stepCtx = {}) {
    const profile = stepCtx.studentProfile || {};
    let score = 50; // Neutral baseline when no profile signals apply
    const profileReasons = [];

    // Grade alignment
    const grade = String(stepCtx.grade || profile.grade || "").trim();
    const gradeFocus = String(item.gradeFocus || item.duration || "").toLowerCase();
    if (grade && gradeFocus) {
      if (gradeFocus.includes(grade.toLowerCase()) || gradeFocus.includes("9-12") || gradeFocus.includes("9–12")) {
        score += 12;
        profileReasons.push(`Aligned with Grade ${grade}`);
      } else {
        score -= 8;
      }
    }

    // Financial / budget alignment
    const costUsd = Number(item.estimatedCostUsd ?? item.cost ?? 0);
    const isFree = item.access === "Free" || costUsd === 0;
    const finSit = String(profile.financialSituation || "").toLowerCase();
    const budgetMax = stepCtx.budgetMaxUsd;

    if (budgetMax !== null && Number.isFinite(budgetMax)) {
      if (isFree || costUsd <= budgetMax) {
        score += 15;
        profileReasons.push(isFree ? "Free resource fits budget" : `Within \$${budgetMax} budget`);
      } else {
        score -= 20;
      }
    } else if (finSit.includes("0-25l") || finSit.includes("low") || finSit.includes("aid")) {
      if (isFree) {
        score += 15;
        profileReasons.push("Free option suited for budget-conscious profile");
      } else if (costUsd > 5000) {
        score -= 12;
      }
    }

    // Subject interests alignment
    const interests = Array.isArray(profile.subjectInterests)
      ? profile.subjectInterests.map((s) => String(s).toLowerCase().trim()).filter(Boolean)
      : [];
    if (interests.length > 0) {
      const itemTxt = `${item.name || ""} ${item.goal || ""} ${item.features || ""}`.toLowerCase();
      const matchedInterests = interests.filter((intr) => itemTxt.includes(intr));
      if (matchedInterests.length > 0) {
        score += Math.min(15, matchedInterests.length * 8);
        profileReasons.push(`Matches interest in ${matchedInterests.join(", ")}`);
      }
    }

    // Learning preferences alignment (e.g., "self-paced", "1-on-1", "online", "mock_exams")
    const prefs = Array.isArray(profile.learningPreferences)
      ? profile.learningPreferences.map((p) => String(p).toLowerCase().trim()).filter(Boolean)
      : (profile.learningPreference ? [String(profile.learningPreference).toLowerCase().trim()] : []);
    if (prefs.length > 0) {
      const itemTxt = `${item.name || ""} ${item.goal || ""} ${item.features || ""} ${item.duration || ""}`.toLowerCase();
      const matchedPrefs = prefs.filter((pr) => itemTxt.includes(pr.replace(/_/g, " ")) || itemTxt.includes(pr));
      if (matchedPrefs.length > 0) {
        score += 10;
        profileReasons.push(`Fits ${matchedPrefs.join(", ")} preference`);
      }
    }

    // Location alignment
    if (stepCtx.location) {
      const loc = stepCtx.location.toLowerCase();
      const hq = String(item.headquarters || "").toLowerCase();
      const reg = String(item.usRegion || "").toLowerCase();
      if (hq.includes(loc) || reg.includes(loc)) {
        score += 8;
        profileReasons.push(`Located in ${stepCtx.location}`);
      }
    }

    // Individual student feedback history (separated from global popularity)
    if (profile.email && item._id) {
      const stKey = `${String(profile.email).trim().toLowerCase()}::${String(item._id)}`;
      const stFb = this._feedbackStats.byStudentResource.get(stKey);
      if (stFb) {
        if (stFb.notRelevant > 0) score -= 25;
        if (stFb.save > 0 || stFb.helpful > 0) score += 10;
      }
    }

    return {
      personalizationScore: Math.round(Math.min(100, Math.max(0, score)) * 10) / 10,
      profileReasons,
    };
  }

  // ── 2. Feedback-Driven Learning ────────────────────────────────────────────
  _ensureBucket(map, key) {
    if (!map.has(key)) {
      map.set(key, {
        helpful: 0,
        notRelevant: 0,
        save: 0,
        enroll: 0,
        skip: 0,
        comment: 0,
        total: 0,
      });
    }
    return map.get(key);
  }

  _normalizeFeedbackAction(action = "") {
    const k = String(action).trim().toLowerCase();
    if (k === "notrelevant" || k === "not_relevant") return "notRelevant";
    if (k === "saved" || k === "wishlist") return "save";
    if (k === "enrolled" || k === "purchase") return "enroll";
    if (["helpful", "notRelevant", "save", "enroll", "skip", "comment"].includes(k)) return k;
    return k;
  }

  /**
   * Records a feedback event into aggregated intelligence buckets.
   * Prevents duplicate non-comment feedback from inflating counts.
   */
  ingestFeedbackEvent(event = {}) {
    const studentEmail = String(event.studentEmail || "").trim().toLowerCase();
    const resourceId = String(event.resourceId || event.marketplaceItemId || "").trim();
    const category = String(event.category || event.providerType || "unknown").trim().toLowerCase();
    const domain = String(event.domain || "general").trim().toLowerCase();
    const stepId = String(event.stepId || "").trim();
    const action = this._normalizeFeedbackAction(event.action);
    const isComment = action === "comment" || Boolean(event.comment);

    if (!resourceId || !action) {
      return { recorded: false, reason: "MISSING_RESOURCE_OR_ACTION" };
    }

    // Deduplicate non-comment feedback per (student, step, resource, action)
    if (studentEmail && !isComment) {
      const dup = this._feedbackRecords.find(
        (r) =>
          r.studentEmail === studentEmail &&
          r.stepId === stepId &&
          r.resourceId === resourceId &&
          r.action === action
      );
      if (dup) {
        return { recorded: false, duplicate: true, reason: "DUPLICATE_FEEDBACK" };
      }
    }

    const record = {
      timestamp: new Date().toISOString(),
      studentEmail,
      resourceId,
      resourceSource: event.resourceSource || event.source || "unknown",
      category,
      domain,
      stepId,
      action,
      comment: event.comment || "",
    };
    this._feedbackRecords.push(record);

    const increment = (bucket) => {
      if (Object.prototype.hasOwnProperty.call(bucket, action)) {
        bucket[action] += 1;
      }
      bucket.total += 1;
    };

    increment(this._ensureBucket(this._feedbackStats.byResource, resourceId));
    increment(this._ensureBucket(this._feedbackStats.byCategory, category));
    increment(this._ensureBucket(this._feedbackStats.byDomain, domain));
    if (stepId) increment(this._ensureBucket(this._feedbackStats.byStep, stepId));
    if (studentEmail) {
      increment(this._ensureBucket(this._feedbackStats.byStudentResource, `${studentEmail}::${resourceId}`));
    }

    this._auditLog.push({
      timestamp: record.timestamp,
      resourceId,
      action,
      domain,
      category,
    });
    if (this._auditLog.length > 500) this._auditLog.shift();

    return { recorded: true, duplicate: false, record };
  }

  /**
   * Computes resource usefulness score (0..100) with Laplace smoothing and
   * minimum feedback threshold so small sample sizes do not distort rankings.
   */
  getResourceFeedbackSignal(resourceId) {
    const bucket = this._feedbackStats.byResource.get(String(resourceId || ""));
    if (!bucket || bucket.total === 0) {
      return {
        sampleSize: 0,
        thresholdMet: false,
        usefulnessScore: 50,
        notRelevantRate: 0,
        saveRate: 0,
        enrollRate: 0,
        flags: { frequentlyRejected: false, frequentlySaved: false, frequentlyEnrolled: false },
      };
    }

    const n = bucket.total;
    const thresholdMet = n >= this._minFeedbackThreshold;
    const positiveWeighted = bucket.helpful + 1.5 * bucket.save + 2.0 * bucket.enroll;
    const negativeWeighted = 1.5 * bucket.notRelevant + 0.5 * bucket.skip;

    // Laplace-smoothed usefulness (prior = 5 positive, 5 negative -> 50.0)
    const rawRatio = (positiveWeighted + 5) / (positiveWeighted + negativeWeighted + 10);
    const usefulnessScore = thresholdMet
      ? Math.round(Math.min(100, Math.max(0, rawRatio * 100)) * 10) / 10
      : 50; // Do not alter ranking below minimum feedback threshold

    const notRelevantRate = Math.round((bucket.notRelevant / n) * 1000) / 1000;
    const saveRate = Math.round((bucket.save / n) * 1000) / 1000;
    const enrollRate = Math.round((bucket.enroll / n) * 1000) / 1000;

    return {
      sampleSize: n,
      thresholdMet,
      usefulnessScore,
      notRelevantRate,
      saveRate,
      enrollRate,
      flags: {
        frequentlyRejected: thresholdMet && notRelevantRate > 0.5,
        frequentlySaved: thresholdMet && saveRate >= 0.25,
        frequentlyEnrolled: thresholdMet && enrollRate >= 0.15,
      },
    };
  }

  // ── 3. Resource Quality & Trust Scoring ────────────────────────────────────
  /**
   * Computes a transparent 0..100 Resource Quality & Trust Score.
   * Keeps internal and external provenance strictly separated and never treats
   * HTTP 200 alone as proof of quality.
   */
  computeResourceQualityScore(item = {}, { normSem = 0.5 } = {}) {
    const source = item.source || item.sourceType || "s3_excel";
    const isExternal = source === "verified_external";

    // Completeness (0..100)
    const fields = [item.name, item.goal, item.outcomes || item.features, item.website || item.partner_email, item.cost];
    const filled = fields.filter((f) => f !== undefined && f !== null && String(f).trim() !== "").length;
    const completeness = (filled / fields.length) * 100;

    // Availability
    const availability = item.status === "inactive" ? 0 : 100;

    // Provider credibility (separated by provenance)
    let credibility = 60;
    if (isExternal) {
      // HTTP 200 alone is insufficient; require identity match & domain verification
      const idMatched = Boolean(item.verificationStatus?.identityMatched);
      credibility = idMatched ? 72 : 35;
    } else if (source === "mongodb") {
      credibility = item.checkoutType === "internal" ? 80 : 72;
    } else if (source === "s3_excel") {
      const rate = Number(item.placementRate);
      credibility = Number.isFinite(rate) && rate > 0 ? Math.min(95, 65 + rate * 30) : 70;
    }

    // Student feedback usefulness (only shifts when threshold met)
    const fb = this.getResourceFeedbackSignal(item._id);
    const feedbackScore = fb.usefulnessScore;

    // Freshness
    const createdMs = item.createdAt ? new Date(item.createdAt).getTime() : Date.now();
    const ageDays = Math.max(0, (Date.now() - createdMs) / (1000 * 60 * 60 * 24));
    const freshness = Math.max(40, Math.min(100, 100 - ageDays * 0.3));

    const qualityScore = Math.round(
      (
        0.30 * (normSem * 100) +
        0.25 * credibility +
        0.15 * completeness +
        0.10 * availability +
        0.10 * feedbackScore +
        0.10 * freshness
      ) * 10
    ) / 10;

    return {
      qualityScore,
      provenance: isExternal ? "external_ai_verified" : source === "mongodb" ? "internal_partner" : "s3_directory",
      qualityBreakdown: {
        subjectRelevance: Math.round(normSem * 100),
        providerCredibility: Math.round(credibility),
        completeness: Math.round(completeness),
        availability,
        studentFeedback: feedbackScore,
        freshness: Math.round(freshness),
      },
      feedbackSignal: fb,
    };
  }

  // ── 4. Recommendation Explainability ───────────────────────────────────────
  buildStructuredExplanation(item = {}, stepCtx = {}, { normSem = 0.5, qualityInfo = null, personalizationInfo = null } = {}) {
    const source = item.source || item.sourceType || "s3_excel";
    const sourceLabel =
      source === "s3_excel"
        ? "S3 Marketplace Directory"
        : source === "mongodb"
          ? "Naavi Partner Catalog"
          : "Verified External Provider";

    const subjectTarget = stepCtx.subject || stepCtx.title || "pathway step";
    const matchesStep = item.goal
      ? `Matches "${subjectTarget}" and offers ${item.goal}`
      : `Matches "${subjectTarget}"`;
    const supportsGoal = stepCtx.goal || stepCtx.studentGoal || subjectTarget;
    const profileFit = personalizationInfo?.profileReasons?.length
      ? personalizationInfo.profileReasons.join("; ")
      : "Compatible with step layer and general eligibility";

    const summaryText = `${matchesStep}. ${profileFit}. (Source: ${sourceLabel}, relevance ${Math.round(normSem * 100)}%, quality ${qualityInfo?.qualityScore ?? "N/A"}).`;

    return {
      explanation: summaryText,
      explanationDetails: {
        matchesStep,
        supportsGoal,
        profileFit,
        source,
        sourceLabel,
        indicators: {
          relevancePct: Math.round(normSem * 100),
          qualityScore: qualityInfo?.qualityScore ?? null,
          feedbackSampleSize: qualityInfo?.feedbackSignal?.sampleSize ?? 0,
        },
      },
    };
  }

  // ── 5. Recommendation History & Analytics ──────────────────────────────────
  recordRecommendationHistory({
    studentEmail = "",
    pathId = "",
    stepId = "",
    domain = "",
    rankingMode = "baseline",
    recommendations = [],
  } = {}) {
    if (!Array.isArray(recommendations) || recommendations.length === 0) return;

    const cleanEmail = String(studentEmail).trim().toLowerCase();
    const ts = new Date().toISOString();

    for (const rec of recommendations) {
      const entry = {
        timestamp: ts,
        studentEmail: cleanEmail,
        pathId: String(pathId || ""),
        stepId: String(stepId || ""),
        resourceId: String(rec._id || ""),
        resourceName: rec.name || "",
        category: rec.category || "resource",
        domain: String(domain || "general"),
        source: rec.source || "s3_excel",
        rankingMode,
        relevanceScore: rec.relevanceScore ?? null,
        qualityScore: rec.qualityScore ?? null,
      };
      this._history.push(entry);
      if (this._history.length > 2000) this._history.shift();
      this._appendHistory(entry);
    }
  }

  getStudentHistory(studentEmail, { pathId = null, stepId = null, limit = 50 } = {}) {
    const cleanEmail = String(studentEmail || "").trim().toLowerCase();
    if (!cleanEmail) return [];

    let rows = this._history.filter((h) => h.studentEmail === cleanEmail);
    if (pathId) rows = rows.filter((h) => h.pathId === String(pathId));
    if (stepId) rows = rows.filter((h) => h.stepId === String(stepId));

    return rows.slice(-Math.max(1, Math.min(200, Number(limit) || 50)));
  }

  getMarketplaceAnalyticsSummary() {
    const mapToObj = (m) => {
      const out = {};
      for (const [k, v] of m.entries()) out[k] = { ...v };
      return out;
    };

    let internalRecs = 0;
    let externalRecs = 0;
    const seenPerStep = new Map();
    let duplicateRecs = 0;

    for (const h of this._history) {
      if (h.source === "verified_external") externalRecs++;
      else internalRecs++;

      const stepKey = `${h.studentEmail}::${h.stepId}`;
      if (!seenPerStep.has(stepKey)) seenPerStep.set(stepKey, new Set());
      const set = seenPerStep.get(stepKey);
      if (set.has(h.resourceId)) duplicateRecs++;
      else set.add(h.resourceId);
    }

    const totalFb = this._feedbackRecords.length;
    const counts = { helpful: 0, notRelevant: 0, save: 0, enroll: 0, skip: 0, comment: 0 };
    for (const r of this._feedbackRecords) {
      if (Object.prototype.hasOwnProperty.call(counts, r.action)) counts[r.action]++;
    }

    return {
      totalHistoryRecords: this._history.length,
      internalRecommendations: internalRecs,
      externalRecommendations: externalRecs,
      duplicateRecommendationsDetected: duplicateRecs,
      feedbackTotals: {
        total: totalFb,
        ...counts,
        saveRate: totalFb ? Math.round((counts.save / totalFb) * 1000) / 1000 : 0,
        enrollRate: totalFb ? Math.round((counts.enroll / totalFb) * 1000) / 1000 : 0,
        notRelevantRate: totalFb ? Math.round((counts.notRelevant / totalFb) * 1000) / 1000 : 0,
      },
      byDomain: mapToObj(this._feedbackStats.byDomain),
      byCategory: mapToObj(this._feedbackStats.byCategory),
      auditLogCount: this._auditLog.length,
    };
  }

  reset({ clearDisk = false } = {}) {
    this._history = [];
    this._feedbackRecords = [];
    this._feedbackStats = {
      byResource: new Map(),
      byCategory: new Map(),
      byDomain: new Map(),
      byStep: new Map(),
      byStudentResource: new Map(),
    };
    this._auditLog = [];
    if (clearDisk && this._historyPath && fs.existsSync(this._historyPath)) {
      try { fs.unlinkSync(this._historyPath); } catch (_) {}
    }
  }
}

const marketplaceIntelligenceService = new MarketplaceIntelligenceService();

module.exports = {
  MarketplaceIntelligenceService,
  marketplaceIntelligenceService,
  MIN_FEEDBACK_THRESHOLD,
};
