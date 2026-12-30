const mongoose = require("mongoose");
const marketplaceModel = require("../models/MarketplaceModel");
const stepModel = require("../models/StepsModel");
const {
  getRankedMarketplaceItems,
  recalculateAllMarketplaceScores,
} = require("../services/MarketplaceRankingService");
const {
  enqueueAnalyticsEvent,
  claimEvent,
  processClaimedEvent,
  inspectPermanentlyFailedEvents,
  replayPermanentlyFailedEvent,
} = require("../services/MarketplaceEventBufferService");
const { s3MarketplaceService } = require("../services/S3MarketplaceService");
const { ragMarketplaceService } = require("../services/RagMarketplaceService");
const { ragTelemetryService } = require("../services/RagTelemetryService");
const { sharedCacheService } = require("../services/SharedCacheService");
const { marketplaceIntelligenceService } = require("../services/MarketplaceIntelligenceService");
const { marketplaceAdminIntelligenceService } = require("../services/MarketplaceAdminIntelligenceService");
const { marketplaceTransactionService } = require("../services/MarketplaceTransactionService");
const { partnerManagementService } = require("../services/PartnerManagementService");

// [OK] Activity logging
const { logEvent } = require("./ActivityController");

// ─────────────────────────────────────────────────────────────────────────────
// HELPER — load & filter S3 Excel Marketplace items safely (no mock fallback)
// ─────────────────────────────────────────────────────────────────────────────
async function loadS3MarketplaceItems({ layer, category, partner_email } = {}) {
  try {
    const { items, metadata } = await s3MarketplaceService.getMarketplaceDataset();
    let filtered = items;

    if (partner_email && String(partner_email).trim()) {
      // S3 directory records do not belong to a specific registered partner email
      filtered = [];
    }
    if (layer) {
      const targetLayer = String(layer).toLowerCase().trim();
      filtered = filtered.filter((i) => (i.layer || "macro").toLowerCase() === targetLayer);
    }
    if (category && category !== "all") {
      const targetCat = String(category).toLowerCase().trim();
      filtered = filtered.filter(
        (i) => (i.category || i.role || "").toLowerCase() === targetCat
      );
    }

    return { items: filtered, metadata, error: null };
  } catch (err) {
    console.error(`[S3Marketplace] Unable to load dataset (${err.code || "ERROR"}): ${err.message}`);
    return {
      items: [],
      metadata: null,
      error: {
        code: err.code || "S3_ERROR",
        message: err.message,
        statusCode: err.statusCode || 503,
      },
    };
  }
}

