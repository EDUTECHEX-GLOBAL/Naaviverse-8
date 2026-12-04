const mongoose = require("mongoose");
const MarketplaceModel = require("../models/MarketplaceModel");
const MarketplaceAnalyticsModel = require("../models/MarketplaceAnalyticsModel");
const MarketplaceAnalyticsHistoryModel = require("../models/MarketplaceAnalyticsHistoryModel");
const PartnerModel = require("../models/PartnerModel");
const FeedbackModel = require("../models/FeedbackModel");
const PurchaseModel = require("../models/PurchaseModel");
const PathModel = require("../models/PathModel");
const StepsModel = require("../models/StepsModel");
const { s3MarketplaceService } = require("./S3MarketplaceService");
const { marketplaceIntelligenceService } = require("./MarketplaceIntelligenceService");
const { ragMarketplaceService, DOMAIN_CONCEPTS } = require("./RagMarketplaceService");

const LIFECYCLE_STATUSES = [
  "draft",
  "pending_review",
  "approved",
  "active",
  "inactive",
  "rejected",
  "expired",
];

const ALLOWED_TRANSITIONS = {
  draft: ["pending_review", "active", "inactive"],
  pending_review: ["approved", "rejected", "active", "inactive"],
  approved: ["active", "inactive", "rejected", "expired"],
  active: ["inactive", "expired", "pending_review"],
  inactive: ["active", "pending_review", "expired"],
  rejected: ["draft", "pending_review"],
  expired: ["pending_review", "active", "inactive"],
};

function parseDateRange(filters = {}) {
  const start = filters.startDate ? new Date(filters.startDate) : null;
  const end = filters.endDate ? new Date(filters.endDate) : null;
  return {
    startMs: start && !Number.isNaN(start.getTime()) ? start.getTime() : null,
    endMs: end && !Number.isNaN(end.getTime()) ? end.getTime() : null,
  };
}

function inDateRange(dateVal, { startMs, endMs }) {
  if (!startMs && !endMs) return true;
  if (!dateVal) return false;
  const ts = new Date(dateVal).getTime();
  if (Number.isNaN(ts)) return false;
  if (startMs && ts < startMs) return false;
  if (endMs && ts > endMs) return false;
  return true;
}

function paginate(arr = [], page = 1, limit = 20) {
  const p = Math.max(1, Number(page) || 1);
  const l = Math.min(100, Math.max(1, Number(limit) || 20));
  const total = arr.length;
  const start = (p - 1) * l;
  return {
    items: arr.slice(start, start + l),
    pagination: {
      page: p,
      limit: l,
      total,
      totalPages: Math.max(1, Math.ceil(total / l)),
    },
  };
}

function isInternalPartner(partner = {}) {
  return (
    partner.creationSource === "admin_created" ||
    String(partner.partnerType || "").toLowerCase() === "internal"
  );
}

class MarketplaceAdminIntelligenceService {
  constructor(options = {}) {
    this._intelligence = options.intelligence || marketplaceIntelligenceService;
  }

  async _safeS3Items() {
    try {
      const { items } = await s3MarketplaceService.getMarketplaceDataset();
      return Array.isArray(items) ? items : [];
    } catch (_) {
      return [];
    }
  }

  _buildTrends(records = [], dateAccessor = (r) => r.createdAt || r.timestamp) {
    const daily = {};
    const monthly = {};
    for (const r of records) {
      const raw = dateAccessor(r);
      if (!raw) continue;
      const d = new Date(raw);
      if (Number.isNaN(d.getTime())) continue;
      const dayKey = d.toISOString().slice(0, 10);
      const monthKey = d.toISOString().slice(0, 7);
      daily[dayKey] = (daily[dayKey] || 0) + 1;
      monthly[monthKey] = (monthly[monthKey] || 0) + 1;
    }
    return { daily, monthly };
  }

