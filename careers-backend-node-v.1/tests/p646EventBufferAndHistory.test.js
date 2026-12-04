const assert = require("assert");
const express = require("express");
const http = require("http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const TEST_URI = process.env.P646_TEST_MONGO_URI || "mongodb://127.0.0.1:27019/naavi_p646_int?directConnection=true";
process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || "test_student_jwt_p646";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test_admin_jwt_p646";

const MarketplaceRouter = require("../routes/MarketplaceRouter");
const MarketplaceItem = require("../models/MarketplaceModel");
const MarketplaceAnalytics = require("../models/MarketplaceAnalyticsModel");
const MarketplaceEventBuffer = require("../models/MarketplaceEventBufferModel");
const MarketplaceAppliedEvent = require("../models/MarketplaceAppliedEventModel");
const MarketplaceAnalyticsHistory = require("../models/MarketplaceAnalyticsHistoryModel");
const Payment = require("../models/PaymentModel");
const Subscription = require("../models/SubscriptionModel");
const AdminUser = require("../Admin/models/AdminUserModel");
const { attachAnalyticsToItems } = require("../services/MarketplaceRankingService");
const {
  enqueueAnalyticsEvent,
  claimEvent,
  processClaimedEvent,
} = require("../services/MarketplaceEventBufferService");
const { marketplaceAdminIntelligenceService } = require("../services/MarketplaceAdminIntelligenceService");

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
  if (/mongodb\+srv/i.test(TEST_URI) || /cluster0\.o9lpe/i.test(TEST_URI)) {
    throw new Error("Refusing to run integration tests against Atlas production URI");
  }

  await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 10000 });
  await mongoose.connection.db.dropDatabase();

  // Ensure indexes on real isolated MongoDB 8.0
  await Promise.all([
    MarketplaceAnalytics.createIndexes(),
    MarketplaceEventBuffer.createIndexes(),
    MarketplaceAppliedEvent.createIndexes(),
    MarketplaceAnalyticsHistory.createIndexes(),
  ]);

  const origAdminFindById = AdminUser.findById;
  AdminUser.findById = async (id) => (id === "admin_p646" ? { _id: "admin_p646", role: "admin" } : null);
  const adminToken = jwt.sign({ id: "admin_p646", role: "admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  const studentToken = jwt.sign({ id: "stu_p646", role: "student" }, process.env.JWT_SECRET, { expiresIn: "1h" });

  const app = express();
  app.use(express.json());
  app.use("/api/marketplace", MarketplaceRouter);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = server.address().port;

  let passed = 0;
  const test = async (name, fn) => {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  };

  console.log("\n=== Phase 6.4.6 Real MongoDB 8.0 Integration Test Suite ===");

  try {
    const canItem = await MarketplaceItem.create({
      name: "Canonical SAT Prep",
      role: "vendor",
      category: "vendor",
      layer: "micro",
      access: "Paid",
      cost: "49",
      goal: "SAT preparation",
      partner_email: "partner@naavi.test",
      status: "active",
    });

    await test("1. Existing analytics writer/reader backward compatibility (no idempotencyKey)", async () => {
      const r = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: String(canItem._id), action: "view" },
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.body.status, true);
      assert.strictEqual(r.body.data.views, 1);
    });

    await test("2. Buffered analytics write with idempotencyKey & duplicate rejection", async () => {
      const r1 = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: String(canItem._id), action: "click", idempotencyKey: "idem_p646_1", actorId: "stu_1" },
      });
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(r1.body.data.status, "APPLIED");

      const r2 = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: String(canItem._id), action: "click", idempotencyKey: "idem_p646_1", actorId: "stu_1" },
      });
      assert.strictEqual(r2.status, 200);
      assert.strictEqual(r2.body.duplicate, true);
      assert.strictEqual(r2.body.code, "DUPLICATE_EVENT_ID");

      const live = await MarketplaceAnalytics.findOne({ service_id: canItem._id }).lean();
      assert.strictEqual(live.clicks, 1);
    });

    await test("3. Same idempotencyKey with different payload returns HTTP 409 IDEMPOTENCY_CONFLICT", async () => {
      const r = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: String(canItem._id), action: "purchase", idempotencyKey: "idem_p646_1", actorId: "stu_1" },
      });
      assert.strictEqual(r.status, 409);
      assert.strictEqual(r.body.code, "IDEMPOTENCY_CONFLICT");
    });

    await test("4. Concurrent workers claiming the same buffered event: only 1 wins", async () => {
      const enq = await enqueueAnalyticsEvent({
        idempotencyKey: "idem_concurrent_1",
        serviceId: String(canItem._id),
        action: "view",
        actorId: "stu_2",
      });
      assert.strictEqual(enq.accepted, true);
      const [c1, c2] = await Promise.all([
        claimEvent({ eventId: "idem_concurrent_1", workerId: "wA" }),
        claimEvent({ eventId: "idem_concurrent_1", workerId: "wB" }),
      ]);
      const winners = [c1, c2].filter(Boolean);
      assert.strictEqual(winners.length, 1);
      await processClaimedEvent(winners[0]);
      const live = await MarketplaceAnalytics.findOne({ service_id: canItem._id }).lean();
      assert.strictEqual(live.views, 2);
    });

    await test("5. Worker lease expiry and stale-worker fencing rejection inside real transaction", async () => {
      const t0 = Date.now();
      await enqueueAnalyticsEvent({
        idempotencyKey: "idem_lease_1",
        serviceId: String(canItem._id),
        action: "view",
      });
      const oldClaim = await claimEvent({ eventId: "idem_lease_1", workerId: "old_w", nowMs: t0, leaseMs: 200 });
      const newClaim = await claimEvent({ eventId: "idem_lease_1", workerId: "new_w", nowMs: t0 + 500, leaseMs: 5000 });
      assert.ok(newClaim && newClaim.fencingToken === oldClaim.fencingToken + 1);
      await assert.rejects(
        () => processClaimedEvent(oldClaim, { nowMs: t0 + 600 }),
        /STALE_WORKER_FENCING_REJECTED/
      );
      await processClaimedEvent(newClaim, { nowMs: t0 + 700 });
      const live = await MarketplaceAnalytics.findOne({ service_id: canItem._id }).lean();
      assert.strictEqual(live.views, 3);
    });

    await test("6. Transaction abort after analytics mutation rolls back cleanly and recovers without double-counting", async () => {
      const t0 = Date.now();
      await enqueueAnalyticsEvent({
        idempotencyKey: "idem_abort_1",
        serviceId: String(canItem._id),
        action: "view",
        value: 5,
      });
      const c1 = await claimEvent({ eventId: "idem_abort_1", workerId: "w1", nowMs: t0, leaseMs: 5000 });
      await assert.rejects(
        () =>
          processClaimedEvent(c1, {
            nowMs: t0,
            abortHook: async (stage) => {
              if (stage === "AFTER_ANALYTICS_MUTATION") throw new Error("INJECTED_TX_ABORT");
            },
          }),
        /INJECTED_TX_ABORT/
      );
      // Verify rolled back (views still 3, applied_events has no idem_abort_1)
      assert.strictEqual((await MarketplaceAnalytics.findOne({ service_id: canItem._id }).lean()).views, 3);
      assert.strictEqual(await MarketplaceAppliedEvent.findOne({ eventId: "idem_abort_1" }), null);

      const c2 = await claimEvent({ eventId: "idem_abort_1", workerId: "w2", nowMs: t0 + 1000, leaseMs: 5000 });
      await processClaimedEvent(c2, { nowMs: t0 + 1000 });
      assert.strictEqual((await MarketplaceAnalytics.findOne({ service_id: canItem._id }).lean()).views, 8);
    });

    await test("7. Historical uncertain records excluded from live ranking and exposed only via admin endpoint", async () => {
      await MarketplaceAnalyticsHistory.create({
        service_id: new mongoose.Types.ObjectId(),
        linkedCanonicalId: canItem._id,
        uncertaintyClass: "POSSIBLE_DUPLICATE_ACTIVITY",
        views: 999,
        purchase_count: 88,
      });

      const ranked = await attachAnalyticsToItems([canItem.toObject()]);
      assert.strictEqual(ranked[0].purchase_count, 0); // 88 historical purchases NOT merged into live ranking!

      const unauth = await httpReq(port, "GET", "/api/marketplace/admin/analytics/historical");
      assert.strictEqual(unauth.status, 401);
      const nonAdmin = await httpReq(port, "GET", "/api/marketplace/admin/analytics/historical", {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.strictEqual(nonAdmin.status, 403);
      const adm = await httpReq(port, "GET", "/api/marketplace/admin/analytics/historical", {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(adm.status, 200);
      assert.strictEqual(adm.body.data.excludedFromLiveScoring, true);
      assert.strictEqual(adm.body.data.totalRecords, 1);
      assert.strictEqual(adm.body.data.records[0].views, 999);
    });

    await test("8. Partner performance & payment/subscription compatibility with canonical IDs", async () => {
      await Payment.create({
        userEmail: "stu@naavi.test",
        productId: String(canItem._id),
        productName: canItem.name,
        billingMethod: "monthly",
        planTier: "standard",
        amount: 49,
        status: "paid",
      });
      await Subscription.create({
        userEmail: "stu@naavi.test",
        productId: String(canItem._id),
        productName: canItem.name,
        tier: "micro",
        billingMethod: "monthly",
        status: "active",
      });

      const partnerPerf = await marketplaceAdminIntelligenceService.getPartnerPerformance({
        email: "partner@naavi.test",
        partnerId: "p_1",
      });
      assert.strictEqual(partnerPerf.summary.enrollments, 0); // 88 historical purchases excluded!
      assert.strictEqual(partnerPerf.summary.recommendationImpressions, 8); // only live canonical views
    });

    console.log(`\n=== Results: ${passed} passed, 0 failed ===\n`);
  } finally {
    AdminUser.findById = origAdminFindById;
    server.close();
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error("Test failure:", err);
  process.exit(1);
});
