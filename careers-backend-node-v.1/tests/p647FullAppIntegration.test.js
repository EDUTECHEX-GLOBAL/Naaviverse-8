const assert = require("assert");
const axios = require("axios");
const crypto = require("crypto");
const express = require("express");
const http = require("http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const TEST_URI =
  process.env.P647_TEST_MONGO_URI ||
  "mongodb://127.0.0.1:27019/naavi_p647_full_int?directConnection=true";

process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || "test_student_jwt_p647";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test_admin_jwt_p647";
process.env.RAZORPAY_SECRET_KEY = process.env.RAZORPAY_SECRET_KEY || "test_rzp_secret_p647";
process.env.RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "rzp_test_p647";

const MarketplaceRouter = require("../routes/MarketplaceRouter");
const FeedbackRouter = require("../routes/FeedbackRouter");
const MarketplaceItem = require("../models/MarketplaceModel");
const MarketplaceAnalytics = require("../models/MarketplaceAnalyticsModel");
const MarketplaceEventBuffer = require("../models/MarketplaceEventBufferModel");
const MarketplaceAppliedEvent = require("../models/MarketplaceAppliedEventModel");
const MarketplaceAnalyticsHistory = require("../models/MarketplaceAnalyticsHistoryModel");
const Payment = require("../models/PaymentModel");
const Subscription = require("../models/SubscriptionModel");
const AdminUser = require("../Admin/models/AdminUserModel");
const {
  claimEvent,
  processClaimedEvent,
} = require("../services/MarketplaceEventBufferService");
const { marketplaceAdminIntelligenceService } = require("../services/MarketplaceAdminIntelligenceService");
const { marketplaceTransactionService } = require("../services/MarketplaceTransactionService");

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
          ...(payload
            ? {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(payload),
              }
            : {}),
          ...headers,
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(data) });
          } catch (_) {
            resolve({ status: res.statusCode, body: data });
          }
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runTests() {
  if (/mongodb\+srv/i.test(TEST_URI) || /cluster0\.o9lpe/i.test(TEST_URI)) {
    throw new Error("Refusing to run integration tests against Atlas production URI");
  }

  await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 10000 });
  await mongoose.connection.db.dropDatabase();

  await Promise.all([
    MarketplaceItem.createIndexes(),
    MarketplaceAnalytics.createIndexes(),
    MarketplaceEventBuffer.createIndexes(),
    MarketplaceAppliedEvent.createIndexes(),
    MarketplaceAnalyticsHistory.createIndexes(),
    Payment.createIndexes(),
    Subscription.createIndexes(),
  ]);

  const origAdminFindById = AdminUser.findById;
  AdminUser.findById = async (id) =>
    id === "admin_p647" ? { _id: "admin_p647", role: "admin" } : null;

  const origGetRazorpay = marketplaceTransactionService._getRazorpayClient;
  marketplaceTransactionService._getRazorpayClient = () => ({
    payments: {
      refund: async () => ({ id: "rfnd_p647_mock_001" }),
    },
  });

  const origAxiosPost = axios.post;
  axios.post = async (url, data, cfg) => {
    if (String(url).includes("marketplace-feedback") || String(url).includes("/feedback")) {
      return { status: 200, data: { status: true, mocked: true } };
    }
    return origAxiosPost.call(axios, url, data, cfg);
  };

  const adminToken = jwt.sign(
    { id: "admin_p647", role: "admin" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
  const studentToken = jwt.sign(
    { id: "stu_p647", role: "student", email: "student_p647@test.com" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  const app = express();
  app.use(express.json());
  app.use("/api/marketplace", MarketplaceRouter);
  app.use("/api/feedback", FeedbackRouter);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = server.address().port;

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  ✅ ${name}`);
      passed += 1;
    } catch (err) {
      console.error(`  ❌ ${name}:`, err);
      failed += 1;
    }
  }

  try {
    console.log("\n=== Phase 6.4.7 Full Application Integration Suite (Isolated MongoDB 8.0 rs0) ===");

    const partnerEmail = "partner_p647@test.com";
    const canonicalItem = await MarketplaceItem.create({
      role: "Courses",
      name: "P647 Canonical AI Course",
      layer: "micro",
      access: "Paid",
      cost: "1999",
      partner_email: partnerEmail,
      partner_id: "PARTNER-P647",
      status: "active",
      step_id: new mongoose.Types.ObjectId(),
    });
    const serviceId = String(canonicalItem._id);

    // Seed uncertain historical record linked to canonicalItem — must NEVER affect live metrics
    const uncertainCandidateId = new mongoose.Types.ObjectId();
    await MarketplaceAnalyticsHistory.create({
      service_id: uncertainCandidateId,
      linkedCanonicalId: canonicalItem._id,
      uncertaintyClass: "POSSIBLE_DUPLICATE_ACTIVITY",
      partner_email: partnerEmail,
      views: 900,
      clicks: 300,
      purchase_count: 85,
      refund_count: 10,
    });

    // Flow 1: Student views a marketplace item (buffered + worker applied)
    await test("1. Student views a marketplace item (buffered + worker applied, score updated, history excluded)", async () => {
      const res = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: {
          service_id: serviceId,
          action: "view",
          idempotencyKey: "p647-flow1-view-1",
          actorId: "student_p647@test.com",
        },
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.status, true);
      assert.strictEqual(res.body.data.status, "APPLIED");
      const analytics = await MarketplaceAnalytics.findOne({ service_id: canonicalItem._id }).lean();
      assert.strictEqual(analytics.views, 1);
      assert.ok(analytics.marketplace_score > 0);
    });

    // Flow 2: Student saves/favorites and submits marketplace feedback
    await test("2. Student saves/wishlists (buffered) and submits marketplace feedback (direct writer)", async () => {
      const saveRes = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: {
          service_id: serviceId,
          action: "wishlist",
          idempotencyKey: "p647-flow2-save-1",
          actorId: "student_p647@test.com",
        },
      });
      assert.strictEqual(saveRes.status, 200);
      assert.strictEqual(saveRes.body.data.status, "APPLIED");

      const fbRes = await httpReq(port, "POST", "/api/feedback", {
        body: {
          studentEmail: "student_p647@test.com",
          type: "marketplace",
          marketplaceItemId: serviceId,
          action: "helpful",
          providerName: "Partner P647",
        },
      });
      assert.strictEqual(fbRes.status, 200);
      assert.strictEqual(fbRes.body.status, true);

      await new Promise((r) => setTimeout(r, 250));
      const analytics = await MarketplaceAnalytics.findOne({ service_id: canonicalItem._id }).lean();
      assert.strictEqual(analytics.wishlist_count, 1);
      assert.strictEqual(analytics.helpful_feedback, 1);

      // Direct writer bypasses applied_events
      const appliedCount = await MarketplaceAppliedEvent.countDocuments({ serviceId });
      assert.strictEqual(appliedCount, 2, "Only the 2 buffered events should be in applied_events");
    });

    // Flow 3 & 4: Student enrolls/purchases + payment success vs failure
    let paidPaymentId = null;
    await test("3 & 4. Student purchase payment verification (invalid signature fails cleanly; valid signature activates & tracks purchase)", async () => {
      const payment = await Payment.create({
        userEmail: "student_p647@test.com",
        productId: serviceId,
        productName: canonicalItem.name,
        billingMethod: "lifetime",
        tier: "micro",
        planTier: "standard",
        amount: 1999,
        currency: "INR",
        status: "pending",
        razorpayOrderId: "order_p647_001",
        resourceId: serviceId,
        commissionStatus: "pending",
      });
      paidPaymentId = payment._id;

      await assert.rejects(
        () =>
          marketplaceTransactionService.verifyMarketplacePayment({
            razorpay_order_id: "order_p647_001",
            razorpay_payment_id: "pay_p647_fail",
            razorpay_signature: "invalid_sig",
          }),
        /Invalid payment signature/i
      );
      let analytics = await MarketplaceAnalytics.findOne({ service_id: canonicalItem._id }).lean();
      assert.strictEqual(analytics.purchase_count, 0);

      const validSig = crypto
        .createHmac("sha256", process.env.RAZORPAY_SECRET_KEY)
        .update("order_p647_001|pay_p647_ok")
        .digest("hex");
      const verified = await marketplaceTransactionService.verifyMarketplacePayment({
        razorpay_order_id: "order_p647_001",
        razorpay_payment_id: "pay_p647_ok",
        razorpay_signature: validSig,
      });
      assert.strictEqual(verified.alreadyProcessed, false);
      assert.strictEqual(verified.payment.status, "paid");

      await new Promise((r) => setTimeout(r, 250));
      analytics = await MarketplaceAnalytics.findOne({ service_id: canonicalItem._id }).lean();
      assert.strictEqual(analytics.purchase_count, 1);

      const verifiedAgain = await marketplaceTransactionService.verifyMarketplacePayment({
        razorpay_order_id: "order_p647_001",
        razorpay_payment_id: "pay_p647_ok",
        razorpay_signature: validSig,
      });
      assert.strictEqual(verifiedAgain.alreadyProcessed, true);
      await new Promise((r) => setTimeout(r, 150));
      analytics = await MarketplaceAnalytics.findOne({ service_id: canonicalItem._id }).lean();
      assert.strictEqual(analytics.purchase_count, 1);
    });

    // Flow 5: Refund / cancellation
    await test("5. Refund transitions payment status cleanly without inflating purchase_count", async () => {
      const refunded = await marketplaceTransactionService.processRefund({
        paymentId: paidPaymentId,
        reason: "Student requested refund",
      });
      assert.strictEqual(refunded.status, "refunded");
      assert.strictEqual(refunded.commissionStatus, "reversed");
      const analytics = await MarketplaceAnalytics.findOne({ service_id: canonicalItem._id }).lean();
      assert.strictEqual(analytics.purchase_count, 1);
    });

    // Flow 6: Partner views marketplace performance dashboard
    await test("6. Partner dashboard reads live canonical analytics and excludes historical uncertain records", async () => {
      const perf = await marketplaceAdminIntelligenceService.getPartnerPerformance({
        email: partnerEmail,
        partnerId: "PARTNER-P647",
      });
      assert.strictEqual(perf.summary.totalListedResources, 1);
      assert.strictEqual(perf.summary.recommendationImpressions, 1, "Historical 900 views must NOT be included");
      assert.strictEqual(perf.summary.enrollments, 1, "Historical 85 purchases must NOT be included");
    });

    // Flow 7: Admin views marketplace analytics & score breakdown
    await test("7. Admin score breakdown and rankings reflect live analytics only", async () => {
      const res = await httpReq(
        port,
        "GET",
        `/api/marketplace/admin/score-breakdown/${serviceId}`
      );
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.status, true);
      assert.strictEqual(res.body.data.analytics.views, 1);
      assert.strictEqual(res.body.data.analytics.purchase_count, 1);
    });

    // Flow 8: Super-admin views marketplace overview (live vs historical separated)
    await test("8. Super-admin overview separates live analytics from historical uncertain summary", async () => {
      const overview = await marketplaceAdminIntelligenceService.getSuperAdminOverview();
      assert.strictEqual(overview.totals.totalSaves, 1);
      assert.strictEqual(overview.sourcePerformance.internal_db.totalEnrollments, 1);
      assert.strictEqual(overview.historicalAnalyticsSummary.totalPreservedRecords, 1);
      assert.strictEqual(overview.historicalAnalyticsSummary.excludedFromLiveScoring, true);
      assert.strictEqual(
        overview.historicalAnalyticsSummary.countsByUncertaintyClass.POSSIBLE_DUPLICATE_ACTIVITY,
        1
      );
    });

    // Flow 9: Historical analytics endpoint authorization
    await test("9. Historical analytics endpoint enforces admin authorization (401/403/200)", async () => {
      const unauth = await httpReq(port, "GET", "/api/marketplace/admin/analytics/historical");
      assert.strictEqual(unauth.status, 401);

      const stu = await httpReq(port, "GET", "/api/marketplace/admin/analytics/historical", {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(stu.status, 403);

      const adm = await httpReq(port, "GET", "/api/marketplace/admin/analytics/historical", {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(adm.status, 200);
      assert.strictEqual(adm.body.status, true);
      assert.strictEqual(adm.body.data.excludedFromLiveScoring, true);
      assert.strictEqual(adm.body.data.totalRecords, 1);
      assert.strictEqual(adm.body.data.records.length, 1);
    });

    // Flow 10: Duplicate/retry request handling (buffered idempotent vs legacy unbuffered gap + asyncBuffer)
    await test("10. Retry handling: buffered key is idempotent (200), conflict returns 409, unkeyed legacy doubles, asyncBuffer queues PENDING", async () => {
      const dupRes = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: {
          service_id: serviceId,
          action: "view",
          idempotencyKey: "p647-flow1-view-1",
          actorId: "student_p647@test.com",
        },
      });
      assert.strictEqual(dupRes.status, 200);
      assert.strictEqual(dupRes.body.duplicate, true);
      assert.strictEqual(dupRes.body.code, "DUPLICATE_EVENT_ID");

      const conflictRes = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: {
          service_id: serviceId,
          action: "click",
          idempotencyKey: "p647-flow1-view-1",
          actorId: "student_p647@test.com",
        },
      });
      assert.strictEqual(conflictRes.status, 409);
      assert.strictEqual(conflictRes.body.code, "IDEMPOTENCY_CONFLICT");

      const asyncRes = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: {
          service_id: serviceId,
          action: "click",
          idempotencyKey: "p647-flow10-async-1",
          asyncBuffer: true,
        },
      });
      assert.strictEqual(asyncRes.status, 202);
      assert.strictEqual(asyncRes.body.buffered, true);
      const pendingDoc = await MarketplaceEventBuffer.findOne({ eventId: "p647-flow10-async-1" }).lean();
      assert.strictEqual(pendingDoc.status, "PENDING");

      const claimed = await claimEvent({ eventId: "p647-flow10-async-1", workerId: "p647-worker" });
      assert.ok(claimed);
      const processed = await processClaimedEvent(claimed);
      assert.strictEqual(processed.status, "APPLIED");

      const legacy1 = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: serviceId, action: "click" },
      });
      const legacy2 = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: serviceId, action: "click" },
      });
      assert.strictEqual(legacy1.status, 200);
      assert.strictEqual(legacy2.status, 200);
      assert.strictEqual(legacy2.body.data.clicks, 3);
    });

    console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    AdminUser.findById = origAdminFindById;
    marketplaceTransactionService._getRazorpayClient = origGetRazorpay;
    axios.post = origAxiosPost;
    server.close();
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