function mergeMarketplaceItems(primaryItems = [], s3Items = []) {
  const merged = [...primaryItems];
  const seenIds = new Set(primaryItems.map((i) => String(i._id)));
  const seenNames = new Set(
    primaryItems.map(
      (i) => `${(i.name || "").toLowerCase().trim()}_${(i.layer || "macro").toLowerCase().trim()}_${(i.category || i.role || "").toLowerCase().trim()}`
    )
  );

  for (const item of s3Items) {
    const idKey = String(item._id);
    const nameKey = `${(item.name || "").toLowerCase().trim()}_${(item.layer || "macro").toLowerCase().trim()}_${(item.category || item.role || "").toLowerCase().trim()}`;
    if (seenIds.has(idKey) || seenNames.has(nameKey)) {
      continue;
    }
    seenIds.add(idKey);
    seenNames.add(nameKey);
    merged.push(item);
  }

  return merged;
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPER — fetch partner display info from email
// ─────────────────────────────────────────────────────────────────────────────
async function getPartnerInfo(email) {
  try {
    if (!email) return { displayName: "Partner", partnerType: "" };
    const Partner = require('../models/PartnerModel');
    const partner = await Partner.findOne({ email }).select('businessName username partnerType').lean();
    return {
      displayName: partner?.businessName || partner?.username || email,
      partnerType: partner?.partnerType || "",
    };
  } catch (_) {
    return { displayName: email, partnerType: "" };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/marketplace/add
// Creates a new marketplace item AND pushes its _id into the step's
// [layer]_marketplace array. Logs "listing" event.
// ─────────────────────────────────────────────────────────────────────────────
const addMarketplaceItem = async (req, res) => {
  try {
    const {
      name, role, layer, step_id, path_id, partner_email,
      category, access, cost, goal, outcomes, duration, iterations, discount, features
    } = req.body;

    if (!step_id || !layer) {
      return res.status(400).json({ status: false, message: "step_id and layer are required" });
    }

    const resolvedRole = role || category || "vendor";
    const resolvedCategory = (category || role || "vendor").toLowerCase();
    const resolvedLayer = (layer || "macro").toLowerCase();

    const item = await marketplaceModel.create({
      name, role: resolvedRole, layer: resolvedLayer, step_id, path_id, partner_email,
      category: resolvedCategory, access, cost, goal, outcomes, duration, iterations,
      discount, features, status: "active"
    });

    // Push this item's _id into the step's [layer]_marketplace array
    if (step_id && mongoose.Types.ObjectId.isValid(step_id)) {
      await stepModel.findByIdAndUpdate(
        step_id,
        { $addToSet: { [`${resolvedLayer}_marketplace`]: item._id } }
      );
    }

    // [OK] Log marketplace listing created
    if (partner_email) {
      const { displayName, partnerType } = await getPartnerInfo(partner_email);
      logEvent({
        role: "partner",
        email: partner_email,
        displayName,
        partnerType,
        eventType: "listing",
        title: `Marketplace Listing Added: ${name || "New Item"}`,
        desc: `Added "${name || "New Item"}" (${layer} · ${access || "free"}) to marketplace`,
      }).catch(err => console.error("logEvent addMarketplaceItem error:", err));
    }

    invalidateDbMarketplaceCache();
    return res.json({ status: true, data: item });
  } catch (error) {
    console.error("addMarketplaceItem error:", error);
    res.status(500).json({ status: false, message: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// HELPER — check whether a user has unlocked a step layer (credit or subscription)
// ─────────────────────────────────────────────────────────────────────────────
async function isLayerUnlockedForUser(email, stepId, layer) {
  if (!layer || layer === "macro") return true; // Macro view is free
  if (!email || !stepId) return false;

  try {
    const SubscriptionModel = require("../models/SubscriptionModel");
    const cleanEmail = String(email).trim().toLowerCase();
    const subs = await SubscriptionModel.find({
      userEmail: { $regex: new RegExp(`^${cleanEmail}$`, "i") },
    });

    if (!subs || subs.length === 0) return false;

    for (const sub of subs) {
      // Active subscription covering this tier
      if (sub.status === "active") {
        if (sub.tier === "nano") return true;
        if (layer === "micro" && (sub.tier === "micro" || sub.tier === "nano")) return true;
      }

      // Step-specific credit unlock
      if (Array.isArray(sub.unlockedSteps)) {
        const isUnlocked = sub.unlockedSteps.some(
          (u) => String(u.step_id) === String(stepId) && u.layer === layer
        );
        if (isUnlocked) return true;
      }
    }
  } catch (err) {
    console.error("Error checking layer unlock:", err);
  }

  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/marketplace/step/:step_id?layer=macro|micro|nano
// ─────────────────────────────────────────────────────────────────────────────
const getMarketplaceItemsByStep = async (req, res) => {
  try {
    const { step_id } = req.params;
    const { layer, category, searchQ, intent, path_id, email } = req.query;

    if (!step_id) {
      return res.json({ status: true, data: [] });
    }

    // If a specific layer is explicitly queried that requires unlock, verify permission
    if (layer && layer !== "macro" && email) {
      const unlocked = await isLayerUnlockedForUser(email, step_id, layer);
      if (!unlocked) {
        return res.json({ status: true, data: [] });
      }
    }

    // 1. Fetch from marketplaceModel
    let mItems = [];
    try {
      const mFilter = { status: "active" };
      if (mongoose.Types.ObjectId.isValid(step_id)) {
        mFilter.$or = [{ step_id: new mongoose.Types.ObjectId(step_id) }, { step_id: String(step_id) }];
      } else {
        mFilter.step_id = String(step_id);
      }
      mItems = await marketplaceModel.find(mFilter).lean();
    } catch (e) {
      console.warn("MarketplaceItem find error:", e);
    }

    // 2. Fetch the step document to extract partner marketplace items from macro/micro/nano arrays
    let stepDoc = null;
    try {
      if (mongoose.Types.ObjectId.isValid(step_id)) {
        stepDoc = await stepModel.findById(step_id).lean();
      }
      if (!stepDoc) {
        stepDoc = await stepModel.findOne({ _id: step_id }).lean();
      }
      if (!stepDoc && mongoose.connection.db) {
        stepDoc = await mongoose.connection.db.collection("career_steps").findOne({
          _id: mongoose.Types.ObjectId.isValid(step_id) ? new mongoose.Types.ObjectId(step_id) : step_id,
        });
      }
      if (!stepDoc && mongoose.connection.db) {
        stepDoc = await mongoose.connection.db.collection("steps").findOne({
          _id: mongoose.Types.ObjectId.isValid(step_id) ? new mongoose.Types.ObjectId(step_id) : step_id,
        });
      }
    } catch (e) {
      console.warn("Step fetch error in getMarketplaceItemsByStep:", e);
    }

    const combined = [...mItems];
    const seenNames = new Set(
      mItems.map((i) => `${(i.name || "").toLowerCase().trim()}_${(i.layer || "").toLowerCase().trim()}`)
    );
    const seenIds = new Set(mItems.map((i) => String(i._id)));

    if (stepDoc) {
      const stepLayers = ["macro", "micro", "nano"];
      for (const lay of stepLayers) {
        const rawArr = [
          ...(Array.isArray(stepDoc[`${lay}_marketplace`]) ? stepDoc[`${lay}_marketplace`] : []),
          ...(Array.isArray(stepDoc[lay]?.marketplace) ? stepDoc[lay].marketplace : []),
        ];

        for (let idx = 0; idx < rawArr.length; idx++) {
          const entry = rawArr[idx];
          if (!entry) continue;

          // If entry is an ObjectId or reference string
          if (typeof entry === "string" || entry instanceof mongoose.Types.ObjectId) {
            const entryIdStr = String(entry);
            if (!seenIds.has(entryIdStr) && mongoose.Types.ObjectId.isValid(entryIdStr)) {
              try {
                const refItem = await marketplaceModel.findById(entryIdStr).lean();
                if (refItem && refItem.status === "active") {
                  seenIds.add(entryIdStr);
                  seenNames.add(`${(refItem.name || "").toLowerCase().trim()}_${(refItem.layer || lay).toLowerCase().trim()}`);
                  combined.push({
                    ...refItem,
                    layer: (refItem.layer || lay).toLowerCase(),
                  });
                }
              } catch (_) { }
            }
          } else if (typeof entry === "object" && entry.name && String(entry.name).trim()) {
            // Embedded marketplace item object (saved from partner step modal)
            const normName = String(entry.name).trim();
            const resolvedLayer = (entry.layer || lay).toLowerCase();
            const nameKey = `${normName.toLowerCase()}_${resolvedLayer}`;
            const entryIdStr = entry._id ? String(entry._id) : null;

            if ((entryIdStr && seenIds.has(entryIdStr)) || seenNames.has(nameKey)) {
              continue;
            }

            const resolvedRole = entry.role || entry.category || "vendor";
            const resolvedCategory = (entry.category || entry.role || "vendor").toLowerCase();
            const costVal = entry.cost !== undefined ? String(entry.cost) : "0";
            const isFree = costVal === "0" || costVal.toLowerCase() === "free" || !costVal;

            const normalizedItem = {
              _id: entryIdStr || `step_${stepDoc._id}_${lay}_${idx}`,
              name: normName,
              role: resolvedRole,
              category: resolvedCategory,
              layer: resolvedLayer,
              step_id: stepDoc._id,
              path_id: stepDoc.path_id || path_id || null,
              partner_email: entry.partner_email || stepDoc.email || "",
              access: entry.access || (isFree ? "Free" : "Paid"),
              cost: costVal,
              goal: entry.goal || "",
              outcomes: entry.outcomes || "",
              duration: entry.duration || "Self-Paced",
              iterations: entry.iterations || "",
              discount: entry.discount || "None",
              features: entry.features || "",
              status: "active",
              sourceType: "step",
              createdAt: entry.createdAt || stepDoc.createdAt || new Date(),
            };

            if (entryIdStr) seenIds.add(entryIdStr);
            seenNames.add(nameKey);
            combined.push(normalizedItem);
          }
        }
      }
    }

    // 3. Enrich with S3 Excel Marketplace items (respecting layer & category)
    const s3Result = await loadS3MarketplaceItems({ layer, category });
    const mergedItems = mergeMarketplaceItems(combined, s3Result.items);

    // 4. Filter by layer if specific layer query is passed
    let finalItems = mergedItems;
    if (layer) {
      finalItems = finalItems.filter((i) => (i.layer || "macro").toLowerCase() === layer.toLowerCase());
    }

    // 5. Filter by category if requested
    if (category && category !== "all") {
      finalItems = finalItems.filter(
        (i) => (i.category || i.role || "").toLowerCase() === category.toLowerCase()
      );
    }

    const userContext = {
      searchQuery: searchQ || intent || "",
      pathId: path_id || (stepDoc?.path_id ? String(stepDoc.path_id) : ""),
      stepId: String(step_id),
    };

    const ranked = await getRankedMarketplaceItems(finalItems, userContext);
    return res.json({
      status: true,
      data: ranked,
      ...(s3Result.metadata ? { datasetMetadata: s3Result.metadata } : {}),
      ...(s3Result.error ? { s3Error: s3Result.error } : {}),
    });
  } catch (err) {
    console.error("getMarketplaceItemsByStep error:", err);
    res.status(500).json({ status: false, message: err.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/marketplace/admin/get-all?layer=macro|micro|nano
// ─────────────────────────────────────────────────────────────────────────────
const getAllMarketplaceItems = async (req, res) => {
  try {
    const filter = { status: "active" };
    if (req.query.layer) filter.layer = req.query.layer;
    if (req.query.category) filter.category = req.query.category;
    if (req.query.partner_email) filter.partner_email = req.query.partner_email.trim();

    const [dbItems, s3Result] = await Promise.all([
      marketplaceModel.find(filter).lean(),
      loadS3MarketplaceItems({
        layer: req.query.layer,
        category: req.query.category,
        partner_email: req.query.partner_email,
      }),
    ]);

    if (s3Result.error && dbItems.length === 0 && !req.query.partner_email) {
      return res.status(s3Result.error.statusCode || 503).json({
        status: false,
        message: s3Result.error.message,
        code: s3Result.error.code,
      });
    }

    const merged = mergeMarketplaceItems(dbItems, s3Result.items);
    const items = await getRankedMarketplaceItems(merged, {
      searchQuery: req.query.searchQ || req.query.intent || "",
    });
    res.json({
      status: true,
      data: items,
      ...(s3Result.metadata ? { datasetMetadata: s3Result.metadata } : {}),
      ...(s3Result.error ? { s3Error: s3Result.error } : {}),
    });
  } catch (err) {
    console.error("getAllMarketplaceItems error:", err);
    res.status(500).json({ status: false, message: err.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /api/marketplace/link-step
// Links/unlinks a marketplace item to/from a step. Logs "listing" event.
// ─────────────────────────────────────────────────────────────────────────────
const linkMarketplaceToStep = async (req, res) => {
  try {
    const { item_id, step_id } = req.body;

    if (!item_id) {
      return res.status(400).json({ status: false, message: "item_id is required" });
    }

    const updated = await marketplaceModel.findByIdAndUpdate(
      item_id,
      { step_id: step_id || null },
      { new: true }
    );

    // [OK] Log listing linked/unlinked activity
    if (updated?.partner_email) {
      const { displayName, partnerType } = await getPartnerInfo(updated.partner_email);
      const action = step_id ? "Linked to Step" : "Unlinked from Step";
      logEvent({
        role: "partner",
        email: updated.partner_email,
        displayName,
        partnerType,
        eventType: "listing",
        title: `Marketplace Item ${action}: ${updated.name || "Item"}`,
        desc: `"${updated.name || "Item"}" ${step_id ? "linked to a step" : "unlinked from step"}`,
      }).catch(err => console.error("logEvent linkMarketplaceToStep error:", err));
    }

    invalidateDbMarketplaceCache();
    return res.json({ status: true, data: updated });
  } catch (error) {
    console.error("linkMarketplaceToStep error:", error);
    return res.status(500).json({ status: false, message: "Failed to link marketplace item" });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// PUT /api/marketplace/admin/update/:id
// Updates an existing marketplace item. Logs "listing" event.
// ─────────────────────────────────────────────────────────────────────────────
const updateMarketplaceItem = async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = req.body;

    // Remove fields that shouldn't be updated
    delete updateData._id;
    delete updateData.createdAt;
    delete updateData.updatedAt;
    delete updateData.__v;

    // Find the original item before update for logging
    const originalItem = await marketplaceModel.findById(id);
    if (!originalItem) {
      return res.status(404).json({
        status: false,
        message: "Marketplace item not found"
      });
    }

    // Validate access vs cost
    const targetAccess = updateData.access !== undefined ? updateData.access : originalItem.access;
    const targetCost = updateData.cost !== undefined ? updateData.cost : originalItem.cost;

    if (targetAccess !== undefined && targetCost !== undefined) {
      const normAccess = String(targetAccess || "").trim().toLowerCase();
      const rawCost = String(targetCost || "").replace(/[₹$,\s]/g, "").trim();
      const isZeroOrFree = !rawCost || rawCost === "0" || rawCost.toLowerCase() === "free" || Number(rawCost) === 0;

      if (normAccess === "free" && !isZeroOrFree) {
        return res.status(400).json({
          status: false,
          message: "Cannot set a paid price for Free access. Please set price to 0 or change access to Paid."
        });
      }
      if (normAccess === "paid" && isZeroOrFree) {
        return res.status(400).json({
          status: false,
          message: "Price must be greater than 0 for Paid access."
        });
      }
    }

    // Update the item
    const updatedItem = await marketplaceModel.findByIdAndUpdate(
      id,
      { $set: updateData },
      { new: true, runValidators: true }
    );

    // [OK] Log marketplace listing updated
    if (updatedItem?.partner_email) {
      const { displayName, partnerType } = await getPartnerInfo(updatedItem.partner_email);
      logEvent({
        role: "partner",
        email: updatedItem.partner_email,
        displayName,
        partnerType,
        eventType: "listing",
        title: `Marketplace Listing Updated: ${updatedItem.name || "Item"}`,
        desc: `Updated "${updatedItem.name || "Item"}" (${updatedItem.layer} · ${updatedItem.access || "free"}) in marketplace`,
      }).catch(err => console.error("logEvent updateMarketplaceItem error:", err));
    }

    invalidateDbMarketplaceCache();
    return res.json({
      status: true,
      message: "Item updated successfully",
      data: updatedItem
    });
  } catch (error) {
    console.error("updateMarketplaceItem error:", error);
    res.status(500).json({
      status: false,
      message: error.message
    });
  }
};

// GET /api/marketplace/rankings?layer=macro|micro|nano&category=mentor
const getMarketplaceRankings = async (req, res) => {
  try {
    const filter = { status: "active" };
    if (req.query.step_id) filter.step_id = req.query.step_id;
    if (req.query.layer) filter.layer = req.query.layer;
    if (req.query.category) filter.category = req.query.category;

    const userContext = {
      searchQuery: req.query.searchQ || req.query.intent || "",
      pathId: req.query.path_id || "",
      stepId: req.query.step_id || "",
    };

    const [dbItems, s3Result] = await Promise.all([
      marketplaceModel.find(filter).lean(),
      loadS3MarketplaceItems({
        layer: req.query.layer,
        category: req.query.category,
      }),
    ]);

    if (s3Result.error && dbItems.length === 0) {
      return res.status(s3Result.error.statusCode || 503).json({
        status: false,
        message: s3Result.error.message,
        code: s3Result.error.code,
      });
    }

    const merged = mergeMarketplaceItems(dbItems, s3Result.items);
    const items = await getRankedMarketplaceItems(merged, userContext);
    return res.json({
      status: true,
      data: items,
      ...(s3Result.metadata ? { datasetMetadata: s3Result.metadata } : {}),
      ...(s3Result.error ? { s3Error: s3Result.error } : {}),
    });
  } catch (err) {
    console.error("getMarketplaceRankings error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/admin/score-breakdown/:id
const getMarketplaceItemScoreBreakdown = async (req, res) => {
  try {
    const { id } = req.params;
    const item = await marketplaceModel.findById(id).lean();
    if (!item) {
      return res.status(404).json({ status: false, message: "Marketplace item not found" });
    }
    const MarketplaceAnalytics = require("../models/MarketplaceAnalyticsModel");
    const { calculateMarketplaceScore } = require("../services/MarketplaceRankingService");
    const analytics = await MarketplaceAnalytics.findOne({ service_id: id }).lean();

    const userContext = {
      searchQuery: req.query.searchQ || "",
      pathId: req.query.path_id || item.path_id || "",
      stepId: req.query.step_id || item.step_id || "",
    };

    const scoreObj = calculateMarketplaceScore(item, analytics, userContext);
    return res.json({
      status: true,
      data: {
        item: {
          _id: item._id,
          name: item.name,
          role: item.role,
          category: item.category,
          partner_email: item.partner_email,
        },
        naavi_score: scoreObj.naavi_score,
        score_breakdown: scoreObj.score_breakdown,
        analytics,
      },
    });
  } catch (err) {
    console.error("getMarketplaceItemScoreBreakdown error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// POST /api/marketplace/analytics
const updateMarketplaceAnalytics = async (req, res) => {
  try {
    const {
      service_id,
      serviceId,
      marketplaceItemId,
      action,
      value,
      rating,
      partner_email,
      idempotencyKey,
      actorId,
      tenantId,
      asyncBuffer,
    } = req.body;

    const itemId = service_id || serviceId || marketplaceItemId;
    if (!itemId || !action) {
      return res.status(400).json({
        status: false,
        message: "service_id and action are required",
      });
    }

    if (String(action) === "nali_effectiveness") {
      const providedSecret = String(req.headers["x-internal-service-secret"] || "");
      const expectedSecret = String(process.env.INTERNAL_SERVICE_SECRET || "");
      const okSecret =
        expectedSecret &&
        providedSecret.length === expectedSecret.length &&
        require("crypto").timingSafeEqual(Buffer.from(providedSecret), Buffer.from(expectedSecret));
      if (!okSecret) {
        return res.status(403).json({ status: false, message: "Forbidden: internal secret required for nali_effectiveness" });
      }
    }

    const resolvedIdemKey = idempotencyKey || req.headers["x-idempotency-key"] || null;
    const clientKeyProvided = Boolean(resolvedIdemKey && String(resolvedIdemKey).trim());
    const enqueued = await enqueueAnalyticsEvent({
      idempotencyKey: resolvedIdemKey,
      serviceId: itemId,
      action,
      value,
      rating,
      partnerEmail: partner_email,
      actorId: actorId || req.user?.email || "",
      tenantId: tenantId || "naavi-mock",
    });

    if (!enqueued.accepted) {
      return res.status(enqueued.statusCode).json({
        status: enqueued.statusCode === 200,
        code: enqueued.reason,
        eventId: enqueued.eventId,
        duplicate: enqueued.statusCode === 200,
        retrySafe: true,
        idempotencyKeySource: "client_supplied",
      });
    }

    const retrySafetyMeta = clientKeyProvided
      ? {
        retrySafe: true,
        idempotencyKeySource: "client_supplied",
      }
      : {
        retrySafe: false,
        idempotencyKeySource: "server_generated",
        warning: "No client idempotencyKey provided; retries of this request are not deduplicated.",
      };

    const bufferOnly =
      asyncBuffer === true ||
      process.env.NAAVI_EVENT_BUFFER_MODE === "true" ||
      process.env.NAAVI_EVENT_WORKER_ENABLED === "true";

    if (bufferOnly) {
      return res.status(202).json({
        status: true,
        buffered: true,
        eventId: enqueued.eventId,
        ...retrySafetyMeta,
        data: { status: "PENDING", eventId: enqueued.eventId },
      });
    }

    const claimed = await claimEvent({ eventId: enqueued.eventId, workerId: "api_inline_worker" });
    const processed = await processClaimedEvent(claimed);
    return res.json({
      status: true,
      eventId: enqueued.eventId,
      ...retrySafetyMeta,
      data: processed,
    });
  } catch (err) {
    if (err && /Marketplace item not found|Invalid serviceId/i.test(err.message)) {
      return res.status(404).json({ status: false, message: err.message });
    }
    console.error("updateMarketplaceAnalytics error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// POST /api/marketplace/recalculate
const recalculateMarketplaceRankings = async (req, res) => {
  try {
    const rankedItems = await recalculateAllMarketplaceScores();
    return res.json({ status: true, data: rankedItems });
  } catch (err) {
    console.error("recalculateMarketplaceRankings error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/:id
const getMarketplaceItemById = async (req, res) => {
  try {
    const { id } = req.params;

    if (String(id).startsWith("s3_mkt_")) {
      try {
        const s3Item = await s3MarketplaceService.getItemById(id);
        if (!s3Item) {
          return res.status(404).json({ status: false, message: "Marketplace item not found" });
        }
        return res.json({ status: true, data: s3Item });
      } catch (err) {
        return res.status(err.statusCode || 503).json({
          status: false,
          message: err.message,
          code: err.code || "S3_ERROR",
        });
      }
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ status: false, message: "Invalid ID format" });
    }
    const item = await marketplaceModel.findById(id).lean();
    if (!item) {
      return res.status(404).json({ status: false, message: "Marketplace item not found" });
    }

    // Enrich with dynamic checkoutType based on registered partner
    const Partner = require("../models/PartnerModel");
    if (item.partner_email) {
      const partner = await Partner.findOne({ email: { $regex: `^${item.partner_email.trim()}$`, $options: "i" } }).select("partnerId creationSource partnerType").lean();
      if (partner) {
        const isInternal = partner.creationSource === "admin_created" || (partner.partnerType || "").toLowerCase() === "internal";
        item.checkoutType = isInternal ? "internal" : "external";
        item.partnerId = partner.partnerId;
        item.creationSource = partner.creationSource;
        item.partnerType = partner.partnerType;
      } else {
        item.checkoutType = "internal";
      }
    } else {
      item.checkoutType = "internal";
    }

    return res.json({ status: true, data: item });
  } catch (err) {
    console.error("getMarketplaceItemById error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/partner/:partnerId
const getMarketplaceByPartnerId = async (req, res) => {
  try {
    const { partnerId } = req.params;
    if (!partnerId) {
      return res.status(400).json({ status: false, message: "partnerId is required" });
    }

    const Partner = require("../models/PartnerModel");
    const partner = await Partner.findOne({ partnerId: partnerId.trim() }).lean();
    if (!partner) {
      return res.status(404).json({ status: false, message: "Partner not found" });
    }

    // Find all active marketplace items for this partner
    const items = await marketplaceModel.find({
      partner_email: { $regex: `^${partner.email.trim()}$`, $options: "i" },
      status: "active"
    }).lean();

    const isInternal = partner.creationSource === "admin_created" || (partner.partnerType || "").toLowerCase() === "internal";

    // Enrich all items with dynamic fields
    const enrichedItems = items.map(item => {
      return {
        ...item,
        checkoutType: isInternal ? "internal" : "external",
        creationSource: partner.creationSource,
        partnerType: partner.partnerType,
        partnerId: partner.partnerId
      };
    });

    return res.json({
      status: true,
      partner: {
        partnerId: partner.partnerId,
        businessName: partner.businessName || partner.username,
        email: partner.email,
        website: partner.website,
        firstName: partner.firstName,
        lastName: partner.lastName,
        partnerType: partner.partnerType,
        creationSource: partner.creationSource,
        isInternal,
      },
      data: enrichedItems
    });
  } catch (err) {
    console.error("getMarketplaceByPartnerId error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/purchases or /api/purchases
const getAllPurchases = async (req, res) => {
  try {
    const Purchase = require("../models/PurchaseModel");
    const Payment = require("../models/PaymentModel");

    // Fetch from both collections
    const [rawPurchases, rawPayments] = await Promise.all([
      Purchase.find().sort({ createdAt: -1 }).lean(),
      Payment.find().sort({ createdAt: -1 }).lean()
    ]);

    const formattedList = [];

    // Map PurchaseModel records
    rawPurchases.forEach(p => {
      const clientName = p.clientName || p.creatorEmail || "User";
      const initials = clientName.split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase() || "U";
      const dt = new Date(p.date || p.createdAt);
      const isToday = new Date().toDateString() === dt.toDateString();
      const formattedDate = isToday
        ? `Today, ${dt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
        : dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

      formattedList.push({
        id: p._id.toString(),
        user: clientName,
        email: p.clientEmail || p.creatorEmail || "N/A",
        initials,
        item: p.productName || "Marketplace Item",
        type: p.billingFrequency || "One-Time",
        plan: "Bundle",
        marketplace: p.partnerId ? `Partner (${p.partnerId})` : "Naaviverse Core",
        amount: `₹${p.amount || 0}`,
        amountVal: p.amount || 0,
        date: formattedDate,
        rawDate: dt,
        status: (p.status || "completed").toLowerCase() === "completed" || (p.status || "completed").toLowerCase() === "paid" ? "completed" : "pending",
        microLessons: 1,
        steps: 1,
        duration: "Self-Paced"
      });
    });

    // Map PaymentModel records
    rawPayments.forEach(p => {
      const emailName = p.userEmail ? p.userEmail.split("@")[0] : "User";
      const user = emailName.charAt(0).toUpperCase() + emailName.slice(1);
      const initials = user.slice(0, 2).toUpperCase();
      const dt = new Date(p.createdAt);
      const isToday = new Date().toDateString() === dt.toDateString();
      const formattedDate = isToday
        ? `Today, ${dt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
        : dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

      const planName = p.planTier ? p.planTier.charAt(0).toUpperCase() + p.planTier.slice(1) : (p.tier ? p.tier.charAt(0).toUpperCase() + p.tier.slice(1) : "Standard");

      formattedList.push({
        id: p._id.toString(),
        user,
        email: p.userEmail,
        initials,
        item: p.productName || "Marketplace Subscription",
        type: p.billingMethod ? (p.billingMethod.charAt(0).toUpperCase() + p.billingMethod.slice(1)) : "Subscription",
        plan: planName,
        marketplace: p.partnerEmail ? p.partnerEmail : "Naaviverse Platform",
        amount: `₹${p.amount || 0}`,
        amountVal: p.amount || 0,
        date: formattedDate,
        rawDate: dt,
        status: p.status === "paid" || p.status === "completed" ? "completed" : "pending",
        microLessons: p.tier === "nano" ? 5 : 20,
        steps: 4,
        duration: p.billingMethod === "annual" ? "1 Year" : "1 Month"
      });
    });

    // Sort combined list descending by rawDate
    formattedList.sort((a, b) => new Date(b.rawDate) - new Date(a.rawDate));

    // Calculate metrics
    const totalCount = formattedList.length;
    const todayCount = formattedList.filter(p => p.date.startsWith("Today")).length;
    const pendingCount = formattedList.filter(p => p.status === "pending").length;
    const completedCount = formattedList.filter(p => p.status === "completed").length;
    const totalRevenue = formattedList.reduce((sum, p) => sum + (p.amountVal || 0), 0);

    const stats = {
      total: totalCount,
      today: todayCount,
      pending: pendingCount,
      completed: completedCount,
      revenue: `₹${totalRevenue.toLocaleString("en-IN")}`,
      revenuePaise: totalRevenue * 100
    };

    return res.json({
      status: true,
      data: formattedList,
      stats
    });
  } catch (err) {
    console.error("getAllPurchases error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/s3/status
const getS3MarketplaceStatus = async (req, res) => {
  try {
    const status = s3MarketplaceService.getCacheStatus();
    return res.json({ status: true, data: status });
  } catch (err) {
    console.error("getS3MarketplaceStatus error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// POST /api/marketplace/s3/refresh
const refreshS3Marketplace = async (req, res) => {
  try {
    const { items, metadata } = await s3MarketplaceService.refreshMarketplaceDataset();
    return res.json({
      status: true,
      message: `Refreshed ${items.length} Marketplace records from S3`,
      data: {
        count: items.length,
        metadata,
      },
    });
  } catch (err) {
    console.error(`refreshS3Marketplace error (${err.code || "ERROR"}):`, err.message);
    return res.status(err.statusCode || 503).json({
      status: false,
      message: err.message,
      code: err.code || "S3_ERROR",
    });
  }
};

const DB_MARKETPLACE_CACHE_TTL_MS = Number(process.env.DB_MARKETPLACE_CACHE_TTL_MS) || 60 * 1000;
const dbMarketplaceCache = new Map();
const DB_MARKETPLACE_PROJECTION =
  "_id name role category layer access cost goal outcomes duration features discount partner_email step_id path_id status createdAt updatedAt";

function invalidateDbMarketplaceCache() {
  dbMarketplaceCache.clear();
  sharedCacheService.delPrefix("db_mkt:").catch(() => { });
}

async function loadCachedDbMarketplaceItems(layer = "") {
  const cacheKey = layer ? String(layer).toLowerCase().trim() : "all";
  const sharedKey = `db_mkt:${cacheKey}`;
  const cached = dbMarketplaceCache.get(cacheKey);
  const now = Date.now();
  if (cached && now - cached.cachedAtMs < DB_MARKETPLACE_CACHE_TTL_MS) {
    return { items: cached.items, dbSignature: cached.signature, cacheHit: true };
  }

  if (sharedCacheService.getMode() === "redis") {
    const shared = await sharedCacheService.get(sharedKey);
    if (shared && Array.isArray(shared.items)) {
      dbMarketplaceCache.set(cacheKey, { ...shared, cachedAtMs: now });
      return { items: shared.items, dbSignature: shared.signature, cacheHit: true };
    }
  }

  const dbFilter = { status: "active" };
  if (layer) dbFilter.layer = cacheKey;

  let query = marketplaceModel.find(dbFilter);
  if (typeof query.select === "function") {
    query = query.select(DB_MARKETPLACE_PROJECTION);
  }
  const items = await query.lean();

  let maxUpdatedMs = 0;
  for (const it of items) {
    const ts = it.updatedAt ? new Date(it.updatedAt).getTime() : 0;
    if (ts > maxUpdatedMs) maxUpdatedMs = ts;
  }
  const signature = `${items.length}:${maxUpdatedMs}`;

  dbMarketplaceCache.set(cacheKey, {
    items,
    signature,
    cachedAtMs: now,
  });
  if (sharedCacheService.getMode() === "redis") {
    await sharedCacheService.set(sharedKey, { items, signature }, DB_MARKETPLACE_CACHE_TTL_MS);
  }

  return { items, dbSignature: signature, cacheHit: false };
}

function normalizeContentCategory(rawCat = "") {
  const c = String(rawCat || "").toLowerCase().trim();
  if (!c) return "academic";
  if (c.includes("job") || c.includes("career")) return "jobs";
  if (c.includes("non_academic") || c.includes("non-academic") || c.includes("mental") || c.includes("counsel") || c.includes("wellbeing")) return "non_academic";
  if (c.includes("school") || c.includes("k12") || c.includes("k-12")) return "school_k12";
  if (c.includes("academ") || c.includes("research")) return "academic";
  return c;
}

function normalizePartnerCategory(rawPartnerCat = "") {
  const p = String(rawPartnerCat || "").toLowerCase().trim();
  if (!p || p === "all") return "";
  if (p.startsWith("mentor")) return "mentor";
  if (p.startsWith("vendor")) return "vendor";
  if (p.startsWith("institut")) return "institution";
  if (p.startsWith("distribut")) return "distributor";
  return p;
}

function parseNumericCost(rawCost) {
  if (rawCost === null || rawCost === undefined || rawCost === "") return null;
  if (typeof rawCost === "number") return Number.isFinite(rawCost) ? rawCost : null;
  const s = String(rawCost).trim().toLowerCase();
  if (!s || s === "na" || s === "n/a" || s === "tbd" || s === "unknown") return null;
  if (s === "free" || s === "0" || s === "₹0" || s === "$0" || s === "100% free") return 0;
  const match = s.match(/(\d[\d,]*(?:\.\d+)?)/);
  if (!match) return null;
  const n = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function inferCurrencyFromRaw(rawValue, context = {}) {
  if (rawValue === null || rawValue === undefined || typeof rawValue === "number") return null;
  const s = String(rawValue).trim();
  if (!s) return null;
  // Prefer explicit currency codes and unambiguous symbols
  if (/(?:^|\s)(?:C\$|CAD)\b/i.test(s)) return "CAD";
  if (/(?:^|\s)(?:A\$|AUD)\b/i.test(s)) return "AUD";
  if (/(?:^|\s)(?:S\$|SGD)\b/i.test(s)) return "SGD";
  if (/(?:^|\s)(?:HK\$|HKD)\b/i.test(s)) return "HKD";
  if (/(?:^|\s)(?:NZ\$|NZD)\b/i.test(s)) return "NZD";
  if (/₹|\bINR\b|\bRs\.?\b/i.test(s)) return "INR";
  if (/€|\bEUR\b/i.test(s)) return "EUR";
  if (/£|\bGBP\b/i.test(s)) return "GBP";
  if (/\bUSD\b/i.test(s) || /(?:^|[^A-Za-z])US\$\s*\d/i.test(s)) {
    return "USD";
  }
  // Bare "$" is ambiguous unless reliable US dataset-level country/region context is present
  if (/(?:^|[^A-Za-z])\$\s*\d/.test(s)) {
    const country = String(context.country || "").trim().toLowerCase();
    const region = String(context.region || context.usRegion || "").trim().toLowerCase();
    const isUsSource =
      ["us", "usa", "united states", "united states of america"].includes(country) ||
      ["us", "usa", "united states"].includes(region);
    if (isUsSource) return "USD";
    return null;
  }
  return null;
}

function resolvePriceAndCurrency(rawCost, rawPrice, explicitCurrency, context = {}) {
  const rawValue = rawCost !== undefined && rawCost !== null && String(rawCost).trim() !== ""
    ? rawCost
    : (rawPrice !== undefined && rawPrice !== null && String(rawPrice).trim() !== "" ? rawPrice : null);
  const numericCost = parseNumericCost(rawValue);

  const cleanExplicit = explicitCurrency !== undefined && explicitCurrency !== null
    ? String(explicitCurrency).trim().toUpperCase()
    : "";
  const hasExplicit = Boolean(cleanExplicit) && !["NA", "N/A", "NULL", "UNDEFINED", "UNKNOWN"].includes(cleanExplicit);
  const currency = hasExplicit ? cleanExplicit : inferCurrencyFromRaw(rawValue, context);

  let costDisplay = "Price unavailable";
  let currencyUnknown = false;
  if (numericCost === 0) {
    costDisplay = "Free";
  } else if (numericCost !== null) {
    if (currency) {
      costDisplay = `${currency} ${numericCost}`;
    } else {
      currencyUnknown = true;
      costDisplay = `${numericCost} (currency unspecified)`;
    }
  }

  return {
    price: numericCost,
    currency,
    currencyUnknown,
    costDisplay,
    rawPrice: rawValue !== null && rawValue !== undefined ? String(rawValue) : null,
  };
}

function normalizeResourceName(rawName = "") {
  return String(rawName || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isRepeatedCandidateEligible(candidate, minRelevanceScore = 40) {
  if (!candidate || candidate.relevanceScore === null || candidate.relevanceScore === undefined) {
    return false;
  }
  const numericScore = Number(candidate.relevanceScore);
  return Number.isFinite(numericScore) && numericScore >= minRelevanceScore;
}

function getPriceThresholdConfig() {
  const warnings = [];
  const parsePos = (envKey) => {
    const raw = process.env[envKey];
    if (raw === undefined || String(raw).trim() === "") {
      warnings.push(`${envKey} is not configured`);
      return null;
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) {
      warnings.push(`${envKey} has invalid value '${raw}'`);
      return null;
    }
    return n;
  };
  return {
    microMaxInr: parsePos("NAAVI_MICRO_MAX_PRICE_INR"),
    microMaxUsd: parsePos("NAAVI_MICRO_MAX_PRICE_USD"),
    nanoMinInr: parsePos("NAAVI_NANO_MIN_PRICE_INR"),
    nanoMinUsd: parsePos("NAAVI_NANO_MIN_PRICE_USD"),
    warnings,
  };
}

function matchesViewTier(item, view, budgetTier, thresholdCfg = null) {
  const v = String(view || "macro").toLowerCase().trim();
  const explicitLayer = String(item.layer || "").toLowerCase().trim();
  if (["macro", "micro", "nano"].includes(explicitLayer) && explicitLayer !== v) {
    return false;
  }
  if (item.source_type === "generated") {
    const expectedCredits = v === "macro" ? 0 : v === "micro" ? 2 : v === "nano" ? 4 : null;
    if (expectedCredits === null) return false;
    return Number(item.creditCost ?? expectedCredits) === expectedCredits && item.url === null;
  }

  // Verified S3 Excel items already carry balanced per-category layers from S3MarketplaceService:
  // Macro = Free + Low Budget, Micro = Medium Budget, Nano = High Reputation & Premium Price
  if (item.source_type === "dataset" && item.dataset_source === "s3" && ["macro", "micro", "nano"].includes(explicitLayer)) {
    return explicitLayer === v;
  }

  const priceInfo = resolvePriceAndCurrency(item.cost, item.price, item.currency);
  const numericCost = priceInfo.price;
  const accessLower = String(item.access || item.cost_display || "").toLowerCase();
  const isExplicitFree = numericCost === 0 || accessLower === "free" || accessLower.includes("100% free");
  const currency = priceInfo.currency;
  const cfg = thresholdCfg || getPriceThresholdConfig();

  if (v === "macro") {
    if (budgetTier === "free_only") return isExplicitFree;
    return isExplicitFree || explicitLayer === "macro";
  }

  if (v === "micro") {
    // Micro: medium-budget paid resources; currency-aware threshold (never compare INR vs USD)
    if (isExplicitFree) return false;
    const maxForCurrency = currency === "USD" ? cfg.microMaxUsd : currency === "INR" ? cfg.microMaxInr : null;
    if (maxForCurrency !== null && numericCost !== null && numericCost > maxForCurrency) {
      return false;
    }
    return numericCost === null || numericCost > 0;
  }

  if (v === "nano") {
    // Nano: qualified / high-reputation & premium resources + 1-on-1 mentorship/advising
    if (isExplicitFree) return false;
    const roleCat = normalizePartnerCategory(item.category || item.role || "");
    const isOneOnOne = roleCat === "mentor" || /1-on-1|1:1|mentorship|advis|coaching/i.test(`${item.name || ""} ${item.description || ""}`);
    const minForCurrency = currency === "USD" ? cfg.nanoMinUsd : currency === "INR" ? cfg.nanoMinInr : null;
    if (minForCurrency !== null && numericCost !== null) {
      return numericCost >= minForCurrency || isOneOnOne;
    }
    return isOneOnOne || (numericCost !== null && numericCost > 0);
  }

  return true;
}

function extractStudentGrade(stepContext = {}) {
  const raw = `${stepContext.grade || ""} ${stepContext.stage || ""} ${stepContext.stepTitle || ""}`.toLowerCase();
  const m = raw.match(/(?:class|grade)\s*(\d{1,2})/);
  if (m) return Number(m[1]);
  if (/\bmiddle school\b/.test(raw)) return 7;
  return null;
}

function buildCandidateText(item = {}) {
  const metaGradeFocus = String(item.gradeFocus || item.metadata?.["Grade Focus"] || "");
  const metaServices = String(item.metadata?.["Services Offered"] || "");
  const metaNotes = String(item.metadata?.["Notes & Description"] || "");
  const metaCourses = String(item.coursesOffered || item.rawColumns?.["Courses Offered"] || item.metadata?.["Courses Offered"] || "");
  const structuredDomain = String(item.domain || item.subject || item.category || "");
  return `${item.name || item.title || ""} ${item.description || item.goal || ""} ${item.features || ""} ${item.outcomes || ""} ${metaCourses} ${structuredDomain} ${metaGradeFocus} ${metaServices} ${metaNotes}`.toLowerCase();
}

function buildStepText(stepContext = {}) {
  return `${stepContext.stepTitle || ""} ${stepContext.stepDescription || ""} ${stepContext.subject || ""} ${stepContext.curriculum || ""} ${stepContext.grade || ""} ${stepContext.stage || ""} ${stepContext.goal || ""}`.toLowerCase();
}

function evaluateCategoryAndSubSegment(item, contentCategory, subSegment = "", stepContext = {}) {
  const stepText = buildStepText(stepContext);
  const hay = buildCandidateText(item);
  const titleLower = String(item.name || item.title || "").toLowerCase();
  const subSeg = String(subSegment || "").toLowerCase().trim();

  const isDataScienceOrAnalytics = /\b(data science|data analytics|machine learning|deep learning|business analytics)\b/.test(hay);
  const isUsCollegePrep = /\b(sat|act|bluebook|common app|us admissions|university admissions|college admissions|college prep|university rankings|f-1 visa|sevis|ds-160|ivy league)\b/.test(hay);
  const isStrictAcademic = /\b(cbse|ncert|ap physics|ap calculus|sat|act|ielts|toefl|usaco|university admissions|college prep|gpa|academic target)\b/.test(hay);
  const isJobCareerItem = /\b(resume|cv|mock interview|job seeker|career prep|ats|software engineer mock|placement)\b/.test(hay);

  if (contentCategory === "jobs") {
    if (isUsCollegePrep && !/\b(college|university|admissions|sat|act)\b/.test(stepText)) {
      return { allowed: false, reason: "wrong_content_category" };
    }
    if (isStrictAcademic && !/\b(career|job|interview|resume|software|engineer|data|portfolio)\b/.test(hay)) {
      return { allowed: false, reason: "wrong_content_category" };
    }
    if (/\b(high school|class \d+|grade \d+|ncert|cbse|middle school|k-12)\b/.test(hay) && !/\b(high school|k-12)\b/.test(stepText)) {
      return { allowed: false, reason: "wrong_content_category" };
    }
    if ((subSeg === "career_prep" || subSeg === "interview_prep") && /\b(university rankings|application writing club|craft of research)\b/.test(titleLower)) {
      return { allowed: false, reason: "wrong_sub_segment" };
    }
    return { allowed: true, reason: null };
  }

  if (contentCategory === "non_academic") {
    const isWellnessStep = subSeg === "mental_health" || /\b(stress|anxiety|burnout|mental health|counselling|counseling|wellness|wellbeing|mindfulness|emotional)\b/.test(stepText);
    const isGrowthStep = subSeg === "personal_growth" || /\b(confidence|motivation|leadership|public speaking|communication|habit)\b/.test(stepText);
    const hasWellnessEvidence = /\b(stress|anxiety|burnout|mental health|mental wellbeing|wellbeing|wellness|mindfulness|meditation|coping|emotional|counselling|counseling|therapy|relaxation|resilience)\b/.test(hay);
    const hasGrowthEvidence = /\b(confidence|motivation|leadership|public speaking|communication|mindset|resilience|personal growth|self-esteem)\b/.test(hay);

    if (isWellnessStep && !hasWellnessEvidence) {
      const isAcademicOrTech = isStrictAcademic || isDataScienceOrAnalytics || /\b(study circle|orientation|open access library|economics|forage|logistics|supply chain|software|coding|math|physics|nift|design)\b/.test(hay);
      return { allowed: false, reason: isAcademicOrTech ? "wrong_content_category" : "wrong_sub_segment" };
    }
    if (isGrowthStep && !hasGrowthEvidence && !hasWellnessEvidence) {
      return { allowed: false, reason: "wrong_sub_segment" };
    }
    if (isStrictAcademic && !/\b(gpa|question paper|ncert|cbse|syllabus|board exam)\b/.test(stepText)) {
      return { allowed: false, reason: "wrong_content_category" };
    }
    const isUnrelatedTechnicalOrOpsItem = /\b(logistics|inventory|supply chain|warehouse|accounting|erp|devops|kubernetes|docker)\b/.test(hay);
    if ((isWellnessStep || isGrowthStep) && isUnrelatedTechnicalOrOpsItem) {
      return { allowed: false, reason: "wrong_content_category" };
    }
    return { allowed: true, reason: null };
  }

  if (contentCategory === "school_k12") {
    if (isDataScienceOrAnalytics && !/\b(data science|machine learning|analytics)\b/.test(stepText)) {
      return { allowed: false, reason: "wrong_content_category" };
    }
    if (isUsCollegePrep && !/\b(sat|act|college|university|admissions|abroad)\b/.test(stepText)) {
      return { allowed: false, reason: "wrong_content_category" };
    }
    if (isJobCareerItem && !/\b(career|job|resume|interview)\b/.test(stepText)) {
      return { allowed: false, reason: "wrong_content_category" };
    }
    const isUniversityAiOrCs = /\b(cmu|carnegie mellon|mit|stanford|harvard|ai online|artificial intelligence|machine learning|economist's guide to economics)\b/.test(hay);
    if (isUniversityAiOrCs && !/\b(ai|artificial intelligence|machine learning|college|university|economics)\b/.test(stepText)) {
      return { allowed: false, reason: "wrong_content_category" };
    }
    const isCompetitiveEntrancePrep = /\b(jee|neet|neet-ug|iit-jee|aiims)\b/.test(hay);
    if (isCompetitiveEntrancePrep && !/\b(jee|neet|neet-ug|iit-jee|aiims)\b/.test(stepText)) {
      return { allowed: false, reason: "wrong_content_category" };
    }
    return { allowed: true, reason: null };
  }

  if (contentCategory === "academic") {
    const isStudyAbroadOrUndergrad = subSeg === "study_abroad" || subSeg === "undergrad" || /\b(bachelor|undergraduate|university admission|college admission|common app)\b/.test(stepText);
    if (isStudyAbroadOrUndergrad && /\b(resume coach|job seeker|mock interview coach|middle school|grade [1-8]|class [1-8])\b/.test(hay)) {
      return { allowed: false, reason: "wrong_sub_segment" };
    }
    if (/\b(resume preparation|job seeker|ats resume|salary negotiation)\b/.test(hay) && !/\b(career|job|resume|internship)\b/.test(stepText)) {
      return { allowed: false, reason: "wrong_content_category" };
    }
    return { allowed: true, reason: null };
  }

  return { allowed: true, reason: null };
}

function evaluateGradeAndStage(item, stepContext = {}, contentCategory = "academic") {
  const isS3PrepRow = String(item.source || item.sourceType || "").toLowerCase().includes("s3");
  const rawGradeFocus = String(item.gradeFocus || item.duration || item.rawColumns?.["Grade Focus"] || "").toLowerCase();
  if (isS3PrepRow && contentCategory === "academic" && /grades?\s*9|grades?\s*10|grades?\s*11|grades?\s*12|high school|senior secondary/.test(rawGradeFocus)) {
    return { allowed: true, reason: null, gradeMetadataMissing: false };
  }
  const stepText = buildStepText(stepContext);
  const hay = buildCandidateText(item);
  const metaGradeFocus = String(item.gradeFocus || item.duration || item.metadata?.["Grade Focus"] || "").toLowerCase();
  const hasExplicitGradeMeta = Boolean(metaGradeFocus.trim()) || /\b(class \d+|grade \d+|k-12|middle school|high school|undergraduate|university|college-level|graduate|phd)\b/.test(hay);
  const gradeMetadataMissing = !hasExplicitGradeMeta;

  const studentGrade = extractStudentGrade(stepContext);
  const isSchoolLevel = contentCategory === "school_k12" || (studentGrade !== null && studentGrade <= 10);
  const itemIsUniversityOrGrad = /\b(linear algebra done right|university-level|undergraduate|college-level|graduate|phd|doctoral|stanford cpd)\b/.test(hay) ||
    (/\b(calculus|ap physics|ap calculus|ap chemistry)\b/.test(hay) && !/\b(ap |calculus|linear algebra)\b/.test(stepText));

  if (isSchoolLevel && itemIsUniversityOrGrad) {
    return { allowed: false, reason: "grade_or_stage_mismatch", gradeMetadataMissing };
  }
  if (studentGrade !== null && studentGrade <= 8) {
    if (/\b(ap |sat|act|gre|gmat|college prep)\b/.test(hay) && !/\b(ap |sat|act)\b/.test(stepText)) {
      return { allowed: false, reason: "grade_or_stage_mismatch", gradeMetadataMissing };
    }
  }
  const stepWantsUndergrad = /\b(bachelor|undergraduate|university admission|college admission)\b/.test(stepText);
  if (stepWantsUndergrad && /\b(middle school|class [1-8]\b|grade [1-8]\b)\b/.test(hay)) {
    return { allowed: false, reason: "grade_or_stage_mismatch", gradeMetadataMissing };
  }

  return { allowed: true, reason: null, gradeMetadataMissing };
}

function evaluateTopicRelevance(item, stepContext = {}) {
  const stepText = buildStepText(stepContext);
  const titleLower = String(item.name || item.title || "").toLowerCase();
  const hay = buildCandidateText(item);
  const matchedSignals = [];

  // 1. Data Science / Analytics must not match school Science / Physics steps
  const stepIsNaturalScience = /\b(force|pressure|laws of motion|mechanics|physics|chemistry|biology|optics|thermodynamics)\b/.test(stepText) &&
    !/\b(data science|machine learning|analytics)\b/.test(stepText);
  if (stepIsNaturalScience && /\b(data science|data analytics|machine learning|business analytics)\b/.test(hay)) {
    return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals };
  }

  // 2. Quadratic / Linear Equations / SAT Math must not match Linear Algebra, Calculus, or generic Readiness Assessments
  const stepIsSchoolAlgebra = /\b(quadratic|linear equations|polynomials|factorization|discriminant|sat)\b/.test(stepText) &&
    !/\b(calculus|linear algebra)\b/.test(stepText);
  if (stepIsSchoolAlgebra) {
    if (/\b(linear algebra|calculus|differential equations|real analysis)\b/.test(hay)) {
      return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals };
    }
    if (/\breadiness assessment\b/.test(titleLower) && !/\b(quadratic|algebra|linear equations|class 10|cbse)\b/.test(hay)) {
      return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals };
    }
  }

  // 3. School subject alignment (Bio/Chem/Science vs Math/Physics)
  const stepWantsMath = /\b(math|mathematics|algebra|geometry|calculus|trigonometry|quadratic|linear equations)\b/.test(stepText);
  const stepWantsPhysics = /\b(physics|mechanics|force|pressure|laws of motion|electromagnetism)\b/.test(stepText);
  const itemHasMath = /\b(math|mathematics|algebra|geometry|calculus|trigonometry|quadratic)\b/.test(hay);
  const itemHasPhysics = /\b(physics|mechanics|force|pressure|newton|motion|electromagnetism)\b/.test(hay);
  if (stepWantsPhysics && !stepWantsMath && !itemHasPhysics && itemHasMath) {
    return { allowed: false, reason: "subject_mismatch", tier: null, matchedSignals };
  }
  if (stepWantsMath && !stepWantsPhysics && !itemHasMath && itemHasPhysics) {
    return { allowed: false, reason: "subject_mismatch", tier: null, matchedSignals };
  }

  // 4. Resume Preparation (jobs) must not match University Rankings, College Admissions, or generic Research Writing
  const stepIsResume = /\b(resume|cv)\b/.test(stepText);
  if (stepIsResume) {
    if (/\b(university rankings|college rankings|common app|university admissions|college admissions|application writing|sat|act|craft of research)\b/.test(hay)) {
      return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals };
    }
    const resumeSignals = ["resume", "cv", "ats", "portfolio", "software", "developer", "engineer", "coding", "interview", "career", "github", "project"].filter((kw) => hay.includes(kw));
    if (resumeSignals.length === 0) {
      return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals };
    }
    matchedSignals.push(...resumeSignals.slice(0, 4));
  }

  // 5. Exam Stress / Burnout / Mental Wellbeing must have genuine wellbeing signals
  const stepIsMentalWellbeing = /\b(stress|anxiety|burnout|mental health|mental wellbeing|wellbeing|mindfulness)\b/.test(stepText);
  if (stepIsMentalWellbeing) {
    const mhSignals = ["stress", "anxiety", "burnout", "mental", "wellbeing", "wellness", "mindfulness", "meditation", "counselling", "counseling", "resilience", "emotional", "relaxation"].filter((kw) => hay.includes(kw));
    if (mhSignals.length === 0) {
      return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals };
    }
    matchedSignals.push(...mhSignals.slice(0, 4));
  }

  // 5b. Exam mutual-exclusion (SAT vs IELTS vs TOEFL, JEE vs NEET)
  const stepIsSat = /\bsat\b/.test(stepText) && !/\b(ielts|toefl)\b/.test(stepText);
  const stepIsIelts = /\bielts\b/.test(stepText) && !/\b(toefl|sat)\b/.test(stepText);
  const stepIsToefl = /\btoefl\b/.test(stepText) && !/\b(ielts|sat)\b/.test(stepText);
  if (stepIsSat && /\b(ielts|toefl)\b/.test(hay) && !/\bsat\b/.test(hay)) {
    return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals };
  }
  if (stepIsIelts && /\b(toefl|sat)\b/.test(hay) && !/\bielts\b/.test(hay)) {
    return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals };
  }
  if (stepIsToefl && /\b(ielts|sat)\b/.test(hay) && !/\btoefl\b/.test(hay)) {
    return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals };
  }

  const stepIsJee = /\bjee\b/.test(stepText) && !/\bneet\b/.test(stepText);
  const stepIsNeet = /\bneet\b/.test(stepText) && !/\bjee\b/.test(stepText);
  if (stepIsJee && /\b(neet|mbbs|medical entrance)\b/.test(hay) && !/\bjee\b/.test(hay)) {
    return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals };
  }
  if (stepIsNeet && /\b(jee|iit jee|jee main|jee advanced)\b/.test(hay) && !/\bneet\b/.test(hay)) {
    return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals };
  }

  // 5c. Board / Curriculum isolation (CBSE, ICSE, IB, IGCSE, State Board)
  const boards = [
    { key: "cbse", re: /\bcbse\b/ },
    { key: "icse", re: /\bicse\b/ },
    { key: "ib", re: /\b(?:ib|international baccalaureate)\b/ },
    { key: "igcse", re: /\bigcse\b/ },
    { key: "state_board", re: /\bstate board\b/ },
  ];
  const stepBoards = boards.filter((b) => b.re.test(stepText)).map((b) => b.key);
  if (stepBoards.length > 0) {
    const itemBoards = boards.filter((b) => b.re.test(hay)).map((b) => b.key);
    if (itemBoards.length > 0 && !itemBoards.some((b) => stepBoards.includes(b))) {
      return { allowed: false, reason: "subject_mismatch", tier: null, matchedSignals };
    }
  }

  // 6. Determine relevance tier & evidence
  const LOW_SIGNAL_STEP_TOKENS = new Set([
    "class", "grade", "cbse", "ncert", "preparation", "prep", "step", "student",
    "standards", "standard", "record", "records", "verification", "verify",
    "institute", "technology", "construct", "optimize", "deploy",
    "implement", "pathway", "roadmap",
  ]);
  const stepTokens = `${stepContext.stepTitle || ""} ${stepContext.subject || ""}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !LOW_SIGNAL_STEP_TOKENS.has(t));

  for (const tok of stepTokens) {
    if (hay.includes(tok) && !matchedSignals.includes(tok)) {
      matchedSignals.push(tok);
    }
  }

  const exactPhraseMatch = stepContext.stepTitle && hay.includes(String(stepContext.stepTitle).toLowerCase());
  const tier = exactPhraseMatch || matchedSignals.length >= 3
    ? "exact_topic"
    : matchedSignals.length >= 1
      ? "closely_related"
      : "broad_subject";

  // Reject completely unrelated items when the step has specific topic tokens and 0 signals matched.
  // Allow verified S3 rows ONLY if they genuinely matched the step via Courses Offered.
  const isS3PrepRow = String(item.source || item.sourceType || "").toLowerCase().includes("s3");
  const matchedCoursesArr = Array.isArray(item.matchedCourses) ? item.matchedCourses : [];
  if (stepTokens.length > 0 && matchedSignals.length === 0 && !exactPhraseMatch) {
    if (isS3PrepRow && matchedCoursesArr.length > 0) {
      return { allowed: true, reason: null, tier: "closely_related", matchedSignals: matchedCoursesArr.slice(0, 4) };
    }
    return { allowed: false, reason: "unrelated_topic", tier: null, matchedSignals: [] };
  }

  return { allowed: true, reason: null, tier, matchedSignals: matchedSignals.slice(0, 5) };
}

function passesContentCategoryIsolation(item, contentCategory, stepContext = {}) {
  const catCheck = evaluateCategoryAndSubSegment(item, contentCategory, stepContext.subSegment || "", stepContext);
  if (!catCheck.allowed) return false;
  const gradeCheck = evaluateGradeAndStage(item, stepContext, contentCategory);
  if (!gradeCheck.allowed) return false;
  const topicCheck = evaluateTopicRelevance(item, stepContext);
  if (!topicCheck.allowed) return false;
  return true;
}

// Server-side per-path, per-view, per-category step assignment tracker so
// organizations shown on Step 1 never repeat on Step 2 (across tabs or page refreshes).
const PATH_STEP_RESOURCE_BUCKETS = new Map();
const MAX_TRACKED_PATH_BUCKETS = 500;

function getPathBucketKey(pathId, view, partnerCategory) {
  return `${String(pathId || "default").trim()}::${String(view || "macro").toLowerCase()}::${String(partnerCategory || "all").toLowerCase()}`;
}

function getOtherStepExcludedIds(bucketKey, currentStepId) {
  const bucket = PATH_STEP_RESOURCE_BUCKETS.get(bucketKey);
  if (!bucket) return { allOtherIds: new Set(), stepEntries: [] };
  const allOtherIds = new Set();
  const stepEntries = [];
  const curKey = String(currentStepId || "").trim();
  for (const [sid, ids] of bucket.entries()) {
    if (sid !== curKey) {
      stepEntries.push({ stepId: sid, ids });
      for (const id of ids) allOtherIds.add(id);
    }
  }
  return { allOtherIds, stepEntries };
}

function recordStepAssignedIds(bucketKey, currentStepId, resourceIds = [], mergeWithExisting = false) {
  const curKey = String(currentStepId || "").trim();
  if (!curKey || !Array.isArray(resourceIds) || resourceIds.length === 0) return;
  if (!PATH_STEP_RESOURCE_BUCKETS.has(bucketKey)) {
    if (PATH_STEP_RESOURCE_BUCKETS.size >= MAX_TRACKED_PATH_BUCKETS) {
      const oldestKey = PATH_STEP_RESOURCE_BUCKETS.keys().next().value;
      if (oldestKey !== undefined) PATH_STEP_RESOURCE_BUCKETS.delete(oldestKey);
    }
    PATH_STEP_RESOURCE_BUCKETS.set(bucketKey, new Map());
  }
  const bucket = PATH_STEP_RESOURCE_BUCKETS.get(bucketKey);
  const nextSet = mergeWithExisting && bucket.has(curKey) ? new Set(bucket.get(curKey)) : new Set();
  for (const id of resourceIds) {
    if (id) nextSet.add(String(id));
  }
  bucket.delete(curKey);
  bucket.set(curKey, nextSet);
}

// POST /api/marketplace/recommendations/internal-step (Service-to-Service from Python Path Engine)
const getInternalStepRecommendations = async (req, res) => {
  const tStart = Date.now();
  try {
    const body = req.body || {};
    const stepTitle = String(body.stepTitle || body.title || "").trim();
    const stepDescription = String(body.stepDescription || body.description || "").trim();
    if (!stepTitle && !stepDescription) {
      return res.status(400).json({ status: false, message: "stepTitle or stepDescription is required" });
    }

    const contentCategory = normalizeContentCategory(body.contentCategory || body.content_category || "academic");
    const subSegment = String(body.subSegment || body.sub_segment || "").trim();
    const partnerCategory = normalizePartnerCategory(body.partnerCategory || body.category || "");
    const view = String(body.view || body.layer || "macro").toLowerCase().trim();
    const budgetTier = String(
      body.budgetTier || body.budget_tier || (view === "macro" ? "free_and_low" : view === "micro" ? "medium" : "premium")
    ).toLowerCase().trim();
    const limit = Math.max(1, Math.min(Number(body.limit) || 12, 30));
    const bucketKey = getPathBucketKey(body.pathId, view, partnerCategory);
    const clientExcludeIds = Array.isArray(body.excludeIds) ? body.excludeIds.map((id) => String(id)) : [];
    const { allOtherIds: serverOtherStepIds, stepEntries: otherStepEntries } = getOtherStepExcludedIds(bucketKey, body.stepId);
    const existingSelfIds = PATH_STEP_RESOURCE_BUCKETS.get(bucketKey)?.get(String(body.stepId || "").trim()) || new Set();
    const isSingleCardRegen = clientExcludeIds.some((id) => existingSelfIds.has(id));
    let excludeSet = new Set([...clientExcludeIds, ...serverOtherStepIds]);
    const thresholdCfg = getPriceThresholdConfig();

    const { items: dbItems, dbSignature, cacheHit: mongoCacheHit } = await loadCachedDbMarketplaceItems(view);

    const naliContext = body.naliContext && typeof body.naliContext === "object" ? body.naliContext : null;
    const naliGapText = naliContext && Array.isArray(naliContext.skillGaps) && naliContext.skillGaps.length
      ? ` [Skill Gaps: ${naliContext.skillGaps.join(", ")}]`
      : "";

    const ragPayload = {
      step: {
        _id: body.stepId || undefined,
        title: stepTitle,
        description: `${stepDescription}${naliGapText}`,
        subject: body.subject || naliContext?.subject || "",
        examType: body.examType || body.exam || "",
        curriculum: body.curriculum || naliContext?.curriculum || "",
        grade: body.grade || body.stage || naliContext?.grade || "",
        goal: body.goal || "",
        destination: body.destination || "",
        domain: body.domain || "",
      },
      studentProfile: {
        activeSegment: contentCategory,
        subSegment,
        budgetTier,
        curriculum: body.curriculum || naliContext?.curriculum || "",
        grade: body.grade || body.stage || naliContext?.grade || "",
        preferredFormat: naliContext?.preferredFormat || "",
        interventionType: naliContext?.interventionType || "",
      },
      naliContext,
      layer: view,
      limit,
      topK: Math.min(120, Math.max(limit * 15, 80)),
      excludeIds: Array.from(excludeSet),
      allowExternal: false, // Phase 6.6.3: run dataset filtering first, then orchestrate fallback if needed
    };

    let ragResult = await ragMarketplaceService.recommendForStep(
      ragPayload,
      { dbItems, dbSignature, mongoCacheHit, allowExternal: false, excludeIds: Array.from(excludeSet) }
    );

    // Pool wrap-around guard (for 223-step roadmaps): if cross-step exclusions exhausted every matching org
    // in this tier, retry while still keeping the most recent neighboring steps excluded so adjacent steps
    // never share organizations. Truly unrelated steps will still return 0 matches -> Expert Guidance card.
    if ((!Array.isArray(ragResult.recommendations) || ragResult.recommendations.length === 0) && excludeSet.size > 0 && !isSingleCardRegen) {
      const recentStepsExclude = new Set();
      for (const entry of otherStepEntries.slice(-2)) {
        for (const id of entry.ids) recentStepsExclude.add(id);
      }
      if (recentStepsExclude.size < excludeSet.size) {
        excludeSet = recentStepsExclude;
        ragPayload.excludeIds = Array.from(excludeSet);
        ragResult = await ragMarketplaceService.recommendForStep(
          ragPayload,
          { dbItems, dbSignature, mongoCacheHit, allowExternal: false, excludeIds: Array.from(excludeSet) }
        );
      }
    }

    const stepCtx = {
      stepTitle,
      stepDescription,
      subject: body.subject || "",
      curriculum: body.curriculum || "",
      grade: body.grade || "",
      stage: body.stage || "",
      goal: body.goal || "",
      subSegment,
    };
    const seenIds = new Set();
    const seenNormalizedKeys = new Set();
    const seenUrls = new Set();
    const freshCandidates = [];
    const retrievedList = Array.isArray(ragResult.recommendations) ? ragResult.recommendations : [];
    const rejectionReasonCounts = {};
    const rejectedSample = [];
    const acceptedEvidence = [];
    let missingGradeMetadataCount = 0;

    const recordRejection = (itemName, reason) => {
      rejectionReasonCounts[reason] = (rejectionReasonCounts[reason] || 0) + 1;
      if (rejectedSample.length < 30) {
        rejectedSample.push({ name: itemName || "Unknown", reason });
      }
    };

    const evaluateAndAddCandidate = (raw, sourceOverride = null) => {
      const id = String(raw.resourceId || raw._id || raw.id || "");
      const itemName = raw.title || raw.name || raw.role || "Marketplace Resource";
      if (!id || seenIds.has(id)) {
        recordRejection(itemName, "duplicate");
        return false;
      }

      const rawSource = String(sourceOverride || raw.source || raw.resourceSource || "").toLowerCase();
      const source_type = rawSource === "verified_external" || rawSource === "external"
        ? "external"
        : rawSource === "generated"
          ? "generated"
          : "dataset";
      const dataset_source = source_type === "dataset" ? (rawSource.includes("s3") ? "s3" : "mongodb") : null;

      // Block stale MongoDB items hardcoded to a different target university (e.g. Case Western when goal is Minnesota)
      if (dataset_source === "mongodb") {
        const goalLower = String(stepCtx.goal || "").toLowerCase();
        const itemText = `${raw.name || ""} ${raw.description || ""} ${raw.goal || ""} ${raw.why || ""}`.toLowerCase();
        const mentionedUnis = itemText.match(/\b[a-z]+(?:\s+[a-z]+){0,3}\s+university\b/g) || [];
        if (goalLower && mentionedUnis.length > 0) {
          const hasMismatchedUni = mentionedUnis.some((uni) => {
            if (uni.includes("target university") || uni.includes("us university") || uni.includes("top university")) {
              return false;
            }
            const uniCore = uni.replace(/\buniversity\b/, "").trim();
            return uniCore.length >= 3 && !goalLower.includes(uniCore);
          });
          if (hasMismatchedUni) {
            recordRejection(itemName, "stale_university_mismatch");
            return false;
          }
        }
      }

      if (source_type === "generated" && !["macro", "micro", "nano"].includes(view)) {
        recordRejection(itemName, "view_or_price_ineligible");
        return false;
      }

      const catEval = evaluateCategoryAndSubSegment(raw, contentCategory, subSegment, stepCtx);
      if (!catEval.allowed) {
        recordRejection(itemName, catEval.reason);
        return false;
      }

      const gradeEval = evaluateGradeAndStage(raw, stepCtx, contentCategory);
      if (!gradeEval.allowed) {
        recordRejection(itemName, gradeEval.reason);
        return false;
      }
      if (gradeEval.gradeMetadataMissing) missingGradeMetadataCount += 1;

      const topicEval = evaluateTopicRelevance(raw, stepCtx);
      if (!topicEval.allowed) {
        recordRejection(itemName, topicEval.reason);
        return false;
      }

      const itemPartnerCat = source_type === "generated"
        ? null
        : normalizePartnerCategory(raw.category || raw.role || "resource");
      if (source_type !== "generated" && partnerCategory && itemPartnerCat && itemPartnerCat !== partnerCategory) {
        recordRejection(itemName, "partner_category_mismatch");
        return false;
      }

      const genCreditCost = view === "macro" ? 0 : view === "micro" ? 2 : 4;
      const genCostDisplay = view === "macro" ? "Free" : `${genCreditCost} Naavi Credits`;
      const inferredS3Currency =
        raw.currency ||
        raw.rawColumns?.Currency ||
        (String(raw.country || raw.rawColumns?.Country || "").toLowerCase() === "india" ? "INR" : (dataset_source === "s3" ? "USD" : null));
      const priceInfo = source_type === "generated"
        ? { price: view === "macro" ? 0 : null, rawPrice: view === "macro" ? "0" : genCostDisplay, costDisplay: genCostDisplay, currency: null, currencyUnknown: false }
        : resolvePriceAndCurrency(
          raw.cost,
          raw.price ?? raw.estimatedCostUsd,
          inferredS3Currency,
          {
            source: dataset_source || rawSource,
            country: raw.country || raw.rawColumns?.Country || (dataset_source === "s3" ? "USA" : ""),
            region: raw.region || raw.usRegion || raw.rawColumns?.Region || raw.metadata?.["US Region"],
          }
        );
      const rawUrl = source_type === "generated" ? null : (raw.external_url || raw.url || raw.website || null);
      const validUrl = rawUrl && /^https?:\/\//i.test(String(rawUrl).trim()) ? String(rawUrl).trim() : null;
      const normUrl = validUrl ? validUrl.replace(/\/+$/, "").toLowerCase() : null;

      if (excludeSet.has(id)) {
        recordRejection(itemName, "excluded");
        return false;
      }
      if (normUrl && seenUrls.has(normUrl)) {
        recordRejection(itemName, "duplicate");
        return false;
      }

      const normNameKey = `${normalizeResourceName(itemName)}::${itemPartnerCat || source_type}`;
      if (seenNormalizedKeys.has(normNameKey)) {
        recordRejection(itemName, "duplicate");
        return false;
      }

      const relScore = raw.relevanceScore ?? raw.naaviScore ?? null;

      const candidate = {
        id,
        resourceId: id,
        name: itemName,
        description: raw.description || raw.goal || "",
        learningOutcome: raw.learningOutcome || null,
        actionableSteps: Array.isArray(raw.actionableSteps) ? raw.actionableSteps : null,
        safetyNote: raw.safetyNote || null,
        partnerCategory: itemPartnerCat,
        contentCategory,
        view,
        layer: raw.layer || raw.metadata?.layer || null,
        budgetTier,
        price: priceInfo.price,
        creditCost: source_type === "generated" ? genCreditCost : null,
        rawPrice: priceInfo.rawPrice,
        costDisplay: priceInfo.costDisplay,
        currency: priceInfo.currency,
        currencyUnknown: priceInfo.currencyUnknown,
        url: validUrl,
        providerName: source_type === "generated" ? null : (raw.provider || raw.partnerName || raw.organization || itemName),
        country: raw.country || raw.rawColumns?.Country || null,
        city: (() => {
          const hq = String(raw.headquarters || raw.rawColumns?.["Headquarters (City, State)"] || "").trim();
          return hq.includes(",") ? hq.split(",")[0].trim() : (hq || null);
        })(),
        state: (() => {
          const hq = String(raw.headquarters || raw.rawColumns?.["Headquarters (City, State)"] || "").trim();
          return hq.includes(",") ? hq.split(",").slice(1).join(",").trim() : null;
        })(),
        location: (() => {
          const hq = String(raw.headquarters || raw.rawColumns?.["Headquarters (City, State)"] || "").trim();
          const c = String(raw.country || raw.rawColumns?.Country || "").trim();
          return [hq, c].filter(Boolean).join(", ") || null;
        })(),
        region: raw.region || raw.usRegion || raw.rawColumns?.Region || null,
        accreditation: raw.accreditation || raw.rawColumns?.["Accreditation / Trust Signal"] || null,
        coursesOffered: raw.coursesOffered || raw.rawColumns?.["Courses Offered"] || null,
        matchedCourses: Array.isArray(raw.matchedCourses) ? raw.matchedCourses : [],
        courseMatchScore: Number(raw.courseMatchScore || 0),
        isVerifiedProvider: Boolean(raw.isVerifiedProvider || /^verified\b/i.test(String(raw.accreditation || raw.rawColumns?.["Accreditation / Trust Signal"] || ""))),
        estimatedCostUsd: raw.estimatedCostUsd ?? (priceInfo.currency === "INR" && priceInfo.price !== null ? Math.round((priceInfo.price / 84) * 100) / 100 : priceInfo.price),
        reputationScore: raw.reputationScore ?? null,
        tierLabel: raw.tierLabel || (view === "macro" ? (priceInfo.price === 0 ? "Free Tier" : "Low Budget") : view === "micro" ? "Medium Budget" : "Premium & High Reputation"),
        placementRate: raw.placementRate ?? null,
        targetUniversities: raw.outcomes || raw.rawColumns?.["Target Universities"] || raw.rawColumns?.["Target US Universities"] || null,
        headquarters: raw.headquarters || raw.rawColumns?.["Headquarters (City, State)"] || null,
        source_type,
        dataset_source,
        verified: source_type === "external" ? Boolean(raw.verified) : source_type === "dataset",
        verificationStatus: raw.verificationStatus || null,
        generatedAt: raw.generatedAt || null,
        generationModel: raw.generationModel || null,
        stepContextUsed: raw.stepContextUsed || null,
        relevanceScore: relScore,
        matchTier: raw.matchTier || "acceptable",
        whyRecommended: raw.reasons || (raw.explanation ? [raw.explanation] : (raw.learningOutcome ? [raw.learningOutcome] : [])),
        reusedAcrossSteps: false,
        dedupStatus: "fresh",
      };

      if (!matchesViewTier(candidate, view, budgetTier, thresholdCfg)) {
        recordRejection(itemName, "view_or_price_ineligible");
        return false;
      }

      seenIds.add(id);
      seenNormalizedKeys.add(normNameKey);
      if (normUrl) seenUrls.add(normUrl);
      freshCandidates.push(candidate);
      acceptedEvidence.push({
        id,
        name: itemName,
        source_type,
        topicTier: topicEval.tier,
        matchedSignals: topicEval.matchedSignals,
        gradeMetadataMissing: gradeEval.gradeMetadataMissing,
      });
      return true;
    };

    for (const raw of retrievedList) {
      evaluateAndAddCandidate(raw);
    }

    const datasetAcceptedCount = freshCandidates.length;
    const datasetRejectedCount = Object.values(rejectionReasonCounts).reduce((a, b) => a + b, 0);

    // Phase 6.6.3 Step 4-5: Verified External Fallback when dataset results are insufficient
    let externalAttempted = false;
    let externalStatus = "not_needed";
    let externalDiscovered = 0;
    let externalVerifiedCount = 0;
    let externalRejectedCount = 0;
    let externalRejectionReasons = {};
    // Groq external organization recommendations disabled in Marketplace
    const allowExternal = false;

    const ragStepCtx = ragMarketplaceService.extractStepContext
      ? ragMarketplaceService.extractStepContext(ragPayload)
      : { ...stepCtx, title: stepTitle, description: stepDescription, layer: view, detectedDomains: [] };
    ragStepCtx.contentCategory = contentCategory;
    ragStepCtx.subSegment = subSegment;
    ragStepCtx.stage = body.stage || "";

    const minDatasetCoverage = Math.min(3, limit);
    // If an academic step has 0 course matches in our directory, it is unrelated to available courses:
    // skip external/Groq fabrication and direct the student to call with our experts instead.
    const noCourseMatchForAcademicStep = contentCategory === "academic" && freshCandidates.length === 0;

    // Only invoke External fallback when dataset has partial matches below minimum coverage (never on 0-match unrelated steps)
    if (!noCourseMatchForAcademicStep && freshCandidates.length < minDatasetCoverage && allowExternal) {
      externalAttempted = true;
      const hasGroq = typeof ragMarketplaceService._getGroqClient === "function" ? Boolean(ragMarketplaceService._getGroqClient()) : true;
      if (!hasGroq) {
        externalStatus = "external_provider_unavailable";
      } else {
        const extBudgetMs = Math.max(500, Number(body.externalVerifyBudgetMs ?? process.env.RAG_EXTERNAL_VERIFY_BUDGET_MS ?? 4500));
        const extTelemetry = {};
        let extTimer = null;
        try {
          const timeoutPromise = new Promise((resolve) => {
            extTimer = setTimeout(() => resolve({ timedOut: true, items: [] }), extBudgetMs);
          });
          const extCall = ragMarketplaceService
            .retrieveVerifiedExternalResources(ragStepCtx, Math.min(4, limit - freshCandidates.length), extTelemetry)
            .then((items) => ({ timedOut: false, items: Array.isArray(items) ? items : [] }));
          const extRace = await Promise.race([extCall, timeoutPromise]);
          externalDiscovered = extTelemetry.externalDiscoveredCount || extRace.items.length;
          externalRejectionReasons = extTelemetry.externalRejectionReasons || {};
          if (extRace.timedOut) {
            externalStatus = "external_timeout";
          } else {
            let addedExt = 0;
            for (const extRaw of extRace.items) {
              if (freshCandidates.length >= limit) break;
              if (evaluateAndAddCandidate(extRaw, "verified_external")) {
                addedExt += 1;
              } else {
                externalRejectedCount += 1;
              }
            }
            externalVerifiedCount = addedExt;
            externalRejectedCount += Object.values(externalRejectionReasons).reduce((a, b) => a + b, 0);
            externalStatus = addedExt > 0 ? "external_ok" : "external_no_verified_matches";
          }
        } catch (extErr) {
          externalStatus = "external_error";
        } finally {
          if (extTimer) clearTimeout(extTimer);
        }
      }
    }

    // Only invoke Groq AI generation fallback if dataset + verified external still fall below minimum coverage
    let generationAttempted = false;
    let generationStatus = "not_needed";
    let generatedCount = 0;
    let generationFailureReason = null;
    let generationMetrics = { ms: 0, retries: 0, timedOut: false, partialPreserved: false, model: null };
    // Groq AI-generated organization recommendations disabled in Marketplace
    const allowGenerated = false;

    if (!noCourseMatchForAcademicStep && allowGenerated && freshCandidates.length < minDatasetCoverage) {
      if (!["macro", "micro", "nano"].includes(view)) {
        generationStatus = "invalid_view_for_generation";
      } else {
        generationAttempted = true;
        const needed = Math.min(2, limit - freshCandidates.length);
        try {
          const genRes = await ragMarketplaceService.generateStepSpecificResources(ragStepCtx, {
            view,
            count: needed,
            timeoutMs: Number(body.generationTimeoutMs ?? process.env.RAG_GENERATION_TIMEOUT_MS ?? 7000),
          });
          generationStatus = genRes.status || "generation_failed";
          generationFailureReason = genRes.reason || null;
          generationMetrics = {
            ms: genRes.ms || 0,
            retries: genRes.retries || 0,
            timedOut: Boolean(genRes.timedOut),
            partialPreserved: Boolean(genRes.partialPreserved),
            model: genRes.model || null,
          };
          for (const genRaw of genRes.items || []) {
            if (generatedCount >= needed) break;
            if (evaluateAndAddCandidate(genRaw, "generated")) {
              generatedCount += 1;
            }
          }
        } catch (_) {
          generationStatus = "generation_failed";
          generationFailureReason = "Unexpected generation error.";
        }
      }
    }

    // Build final balanced dataset-first slice (comparing USD-equivalent cost across USA + India
    // and prioritizing Verified HQ / Verified Branch providers ahead of regional directory entries):
    // - Macro: mix of Free ($0 / ₹0) + Low-Budget S3 rows
    // - Micro: Medium-Budget S3 rows (verified providers first)
    // - Nano:  High-Reputation / Premium-Price S3 rows (verified HQ & top placement first)
    const s3Rows = freshCandidates.filter((r) => r.source_type === "dataset" && r.dataset_source === "s3");
    const freeDbRows = freshCandidates.filter((r) => r.source_type === "dataset" && r.dataset_source === "mongodb" && r.price === 0);
    const paidDbRows = freshCandidates.filter((r) => r.source_type === "dataset" && r.dataset_source === "mongodb" && r.price !== 0);
    const extRows = freshCandidates.filter((r) => r.source_type === "external");
    const genRows = freshCandidates.filter((r) => r.source_type === "generated");

    const usdFee = (r) => Number(r.estimatedCostUsd ?? r.price ?? 0) || 0;
    const verifiedRank = (r) => (r.isVerifiedProvider ? 1 : 0);

    const interleaveByCountry = (rows) => {
      const indiaList = rows.filter((r) => String(r.country || "").toLowerCase() === "india");
      const usaList = rows.filter((r) => String(r.country || "").toLowerCase() !== "india");
      if (indiaList.length === 0 || usaList.length === 0) return rows;
      const blended = [];
      const maxLen = Math.max(indiaList.length, usaList.length);
      for (let i = 0; i < maxLen; i++) {
        if (i < indiaList.length) blended.push(indiaList[i]);
        if (i < usaList.length) blended.push(usaList[i]);
      }
      return blended;
    };

    const courseScore = (r) => Number(r.courseMatchScore || 0);

    if (view === "macro") {
      const s3Free = interleaveByCountry(
        s3Rows
          .filter((r) => Number(r.price) === 0)
          .sort((a, b) => courseScore(b) - courseScore(a) || verifiedRank(b) - verifiedRank(a) || (Number(b.relevanceScore) || 0) - (Number(a.relevanceScore) || 0))
      );
      const s3LowPaid = interleaveByCountry(
        s3Rows
          .filter((r) => Number(r.price) !== 0)
          .sort((a, b) => courseScore(b) - courseScore(a) || verifiedRank(b) - verifiedRank(a) || usdFee(a) - usdFee(b) || (Number(b.relevanceScore) || 0) - (Number(a.relevanceScore) || 0))
      );
      const freeS3Quota = Math.min(s3Free.length, Math.max(2, Math.floor(limit / 3)));
      s3Rows.splice(0, s3Rows.length, ...s3Free.slice(0, freeS3Quota), ...s3LowPaid, ...s3Free.slice(freeS3Quota));
    } else if (view === "nano") {
      const sortedNano = interleaveByCountry(
        s3Rows.sort((a, b) =>
          courseScore(b) - courseScore(a) ||
          verifiedRank(b) - verifiedRank(a) ||
          (Number(b.reputationScore || b.placementRate) || 0) - (Number(a.reputationScore || a.placementRate) || 0) ||
          usdFee(b) - usdFee(a)
        )
      );
      s3Rows.splice(0, s3Rows.length, ...sortedNano);
    } else {
      const sortedMicro = interleaveByCountry(
        s3Rows.sort((a, b) =>
          courseScore(b) - courseScore(a) ||
          verifiedRank(b) - verifiedRank(a) ||
          (Number(b.relevanceScore) || 0) - (Number(a.relevanceScore) || 0)
        )
      );
      s3Rows.splice(0, s3Rows.length, ...sortedMicro);
    }

    let ordered;
    if (view === "macro") {
      const freeQuota = Math.min(1, freeDbRows.length);
      ordered = [...s3Rows, ...freeDbRows.slice(0, freeQuota), ...paidDbRows, ...freeDbRows.slice(freeQuota)];
    } else {
      ordered = [...s3Rows, ...paidDbRows, ...freeDbRows];
    }

    const filtered = ordered.slice(0, limit);
    if (filtered.length > 0 && body.stepId) {
      recordStepAssignedIds(bucketKey, body.stepId, filtered.map((r) => r.id), isSingleCardRegen);
    }
    const totalRejectedCount = Object.values(rejectionReasonCounts).reduce((a, b) => a + b, 0);
    const finalCounts = {
      total: filtered.length,
      dataset: filtered.filter((r) => r.source_type === "dataset").length,
      external: filtered.filter((r) => r.source_type === "external").length,
      generated: filtered.filter((r) => r.source_type === "generated").length,
    };

    let fallbackStatus = "no_verified_resources_available";
    if (finalCounts.dataset > 0 && finalCounts.external === 0 && finalCounts.generated === 0) {
      fallbackStatus = "dataset_covered";
    } else if (finalCounts.external > 0 && finalCounts.generated === 0) {
      fallbackStatus = finalCounts.dataset > 0 ? "partially_covered" : "external_fallback_used";
    } else if (finalCounts.generated > 0) {
      fallbackStatus = "generated_fallback_used";
    } else if (generationStatus === "generation_unavailable") {
      fallbackStatus = "generation_unavailable";
    } else if (externalStatus === "external_provider_unavailable") {
      fallbackStatus = "external_provider_unavailable";
    }

    const totalElapsedMs = Date.now() - tStart;
    const diagnostics = {
      retrievedCount: retrievedList.length,
      datasetRetrievedCount: retrievedList.length,
      datasetAcceptedCount,
      datasetRejectedCount,
      datasetSufficient: datasetAcceptedCount >= limit,
      acceptedCount: freshCandidates.length,
      returnedCount: filtered.length,
      rejectedCount: totalRejectedCount,
      rejectionReasonCounts,
      rejectedSample,
      acceptedEvidence: acceptedEvidence.slice(0, limit),
      missingGradeMetadataCount,
      coverageStatus: filtered.length > 0 ? (missingGradeMetadataCount > 0 ? "covered_with_missing_grade_metadata" : "covered") : "no_verified_resources_available",
      externalAttempted,
      externalStatus,
      externalDiscovered,
      externalVerified: externalVerifiedCount,
      externalRejected: externalRejectedCount,
      externalRejectionReasons,
      generationAttempted,
      generationStatus,
      generationFailureReason,
      generationMetrics,
      generatedCount,
      finalCountsBySource: finalCounts,
      coverageSummary: {
        datasetCount: finalCounts.dataset,
        generatedCount: finalCounts.generated,
        externalCount: finalCounts.external,
        datasetTarget: 2,
        generatedTarget: 2,
        datasetTargetMet: finalCounts.dataset >= 2,
        generatedTargetMet: finalCounts.generated >= 2,
        coverageTargetMet: finalCounts.dataset >= 2 && finalCounts.generated >= 2,
      },
      pullStats: ragResult.pullStats || null,
      fallbackStatus,
      totalElapsedMs,
    };
    console.info(`[MarketplaceDiagnostics] step="${stepTitle}" cat=${contentCategory} view=${view} fallback=${fallbackStatus} ds=${finalCounts.dataset} ext=${finalCounts.external} gen=${finalCounts.generated} ms=${totalElapsedMs}`);

    return res.json({
      status: true,
      pathId: body.pathId || null,
      stepId: body.stepId || null,
      contentCategory,
      subSegment,
      view,
      budgetTier,
      recommendations: filtered,
      counts: finalCounts,
      expertGuidanceRequired: filtered.length === 0,
      expertGuidanceMessage: filtered.length === 0
        ? "No matching courses were found in our directory for this step. Please call with our experts so that they can guide you very well."
        : null,
      emptyReason: filtered.length === 0
        ? "No matching courses were found in our directory for this step. Please call with our experts so that they can guide you very well."
        : null,
      thresholdConfigStatus: {
        microMaxInrConfigured: thresholdCfg.microMaxInr !== null,
        microMaxUsdConfigured: thresholdCfg.microMaxUsd !== null,
        nanoMinInrConfigured: thresholdCfg.nanoMinInr !== null,
        nanoMinUsdConfigured: thresholdCfg.nanoMinUsd !== null,
        warnings: thresholdCfg.warnings,
      },
      diagnostics,
    });
  } catch (err) {
    console.error("getInternalStepRecommendations error:", err);
    return res.status(500).json({ status: false, message: "Internal recommendation error" });
  }
};

// POST /api/marketplace/recommendations/step
const getSmartStepRecommendations = async (req, res) => {
  try {
    const body = req.body || {};
    const step = body.step || body;
    const profile = body.studentProfile || body.profile || {};
    const layer = String(body.layer || step.layer || "macro").toLowerCase().trim();
    const stepId = String(step._id || step.step_id || body.stepId || "").trim();
    const email = String(body.email || profile.email || "").trim();

    // Preserve Macro / Micro / Nano layer access restrictions
    if (layer && layer !== "macro") {
      const unlocked = email && stepId ? await isLayerUnlockedForUser(email, stepId, layer) : false;
      if (!unlocked) {
        return res.json({
          status: true,
          layerLocked: true,
          layer,
          recommendations: [],
          data: [],
          counts: { total: 0, s3: 0, mongodb: 0, verifiedExternal: 0 },
          noReliableMatches: false,
          message: `Layer "${layer}" requires subscription or step unlock.`,
        });
      }
    }

    // Fetch active MongoDB marketplace items via short-TTL cache & projection
    const { items: dbItems, dbSignature, cacheHit: mongoCacheHit } = await loadCachedDbMarketplaceItems(layer);

    const result = await ragMarketplaceService.recommendForStep(body, {
      dbItems,
      dbSignature,
      mongoCacheHit,
      allowExternal: false,
    });

    return res.json({
      status: true,
      layerLocked: false,
      ...result,
      data: result.recommendations,
    });
  } catch (err) {
    console.error("getSmartStepRecommendations error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// POST /api/marketplace/recommendations/pathway
const getPathwayMarketplaceRecommendations = async (req, res) => {
  try {
    const body = req.body || {};
    const pathId = String(body.pathId || "").trim();
    const layer = String(body.layer || "macro").toLowerCase().trim();
    const email = String(body.email || body.studentProfile?.email || req.user?.email || "").trim();

    let studentProfile = body.studentProfile || body.profile || {};
    let steps = Array.isArray(body.steps) ? body.steps : null;

    // Load real Path & career_steps from MongoDB if pathId is given and steps aren't provided
    if (!steps && pathId) {
      if (!mongoose.Types.ObjectId.isValid(pathId)) {
        return res.status(400).json({ status: false, message: "Invalid pathId format" });
      }
      const PathModel = require("../models/PathModel");
      const pathDoc = await PathModel.findById(pathId).lean();
      if (!pathDoc) {
        return res.status(404).json({ status: false, message: "Pathway not found" });
      }

      const stepIds = Array.isArray(pathDoc.the_ids)
        ? pathDoc.the_ids.map((t) => t.step_id).filter(Boolean)
        : [];
      const dbSteps = stepIds.length > 0
        ? await stepModel.find({ _id: { $in: stepIds }, status: "active" }).lean()
        : await stepModel.find({ path_id: pathDoc._id, status: "active" }).sort({ step_order: 1 }).lean();

      steps = dbSteps;
      if (!studentProfile.grade && pathDoc.current_coordinates?.grade?.[0]) {
        studentProfile = {
          grade: pathDoc.current_coordinates.grade[0],
          curriculum: pathDoc.current_coordinates.curriculum?.[0] || "",
          goal: pathDoc.feature_coordinates?.destination_degree || pathDoc.nameOfPath || "",
          ...studentProfile,
        };
      }
    }

    if (!Array.isArray(steps) || steps.length === 0) {
      return res.json({
        status: true,
        pathId: pathId || null,
        layer,
        stepResults: [],
        summary: {
          totalSteps: 0,
          stepsWithRecommendations: 0,
          emptySteps: 0,
          totalRecommendations: 0,
          crossStepDuplicates: 0,
          externalStepsCount: 0,
          totalPathwayMs: 0,
        },
      });
    }

    // Enforce Macro / Micro / Nano layer access restrictions per step
    const gatedSteps = [];
    for (const s of steps) {
      if (layer !== "macro") {
        const sid = String(s._id || s.step_id || "").trim();
        const unlocked = email && sid ? await isLayerUnlockedForUser(email, sid, layer) : false;
        if (!unlocked) {
          gatedSteps.push({ ...s, layerLocked: true });
          continue;
        }
      }
      gatedSteps.push(s);
    }

    const { items: dbItems, dbSignature, cacheHit: mongoCacheHit } = await loadCachedDbMarketplaceItems(layer);
    const result = await ragMarketplaceService.recommendForPathway(
      { ...body, pathId, steps: gatedSteps, studentProfile, layer, allowExternal: false },
      { dbItems, dbSignature, mongoCacheHit, allowExternal: false }
    );

    return res.json({
      status: true,
      ...result,
    });
  } catch (err) {
    console.error("getPathwayMarketplaceRecommendations error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/rag/telemetry
const getRagTelemetry = async (req, res) => {
  try {
    return res.json({
      status: true,
      cacheMode: sharedCacheService.getMode(),
      summary: ragTelemetryService.getSummary(),
      recent: ragTelemetryService.getRecentEvents(req.query.limit || 20),
    });
  } catch (err) {
    console.error("getRagTelemetry error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/intelligence/history (Student-scoped)
const getStudentRecommendationHistory = async (req, res) => {
  try {
    const authEmail = String(req.user?.email || "").trim().toLowerCase();
    const requestedEmail = String(req.query.email || "").trim().toLowerCase();

    if (!authEmail) {
      return res.status(401).json({ status: false, message: "Authenticated student email required" });
    }
    if (requestedEmail && requestedEmail !== authEmail) {
      return res.status(403).json({ status: false, message: "Forbidden: cannot access another student's history" });
    }

    const history = marketplaceIntelligenceService.getStudentHistory(authEmail, {
      pathId: req.query.pathId || null,
      stepId: req.query.stepId || null,
      limit: req.query.limit || 50,
    });

    return res.json({ status: true, data: history });
  } catch (err) {
    console.error("getStudentRecommendationHistory error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/intelligence/analytics (Admin-only)
const getMarketplaceIntelligenceAnalytics = async (req, res) => {
  try {
    const summary = marketplaceIntelligenceService.getMarketplaceAnalyticsSummary();
    return res.json({ status: true, data: summary });
  } catch (err) {
    console.error("getMarketplaceIntelligenceAnalytics error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/super-admin/overview (Super Admin only)
const getSuperAdminMarketplaceOverview = async (req, res) => {
  try {
    const data = await marketplaceAdminIntelligenceService.getSuperAdminOverview(req.query || {});
    return res.json({ status: true, data });
  } catch (err) {
    console.error("getSuperAdminMarketplaceOverview error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/path-engine/curation (Path Engine Admin / Admin)
const getPathEngineCurationInsights = async (req, res) => {
  try {
    const data = await marketplaceAdminIntelligenceService.getPathEngineCurationInsights(req.query || {});
    return res.json({ status: true, data });
  } catch (err) {
    console.error("getPathEngineCurationInsights error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/partner-intelligence/performance (Partner-scoped)
const getPartnerOwnPerformance = async (req, res) => {
  try {
    const requestedPartnerId = String(req.query.partnerId || "").trim();
    if (requestedPartnerId && req.partner?.partnerId && requestedPartnerId !== req.partner.partnerId) {
      return res.status(403).json({ status: false, message: "Forbidden: cannot access another partner's performance" });
    }
    const data = await marketplaceAdminIntelligenceService.getPartnerPerformance(req.partner, req.query || {});
    return res.json({ status: true, data });
  } catch (err) {
    console.error("getPartnerOwnPerformance error:", err);
    return res.status(500).json({ status: false, message: err.message });
  }
};

// POST /api/marketplace/admin/lifecycle/:id
const adminTransitionResourceLifecycle = async (req, res) => {
  try {
    const updated = await marketplaceAdminIntelligenceService.transitionResourceLifecycle({
      resourceId: req.params.id,
      action: req.body?.action,
      targetStatus: req.body?.targetStatus,
      comment: req.body?.comment || "",
      expiresAt: req.body?.expiresAt || null,
      actorEmail: req.adminEmail || "admin",
      actorRole: req.adminRole || "admin",
      isPartnerOwner: false,
    });
    invalidateDbMarketplaceCache();
    return res.json({ status: true, data: updated });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

// POST /api/marketplace/partner-intelligence/lifecycle/:id
const partnerTransitionOwnResourceLifecycle = async (req, res) => {
  try {
    const updated = await marketplaceAdminIntelligenceService.transitionResourceLifecycle({
      resourceId: req.params.id,
      action: req.body?.action,
      targetStatus: req.body?.targetStatus,
      comment: req.body?.comment || "",
      expiresAt: req.body?.expiresAt || null,
      actorEmail: req.partnerEmail || "",
      actorRole: "partner",
      isPartnerOwner: true,
    });
    invalidateDbMarketplaceCache();
    return res.json({ status: true, data: updated });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/admin/verification-history/:id
const getResourceVerificationHistory = async (req, res) => {
  try {
    const data = await marketplaceAdminIntelligenceService.getResourceVerificationHistory(req.params.id);
    return res.json({ status: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

// GET /api/marketplace/admin/stale-check
const getStaleAndExpiredResources = async (req, res) => {
  try {
    const staleDays = Number(req.query.staleDays) || 90;
    const data = await marketplaceAdminIntelligenceService.detectStaleAndExpiredResources({ staleDays });
    return res.json({ status: true, data });
  } catch (err) {
    return res.status(500).json({ status: false, message: err.message });
  }
};

// ── P7 Marketplace Transactions, Credits & Entitlements ─────────────────────
const createMarketplaceTransactionOrder = async (req, res) => {
  try {
    const userEmail = req.user?.email || req.body?.userEmail;
    const result = await marketplaceTransactionService.createMarketplaceOrder({
      ...req.body,
      userEmail,
    });
    return res.json({ status: true, ...result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message, code: err.code || null });
  }
};

const verifyMarketplaceTransactionPayment = async (req, res) => {
  try {
    const result = await marketplaceTransactionService.verifyMarketplacePayment(req.body || {});
    return res.json({ status: true, ...result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const unlockStepWithCredits = async (req, res) => {
  try {
    const email = req.user?.email || req.body?.email;
    const result = await marketplaceTransactionService.unlockStepWithCredits({
      email,
      stepId: req.body?.stepId,
      layer: req.body?.layer,
      resourceId: req.body?.resourceId || "",
      idempotencyKey: req.body?.idempotencyKey || null,
    });
    return res.json({ status: true, ...result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message, code: err.code || null });
  }
};

const recordExternalDirectTransaction = async (req, res) => {
  try {
    const userEmail = req.user?.email || req.body?.userEmail;
    const payment = await marketplaceTransactionService.recordExternalDirectTransaction({
      ...req.body,
      userEmail,
    });
    return res.json({ status: true, data: payment });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const handleMarketplacePaymentWebhook = async (req, res) => {
  try {
    const signature = req.headers["x-razorpay-signature"];
    const eventId = req.headers["x-razorpay-event-id"] || "";
    const result = await marketplaceTransactionService.handleWebhook({
      rawBody: req.rawBody || JSON.stringify(req.body || {}),
      signature,
      eventId,
      payload: req.body,
    });
    return res.json({ status: true, ...result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const refundMarketplaceTransaction = async (req, res) => {
  try {
    const payment = await marketplaceTransactionService.processRefund(req.body || {});
    return res.json({ status: true, data: payment });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const reconcileMarketplaceTransactions = async (req, res) => {
  try {
    const result = await marketplaceTransactionService.reconcilePendingPayments();
    return res.json({ status: true, data: result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const getAdminTransactionAnalytics = async (req, res) => {
  try {
    const data = await marketplaceTransactionService.getAdminTransactionAnalytics(req.query || {});
    return res.json({ status: true, data });
  } catch (err) {
    return res.status(500).json({ status: false, message: err.message });
  }
};

const getPartnerTransactionSummary = async (req, res) => {
  try {
    const requestedId = String(req.query.partnerId || "").trim();
    if (requestedId && req.partner?.partnerId && requestedId !== req.partner.partnerId) {
      return res.status(403).json({ status: false, message: "Forbidden: cannot access another partner's transactions" });
    }
    const data = await marketplaceTransactionService.getPartnerTransactionSummary(req.partner, req.query || {});
    return res.json({ status: true, data });
  } catch (err) {
    return res.status(500).json({ status: false, message: err.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// P8: Partner Management, Onboarding, Resources, Earnings & Payouts
// ─────────────────────────────────────────────────────────────────────────────

const registerPartnerOnboarding = async (req, res) => {
  try {
    const partner = await partnerManagementService.registerPartner(req.body || {});
    return res.status(201).json({ status: true, data: partner });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const resubmitPartnerOnboarding = async (req, res) => {
  try {
    const partner = await partnerManagementService.resubmitOnboarding(req.partner, req.body || {});
    return res.json({ status: true, data: partner });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const submitPartnerResource = async (req, res) => {
  try {
    const resource = await partnerManagementService.submitPartnerResource(req.partner, req.body || {});
    return res.status(201).json({ status: true, data: resource });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const listOwnPartnerResources = async (req, res) => {
  try {
    const data = await partnerManagementService.listPartnerResources(req.partner, req.query || {});
    return res.json({ status: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const updateOwnPartnerResource = async (req, res) => {
  try {
    const resource = await partnerManagementService.updatePartnerResource(req.partner, req.params.id, req.body || {});
    return res.json({ status: true, data: resource });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const getOwnPartnerEarnings = async (req, res) => {
  try {
    const data = await partnerManagementService.getPartnerEarningsLedger(req.partner, req.query || {});
    return res.json({ status: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const requestOwnPartnerPayout = async (req, res) => {
  try {
    const data = await partnerManagementService.requestPayout(req.partner, req.body || {});
    return res.status(data.idempotentReplay ? 200 : 201).json({ status: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const listOwnPartnerPayouts = async (req, res) => {
  try {
    const data = await partnerManagementService.listPartnerPayouts(req.partner);
    return res.json({ status: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const getOwnPartnerFullAnalytics = async (req, res) => {
  try {
    const data = await partnerManagementService.getPartnerFullAnalytics(req.partner, req.query || {});
    return res.json({ status: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const adminListAllPartners = async (req, res) => {
  try {
    const data = await partnerManagementService.listPartnersForAdmin(req.query || {});
    return res.json({ status: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const adminReviewPartnerOnboarding = async (req, res) => {
  try {
    const data = await partnerManagementService.reviewPartnerOnboarding({
      partnerId: req.params.partnerId,
      action: req.body?.action,
      comment: req.body?.comment || "",
      commissionRate: req.body?.commissionRate,
      adminEmail: req.adminEmail || "super_admin",
    });
    return res.json({ status: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

const adminReviewPartnerPayout = async (req, res) => {
  try {
    const data = await partnerManagementService.reviewPayout({
      payoutId: req.params.payoutId,
      action: req.body?.action,
      comment: req.body?.comment || "",
      settlementRef: req.body?.settlementRef || null,
      failureReason: req.body?.failureReason || null,
      adminEmail: req.adminEmail || "super_admin",
    });
    return res.json({ status: true, data });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ status: false, message: err.message });
  }
};

module.exports = {
  addMarketplaceItem,
  getMarketplaceItemsByStep,
  getAllMarketplaceItems,
  getMarketplaceRankings,
  getMarketplaceItemScoreBreakdown,
  updateMarketplaceAnalytics,
  recalculateMarketplaceRankings,
  linkMarketplaceToStep,
  updateMarketplaceItem, // [OK] Export the new function
  getMarketplaceItemById,
  getMarketplaceByPartnerId,
  getAllPurchases,
  getS3MarketplaceStatus,
  refreshS3Marketplace,
  getSmartStepRecommendations,
  getInternalStepRecommendations,
  getPathwayMarketplaceRecommendations,
  invalidateDbMarketplaceCache,
  getRagTelemetry,
  getStudentRecommendationHistory,
  getMarketplaceIntelligenceAnalytics,
  getSuperAdminMarketplaceOverview,
  getPathEngineCurationInsights,
  getPartnerOwnPerformance,
  adminTransitionResourceLifecycle,
  partnerTransitionOwnResourceLifecycle,
  getResourceVerificationHistory,
  getStaleAndExpiredResources,
  createMarketplaceTransactionOrder,
  verifyMarketplaceTransactionPayment,
  unlockStepWithCredits,
  recordExternalDirectTransaction,
  handleMarketplacePaymentWebhook,
  refundMarketplaceTransaction,
  reconcileMarketplaceTransactions,
  getAdminTransactionAnalytics,
  getPartnerTransactionSummary,
  registerPartnerOnboarding,
  resubmitPartnerOnboarding,
  submitPartnerResource,
  listOwnPartnerResources,
  updateOwnPartnerResource,
  getOwnPartnerEarnings,
  requestOwnPartnerPayout,
  listOwnPartnerPayouts,
  getOwnPartnerFullAnalytics,
  adminListAllPartners,
  adminReviewPartnerOnboarding,
  adminReviewPartnerPayout,
  resolvePriceAndCurrency,
  passesContentCategoryIsolation,
  extractStudentGrade,
  isRepeatedCandidateEligible,
  getHistoricalMarketplaceAnalytics: async (req, res) => {
    try {
      const data = await marketplaceAdminIntelligenceService.getHistoricalAnalyticsSummary(req.query || {});
      return res.json({ status: true, data });
    } catch (err) {
      return res.status(500).json({ status: false, message: err.message });
    }
  },
  getDeadLetterAnalyticsEvents: async (req, res) => {
    try {
      const data = await inspectPermanentlyFailedEvents({
        limit: req.query?.limit,
        skip: req.query?.skip,
      });
      return res.json({ status: true, data });
    } catch (err) {
      return res.status(500).json({ status: false, message: err.message });
    }
  },
  replayDeadLetterAnalyticsEvent: async (req, res) => {
    try {
      const result = await replayPermanentlyFailedEvent({
        eventId: req.params.eventId,
        adminId: req.adminId || req.user?._id || req.admin?._id || req.userId || "",
        adminEmail: req.adminEmail || req.user?.email || req.admin?.email || "",
        reason: req.body?.reason || "",
      });
      if (result.alreadyApplied) {
        return res.status(409).json({ status: false, ...result });
      }
      return res.json({ status: true, data: result });
    } catch (err) {
      return res.status(err.statusCode || 500).json({ status: false, message: err.message });
    }
  },
};