  // ── 1. Super Admin Global Marketplace Intelligence ─────────────────────────
  async getSuperAdminOverview(filters = {}) {
    const dateRange = parseDateRange(filters);

    const safeAsync = (fn, fb) => Promise.resolve().then(fn).catch(() => fb);

    const [dbItems, partners, analyticsRows, feedbacks, purchases, s3Items, historicalRows] = await Promise.all([
      safeAsync(() => MarketplaceModel.find().lean(), []),
      safeAsync(() => PartnerModel.find().select("email partnerId businessName username partnerType creationSource accountStatus").lean(), []),
      safeAsync(() => MarketplaceAnalyticsModel.find().lean(), []),
      safeAsync(() => FeedbackModel.find({ type: "marketplace" }).select("-studentEmail").lean(), []),
      safeAsync(() => PurchaseModel.find().select("productName partnerId amount status date createdAt").lean(), []),
      this._safeS3Items(),
      safeAsync(() => MarketplaceAnalyticsHistoryModel.find().lean(), []),
    ]);

    const partnerByEmail = new Map();
    let internalPartners = 0;
    let externalPartners = 0;
    for (const p of partners) {
      if (isInternalPartner(p)) internalPartners++;
      else externalPartners++;
      if (p.email) partnerByEmail.set(p.email.toLowerCase().trim(), p);
    }

    const analyticsByService = new Map(analyticsRows.map((a) => [String(a.service_id), a]));

    // Combine real DB + S3 records with provenance
    let allResources = [
      ...dbItems.map((it) => {
        const p = partnerByEmail.get(String(it.partner_email || "").toLowerCase().trim());
        const internal = p ? isInternalPartner(p) : true;
        return {
          ...it,
          source: "mongodb",
          partnerTypeResolved: internal ? "internal" : "external",
          analytics: analyticsByService.get(String(it._id)) || null,
        };
      }),
      ...s3Items.map((it) => ({
        ...it,
        source: "s3_excel",
        partnerTypeResolved: "external",
        analytics: null,
      })),
    ];

    // Apply filters (date, domain, category, partnerType, source)
    allResources = allResources.filter((r) => {
      if (!inDateRange(r.createdAt, dateRange)) return false;
      if (filters.category && String(r.category || "").toLowerCase() !== String(filters.category).toLowerCase()) return false;
      if (filters.partnerType && r.partnerTypeResolved !== String(filters.partnerType).toLowerCase()) return false;
      if (filters.source && r.source !== String(filters.source).toLowerCase()) return false;
      if (filters.domain) {
        const detected = ragMarketplaceService._detectDomains(`${r.name || ""} ${r.goal || ""} ${r.features || ""}`);
        if (!detected.includes(String(filters.domain).toLowerCase())) return false;
      }
      return true;
    });

    const lifecycleCounts = {
      draft: 0,
      pending_review: 0,
      approved: 0,
      active: 0,
      inactive: 0,
      rejected: 0,
      expired: 0,
    };
    const layerDist = { macro: 0, micro: 0, nano: 0 };
    const categoryDist = {};
    const domainCoverage = {};
    const qualityDist = { high: 0, medium: 0, low: 0 };
    const sourcePerf = {
      internal_db: { count: 0, avgQuality: 0, totalSaves: 0, totalEnrollments: 0 },
      s3_excel: { count: 0, avgQuality: 0 },
      verified_external: { count: 0 },
    };

    let internalQualitySum = 0;
    let s3QualitySum = 0;

    const scoredResources = allResources.map((r) => {
      const st = String(r.status || "active").toLowerCase();
      if (Object.prototype.hasOwnProperty.call(lifecycleCounts, st)) lifecycleCounts[st]++;

      const lay = String(r.layer || "macro").toLowerCase();
      if (Object.prototype.hasOwnProperty.call(layerDist, lay)) layerDist[lay]++;

      const cat = String(r.category || r.role || "resource").toLowerCase();
      categoryDist[cat] = (categoryDist[cat] || 0) + 1;

      const domains = ragMarketplaceService._detectDomains(`${r.name || ""} ${r.goal || ""} ${r.features || ""}`);
      for (const d of domains) domainCoverage[d] = (domainCoverage[d] || 0) + 1;

      const qInfo = this._intelligence.computeResourceQualityScore(r, { normSem: 0.65 });
      if (qInfo.qualityScore >= 80) qualityDist.high++;
      else if (qInfo.qualityScore >= 50) qualityDist.medium++;
      else qualityDist.low++;

      if (r.source === "mongodb") {
        sourcePerf.internal_db.count++;
        internalQualitySum += qInfo.qualityScore;
        sourcePerf.internal_db.totalSaves += r.analytics?.wishlist_count || 0;
        sourcePerf.internal_db.totalEnrollments += r.analytics?.purchase_count || 0;
      } else {
        sourcePerf.s3_excel.count++;
        s3QualitySum += qInfo.qualityScore;
      }

      return {
        _id: String(r._id),
        name: r.name || "Resource",
        category: cat,
        layer: lay,
        status: st,
        source: r.source,
        partnerType: r.partnerTypeResolved,
        qualityScore: qInfo.qualityScore,
        saves: r.analytics?.wishlist_count || 0,
        enrollments: r.analytics?.purchase_count || 0,
      };
    });

    if (sourcePerf.internal_db.count > 0) {
      sourcePerf.internal_db.avgQuality = Math.round((internalQualitySum / sourcePerf.internal_db.count) * 10) / 10;
    }
    if (sourcePerf.s3_excel.count > 0) {
      sourcePerf.s3_excel.avgQuality = Math.round((s3QualitySum / sourcePerf.s3_excel.count) * 10) / 10;
    }

    // Feedback & Recommendation History (filtered by date)
    const filteredFb = feedbacks.filter((f) => inDateRange(f.createdAt, dateRange));
    const fbCounts = { helpful: 0, notRelevant: 0, save: 0, enroll: 0, skip: 0, comment: 0 };
    for (const f of filteredFb) {
      const act = this._intelligence._normalizeFeedbackAction(f.action);
      if (Object.prototype.hasOwnProperty.call(fbCounts, act)) fbCounts[act]++;
    }

    const histSummary = this._intelligence.getMarketplaceAnalyticsSummary();
    const filteredPurchases = purchases.filter((p) => inDateRange(p.date || p.createdAt, dateRange));
    sourcePerf.verified_external.count = histSummary.externalRecommendations;

    // Partner comparison (per-resource normalized, never rewarding raw listing count)
    const partnerCompareMap = new Map();
    for (const r of scoredResources.filter((x) => x.source === "mongodb")) {
      const dbOrig = dbItems.find((d) => String(d._id) === r._id);
      const pEmail = String(dbOrig?.partner_email || "unassigned").toLowerCase();
      if (!partnerCompareMap.has(pEmail)) {
        partnerCompareMap.set(pEmail, { partnerEmail: pEmail, resourceCount: 0, qualitySum: 0, saves: 0, enrollments: 0 });
      }
      const entry = partnerCompareMap.get(pEmail);
      entry.resourceCount++;
      entry.qualitySum += r.qualityScore;
      entry.saves += r.saves;
      entry.enrollments += r.enrollments;
    }
    const partnerComparisons = [...partnerCompareMap.values()]
      .map((p) => ({
        partnerEmail: p.partnerEmail,
        resourceCount: p.resourceCount,
        avgQualityScore: Math.round((p.qualitySum / p.resourceCount) * 10) / 10,
        savesPerResource: Math.round((p.saves / p.resourceCount) * 100) / 100,
        enrollmentsPerResource: Math.round((p.enrollments / p.resourceCount) * 100) / 100,
      }))
      .sort((a, b) => b.avgQualityScore - a.avgQualityScore);

    const pagedResources = paginate(scoredResources, filters.page, filters.limit);

    const historicalByClass = {};
    for (const h of historicalRows) {
      const cls = h.uncertaintyClass || "INSUFFICIENT_EVIDENCE";
      historicalByClass[cls] = (historicalByClass[cls] || 0) + 1;
    }

    return {
      totals: {
        totalResources: allResources.length,
        lifecycleCounts,
        totalPartners: partners.length,
        internalPartners,
        externalPartners,
        totalRecommendations: histSummary.totalHistoryRecords,
        totalSaves: fbCounts.save + sourcePerf.internal_db.totalSaves,
        totalEnrollments: fbCounts.enroll + filteredPurchases.length,
        helpfulFeedback: fbCounts.helpful + histSummary.feedbackTotals.helpful,
        notRelevantFeedback: fbCounts.notRelevant + histSummary.feedbackTotals.notRelevant,
      },
      distributions: {
        quality: qualityDist,
        domainCoverage,
        layer: layerDist,
        category: categoryDist,
      },
      sourcePerformance: sourcePerf,
      trends: {
        feedback: this._buildTrends(filteredFb, (f) => f.createdAt),
        purchases: this._buildTrends(filteredPurchases, (p) => p.date || p.createdAt),
      },
      partnerComparisons: partnerComparisons.slice(0, 20),
      resources: pagedResources.items,
      pagination: pagedResources.pagination,
      historicalAnalyticsSummary: {
        totalPreservedRecords: historicalRows.length,
        excludedFromLiveScoring: true,
        countsByUncertaintyClass: historicalByClass,
      },
    };
  }

