const crypto = require("crypto");
const mongoose = require("mongoose");
const MarketplaceEventBuffer = require("../models/MarketplaceEventBufferModel");
const MarketplaceAppliedEvent = require("../models/MarketplaceAppliedEventModel");
const MarketplaceAnalytics = require("../models/MarketplaceAnalyticsModel");
const MarketplaceItem = require("../models/MarketplaceModel");
const { normalizeAction, calculateMarketplaceScore } = require("./MarketplaceRankingService");

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_LEASE_MS = 5000;

function buildFeedbackEventId(feedbackId, normalizedAction) {
  return `feedback:${String(feedbackId).trim()}:${normalizeAction(normalizedAction)}`;
}

function buildPaymentPurchaseEventId(provider, providerPaymentId, serviceId = null) {
  const base = `payment:${String(provider || "razorpay").trim().toLowerCase()}:${String(providerPaymentId).trim()}:purchase`;
  return serviceId ? `${base}:${String(serviceId).trim()}` : base;
}

function computeEventPayloadHash({
  serviceId,
  action,
  value = 1,
  rating = null,
  partnerEmail = "",
  actorId = "",
  tenantId = "naavi-mock",
}) {
  const normRating =
    rating === null || rating === undefined || rating === ""
      ? null
      : Math.min(5, Math.max(1, Number(rating)));
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        serviceId: String(serviceId || "").trim(),
        action: normalizeAction(action),
        value: Number(value ?? 1),
        rating: normRating,
        partnerEmail: String(partnerEmail || "").trim().toLowerCase(),
        actorId: String(actorId || "").trim().toLowerCase(),
        tenantId: String(tenantId || "naavi-mock").trim().toLowerCase(),
      })
    )
    .digest("hex");
}

async function enqueueAnalyticsEvent({
  idempotencyKey = null,
  serviceId,
  action,
  value = 1,
  rating = null,
  partnerEmail = "",
  actorId = "",
  tenantId = "naavi-mock",
}) {
  const eventId = idempotencyKey ? String(idempotencyKey).trim() : crypto.randomUUID();
  const payloadHash = computeEventPayloadHash({
    serviceId,
    action,
    value,
    rating,
    partnerEmail,
    actorId,
    tenantId,
  });

  try {
    const doc = await MarketplaceEventBuffer.create({
      eventId,
      payloadHash,
      serviceId: String(serviceId).trim(),
      action: String(action).trim(),
      value: Number(value ?? 1),
      rating: rating === null || rating === undefined || rating === "" ? null : Number(rating),
      partnerEmail: String(partnerEmail || "").trim().toLowerCase(),
      actorId: String(actorId || "").trim().toLowerCase(),
      tenantId: String(tenantId || "naavi-mock").trim().toLowerCase(),
      status: "PENDING",
    });
    return { accepted: true, statusCode: 202, eventId, payloadHash, record: doc };
  } catch (err) {
    if (err && err.code === 11000) {
      const existing = await MarketplaceEventBuffer.findOne({ eventId }).lean();
      if (existing && existing.payloadHash !== payloadHash) {
        return { accepted: false, statusCode: 409, reason: "IDEMPOTENCY_CONFLICT", eventId };
      }
      return { accepted: false, statusCode: 200, reason: "DUPLICATE_EVENT_ID", eventId, record: existing };
    }
    throw err;
  }
}

async function claimEvent({
  eventId = null,
  workerId,
  nowMs = Date.now(),
  leaseMs = DEFAULT_LEASE_MS,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
}) {
  const filter = {
    $or: [
      { status: "PENDING" },
      { status: "FAILED", attempts: { $lt: maxAttempts }, nextRetryAt: { $lte: nowMs } },
      { status: "PROCESSING", leaseExpiresAt: { $lt: nowMs }, attempts: { $lt: maxAttempts } },
    ],
  };
  if (eventId) filter.eventId = eventId;

  const updated = await MarketplaceEventBuffer.findOneAndUpdate(
    filter,
    {
      $set: { status: "PROCESSING", workerId, leaseExpiresAt: nowMs + leaseMs },
      $inc: { fencingToken: 1, attempts: 1 },
    },
    { returnDocument: "after", sort: { createdAt: 1 } }
  ).lean();

  if (!updated && eventId) {
    // Mark permanently failed if attempts exhausted
    await MarketplaceEventBuffer.updateOne(
      { eventId, status: { $in: ["FAILED", "PROCESSING"] }, attempts: { $gte: maxAttempts } },
      { $set: { status: "PERMANENTLY_FAILED" } }
    );
  }
  return updated;
}

