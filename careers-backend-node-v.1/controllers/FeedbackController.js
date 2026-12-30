const axios = require("axios");
const mongoose = require("mongoose");
const Feedback = require("../models/FeedbackModel");
const Path = require("../models/PathModel");
const Step = require("../models/StepsModel");
const Partner = require("../models/PartnerModel");
const User = require("../models/UsersModel");
const {
  buildFeedbackEventId,
  enqueueAndMaybeProcess,
} = require("../services/MarketplaceEventBufferService");
const { marketplaceIntelligenceService } = require("../services/MarketplaceIntelligenceService");

const AGENT_API_URL = process.env.AGENT_API_URL || "http://localhost:8001";

/**
 * Maps internal action keys to human-readable labels for the Agent UI
 */
const mapActionLabel = (action, comment) => {
  if (comment) return `comment: ${comment}`;
  const key = String(action || "").trim().toLowerCase();
  const labels = {
    helpful: "Helpful",
    notrelevant: "Not relevant",
    not_relevant: "Not relevant",
    save: "Save",
    saved: "Save",
    enroll: "Enroll",
    enrolled: "Enroll",
    comment: "Comment",
    skip: "Skip",
  };
  return labels[key] || action;
};

const normalizeAnalyticsAction = (action, comment) => {
  if (comment) return "comment";
  const key = String(action || "").trim().toLowerCase();
  if (key === "save" || key === "saved") return "wishlist";
  if (key === "enroll" || key === "enrolled") return "purchase";
  if (key === "notrelevant" || key === "not_relevant") return "not_relevant";
  return action;
};

/**
 * Handles recording student feedback locally and forwarding it to the Naav Agent.
 */
