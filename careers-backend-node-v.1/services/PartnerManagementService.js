const Partner = require("../models/PartnerModel");
const PartnerPayout = require("../models/PartnerPayoutModel");
const MarketplaceItem = require("../models/MarketplaceModel");
const Payment = require("../models/PaymentModel");
const { marketplaceAdminIntelligenceService } = require("./MarketplaceAdminIntelligenceService");
const { marketplaceTransactionService } = require("./MarketplaceTransactionService");

function round2(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

class PartnerManagementService {
  constructor() {
    this._partnerLocks = new Map();
  }

  /**
   * Serializes mutating operations per partnerId to prevent double payouts or race conditions.
   */
  async _withPartnerLock(partnerKey, fn) {
    const key = String(partnerKey || "default");
    const prev = this._partnerLocks.get(key) || Promise.resolve();
    let release;
    const next = new Promise((resolve) => { release = resolve; });
    this._partnerLocks.set(key, prev.then(() => next));
    try {
      await prev;
      return await fn();
    } finally {
      release();
      if (this._partnerLocks.get(key) === next) {
        this._partnerLocks.delete(key);
      }
    }
  }

  _getConfiguredCommissionRate(partner = null) {
    if (partner?.settlementConfig && typeof partner.settlementConfig.commissionRate === "number") {
      return partner.settlementConfig.commissionRate;
    }
    const raw = Number(process.env.NAAVI_PLATFORM_COMMISSION_RATE);
    return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : 0;
  }

  _getMinPayoutAmount() {
    const raw = Number(process.env.NAAVI_MIN_PAYOUT_AMOUNT);
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  }

  _buildPartnerMatchQuery(partner) {
    const orConditions = [];
    if (partner?._id) orConditions.push({ partnerId: String(partner._id) });
    if (partner?.partnerId) orConditions.push({ partnerId: String(partner.partnerId) });
    if (partner?.email) {
      const emailLower = String(partner.email).toLowerCase();
      orConditions.push({ partnerEmail: emailLower });
      orConditions.push({ partner_email: emailLower });
    }
    return orConditions.length > 0 ? { $or: orConditions } : { _id: null };
  }

  _assertPartnerOwnership(item, partner) {
    if (!item || !partner) return false;
    const partnerIds = new Set([
      partner._id ? String(partner._id) : null,
      partner.partnerId ? String(partner.partnerId) : null,
    ].filter(Boolean));
    const partnerEmail = partner.email ? String(partner.email).toLowerCase() : null;

    if (item.partnerId && partnerIds.has(String(item.partnerId))) return true;
    if (item.partnerEmail && partnerEmail && String(item.partnerEmail).toLowerCase() === partnerEmail) return true;
    if (item.partner_email && partnerEmail && String(item.partner_email).toLowerCase() === partnerEmail) return true;
    return false;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 1. PARTNER ONBOARDING & VERIFICATION
  // ═══════════════════════════════════════════════════════════════════════════

  async registerPartner(payload = {}) {
    const email = String(payload.email || "").trim().toLowerCase();
    if (!email) {
      const err = new Error("Partner email is required");
      err.statusCode = 400;
      throw err;
    }

    const existing = await Partner.findOne({ email });
    if (existing) {
      const err = new Error("A partner account with this email already exists");
      err.statusCode = 409;
      throw err;
    }

    const partnerType = ["internal", "external"].includes(String(payload.partnerType || "").toLowerCase())
      ? String(payload.partnerType).toLowerCase()
      : "external";

    const partner = new Partner({
      email,
      password: payload.password,
      username: payload.username || email.split("@")[0],
      firstName: payload.firstName || payload.contactName || "",
      lastName: payload.lastName || "",
      businessName: payload.businessName || payload.organization || "",
      description: payload.description || "",
      website: payload.website || "",
      yourPosition: payload.yourPosition || "",
      partnerType,
      creationSource: "self_registered",
      accountStatus: "pending",
      onboardingStatus: "pending_review",
      services: Array.isArray(payload.services) ? payload.services : [],
      categories: Array.isArray(payload.categories) ? payload.categories : [],
      supportedDomains: Array.isArray(payload.supportedDomains) ? payload.supportedDomains : [],
      verificationDocuments: Array.isArray(payload.verificationDocuments) ? payload.verificationDocuments : [],
      settlementConfig: payload.settlementConfig || {},
      auditHistory: [{
        action: "partner_registered",
        actor: email,
        actorRole: "partner",
        fromStatus: null,
        toStatus: "pending_review",
        comment: "Partner self-registered for onboarding review",
        timestamp: new Date()
      }]
    });

    await partner.save();
    return this._sanitizePartner(partner);
  }

  async resubmitOnboarding(partner, payload = {}) {
    const doc = await Partner.findById(partner._id);
    if (!doc) {
      const err = new Error("Partner not found");
      err.statusCode = 404;
      throw err;
    }
    if (doc.onboardingStatus !== "rejected") {
      const err = new Error(`Only rejected partner applications can be resubmitted (current status: ${doc.onboardingStatus})`);
      err.statusCode = 400;
      throw err;
    }

    const prevStatus = doc.onboardingStatus;
    if (payload.businessName !== undefined) doc.businessName = payload.businessName;
    if (payload.description !== undefined) doc.description = payload.description;
    if (payload.website !== undefined) doc.website = payload.website;
    if (Array.isArray(payload.services)) doc.services = payload.services;
    if (Array.isArray(payload.categories)) doc.categories = payload.categories;
    if (Array.isArray(payload.supportedDomains)) doc.supportedDomains = payload.supportedDomains;
    if (Array.isArray(payload.verificationDocuments)) doc.verificationDocuments = payload.verificationDocuments;
    if (payload.settlementConfig) {
      doc.settlementConfig = { ...(doc.settlementConfig || {}), ...payload.settlementConfig };
    }

    doc.onboardingStatus = "pending_review";
    doc.accountStatus = "pending";
    doc.rejectionReason = null;
    doc.auditHistory = doc.auditHistory || [];
    doc.auditHistory.push({
      action: "partner_resubmitted",
      actor: doc.email,
      actorRole: "partner",
      fromStatus: prevStatus,
      toStatus: "pending_review",
      comment: payload.comment || "Resubmitted after rejection",
      timestamp: new Date()
    });

    await doc.save();
    return this._sanitizePartner(doc);
  }

  async reviewPartnerOnboarding({ partnerId, action, comment = "", adminEmail = "super_admin", commissionRate = null }) {
    const validActions = ["start_verification", "approve", "reject", "suspend", "reactivate"];
    if (!validActions.includes(action)) {
      const err = new Error(`Invalid action '${action}'. Must be one of: ${validActions.join(", ")}`);
      err.statusCode = 400;
      throw err;
    }

    const partner = await Partner.findById(partnerId);
    if (!partner) {
      const err = new Error("Partner not found");
      err.statusCode = 404;
      throw err;
    }

    const fromStatus = partner.onboardingStatus || "pending_review";

    if (action === "start_verification") {
      partner.onboardingStatus = "under_verification";
      partner.accountStatus = "pending";
    } else if (action === "approve") {
      partner.onboardingStatus = "approved";
      partner.accountStatus = "active";
      partner.isBlocked = false;
      partner.approvedAt = new Date();
      partner.approvedBy = adminEmail;
      partner.rejectionReason = null;
      partner.suspendedAt = null;
      partner.suspendedBy = null;
      partner.suspensionReason = null;
      if (typeof commissionRate === "number" && commissionRate >= 0 && commissionRate <= 1) {
        partner.settlementConfig = partner.settlementConfig || {};
        partner.settlementConfig.commissionRate = commissionRate;
      }
    } else if (action === "reject") {
      if (!comment || !String(comment).trim()) {
        const err = new Error("Rejection reason comment is required");
        err.statusCode = 400;
        throw err;
      }
      partner.onboardingStatus = "rejected";
      partner.accountStatus = "inactive";
      partner.rejectionReason = String(comment).trim();
    } else if (action === "suspend") {
      partner.onboardingStatus = "suspended";
      partner.accountStatus = "inactive";
      partner.isBlocked = true;
      partner.suspendedAt = new Date();
      partner.suspendedBy = adminEmail;
      partner.suspensionReason = comment || "Suspended by Super Admin";
    } else if (action === "reactivate") {
      partner.onboardingStatus = "approved";
      partner.accountStatus = "active";
      partner.isBlocked = false;
      partner.suspendedAt = null;
      partner.suspendedBy = null;
      partner.suspensionReason = null;
    }

    partner.auditHistory = partner.auditHistory || [];
    partner.auditHistory.push({
      action: `admin_${action}`,
      actor: adminEmail,
      actorRole: "super_admin",
      fromStatus,
      toStatus: partner.onboardingStatus,
      comment: comment || "",
      timestamp: new Date()
    });

    await partner.save();
    return this._sanitizePartner(partner);
  }

  async recordLoginAttempt(partnerId, { ip = "", userAgent = "", success = true } = {}) {
    if (!partnerId) return;
    await Partner.updateOne(
      { _id: partnerId },
      {
        $push: {
          loginHistory: {
            $each: [{ timestamp: new Date(), ip, userAgent, success }],
            $slice: -50
          }
        }
      }
    );
  }

  async listPartnersForAdmin({ onboardingStatus, partnerType, search, page = 1, limit = 50 } = {}) {
    const query = {};
    if (onboardingStatus) query.onboardingStatus = onboardingStatus;
    if (partnerType) query.partnerType = partnerType;
    if (search) {
      const rx = new RegExp(String(search).trim(), "i");
      query.$or = [
        { email: rx },
        { businessName: rx },
        { firstName: rx },
        { lastName: rx },
        { partnerId: rx }
      ];
    }

    const skip = (Math.max(1, Number(page)) - 1) * Math.max(1, Number(limit));
    const [partners, total] = await Promise.all([
      Partner.find(query).select("-password -OTP -OTPAttempts").sort({ createdAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      Partner.countDocuments(query)
    ]);

    return {
      partners,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(total / Math.max(1, Number(limit)))
      }
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. PARTNER RESOURCE SUBMISSION & MANAGEMENT
  // ═══════════════════════════════════════════════════════════════════════════

  async submitPartnerResource(partner, payload = {}) {
    const partnerType = String(partner.partnerType || "external").toLowerCase();
    const isInternal = partnerType === "internal";
    const allowedLayers = new Set(["macro", "micro", "nano"]);
    const layer = allowedLayers.has(String(payload.layer || "").toLowerCase())
      ? String(payload.layer).toLowerCase()
      : "micro";
    const allowedCategories = new Set(["mentor", "vendor", "distributor", "institution", "resource"]);
    const category = allowedCategories.has(String(payload.category || "").toLowerCase())
      ? String(payload.category).toLowerCase()
      : "resource";
    const partnerEmail = String(partner.email || "").toLowerCase();

    // Enforce internal vs external separation; partner NEVER sets status to approved/active directly
    const item = new MarketplaceItem({
      partner_email: partnerEmail,
      layer,
      role: payload.role || payload.title || "Resource",
      name: payload.name || payload.title || payload.role || "Resource",
      category,
      access: payload.access || payload.access_type || (isInternal ? "Internal" : "External"),
      cost: String(payload.cost !== undefined ? payload.cost : (payload.price || 0)),
      goal: payload.goal || payload.description || "",
      outcomes: payload.outcomes || "",
      duration: payload.duration || "",
      features: payload.features || payload.external_url || payload.url || "",
      status: "pending_review",
      verificationHistory: [{
        action: "submitted",
        fromStatus: null,
        toStatus: "pending_review",
        actor: partnerEmail,
        actorRole: "partner",
        comment: "Submitted by partner for review",
        timestamp: new Date()
      }]
    });

    await item.save();
    return item.toObject ? item.toObject() : item;
  }

  async listPartnerResources(partner, { status, page = 1, limit = 50 } = {}) {
    const match = this._buildPartnerMatchQuery(partner);
    if (status) match.status = status;

    const skip = (Math.max(1, Number(page)) - 1) * Math.max(1, Number(limit));
    const [resources, total] = await Promise.all([
      MarketplaceItem.find(match).sort({ updatedAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      MarketplaceItem.countDocuments(match)
    ]);

    return {
      resources,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(total / Math.max(1, Number(limit)))
      }
    };
  }

  async updatePartnerResource(partner, resourceId, updates = {}) {
    const item = await MarketplaceItem.findById(resourceId);
    if (!item) {
      const err = new Error("Resource not found");
      err.statusCode = 404;
      throw err;
    }
    if (!this._assertPartnerOwnership(item, partner)) {
      const err = new Error("Access denied: you do not own this resource");
      err.statusCode = 403;
      throw err;
    }

    // Disallow self-approval or changing ownership fields
    const forbiddenKeys = ["status", "isActive", "partnerId", "partnerEmail", "approvedBy", "approvedAt", "verificationHistory"];
    for (const k of forbiddenKeys) {
      if (updates[k] !== undefined && k === "status" && ["approved", "active"].includes(updates[k])) {
        const err = new Error("Partners cannot self-approve or activate unapproved resources");
        err.statusCode = 403;
        throw err;
      }
    }

    const allowedFields = ["role", "title", "name", "description", "category", "domain", "subject", "cost", "price", "currency", "external_url", "access_type"];
    for (const field of allowedFields) {
      if (updates[field] !== undefined) {
        item[field] = updates[field];
      }
    }

    // If partner toggles availability on an already-approved/active/inactive resource
    if (updates.availability !== undefined) {
      const desired = String(updates.availability).toLowerCase();
      if (!["active", "inactive"].includes(desired)) {
        const err = new Error("availability must be 'active' or 'inactive'");
        err.statusCode = 400;
        throw err;
      }
      if (!["approved", "active", "inactive"].includes(item.status)) {
        const err = new Error(`Cannot toggle availability while resource status is '${item.status}'`);
        err.statusCode = 400;
        throw err;
      }
      const prevStatus = item.status;
      item.status = desired;
      item.isActive = desired === "active";
      item.verificationHistory = item.verificationHistory || [];
      item.verificationHistory.push({
        action: desired === "active" ? "partner_activated" : "partner_deactivated",
        fromStatus: prevStatus,
        toStatus: desired,
        actor: String(partner.email || ""),
        actorRole: "partner",
        comment: updates.comment || `Partner toggled availability to ${desired}`,
        timestamp: new Date()
      });
    } else if (item.status === "rejected" && updates.resubmit !== false) {
      // Editing a rejected resource moves it back to pending_review if resubmit not false
      const prevStatus = item.status;
      item.status = "pending_review";
      item.isActive = false;
      item.verificationHistory = item.verificationHistory || [];
      item.verificationHistory.push({
        action: "partner_resubmitted",
        fromStatus: prevStatus,
        toStatus: "pending_review",
        actor: String(partner.email || ""),
        actorRole: "partner",
        comment: updates.comment || "Edited and resubmitted by partner",
        timestamp: new Date()
      });
    }

    await item.save();
    return item.toObject ? item.toObject() : item;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. COMMISSION LEDGER & EARNINGS (Single Source of Truth: P7 PaymentModel)
  // ═══════════════════════════════════════════════════════════════════════════

  async getPartnerEarningsLedger(partner, { startDate, endDate, status } = {}) {
    const partnerQuery = this._buildPartnerMatchQuery(partner);
    const paymentQuery = { ...partnerQuery };

    if (startDate || endDate) {
      paymentQuery.createdAt = {};
      if (startDate) paymentQuery.createdAt.$gte = new Date(startDate);
      if (endDate) paymentQuery.createdAt.$lte = new Date(endDate);
    }
    if (status) {
      paymentQuery.commissionStatus = status;
    }

    const [payments, payouts] = await Promise.all([
      Payment.find(paymentQuery).sort({ createdAt: -1 }).lean(),
      PartnerPayout.find(partnerQuery).sort({ createdAt: -1 }).lean()
    ]);

    let grossEarnings = 0;
    let totalPlatformFee = 0;
    let totalPartnerNet = 0;
    let totalRefundedGross = 0;
    let totalRefundedPartnerShare = 0;
    let pendingCommission = 0;
    let approvedCommission = 0;
    let settledCommission = 0;
    let reversedCommission = 0;

    const ledgerEntries = payments.map((p) => {
      const gross = round2(p.grossAmount ?? p.amount ?? 0);
      const rate = typeof p.commissionRate === "number" ? p.commissionRate : this._getConfiguredCommissionRate(partner);
      const platformFee = round2(p.platformFee ?? gross * rate);
      const partnerShare = round2(p.partnerAmount ?? Math.max(0, gross - platformFee));
      const refundedGross = round2(p.refundAmount || 0);
      const refundRatio = gross > 0 ? Math.min(1, refundedGross / gross) : 0;
      const partnerRefundAdjustment = round2(partnerShare * refundRatio);
      const netPayableForTx = round2(Math.max(0, partnerShare - partnerRefundAdjustment));

      const isPaidTx = ["paid", "partially_refunded", "refunded"].includes(p.status);
      if (isPaidTx) {
        grossEarnings = round2(grossEarnings + gross);
        totalPlatformFee = round2(totalPlatformFee + round2(platformFee * (1 - refundRatio)));
        totalPartnerNet = round2(totalPartnerNet + netPayableForTx);
        totalRefundedGross = round2(totalRefundedGross + refundedGross);
        totalRefundedPartnerShare = round2(totalRefundedPartnerShare + partnerRefundAdjustment);

        const cStatus = p.commissionStatus || (p.status === "refunded" ? "reversed" : "approved");
        if (cStatus === "pending") pendingCommission = round2(pendingCommission + netPayableForTx);
        else if (cStatus === "approved") approvedCommission = round2(approvedCommission + netPayableForTx);
        else if (cStatus === "settled") settledCommission = round2(settledCommission + netPayableForTx);
        else if (cStatus === "reversed") reversedCommission = round2(reversedCommission + partnerShare);
      }

      return {
        transactionId: String(p._id),
        resourceId: p.resourceId || null,
        workflowType: p.workflowType || "internal_purchase",
        paymentStatus: p.status,
        commissionStatus: p.commissionStatus || "pending",
        grossAmount: gross,
        commissionRate: rate,
        platformFee,
        partnerAmount: partnerShare,
        refundAmount: refundedGross,
        partnerRefundAdjustment,
        netPayable: isPaidTx ? netPayableForTx : 0,
        currency: p.currency || "INR",
        createdAt: p.createdAt
      };
    });

    // Calculate reserved/completed payouts from PartnerPayoutModel
    let completedPayouts = 0;
    let reservedPayouts = 0;
    for (const po of payouts) {
      if (po.status === "completed") {
        completedPayouts = round2(completedPayouts + po.amount);
      } else if (["requested", "under_review", "approved", "processing"].includes(po.status)) {
        reservedPayouts = round2(reservedPayouts + po.amount);
      }
    }

    const withdrawableBalance = round2(Math.max(0, (approvedCommission + pendingCommission) - reservedPayouts - completedPayouts));

    return {
      partnerId: String(partner._id || partner.partnerId || ""),
      partnerEmail: partner.email || null,
      configuredCommissionRate: this._getConfiguredCommissionRate(partner),
      minimumPayoutAmount: this._getMinPayoutAmount(),
      summary: {
        grossEarnings,
        totalPlatformFee,
        totalPartnerNet,
        totalRefundedGross,
        totalRefundedPartnerShare,
        pendingCommission,
        approvedCommission,
        settledCommission,
        reversedCommission,
        reservedPayouts,
        completedPayouts,
        withdrawableBalance
      },
      ledgerEntries,
      payouts
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. PAYOUT LIFECYCLE (Requested → Review → Approved → Processing → Completed/Failed)
  // ═══════════════════════════════════════════════════════════════════════════

  async requestPayout(partner, { amount, idempotencyKey, payoutMethod, notes = "" } = {}) {
    const partnerKey = String(partner._id || partner.email);

    return this._withPartnerLock(partnerKey, async () => {
      if (idempotencyKey) {
        const existing = await PartnerPayout.findOne({ idempotencyKey: String(idempotencyKey) }).lean();
        if (existing) {
          if (String(existing.partnerId) !== String(partner._id) && existing.partnerEmail !== partner.email) {
            const err = new Error("Idempotency key belongs to another partner");
            err.statusCode = 409;
            throw err;
          }
          return { payout: existing, idempotentReplay: true };
        }
      }

      const requestedAmount = round2(amount);
      if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
        const err = new Error("Payout amount must be greater than zero");
        err.statusCode = 400;
        throw err;
      }

      const minPayout = this._getMinPayoutAmount();
      if (minPayout > 0 && requestedAmount < minPayout) {
        const err = new Error(`Payout amount (${requestedAmount}) is below configured minimum (${minPayout})`);
        err.statusCode = 400;
        throw err;
      }

      const ledger = await this.getPartnerEarningsLedger(partner);
      if (requestedAmount > ledger.summary.withdrawableBalance) {
        const err = new Error(
          `Insufficient withdrawable balance: requested ${requestedAmount}, available ${ledger.summary.withdrawableBalance}`
        );
        err.statusCode = 400;
        throw err;
      }

      const payout = new PartnerPayout({
        partnerId: String(partner._id || partner.partnerId || ""),
        partnerEmail: String(partner.email || "").toLowerCase(),
        amount: requestedAmount,
        currency: "INR",
        idempotencyKey: idempotencyKey || undefined,
        status: "requested",
        payoutMethod: payoutMethod || partner.settlementConfig?.payoutMethod || "manual",
        auditHistory: [{
          action: "payout_requested",
          actor: String(partner.email || ""),
          actorRole: "partner",
          fromStatus: null,
          toStatus: "requested",
          comment: notes || `Partner requested payout of ${requestedAmount}`,
          timestamp: new Date()
        }]
      });

      await payout.save();
      return { payout: payout.toObject ? payout.toObject() : payout, idempotentReplay: false };
    });
  }

  async reviewPayout({ payoutId, action, comment = "", settlementRef = null, failureReason = null, adminEmail = "super_admin" }) {
    const validActions = ["start_review", "approve", "process", "complete", "fail", "reject", "retry"];
    if (!validActions.includes(action)) {
      const err = new Error(`Invalid payout action '${action}'`);
      err.statusCode = 400;
      throw err;
    }

    const payout = await PartnerPayout.findById(payoutId);
    if (!payout) {
      const err = new Error("Payout request not found");
      err.statusCode = 404;
      throw err;
    }

    const fromStatus = payout.status;

    if (action === "start_review") {
      if (fromStatus !== "requested") {
        const err = new Error(`Cannot move payout from '${fromStatus}' to 'under_review'`);
        err.statusCode = 400;
        throw err;
      }
      payout.status = "under_review";
    } else if (action === "approve") {
      if (!["requested", "under_review"].includes(fromStatus)) {
        const err = new Error(`Cannot approve payout from '${fromStatus}'`);
        err.statusCode = 400;
        throw err;
      }
      payout.status = "approved";
      payout.reviewedBy = adminEmail;
      payout.reviewedAt = new Date();
    } else if (action === "process") {
      if (fromStatus !== "approved") {
        const err = new Error(`Cannot start processing payout from '${fromStatus}'`);
        err.statusCode = 400;
        throw err;
      }
      payout.status = "processing";
    } else if (action === "complete") {
      if (!["approved", "processing"].includes(fromStatus)) {
        const err = new Error(`Cannot complete payout from '${fromStatus}'`);
        err.statusCode = 400;
        throw err;
      }
      payout.status = "completed";
      payout.settlementRef = settlementRef || `MANUAL-SETTLE-${Date.now()}`;
      payout.completedAt = new Date();
    } else if (action === "fail") {
      if (!["approved", "processing"].includes(fromStatus)) {
        const err = new Error(`Cannot mark payout failed from '${fromStatus}'`);
        err.statusCode = 400;
        throw err;
      }
      payout.status = "failed";
      payout.failureReason = failureReason || comment || "Payout processing failed";
    } else if (action === "retry") {
      if (fromStatus !== "failed") {
        const err = new Error(`Only failed payouts can be retried (current: '${fromStatus}')`);
        err.statusCode = 400;
        throw err;
      }
      payout.status = "processing";
      payout.retryCount = (payout.retryCount || 0) + 1;
      payout.failureReason = null;
    } else if (action === "reject") {
      if (!["requested", "under_review", "approved"].includes(fromStatus)) {
        const err = new Error(`Cannot reject payout from '${fromStatus}'`);
        err.statusCode = 400;
        throw err;
      }
      payout.status = "rejected";
      payout.reviewedBy = adminEmail;
      payout.reviewedAt = new Date();
      payout.failureReason = comment || "Rejected by Super Admin";
    }

    payout.auditHistory = payout.auditHistory || [];
    payout.auditHistory.push({
      action: `admin_${action}`,
      actor: adminEmail,
      actorRole: "super_admin",
      fromStatus,
      toStatus: payout.status,
      comment: comment || failureReason || "",
      timestamp: new Date()
    });

    await payout.save();
    return payout.toObject ? payout.toObject() : payout;
  }

  async listPartnerPayouts(partner) {
    const query = this._buildPartnerMatchQuery(partner);
    return PartnerPayout.find(query).sort({ createdAt: -1 }).lean();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. PARTNER ANALYTICS (Extending P6 + P7 with Real DB Records)
  // ═══════════════════════════════════════════════════════════════════════════

  async getPartnerFullAnalytics(partner, filters = {}) {
    const [p6Perf, p7Summary, earnings] = await Promise.all([
      marketplaceAdminIntelligenceService.getPartnerPerformance(partner, filters),
      marketplaceTransactionService.getPartnerTransactionSummary(partner, filters),
      this.getPartnerEarningsLedger(partner, filters)
    ]);

    return {
      partner: {
        id: String(partner._id || partner.partnerId || ""),
        email: partner.email || null,
        businessName: partner.businessName || null,
        partnerType: partner.partnerType || "external",
        onboardingStatus: partner.onboardingStatus || "approved",
        accountStatus: partner.accountStatus || "active"
      },
      performance: p6Perf,
      transactions: p7Summary,
      earningsSummary: earnings.summary
    };
  }

  _sanitizePartner(doc) {
    const obj = doc.toObject ? doc.toObject() : { ...doc };
    delete obj.password;
    delete obj.OTP;
    delete obj.OTPAttempts;
    return obj;
  }
}

const partnerManagementService = new PartnerManagementService();

module.exports = {
  PartnerManagementService,
  partnerManagementService
};
