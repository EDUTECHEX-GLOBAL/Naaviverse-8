const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");
const Partner = require("../models/PartnerModel");

const MarketPlaceController = require("../controllers/MarketPlaceController");
const MarketplaceReplacementController = require("../controllers/MarketplaceReplacementController");
const { verifyToken, verifyAdmin, verifySuperAdmin, verifyPartner, verifyInternalService } = require("../middlewares/authJwt");

const verifyPartnerForOnboarding = async (req, res, next) => {
  try {
    const auth = req.headers.authorization;
    const token = auth && auth.startsWith("Bearer ") ? auth.split(" ")[1] : null;
    if (!token) return res.status(401).json({ status: false, message: "No token provided" });
    const secret = process.env.JWT_SECRET_KEY || process.env.JWT_SECRET;
    const decoded = jwt.verify(token, secret);
    const partner = await Partner.findById(decoded.id);
    if (!partner) return res.status(403).json({ status: false, message: "Partner access required" });
    if (partner.isBlocked || partner.onboardingStatus === "suspended") {
      return res.status(403).json({ status: false, message: "Suspended or blocked partners cannot resubmit onboarding" });
    }
    req.partner = partner;
    req.partnerId = partner.partnerId || String(partner._id);
    req.partnerEmail = String(partner.email || "").trim().toLowerCase();
    next();
  } catch (err) {
    return res.status(401).json({ status: false, message: "Unauthorized" });
  }
};
const { createRateLimiter } = require("../middlewares/rateLimiter");

const ragRecommendLimiter = createRateLimiter({
  windowMs: Number(process.env.RAG_RATE_LIMIT_WINDOW_MS) || 60 * 1000,
  max: Number(process.env.RAG_RATE_LIMIT_MAX) || 20,
  keyPrefix: "rag_rec",
});

const internalRecommendLimiter = createRateLimiter({
  windowMs: Number(process.env.INTERNAL_RAG_RATE_LIMIT_WINDOW_MS) || 60 * 1000,
  max: Number(process.env.INTERNAL_RAG_RATE_LIMIT_MAX) || 120,
  keyPrefix: "internal_rag_rec",
});

const s3RefreshLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 5,
  keyPrefix: "s3_refresh",
});

// ── Core Marketplace ──
router.post("/add", MarketPlaceController.addMarketplaceItem);
router.get("/rankings", MarketPlaceController.getMarketplaceRankings);
router.post("/analytics", MarketPlaceController.updateMarketplaceAnalytics);
router.post("/recalculate", MarketPlaceController.recalculateMarketplaceRankings);
router.get("/step/:step_id", MarketPlaceController.getMarketplaceItemsByStep);