const createFeedback = async (req, res) => {
  try {
    const {
      type,
      studentEmail,
      pathId,
      stepId,
      viewType,
      providerName,
      providerType,
      action,
      comment,
      marketplaceItemId,
      service_id,
    } = req.body;

    if (!type || !studentEmail || !action) {
      return res.status(400).json({
        status: false,
        message: "Missing required fields: type, studentEmail, action",
      });
    }

    const isValidPathId = pathId && mongoose.Types.ObjectId.isValid(pathId);
    let isValidStepId = stepId && mongoose.Types.ObjectId.isValid(stepId);

    // Fetch path and step details
    let pathDoc = null;
    let stepDoc = null;
    let isPartner = false;
    let pathSource = "AI";
    let ownerId = "path_engine_admin";

    if (isValidPathId) {
      pathDoc = await Path.findById(pathId).lean();
      if (pathDoc) {
        const creatorEmail = (pathDoc.email || "").toLowerCase().trim();
        if (creatorEmail && creatorEmail !== "pathengine.admin@gmail.com") {
          isPartner = true;
          pathSource = "PARTNER";
          ownerId = creatorEmail;
        }
      }
    }

    if (isValidStepId) {
      stepDoc = await Step.findById(stepId).lean();
    }

    // Fallback: If stepDoc not found by stepId directly, try finding within pathDoc
    if (!stepDoc && pathDoc && Array.isArray(pathDoc.the_ids)) {
      const match = pathDoc.the_ids.find(
        (t) => String(t.step_id) === String(stepId) || String(t._id) === String(stepId)
      );
      if (match && match.step_id) {
        stepDoc = await Step.findById(match.step_id).lean();
      }
      if (!stepDoc && !isNaN(Number(stepId))) {
        const orderNum = Number(stepId);
        const stepIds = pathDoc.the_ids.map((s) => s.step_id);
        stepDoc = await Step.findOne({ _id: { $in: stepIds }, step_order: orderNum }).lean();
        if (!stepDoc && pathDoc.the_ids[orderNum - 1]) {
          stepDoc = await Step.findById(pathDoc.the_ids[orderNum - 1].step_id).lean();
        }
      }
    }

    const actualStepId = stepDoc ? stepDoc._id : stepId;
    isValidStepId = actualStepId && mongoose.Types.ObjectId.isValid(actualStepId);

    // ── MARKETPLACE FEEDBACK ─────────────────────────────────────────────────
    if (type === "marketplace") {
      const payload = {
        student_email: studentEmail,
        path_id: pathId || "direct",
        path_name: req.body.pathName || "Marketplace",
        step_id: 0,
        step_title: req.body.stepName || "Marketplace",
        provider_name: providerName || "Resource",
        provider_type: providerType || "vendor",
        action: mapActionLabel(action, comment),
      };

      console.log(`[FeedbackSync] Marketplace feedback [source=${pathSource}] → agent:`, payload);

      // Save locally to obtain a stable Feedback._id before enqueueing analytics
      let localFeedback = null;
      let isDuplicate = false;
      const analyticsServiceId = marketplaceItemId || service_id || "";
      const cleanEmail = String(studentEmail).trim().toLowerCase();

      if (!comment && String(action).toLowerCase() !== "comment") {
        const dupQuery = {
          studentEmail: cleanEmail,
          type,
          pathId: new mongoose.Types.ObjectId(pathId),
          stepId: new mongoose.Types.ObjectId(actualStepId),
          viewType: viewType || null,
          providerName: providerName || "",
          action,
        };
        if (isValidPathId && isValidStepId) {
          dupQuery.pathId = new mongoose.Types.ObjectId(pathId);
          dupQuery.stepId = new mongoose.Types.ObjectId(stepId);
        } else if (analyticsServiceId) {
          dupQuery.resourceId = String(analyticsServiceId);
        }
        const existing = await Feedback.findOne(dupQuery).lean();
        if (existing) {
          isDuplicate = true;
          return res.json({
            status: true,
            duplicate: true,
            message: "Duplicate marketplace feedback ignored",
            data: existing,
          });
        }
      }

      const analyticsAction = analyticsServiceId ? normalizeAnalyticsAction(action, comment) : null;
      localFeedback = new Feedback({
        studentEmail: cleanEmail,
        type,
        pathId: isValidPathId ? new mongoose.Types.ObjectId(pathId) : null,
        stepId: isValidStepId ? new mongoose.Types.ObjectId(stepId) : null,
        viewType: viewType || undefined,
        providerName: providerName || "",
        providerType: providerType || "",
        resourceId: String(analyticsServiceId),
        resourceSource: req.body.resourceSource || "",
        action,
        comment: comment || "",
        path_source: pathSource,
        owner_id: ownerId,
        status: "pending",
      });
      if (analyticsServiceId && analyticsAction) {
        localFeedback.analyticsEventId = buildFeedbackEventId(localFeedback._id, analyticsAction);
        localFeedback.analyticsEnqueueStatus = "pending";
      }
      await localFeedback.save();

      if (analyticsServiceId && !isDuplicate && localFeedback?._id) {
        const eventId = localFeedback.analyticsEventId || buildFeedbackEventId(localFeedback._id, analyticsAction);
        try {
          await enqueueAndMaybeProcess({
            idempotencyKey: eventId,
            serviceId: analyticsServiceId,
            action: analyticsAction,
            actorId: cleanEmail,
            workerId: "feedback_inline_worker",
          });
          localFeedback.analyticsEventId = eventId;
          localFeedback.analyticsEnqueueStatus = "enqueued";
          localFeedback.analyticsEnqueueError = null;
          await localFeedback.save();
        } catch (err) {
          console.error("Marketplace feedback analytics enqueue error:", err.message);
          localFeedback.analyticsEventId = eventId;
          localFeedback.analyticsEnqueueStatus = "enqueue_failed";
          localFeedback.analyticsEnqueueError = err.message;
          await localFeedback.save().catch(() => { });
        }
      }

      if (!isDuplicate) {
        marketplaceIntelligenceService.ingestFeedbackEvent({
          studentEmail,
          resourceId: marketplaceItemId || service_id || providerName || "",
          resourceSource: req.body.resourceSource || "",
          category: providerType || "vendor",
          domain: req.body.domain || "general",
          stepId: stepId || "",
          action,
          comment: comment || "",
        });
      }

      // Forwarding rule: Only forward to Agent if NOT a partner path
      if (!isPartner) {
        try {
          await axios.post(`${AGENT_API_URL}/api/marketplace-feedback`, payload, { timeout: 10000 });
          if (localFeedback) {
            localFeedback.status = "synced";
            await localFeedback.save();
          }
          return res.json({ status: true, message: "Marketplace feedback logged and synced successfully" });
        } catch (err) {
          console.error("Error forwarding marketplace feedback to agent:", err.message);
          if (localFeedback) {
            localFeedback.status = "failed";
            await localFeedback.save();
          }
          return res.status(500).json({ status: false, message: "Failed to forward to agent" });
        }
      } else {
        if (localFeedback) {
          localFeedback.status = "synced";
          await localFeedback.save();
        }
        return res.json({ status: true, message: "Marketplace feedback logged successfully for partner" });
      }
    }

    // ── STEP FEEDBACK ────────────────────────────────────────────────────────
    if (!pathId || !actualStepId) {
      return res.status(400).json({
        status: false,
        message: "Step feedback requires pathId and stepId",
      });
    }

    if (!isValidPathId || !isValidStepId) {
      return res.status(400).json({
        status: false,
        message: "Invalid pathId or stepId format",
      });
    }

    if (!pathDoc) {
      return res.status(404).json({ status: false, message: "Path not found" });
    }

    if (!stepDoc) {
      return res.status(404).json({ status: false, message: "Step not found" });
    }

    // Handle delete action: remove feedback document completely
    if (action === "delete") {
      await Feedback.deleteMany({
        studentEmail: studentEmail.toLowerCase().trim(),
        pathId: new mongoose.Types.ObjectId(pathId),
        stepId: new mongoose.Types.ObjectId(actualStepId),
        viewType: viewType || null,
      });
      return res.json({
        status: true,
        message: "Feedback removed successfully",
      });
    }

    // Save or update local feedback record
    let feedback = await Feedback.findOne({
      studentEmail: studentEmail.toLowerCase().trim(),
      pathId: new mongoose.Types.ObjectId(pathId),
      stepId: new mongoose.Types.ObjectId(actualStepId),
      viewType: viewType || null,
    });

    if (feedback) {
      feedback.action = action;
      feedback.comment = comment || "";
      feedback.path_source = pathSource;
      feedback.owner_id = ownerId;
      feedback.status = "pending";
    } else {
      feedback = new Feedback({
        studentEmail: studentEmail.toLowerCase().trim(),
        type,
        pathId: new mongoose.Types.ObjectId(pathId),
        stepId: new mongoose.Types.ObjectId(actualStepId),
        viewType: viewType || null,
        providerName: providerName || "",
        providerType: providerType || "",
        action,
        comment: comment || "",
        path_source: pathSource,
        owner_id: ownerId,
        status: "pending",
      });
    }
    await feedback.save();

    // If it's a partner path, we do not sync it to the HuggingFace AI agent
    if (isPartner) {
      feedback.status = "synced";
      await feedback.save();
      return res.json({
        status: true,
        message: "Feedback logged successfully for partner",
        data: { id: feedback._id, syncStatus: feedback.status },
      });
    }

    // AI path sync to Agent
    const pathCreatorEmail = pathDoc.email || "agent@naaviverse.com";

    const feedbacksPayload = {
      admin_email: pathCreatorEmail,
      target_goal: pathDoc.nameOfPath || pathDoc.name || "AI Path",
      student_profile: {
        email: studentEmail,
        view_type: viewType || "macro",
        step_title: stepDoc.name || `Step ${stepDoc.step_order || 1}`,
      },
      feedback_text: comment
        ? `[${(viewType || "macro").toUpperCase()} VIEW] ${action.toUpperCase()}: ${comment}`
        : `[${(viewType || "macro").toUpperCase()} VIEW] ${action.toUpperCase()}`,
      category: "step_feedback",
      path_id: pathId.toString(),
    };

    const viewLabelReadable = `${(viewType || "macro").charAt(0).toUpperCase() + (viewType || "macro").slice(1)} View`;
    const stepName = stepDoc.name || `Step ${stepDoc.step_order || 1}`;

    const marketplacePayload = {
      student_email: studentEmail,
      path_id: pathId.toString(),
      path_name: pathDoc.nameOfPath || pathDoc.name || "AI Path",
      step_id: typeof stepDoc.step_order === "number" ? stepDoc.step_order : 1,
      step_title: stepName,
      provider_name: viewLabelReadable,
      provider_type: "step",
      action: mapActionLabel(action, comment),
    };

    console.log(`[FeedbackSync] Forwarding step feedback to Agent (feedbacks + marketplace-feedback)`);

    try {
      await Promise.all([
        axios.post(`${AGENT_API_URL}/api/feedbacks`, feedbacksPayload, { timeout: 10000 }),
        axios.post(`${AGENT_API_URL}/api/marketplace-feedback`, marketplacePayload, { timeout: 10000 }),
      ]);
      feedback.status = "synced";
      await feedback.save();
    } catch (err) {
      console.error("Error forwarding step feedback to agent:", err.message);
      feedback.status = "failed";
      await feedback.save();
    }

    return res.json({
      status: true,
      message: "Feedback logged and synced successfully",
      data: { id: feedback._id, syncStatus: feedback.status },
    });

  } catch (err) {
    console.error("createFeedback error:", err);
    return res.status(500).json({
      status: false,
      message: "Error processing student feedback",
      error: err.message,
    });
  }
};

