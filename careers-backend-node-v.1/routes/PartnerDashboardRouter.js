// routes/partnerDashboardRouter.js
// ─────────────────────────────────────────────────────────────────────────────
// Mount in app.js / server.js as:
//   const partnerDashboardRouter = require("./routes/partnerDashboardRouter");
//   app.use("/api/partner-dashboard", partnerDashboardRouter);
// ─────────────────────────────────────────────────────────────────────────────

const router = require("express").Router();
const {
  getDashboardStats,
  getPathEnrolledUsers,
  getExclusiveDashboardStats,
  getPartnerLiveActivity,
  getPartnerNotifications,
} = require("../controllers/PartnerDashboardController");
const { requireApprovedPartner } = require("../middlewares/authJwt");

// GET /api/partner-dashboard/stats?email=partner@x.com
// Returns: totalSelected, thisWeek, percentChange, paths[], liveActivity[]
router.get("/stats", requireApprovedPartner, getDashboardStats);

// GET /api/partner-dashboard/notifications?email=partner@x.com&partnerId=NVP-XXX
// Returns: real-time aggregated notifications for partner
router.get("/notifications", requireApprovedPartner, getPartnerNotifications);

// GET /api/partner-dashboard/path-users?pathId=xxx&partnerEmail=partner@x.com
// Returns: enrolled user list with completion% for a specific path
router.get("/path-users", requireApprovedPartner, getPathEnrolledUsers);

// GET /api/partner-dashboard/exclusive-stats?partnerId=NVP-XXX
router.get("/exclusive-stats", requireApprovedPartner, getExclusiveDashboardStats);

// GET /api/partner-dashboard/live-activity?email=partner@x.com&partnerId=NVP-XXX
// Returns: real-time live activity stream for partner
router.get("/live-activity", requireApprovedPartner, getPartnerLiveActivity);

module.exports = router;