  /**
   * Admin-only read model for preserved historical candidate analytics.
   * Explicitly separated from live ranking, partner quality, and conversion scores.
   */
  async getHistoricalAnalyticsSummary(filters = {}) {
    const query = {};
    if (filters.canonicalId && mongoose.Types.ObjectId.isValid(filters.canonicalId)) {
      query.linkedCanonicalId = new mongoose.Types.ObjectId(filters.canonicalId);
    }
    if (filters.uncertaintyClass) {
      query.uncertaintyClass = String(filters.uncertaintyClass).trim();
    }
    const rows = await MarketplaceAnalyticsHistoryModel.find(query).lean().catch(() => []);
    const countsByUncertaintyClass = {};
    for (const r of rows) {
      const cls = r.uncertaintyClass || "INSUFFICIENT_EVIDENCE";
      countsByUncertaintyClass[cls] = (countsByUncertaintyClass[cls] || 0) + 1;
    }
    return {
      excludedFromLiveScoring: true,
      provenance: "preserved_historical_candidate",
      totalRecords: rows.length,
      countsByUncertaintyClass,
      records: rows.map((r) => ({
        _id: String(r._id),
        originalServiceId: String(r.service_id),
        linkedCanonicalId: String(r.linkedCanonicalId),
        uncertaintyClass: r.uncertaintyClass,
        views: r.views || 0,
        clicks: r.clicks || 0,
        purchase_count: r.purchase_count || 0,
        rating_count: r.rating_count || 0,
        average_rating: r.average_rating || 0,
        last_updated: r.last_updated || null,
      })),
    };
  }