const getFeedbackForPath = async (req, res) => {
  try {
    const { pathId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(pathId)) {
      return res.status(400).json({ status: false, message: "Invalid pathId format" });
    }
    const feedbacks = await Feedback.find({ pathId }).sort({ updatedAt: -1, createdAt: -1 }).lean();
    return res.json({ status: true, data: feedbacks });
  } catch (err) {
    console.error("getFeedbackForPath error:", err);
    return res.status(500).json({ status: false, message: "Error fetching feedback", error: err.message });
  }
};

const getPartnerFeedbacks = async (req, res) => {
  try {
    const email = req.query.email || req.query.partnerEmail;
    if (!email) {
      return res.status(400).json({ status: false, message: "Email query param is required" });
    }

    const feedbacks = await Feedback.find({
      owner_id: email.toLowerCase(),
      path_source: "PARTNER"
    }).sort({ createdAt: -1 }).lean();

    const populatedFeedbacks = await Promise.all(feedbacks.map(async (fb) => {
      const pathDoc = await Path.findById(fb.pathId).select("nameOfPath name").lean();
      const stepDoc = await Step.findById(fb.stepId).select("name step_order").lean();
      const userDoc = await User.findOne({ email: fb.studentEmail?.toLowerCase() }).select("name username phoneNumber country").lean();
      return {
        ...fb,
        pathName: pathDoc?.nameOfPath || pathDoc?.name || "Unknown Path",
        stepName: stepDoc?.name || `Step ${stepDoc?.step_order || 1}`,
        studentName: userDoc?.name || userDoc?.username || "Student",
        studentPhone: userDoc?.phoneNumber || "",
        studentCountry: userDoc?.country || ""
      };
    }));

    return res.json({ status: true, data: populatedFeedbacks });
  } catch (err) {
    console.error("getPartnerFeedbacks error:", err);
    return res.status(500).json({ status: false, message: "Error fetching partner feedback", error: err.message });
  }
};

