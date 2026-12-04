const assert = require("assert");
const express = require("express");
const http = require("http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
if (!process.env.AWS_S3_BUCKET || !process.env.AWS_ACCESS_KEY_ID || !process.env.GROQ_API_KEY_1) {
  require("dotenv").config({
    path: path.join(__dirname, "..", "..", "navi-agent", "code", ".env"),
    override: true,
  });
}
if (!process.env.AWS_MARKETPLACE_FILE_KEY) {
  process.env.AWS_MARKETPLACE_FILE_KEY = "US_Class9_12_College_Prep_Institutions_1000_v2.xlsx";
}
process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || "test_student_jwt_secret_key";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test_admin_jwt_secret_key";

const MarketplaceRouter = require("../routes/MarketplaceRouter");
const { MarketplaceAdminIntelligenceService } = require("../services/MarketplaceAdminIntelligenceService");
const { s3MarketplaceService } = require("../services/S3MarketplaceService");
const AdminUser = require("../Admin/models/AdminUserModel");
const Partner = require("../models/PartnerModel");
const User = require("../models/UsersModel");
const MarketplaceModel = require("../models/MarketplaceModel");
const MarketplaceAnalyticsModel = require("../models/MarketplaceAnalyticsModel");
const FeedbackModel = require("../models/FeedbackModel");
const PurchaseModel = require("../models/PurchaseModel");
const StepsModel = require("../models/StepsModel");
const SubscriptionModel = require("../models/SubscriptionModel");

function httpReq(port, method, reqPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: reqPath,
        method,
        headers: {
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
          catch (_) { resolve({ status: res.statusCode, body: data }); }
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runTests() {
  console.log("=== RUNNING P6 MARKETPLACE ADMIN & PARTNER INTELLIGENCE TESTS ===");

  const origAdminFind = AdminUser.findById;
  const origPartnerFindById = Partner.findById;
  const origPartnerFind = Partner.find;
  const origUserFind = User.findById;
  const origMktFind = MarketplaceModel.find;
  const origMktFindById = MarketplaceModel.findById;
  const origAnalyticsFind = MarketplaceAnalyticsModel.find;
  const origFbFind = FeedbackModel.find;
  const origPurchFind = PurchaseModel.find;
  const origStepsFind = StepsModel.find;
  const origSubFind = SubscriptionModel.find;

  const itemId1 = new mongoose.Types.ObjectId().toString();
  const itemId2 = new mongoose.Types.ObjectId().toString();

  const mockDbItems = [
    {
      _id: itemId1,
      name: "Internal SAT Mentor",
      category: "mentor",
      role: "mentor",
      layer: "macro",
      partner_email: "internal@naavi.ai",
      goal: "SAT Math & Verbal",
      status: "pending_review",
      createdAt: new Date("2026-11-10T00:00:00Z"),
      updatedAt: new Date("2026-11-20T00:00:00Z"),
      adminComments: [],
      verificationHistory: [],
      save: async function () { return this; },
      toObject: function () { return { ...this }; },
    },
    {
      _id: itemId2,
      name: "External Physics Lab",
      category: "vendor",
      role: "vendor",
      layer: "micro",
      partner_email: "external@partner.com",
      goal: "AP Physics Mechanics",
      status: "active",
      createdAt: new Date("2026-11-15T00:00:00Z"),
      updatedAt: new Date("2026-11-22T00:00:00Z"),
      adminComments: [],
      verificationHistory: [],
      save: async function () { return this; },
      toObject: function () { return { ...this }; },
    },
  ];

  AdminUser.findById = async (id) => {
    if (id === "super_1") return { _id: "super_1", email: "super@naavi.ai", role: "super-admin" };
    if (id === "admin_1") return { _id: "admin_1", email: "pathadmin@naavi.ai", role: "admin" };
    return null;
  };
  Partner.findById = async (id) => {
    if (id === "p_int") return { _id: "p_int", partnerId: "PRT_INT", email: "internal@naavi.ai", creationSource: "admin_created", partnerType: "internal", businessName: "Naavi Internal" };
    if (id === "p_ext") return { _id: "p_ext", partnerId: "PRT_EXT", email: "external@partner.com", creationSource: "self_registered", partnerType: "Vendor", businessName: "External Vendor" };
    return null;
  };
  Partner.find = () => ({
    select: () => ({
      lean: async () => [
        { email: "internal@naavi.ai", partnerId: "PRT_INT", creationSource: "admin_created", partnerType: "internal" },
        { email: "external@partner.com", partnerId: "PRT_EXT", creationSource: "self_registered", partnerType: "Vendor" },
      ],
    }),
  });
  User.findById = async (id) => (id === "stu_1" ? { _id: "stu_1", email: "student@naavi.ai" } : null);

  MarketplaceModel.find = (q = {}) => {
    let filtered = [...mockDbItems];
    if (q.partner_email) {
      const re = q.partner_email.$regex;
      filtered = filtered.filter((it) => (re ? re.test(it.partner_email) : it.partner_email === q.partner_email));
    }
    if (q.status && typeof q.status === "string") {
      filtered = filtered.filter((it) => it.status === q.status);
    }
    return {
      select: () => ({ lean: async () => filtered }),
      lean: async () => filtered,
    };
  };
  MarketplaceModel.findById = (id) => {
    const found = mockDbItems.find((m) => String(m._id) === String(id)) || null;
    if (!found) return { select: () => ({ lean: async () => null }), then: (cb) => Promise.resolve(null).then(cb) };
    const p = Promise.resolve(found);
    p.select = () => ({ lean: async () => ({ ...found }) });
    return p;
  };

  MarketplaceAnalyticsModel.find = () => ({
    lean: async () => [
      { service_id: itemId1, views: 40, wishlist_count: 8, purchase_count: 3, helpful_feedback: 5, not_relevant_feedback: 1 },
      { service_id: itemId2, views: 25, wishlist_count: 4, purchase_count: 2, helpful_feedback: 3, not_relevant_feedback: 0 },
    ],
  });
  FeedbackModel.find = () => ({
    select: () => ({
      lean: async () => [
        { resourceId: itemId1, action: "helpful", createdAt: new Date("2026-11-20T00:00:00Z") },
        { resourceId: itemId1, action: "save", createdAt: new Date("2026-11-21T00:00:00Z") },
        { resourceId: itemId2, action: "notRelevant", comment: "Need more physics labs", createdAt: new Date("2026-11-22T00:00:00Z") },
      ],
    }),
  });
  PurchaseModel.find = () => ({
    select: () => ({
      lean: async () => [{ partnerId: "PRT_INT", amount: 100, status: "completed", date: new Date("2026-11-21T00:00:00Z") }],
    }),
  });
  StepsModel.find = () => ({
    select: () => ({
      limit: () => ({
        lean: async () => [
          { _id: "st_1", name: "AP Biology Lab", description: "Genetics" },
          { _id: "st_2", name: "Digital SAT Prep", description: "SAT Math" },
        ],
      }),
    }),
  });
  SubscriptionModel.find = async () => [];

  const app = express();
  app.use(express.json());
  app.use("/api/marketplace", MarketplaceRouter);
  const srv = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = srv.address().port;

  try {
    await s3MarketplaceService.getMarketplaceDataset();

    const superTok = jwt.sign({ id: "super_1", role: "super-admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const adminTok = jwt.sign({ id: "admin_1", role: "admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const intPartnerTok = jwt.sign({ id: "p_int" }, process.env.JWT_SECRET_KEY, { expiresIn: "1h" });
    const extPartnerTok = jwt.sign({ id: "p_ext" }, process.env.JWT_SECRET_KEY, { expiresIn: "1h" });
    const studentTok = jwt.sign({ id: "stu_1" }, process.env.JWT_SECRET_KEY, { expiresIn: "1h" });

    // ── 1, 5, 9, 10, 11: Super Admin Overview + Role Auth + Filters + Pagination
    {
      // Unauthorized roles -> 401/403
      assert.strictEqual((await httpReq(port, "GET", "/api/marketplace/super-admin/overview")).status, 401);
      assert.strictEqual((await httpReq(port, "GET", "/api/marketplace/super-admin/overview", { headers: { Authorization: `Bearer ${adminTok}` } })).status, 403);

      const superRes = await httpReq(port, "GET", "/api/marketplace/super-admin/overview?page=2&limit=25", {
        headers: { Authorization: `Bearer ${superTok}` },
      });
      assert.strictEqual(superRes.status, 200);
      assert.strictEqual(superRes.body.data.totals.totalResources, 1002); // 1000 S3 + 2 DB
      assert.strictEqual(superRes.body.data.totals.internalPartners, 1);
      assert.strictEqual(superRes.body.data.totals.externalPartners, 1);
      assert.strictEqual(superRes.body.data.pagination.page, 2);
      assert.strictEqual(superRes.body.data.resources.length, 25);

      // Date & domain filtering
      const filteredRes = await httpReq(port, "GET", "/api/marketplace/super-admin/overview?domain=sat&source=mongodb", {
        headers: { Authorization: `Bearer ${superTok}` },
      });
      assert.strictEqual(filteredRes.status, 200);
      assert.strictEqual(filteredRes.body.data.totals.totalResources, 1);
      assert.strictEqual(filteredRes.body.data.resources[0].name, "Internal SAT Mentor");
      console.log("PASS 1,5,9,10,11 (Super Admin Overview, Auth, Filters, Pagination).");
    }

    // ── 2: Path Engine Admin Curation Insights ────────────────────────────
    {
      assert.strictEqual((await httpReq(port, "GET", "/api/marketplace/path-engine/curation", { headers: { Authorization: `Bearer ${studentTok}` } })).status, 401);
      const curRes = await httpReq(port, "GET", "/api/marketplace/path-engine/curation", {
        headers: { Authorization: `Bearer ${adminTok}` },
      });
      assert.strictEqual(curRes.status, 200);
      assert.ok(curRes.body.data.poorCoverageSubjects.some((s) => s.domain === "biology"));
      assert.ok(curRes.body.data.insufficientResourceSteps.some((s) => s.stepName === "AP Biology Lab"));
      console.log("PASS 2 (Path Engine Admin Curation Insights).");
    }

    // ── 3 & 4: Internal & External Partner Isolation ──────────────────────
    {
      const intRes = await httpReq(port, "GET", "/api/marketplace/partner-intelligence/performance", {
        headers: { Authorization: `Bearer ${intPartnerTok}` },
      });
      assert.strictEqual(intRes.status, 200);
      assert.strictEqual(intRes.body.data.partner.workflowType, "internal");
      assert.strictEqual(intRes.body.data.summary.totalListedResources, 1);
      assert.strictEqual(intRes.body.data.resources[0].name, "Internal SAT Mentor");

      const extRes = await httpReq(port, "GET", "/api/marketplace/partner-intelligence/performance", {
        headers: { Authorization: `Bearer ${extPartnerTok}` },
      });
      assert.strictEqual(extRes.status, 200);
      assert.strictEqual(extRes.body.data.partner.workflowType, "external");
      assert.strictEqual(extRes.body.data.summary.totalListedResources, 1);
      assert.strictEqual(extRes.body.data.resources[0].name, "External Physics Lab");

      // Cross-partner query blocked -> 403
      const crossRes = await httpReq(port, "GET", "/api/marketplace/partner-intelligence/performance?partnerId=PRT_EXT", {
        headers: { Authorization: `Bearer ${intPartnerTok}` },
      });
      assert.strictEqual(crossRes.status, 403);
      console.log("PASS 3-4 (Internal & External Partner Isolation).");
    }

    // ── 6, 7, 8: Resource Lifecycle Transitions, Approval/Rejection & History
    {
      // Partner cannot approve own resource -> 403
      const pApprove = await httpReq(port, "POST", `/api/marketplace/partner-intelligence/lifecycle/${itemId1}`, {
        headers: { Authorization: `Bearer ${intPartnerTok}` },
        body: { action: "approve" },
      });
      assert.strictEqual(pApprove.status, 403);

      // Partner cannot modify another partner's resource -> 403
      const pOther = await httpReq(port, "POST", `/api/marketplace/partner-intelligence/lifecycle/${itemId2}`, {
        headers: { Authorization: `Bearer ${intPartnerTok}` },
        body: { action: "deactivate" },
      });
      assert.strictEqual(pOther.status, 403);

      // Admin approves -> activates -> deactivates -> expires
      const approveRes = await httpReq(port, "POST", `/api/marketplace/admin/lifecycle/${itemId1}`, {
        headers: { Authorization: `Bearer ${adminTok}` },
        body: { action: "approve", comment: "Verified credentials" },
      });
      assert.strictEqual(approveRes.status, 200);
      assert.strictEqual(approveRes.body.data.status, "approved");

      const actRes = await httpReq(port, "POST", `/api/marketplace/admin/lifecycle/${itemId1}`, {
        headers: { Authorization: `Bearer ${adminTok}` },
        body: { action: "activate", expiresAt: "2027-12-31T00:00:00Z" },
      });
      assert.strictEqual(actRes.body.data.status, "active");

      // Invalid transition (active -> rejected directly) -> 400
      const badTrans = await httpReq(port, "POST", `/api/marketplace/admin/lifecycle/${itemId1}`, {
        headers: { Authorization: `Bearer ${adminTok}` },
        body: { action: "reject" },
      });
      assert.strictEqual(badTrans.status, 400);

      // Verification history check
      const histRes = await httpReq(port, "GET", `/api/marketplace/admin/verification-history/${itemId1}`, {
        headers: { Authorization: `Bearer ${adminTok}` },
      });
      assert.strictEqual(histRes.status, 200);
      assert.strictEqual(histRes.body.data.verificationHistory.length, 2);
      assert.strictEqual(histRes.body.data.verificationHistory[0].toStatus, "approved");
      console.log("PASS 6-8 (Lifecycle Transitions, Approval/Rejection & Verification History).");
    }

    // ── 12 & 13: Empty Datasets & DB/S3 Failure Resilience ────────────────
    {
      MarketplaceModel.find = () => { throw new Error("MongoDB offline"); };
      const prevKey = process.env.AWS_MARKETPLACE_FILE_KEY;
      process.env.AWS_MARKETPLACE_FILE_KEY = "MISSING_P6_FILE.xlsx";
      s3MarketplaceService.clearCache();

      const svc = new MarketplaceAdminIntelligenceService();
      const emptyOverview = await svc.getSuperAdminOverview({});
      assert.strictEqual(emptyOverview.totals.totalResources, 0);
      assert.strictEqual(emptyOverview.resources.length, 0);

      process.env.AWS_MARKETPLACE_FILE_KEY = prevKey;
      await s3MarketplaceService.getMarketplaceDataset();
      console.log("PASS 12-13 (Empty Dataset & Infrastructure Failure Resilience).");
    }

    // ── 14: Macro/Micro/Nano Restrictions Preserved ───────────────────────
    {
      const microRes = await httpReq(port, "POST", "/api/marketplace/recommendations/step", {
        headers: { Authorization: `Bearer ${studentTok}` },
        body: { email: "student@naavi.ai", stepId: itemId2, layer: "micro", step: { title: "SAT Prep", subject: "SAT" } },
      });
      assert.strictEqual(microRes.status, 200);
      assert.strictEqual(microRes.body.layerLocked, true);
      console.log("PASS 14 (Macro/Micro/Nano Restrictions Preserved).");
    }

    console.log("=== ALL P6 MARKETPLACE ADMIN & PARTNER INTELLIGENCE TESTS PASSED ===");
  } finally {
    srv.close();
    AdminUser.findById = origAdminFind;
    Partner.findById = origPartnerFindById;
    Partner.find = origPartnerFind;
    User.findById = origUserFind;
    MarketplaceModel.find = origMktFind;
    MarketplaceModel.findById = origMktFindById;
    MarketplaceAnalyticsModel.find = origAnalyticsFind;
    FeedbackModel.find = origFbFind;
    PurchaseModel.find = origPurchFind;
    StepsModel.find = origStepsFind;
    SubscriptionModel.find = origSubFind;
  }
}

runTests().catch((err) => {
  console.error("P6 TEST FAILED:", err);
  process.exit(1);
});