  // ── 2. Partner Performance Dashboard (Strictly Scoped to Partner) ────────
  async getPartnerPerformance(partner = {}, filters = {}) {
    const partnerEmail = String(partner.email || "").trim().toLowerCase();
    const partnerId = String(partner.partnerId || "").trim();
    if (!partnerEmail) {
      throw new Error("Partner email is required");
    }

    const dateRange = parseDateRange(filters);
    const workflowType = isInternalPartner(partner) ? "internal" : "external";

    const items = await MarketplaceModel.find({
      partner_email: { $regex: new RegExp(`^${partnerEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
    }).lean();

    const itemIds = items.map((i) => i._id);
    const [analyticsRows, feedbacks, purchases] = await Promise.all([
      itemIds.length > 0 ? MarketplaceAnalyticsModel.find({ service_id: { $in: itemIds } }).lean() : [],
      FeedbackModel.find({
        type: "marketplace",
        $or: [
          { owner_id: partnerEmail },
          ...(itemIds.length > 0 ? [{ resourceId: { $in: itemIds.map(String) } }] : []),
        ],
      }).select("-studentEmail").lean().catch(() => []),
      partnerId ? PurchaseModel.find({ partnerId }).select("amount status date createdAt").lean().catch(() => []) : [],
    ]);

    const analyticsByService = new Map(analyticsRows.map((a) => [String(a.service_id), a]));

    let activeCount = 0;
    let inactiveCount = 0;
    let pendingCount = 0;
    let totalImpressions = 0;
    let totalSaves = 0;
    let totalEnrollments = 0;
    let totalHelpful = 0;
    let totalNotRelevant = 0;
    let qualitySum = 0;

    const resourcePerformance = items
      .filter((it) => inDateRange(it.createdAt, dateRange))
      .map((it) => {
        const st = String(it.status || "active").toLowerCase();
        if (st === "active") activeCount++;
        else if (st === "inactive" || st === "expired" || st === "rejected") inactiveCount++;
        else pendingCount++;

        const a = analyticsByService.get(String(it._id)) || {};
        const impressions = a.views || 0;
        const saves = a.wishlist_count || 0;
        const enrollments = a.purchase_count || 0;
        const helpful = a.helpful_feedback || 0;
        const notRelevant = a.not_relevant_feedback || 0;

        totalImpressions += impressions;
        totalSaves += saves;
        totalEnrollments += enrollments;
        totalHelpful += helpful;
        totalNotRelevant += notRelevant;

        const qInfo = this._intelligence.computeResourceQualityScore({ ...it, source: "mongodb" }, { normSem: 0.65 });
        qualitySum += qInfo.qualityScore;

        return {
          _id: String(it._id),
          name: it.name,
          category: it.category,
          layer: it.layer,
          status: st,
          impressions,
          saves,
          enrollments,
          helpfulFeedback: helpful,
          notRelevantFeedback: notRelevant,
          qualityScore: qInfo.qualityScore,
          lastVerifiedAt: it.lastVerifiedAt || null,
          expiresAt: it.expiresAt || null,
        };
      });

    const paged = paginate(resourcePerformance, filters.page, filters.limit);

    return {
      partner: {
        partnerId: partnerId || null,
        businessName: partner.businessName || partner.username || partnerEmail,
        workflowType,
      },
      summary: {
        totalListedResources: resourcePerformance.length,
        activeResources: activeCount,
        inactiveResources: inactiveCount,
        pendingResources: pendingCount,
        recommendationImpressions: totalImpressions,
        saves: totalSaves,
        enrollments: totalEnrollments + purchases.filter((p) => inDateRange(p.date || p.createdAt, dateRange)).length,
        helpfulFeedback: totalHelpful + feedbacks.filter((f) => f.action === "helpful").length,
        notRelevantFeedback: totalNotRelevant + feedbacks.filter((f) => this._intelligence._normalizeFeedbackAction(f.action) === "notRelevant").length,
        avgQualityScore: resourcePerformance.length > 0 ? Math.round((qualitySum / resourcePerformance.length) * 10) / 10 : 0,
      },
      trends: {
        feedback: this._buildTrends(feedbacks.filter((f) => inDateRange(f.createdAt, dateRange)), (f) => f.createdAt),
        purchases: this._buildTrends(purchases.filter((p) => inDateRange(p.date || p.createdAt, dateRange)), (p) => p.date || p.createdAt),
      },
      resources: paged.items,
      pagination: paged.pagination,
    };
  }

  // ── 3. Path Engine Admin Curation Insights (Read-Only) ───────────────────
  async getPathEngineCurationInsights() {
    const [steps, dbItems, feedbacks, s3Items] = await Promise.all([
      StepsModel.find({ status: "active" }).select("_id name macro_name description macro_description path_id").limit(500).lean().catch(() => []),
      MarketplaceModel.find({ status: "active" }).select("_id name goal features category layer").lean().catch(() => []),
      FeedbackModel.find({ type: "marketplace" }).select("resourceId providerName action comment createdAt").lean().catch(() => []),
      this._safeS3Items(),
    ]);

    const allCatalog = [...dbItems, ...s3Items];
    const domainSupply = {};
    for (const r of allCatalog) {
      const txt = `${r.name || ""} ${r.goal || ""} ${r.features || ""}`.toLowerCase();
      const doms = ragMarketplaceService._detectDomains(txt);
      for (const d of doms) {
        const reqKws = DOMAIN_CONCEPTS?.[d]?.strictRequired || null;
        if (!reqKws || reqKws.some((kw) => txt.includes(kw))) {
          domainSupply[d] = (domainSupply[d] || 0) + 1;
        }
      }
    }

    const supportedDomains = [
      "physics", "sat", "ielts", "university_application", "mathematics",
      "computer_science", "biology", "chemistry", "economics", "robotics",
      "arts", "humanities", "visa",
    ];
    const poorCoverageSubjects = supportedDomains
      .map((d) => ({ domain: d, internalSupplyCount: domainSupply[d] || 0 }))
      .filter((x) => x.internalSupplyCount < 3);

    const insufficientSteps = [];
    for (const s of steps) {
      const text = `${s.name || s.macro_name || ""} ${s.description || s.macro_description || ""}`.trim();
      if (!text) continue;
      const doms = ragMarketplaceService._detectDomains(text);
      const supply = doms.reduce((sum, d) => sum + (domainSupply[d] || 0), 0);
      if (doms.length > 0 && supply < 2) {
        insufficientSteps.push({
          stepId: String(s._id),
          stepName: s.name || s.macro_name,
          detectedDomains: doms,
          availableInternalResources: supply,
        });
      }
    }

    // Frequently rejected & declining quality resources
    const fbAgg = new Map();
    const unavailableRequests = [];
    for (const f of feedbacks) {
      const key = String(f.resourceId || f.providerName || "");
      if (key) {
        if (!fbAgg.has(key)) fbAgg.set(key, { id: key, notRelevant: 0, helpful: 0, total: 0 });
        const b = fbAgg.get(key);
        const act = this._intelligence._normalizeFeedbackAction(f.action);
        if (act === "notRelevant") b.notRelevant++;
        if (act === "helpful") b.helpful++;
        b.total++;
      }
      if (f.comment && /unavailable|missing|need|request/i.test(f.comment)) {
        unavailableRequests.push({ comment: f.comment, createdAt: f.createdAt });
      }
    }

    const frequentlyRejected = [...fbAgg.values()]
      .filter((b) => b.total >= 3 && b.notRelevant / b.total > 0.5)
      .map((b) => ({ ...b, rejectionRate: Math.round((b.notRelevant / b.total) * 1000) / 1000 }));

    const histSummary = this._intelligence.getMarketplaceAnalyticsSummary();
    const totalHist = histSummary.totalHistoryRecords || 0;
    const externalDependencyPct = totalHist > 0
      ? Math.round((histSummary.externalRecommendations / totalHist) * 1000) / 10
      : 0;

    return {
      insufficientResourceSteps: insufficientSteps.slice(0, 50),
      poorCoverageSubjects,
      frequentlyRejectedResources: frequentlyRejected,
      decliningQualityResources: frequentlyRejected.filter((r) => r.rejectionRate >= 0.6),
      repeatedCrossStepRecommendations: histSummary.duplicateRecommendationsDetected,
      externalDiscoveryDependency: {
        externalRecommendations: histSummary.externalRecommendations,
        totalRecommendations: totalHist,
        dependencyPct: externalDependencyPct,
      },
      frequentlyRequestedUnavailable: unavailableRequests.slice(0, 30),
    };
  }

  // ── 4. Resource Lifecycle Management ─────────────────────────────────────
  async transitionResourceLifecycle({
    resourceId,
    action,
    targetStatus,
    comment = "",
    expiresAt = null,
    actorEmail = "",
    actorRole = "admin",
    isPartnerOwner = false,
  }) {
    if (!mongoose.Types.ObjectId.isValid(resourceId)) {
      const err = new Error("Invalid resourceId");
      err.statusCode = 400;
      throw err;
    }

    const item = await MarketplaceModel.findById(resourceId);
    if (!item) {
      const err = new Error("Marketplace resource not found");
      err.statusCode = 404;
      throw err;
    }

    if (isPartnerOwner) {
      const ownerEmail = String(item.partner_email || "").trim().toLowerCase();
      if (!ownerEmail || ownerEmail !== String(actorEmail).trim().toLowerCase()) {
        const err = new Error("Forbidden: partner does not own this resource");
        err.statusCode = 403;
        throw err;
      }
      if (["approve", "reject"].includes(String(action || "").toLowerCase()) || ["approved", "rejected"].includes(targetStatus)) {
        const err = new Error("Forbidden: only admins can approve or reject resources");
        err.statusCode = 403;
        throw err;
      }
    }

    const currentStatus = String(item.status || "active").toLowerCase();
    let nextStatus = String(targetStatus || "").toLowerCase();

    if (!nextStatus && action) {
      const actMap = {
        submit: "pending_review",
        approve: "approved",
        activate: "active",
        deactivate: "inactive",
        reject: "rejected",
        expire: "expired",
        draft: "draft",
      };
      nextStatus = actMap[String(action).toLowerCase()] || "";
    }

    if (!LIFECYCLE_STATUSES.includes(nextStatus)) {
      const err = new Error(`Invalid lifecycle status: ${nextStatus}`);
      err.statusCode = 400;
      throw err;
    }

    const allowed = ALLOWED_TRANSITIONS[currentStatus] || LIFECYCLE_STATUSES;
    if (nextStatus !== currentStatus && !allowed.includes(nextStatus)) {
      const err = new Error(`Invalid lifecycle transition from "${currentStatus}" to "${nextStatus}"`);
      err.statusCode = 400;
      throw err;
    }

    const now = new Date();
    item.status = nextStatus;
    item.lastVerifiedAt = now;
    if (expiresAt) item.expiresAt = new Date(expiresAt);

    if (nextStatus === "approved" || (action === "approve")) {
      item.approvedAt = now;
      item.approvedBy = actorEmail;
      item.rejectionReason = "";
    }
    if (nextStatus === "rejected") {
      item.rejectedAt = now;
      item.rejectedBy = actorEmail;
      item.rejectionReason = comment || "Rejected by admin";
    }
    if (comment) {
      item.adminComments = item.adminComments || [];
      item.adminComments.push({
        comment,
        authorEmail: actorEmail,
        authorRole: actorRole,
        createdAt: now,
      });
    }

    item.verificationHistory = item.verificationHistory || [];
    item.verificationHistory.push({
      action: action || `transition_${nextStatus}`,
      fromStatus: currentStatus,
      toStatus: nextStatus,
      actorEmail,
      actorRole,
      comment,
      timestamp: now,
    });

    await item.save();
    return item.toObject ? item.toObject() : item;
  }

  async getResourceVerificationHistory(resourceId) {
    if (!mongoose.Types.ObjectId.isValid(resourceId)) {
      const err = new Error("Invalid resourceId");
      err.statusCode = 400;
      throw err;
    }
    const item = await MarketplaceModel.findById(resourceId)
      .select("name status approvedAt approvedBy rejectedAt rejectedBy rejectionReason lastVerifiedAt expiresAt adminComments verificationHistory updatedAt")
      .lean();
    if (!item) {
      const err = new Error("Marketplace resource not found");
      err.statusCode = 404;
      throw err;
    }
    return item;
  }

  async detectStaleAndExpiredResources({ staleDays = 90 } = {}) {
    const now = Date.now();
    const staleCutoff = new Date(now - staleDays * 24 * 60 * 60 * 1000);
    const items = await MarketplaceModel.find({
      status: { $in: ["active", "approved"] },
    }).select("name partner_email status lastVerifiedAt updatedAt expiresAt").lean().catch(() => []);

    const expired = [];
    const stale = [];
    for (const it of items) {
      if (it.expiresAt && new Date(it.expiresAt).getTime() <= now) {
        expired.push(it);
      } else {
        const refDate = it.lastVerifiedAt || it.updatedAt;
        if (refDate && new Date(refDate).getTime() < staleCutoff.getTime()) {
          stale.push(it);
        }
      }
    }
    return { expired, stale, checkedCount: items.length };
  }
}

const marketplaceAdminIntelligenceService = new MarketplaceAdminIntelligenceService();

module.exports = {
  MarketplaceAdminIntelligenceService,
  marketplaceAdminIntelligenceService,
  LIFECYCLE_STATUSES,
  ALLOWED_TRANSITIONS,
};