const getPathEngineFeedbacks = async (req, res) => {
  try {
    const feedbacks = await Feedback.find({
      path_source: "AI"
    }).sort({ createdAt: -1 }).lean();

    const populatedFeedbacks = await Promise.all(feedbacks.map(async (fb) => {
      const pathDoc = await Path.findById(fb.pathId).select("nameOfPath name").lean();
      const stepDoc = await Step.findById(fb.stepId).select("name step_order").lean();
      const userDoc = await User.findOne({ email: fb.studentEmail?.toLowerCase() }).select("name username phoneNumber country").lean();
      return {
        ...fb,
        pathName: pathDoc?.nameOfPath || pathDoc?.name || "AI Path",
        stepName: stepDoc?.name || `Step ${stepDoc?.step_order || 1}`,
        studentName: userDoc?.name || userDoc?.username || "Student",
        studentPhone: userDoc?.phoneNumber || "",
        studentCountry: userDoc?.country || ""
      };
    }));

    return res.json({ status: true, data: populatedFeedbacks });
  } catch (err) {
    console.error("getPathEngineFeedbacks error:", err);
    return res.status(500).json({ status: false, message: "Error fetching AI feedback", error: err.message });
  }
};

const getAdminFeedbacks = async (req, res) => {
  try {
    const feedbacks = await Feedback.find({}).sort({ createdAt: -1 }).lean();

    const populatedFeedbacks = await Promise.all(feedbacks.map(async (fb) => {
      const pathDoc = await Path.findById(fb.pathId).select("nameOfPath name email").lean();
      const stepDoc = await Step.findById(fb.stepId).select("name step_order").lean();
      const userDoc = await User.findOne({ email: fb.studentEmail?.toLowerCase() }).select("name username phoneNumber country").lean();
      return {
        ...fb,
        pathName: pathDoc?.nameOfPath || pathDoc?.name || "Path",
        stepName: stepDoc?.name || `Step ${stepDoc?.step_order || 1}`,
        pathCreatorEmail: pathDoc?.email || "",
        studentName: userDoc?.name || userDoc?.username || "Student",
        studentPhone: userDoc?.phoneNumber || "",
        studentCountry: userDoc?.country || ""
      };
    }));

    return res.json({ status: true, data: populatedFeedbacks });
  } catch (err) {
    console.error("getAdminFeedbacks error:", err);
    return res.status(500).json({ status: false, message: "Error fetching admin feedback", error: err.message });
  }
};

module.exports = {
  createFeedback,
  getFeedbackForPath,
  getPartnerFeedbacks,
  getPathEngineFeedbacks,
  getAdminFeedbacks,
};