router.get("/admin/get-all", MarketPlaceController.getAllMarketplaceItems);
router.get("/admin/analytics/historical", verifyAdmin, MarketPlaceController.getHistoricalMarketplaceAnalytics);
router.get("/admin/analytics/dead-letter", verifyAdmin, MarketPlaceController.getDeadLetterAnalyticsEvents);
router.post("/admin/analytics/dead-letter/:eventId/replay", verifyAdmin, MarketPlaceController.replayDeadLetterAnalyticsEvent);
router.get("/admin/score-breakdown/:id", MarketPlaceController.getMarketplaceItemScoreBreakdown);
router.get("/accountant/get-all", MarketPlaceController.getAllMarketplaceItems);
router.get("/s3/status", verifyAdmin, MarketPlaceController.getS3MarketplaceStatus);
router.post("/s3/refresh", verifyAdmin, s3RefreshLimiter, MarketPlaceController.refreshS3Marketplace);
router.get("/rag/telemetry", verifyAdmin, MarketPlaceController.getRagTelemetry);
router.get("/intelligence/history", verifyToken, MarketPlaceController.getStudentRecommendationHistory);
router.get("/intelligence/analytics", verifyAdmin, MarketPlaceController.getMarketplaceIntelligenceAnalytics);
router.get("/super-admin/overview", verifySuperAdmin, MarketPlaceController.getSuperAdminMarketplaceOverview);
router.get("/path-engine/curation", verifyAdmin, MarketPlaceController.getPathEngineCurationInsights);
router.get("/partner-intelligence/performance", verifyPartner, MarketPlaceController.getPartnerOwnPerformance);
router.post("/admin/lifecycle/:id", verifyAdmin, MarketPlaceController.adminTransitionResourceLifecycle);
router.post("/partner-intelligence/lifecycle/:id", verifyPartner, MarketPlaceController.partnerTransitionOwnResourceLifecycle);
router.get("/admin/verification-history/:id", verifyAdmin, MarketPlaceController.getResourceVerificationHistory);
router.get("/admin/stale-check", verifyAdmin, MarketPlaceController.getStaleAndExpiredResources);
router.post("/transactions/order", verifyToken, MarketPlaceController.createMarketplaceTransactionOrder);
router.post("/transactions/verify", verifyToken, MarketPlaceController.verifyMarketplaceTransactionPayment);
router.post("/transactions/credit-unlock", verifyToken, MarketPlaceController.unlockStepWithCredits);
router.post("/transactions/external-confirm", verifyToken, MarketPlaceController.recordExternalDirectTransaction);
router.post("/transactions/webhook", MarketPlaceController.handleMarketplacePaymentWebhook);
router.post("/transactions/refund", verifyAdmin, MarketPlaceController.refundMarketplaceTransaction);
router.post("/transactions/reconcile", verifyAdmin, MarketPlaceController.reconcileMarketplaceTransactions);
router.get("/transactions/admin/analytics", verifySuperAdmin, MarketPlaceController.getAdminTransactionAnalytics);
router.get("/transactions/partner/summary", verifyPartner, MarketPlaceController.getPartnerTransactionSummary);
router.post("/partners/register", MarketPlaceController.registerPartnerOnboarding);
router.post("/partners/resubmit", verifyPartnerForOnboarding || verifyPartner, MarketPlaceController.resubmitPartnerOnboarding);
router.post("/partners/me/resources", verifyPartner, MarketPlaceController.submitPartnerResource);
router.get("/partners/me/resources", verifyPartner, MarketPlaceController.listOwnPartnerResources);
router.patch("/partners/me/resources/:id", verifyPartner, MarketPlaceController.updateOwnPartnerResource);
router.get("/partners/me/earnings", verifyPartner, MarketPlaceController.getOwnPartnerEarnings);
router.post("/partners/me/payouts", verifyPartner, MarketPlaceController.requestOwnPartnerPayout);
router.get("/partners/me/payouts", verifyPartner, MarketPlaceController.listOwnPartnerPayouts);
router.get("/partners/me/analytics", verifyPartner, MarketPlaceController.getOwnPartnerFullAnalytics);
router.get("/partners/admin/all", verifySuperAdmin, MarketPlaceController.adminListAllPartners);
router.post("/partners/admin/:partnerId/review", verifySuperAdmin, MarketPlaceController.adminReviewPartnerOnboarding);
router.post("/partners/admin/payouts/:payoutId/review", verifySuperAdmin, MarketPlaceController.adminReviewPartnerPayout);
router.post("/recommendations/step", verifyToken, ragRecommendLimiter, MarketPlaceController.getSmartStepRecommendations);
router.post("/recommendations/internal-step", verifyInternalService, internalRecommendLimiter, MarketPlaceController.getInternalStepRecommendations);
router.post("/recommendations/pathway", verifyToken, ragRecommendLimiter, MarketPlaceController.getPathwayMarketplaceRecommendations);

// ── Marketplace Replacement Flow (User) ──
router.post("/replacement", MarketplaceReplacementController.submitReplacement);
router.get("/replacement/:stepId", MarketplaceReplacementController.getReplacementHistory);

// ── Super Admin Assistance (Admin & User side) ──
router.post("/assistance", MarketplaceReplacementController.createAssistanceRequest);
router.get("/assistance/user", MarketplaceReplacementController.getUserAssistanceRequests);
router.get("/assistance/:requestId/messages", MarketplaceReplacementController.getMessages);
router.post("/assistance/:requestId/message", MarketplaceReplacementController.sendMessage);

// Handles both app.use("/api/admin/marketplace") -> /assistance and app.use("/api/marketplace") -> /admin/assistance
router.get("/assistance", MarketplaceReplacementController.getAllAssistanceRequests);
router.get("/admin/assistance", MarketplaceReplacementController.getAllAssistanceRequests);

router.get("/assistance/:requestId", MarketplaceReplacementController.getAssistanceRequestById);
router.get("/admin/assistance/:requestId", MarketplaceReplacementController.getAssistanceRequestById);

router.patch("/assistance/:requestId/status", MarketplaceReplacementController.updateAssistanceStatus);
router.patch("/admin/assistance/:requestId/status", MarketplaceReplacementController.updateAssistanceStatus);

router.post("/assistance/:requestId/recommend", MarketplaceReplacementController.recommendService);
router.post("/admin/assistance/:requestId/recommend", MarketplaceReplacementController.recommendService);

// ── Step linking & item lookup ──
router.patch("/link-step", MarketPlaceController.linkMarketplaceToStep);
router.put("/admin/update/:id", MarketPlaceController.updateMarketplaceItem);
router.get("/:id", MarketPlaceController.getMarketplaceItemById);
router.get("/purchases", MarketPlaceController.getAllPurchases);
router.get("/partner/:partnerId", MarketPlaceController.getMarketplaceByPartnerId);

module.exports = router;