async function processClaimedEvent(
  claimed,
  { nowMs = Date.now(), maxAttempts = DEFAULT_MAX_ATTEMPTS, abortHook = null } = {}
) {
  if (!claimed) return { status: "NOT_CLAIMED" };

  const session = await mongoose.startSession();
  try {
    let txResult = null;
    await session.withTransaction(async () => {
      const liveEv = await MarketplaceEventBuffer.findOne({ eventId: claimed.eventId }).session(session);
      if (
        !liveEv ||
        liveEv.status !== "PROCESSING" ||
        liveEv.workerId !== claimed.workerId ||
        liveEv.fencingToken !== claimed.fencingToken ||
        nowMs > liveEv.leaseExpiresAt
      ) {
        const fenceErr = new Error("STALE_WORKER_FENCING_REJECTED");
        fenceErr.isFencingError = true;
        throw fenceErr;
      }

      if (abortHook) await abortHook("BEFORE_APPLIED_LEDGER");

      await MarketplaceAppliedEvent.create(
        [{ eventId: claimed.eventId, serviceId: liveEv.serviceId, appliedAt: new Date(nowMs) }],
        { session }
      );

      if (abortHook) await abortHook("AFTER_APPLIED_LEDGER");

      if (!mongoose.Types.ObjectId.isValid(liveEv.serviceId)) {
        throw new Error(`Invalid serviceId for analytics: ${liveEv.serviceId}`);
      }
      const item = await MarketplaceItem.findById(liveEv.serviceId).session(session).lean();
      if (!item) {
        throw new Error(`Marketplace item not found: ${liveEv.serviceId}`);
      }

      let analytics = await MarketplaceAnalytics.findOne({ service_id: item._id }).session(session);
      if (!analytics) {
        analytics = new MarketplaceAnalytics({
          service_id: item._id,
          partner_email: item.partner_email || "",
          partner_id: item.partner_email || "",
        });
      }

      const field = normalizeAction(liveEv.action);
      const amount = Number(liveEv.value) || 1;
      if (liveEv.rating !== null && liveEv.rating !== undefined && Number(liveEv.rating) > 0) {
        const boundedRating = Math.min(5, Math.max(1, Number(liveEv.rating)));
        const totalRating = (analytics.average_rating || 0) * (analytics.rating_count || 0) + boundedRating;
        analytics.rating_count = (analytics.rating_count || 0) + 1;
        analytics.average_rating = Math.round((totalRating / analytics.rating_count) * 100) / 100;
      }

      const plainObj = analytics.toObject();
      if (Object.prototype.hasOwnProperty.call(plainObj, field) && typeof plainObj[field] === "number") {
        analytics[field] = Math.max(0, (analytics[field] || 0) + amount);
      }

      analytics.partner_email = liveEv.partnerEmail || item.partner_email || analytics.partner_email || "";
      analytics.partner_id = analytics.partner_id || analytics.partner_email || "";

      const nextScore = calculateMarketplaceScore(item, analytics);
      analytics.marketplace_score = nextScore.marketplace_score;
      analytics.naavi_score = nextScore.naavi_score;
      analytics.score_breakdown = nextScore.score_breakdown;
      analytics.last_updated = new Date(nowMs);
      await analytics.save({ session });

      if (abortHook) await abortHook("AFTER_ANALYTICS_MUTATION");

      await MarketplaceEventBuffer.updateOne(
        { eventId: claimed.eventId, fencingToken: claimed.fencingToken },
        { $set: { status: "APPLIED", appliedAt: new Date(nowMs), lastError: null } },
        { session }
      );

      if (abortHook) await abortHook("AFTER_BUFFER_UPDATE");
      txResult = {
        ...analytics.toObject(),
        status: "APPLIED",
        eventId: claimed.eventId,
      };
    });
    return txResult;
  } catch (err) {
    if (!err.isFencingError) {
      const nextStatus = claimed.attempts >= maxAttempts ? "PERMANENTLY_FAILED" : "FAILED";
      await MarketplaceEventBuffer.updateOne(
        { eventId: claimed.eventId, fencingToken: claimed.fencingToken },
        {
          $set: {
            status: nextStatus,
            lastError: err.message,
            nextRetryAt: nowMs + 100 * claimed.attempts,
          },
        }
      ).catch(() => {});
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

async function inspectPermanentlyFailedEvents({ limit = 50, skip = 0 } = {}) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const safeSkip = Math.max(0, Number(skip) || 0);
  const [rows, total] = await Promise.all([
    MarketplaceEventBuffer.find({ status: "PERMANENTLY_FAILED" })
      .sort({ updatedAt: -1 })
      .skip(safeSkip)
      .limit(safeLimit)
      .select("eventId serviceId action value attempts lastError tenantId payloadHash replayHistory createdAt updatedAt")
      .lean(),
    MarketplaceEventBuffer.countDocuments({ status: "PERMANENTLY_FAILED" }),
  ]);
  return { total, limit: safeLimit, skip: safeSkip, events: rows };
}

async function replayPermanentlyFailedEvent({ eventId, adminId = "", adminEmail = "", reason = "" } = {}) {
  if (!eventId || !String(eventId).trim()) {
    const err = new Error("eventId is required");
    err.statusCode = 400;
    throw err;
  }
  if (!reason || !String(reason).trim()) {
    const err = new Error("Replay reason is required");
    err.statusCode = 400;
    throw err;
  }

  const cleanEventId = String(eventId).trim();
  const alreadyApplied = await MarketplaceAppliedEvent.findOne({ eventId: cleanEventId }).lean();
  if (alreadyApplied) {
    return {
      replayed: false,
      alreadyApplied: true,
      code: "ALREADY_APPLIED",
      eventId: cleanEventId,
      appliedAt: alreadyApplied.appliedAt,
    };
  }

  const existing = await MarketplaceEventBuffer.findOne({ eventId: cleanEventId });
  if (!existing) {
    const err = new Error("Buffered event not found");
    err.statusCode = 404;
    throw err;
  }
  if (existing.status !== "PERMANENTLY_FAILED") {
    const err = new Error(`Event ${cleanEventId} is in status "${existing.status}", expected PERMANENTLY_FAILED`);
    err.statusCode = 409;
    throw err;
  }

  existing.status = "PENDING";
  existing.attempts = 0;
  existing.nextRetryAt = 0;
  existing.leaseExpiresAt = 0;
  existing.workerId = null;
  existing.replayHistory = existing.replayHistory || [];
  existing.replayHistory.push({
    replayedBy: String(adminId || ""),
    replayedByEmail: String(adminEmail || "").trim().toLowerCase(),
    replayedAt: new Date(),
    reason: String(reason).trim(),
  });
  await existing.save();

  return {
    replayed: true,
    alreadyApplied: false,
    eventId: cleanEventId,
    status: existing.status,
    payloadHash: existing.payloadHash,
    replayHistory: existing.replayHistory,
  };
}

async function reconcileFailedEnqueues({ limit = 50, includePending = true } = {}) {
  const Payment = require("../models/PaymentModel");
  const Feedback = require("../models/FeedbackModel");
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const targetStatuses = includePending ? ["pending", "enqueue_failed"] : ["enqueue_failed"];

  const [failedPayments, failedFeedbacks] = await Promise.all([
    Payment.find({
      status: "paid",
      analyticsEnqueueStatus: { $in: targetStatuses },
      $or: [{ resourceId: { $ne: "" } }, { "resourceIds.0": { $exists: true } }],
    }).limit(safeLimit),
    Feedback.find({ type: "marketplace", analyticsEnqueueStatus: { $in: targetStatuses }, resourceId: { $ne: "" } }).limit(safeLimit),
  ]);

  let recoveredPayments = 0;
  let recoveredFeedbacks = 0;

  for (const p of failedPayments) {
    try {
      const itemIds =
        Array.isArray(p.resourceIds) && p.resourceIds.length > 0
          ? p.resourceIds.filter(Boolean)
          : p.resourceId
            ? [p.resourceId]
            : [];
      let anyAccepted = false;
      let lastEventId = p.analyticsEventId || null;
      for (const itemServiceId of itemIds) {
        const eventId =
          itemIds.length === 1 && p.analyticsEventId
            ? p.analyticsEventId
            : buildPaymentPurchaseEventId(
                "razorpay",
                p.razorpayPaymentId || String(p._id),
                itemIds.length > 1 ? itemServiceId : null
              );
        lastEventId = eventId;
        const enq = await enqueueAnalyticsEvent({
          idempotencyKey: eventId,
          serviceId: itemServiceId,
          action: "purchase",
          partnerEmail: p.partnerEmail || "",
          actorId: p.userEmail || "",
        });
        if (enq.accepted) anyAccepted = true;
      }
      p.analyticsEventId = lastEventId;
      p.analyticsEnqueueStatus = "enqueued";
      p.analyticsEnqueueError = null;
      await p.save();
      if (anyAccepted) {
        recoveredPayments += 1;
      }
    } catch (err) {
      p.analyticsEnqueueStatus = "enqueue_failed";
      p.analyticsEnqueueError = err.message;
      await p.save().catch(() => {});
    }
  }

  for (const fb of failedFeedbacks) {
    try {
      const normAction = fb.comment ? "comment" : normalizeAction(fb.action);
      const eventId = fb.analyticsEventId || buildFeedbackEventId(fb._id, normAction);
      const enq = await enqueueAnalyticsEvent({
        idempotencyKey: eventId,
        serviceId: fb.resourceId,
        action: normAction,
        actorId: fb.studentEmail || "",
      });
      fb.analyticsEventId = eventId;
      fb.analyticsEnqueueStatus = "enqueued";
      fb.analyticsEnqueueError = null;
      await fb.save();
      if (enq.accepted) {
        recoveredFeedbacks += 1;
      }
    } catch (err) {
      fb.analyticsEnqueueStatus = "enqueue_failed";
      fb.analyticsEnqueueError = err.message;
      await fb.save().catch(() => {});
    }
  }

  return {
    scannedPayments: failedPayments.length,
    recoveredPayments,
    scannedFeedbacks: failedFeedbacks.length,
    recoveredFeedbacks,
  };
}

async function enqueueAndMaybeProcess({
  idempotencyKey = null,
  serviceId,
  action,
  value = 1,
  rating = null,
  partnerEmail = "",
  actorId = "",
  tenantId = "naavi-mock",
  asyncOnly = false,
  workerId = "api_inline_worker",
}) {
  const enqueued = await enqueueAnalyticsEvent({
    idempotencyKey,
    serviceId,
    action,
    value,
    rating,
    partnerEmail,
    actorId,
    tenantId,
  });
  if (!enqueued.accepted) {
    return { ...enqueued, processedInline: false };
  }

  const bufferOnly =
    asyncOnly === true ||
    process.env.NAAVI_EVENT_BUFFER_MODE === "true" ||
    process.env.NAAVI_EVENT_WORKER_ENABLED === "true";

  if (bufferOnly) {
    return { ...enqueued, processedInline: false, bufferStatus: "PENDING" };
  }

  const claimed = await claimEvent({ eventId: enqueued.eventId, workerId });
  const processed = await processClaimedEvent(claimed);
  return { ...enqueued, processedInline: true, processed };
}

module.exports = {
  computeEventPayloadHash,
  buildFeedbackEventId,
  buildPaymentPurchaseEventId,
  enqueueAnalyticsEvent,
  enqueueAndMaybeProcess,
  claimEvent,
  processClaimedEvent,
  inspectPermanentlyFailedEvents,
  replayPermanentlyFailedEvent,
  reconcileFailedEnqueues,
};
