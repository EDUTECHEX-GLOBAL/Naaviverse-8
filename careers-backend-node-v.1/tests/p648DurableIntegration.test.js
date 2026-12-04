const assert = require("assert");
const axios = require("axios");
const crypto = require("crypto");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const TEST_URI =
  process.env.P648_TEST_MONGO_URI ||
  "mongodb://127.0.0.1:27019/naavi_p648_int?directConnection=true";

process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || "test_student_jwt_p648";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test_admin_jwt_p648";
process.env.RAZORPAY_SECRET_KEY = process.env.RAZORPAY_SECRET_KEY || "test_rzp_secret_p648";
process.env.RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "rzp_test_p648";

const MarketplaceRouter = require("../routes/MarketplaceRouter");
const FeedbackRouter = require("../routes/FeedbackRouter");
const PaymentRouter = require("../routes/PaymentRouter");
const MarketplaceItem = require("../models/MarketplaceModel");
const MarketplaceAnalytics = require("../models/MarketplaceAnalyticsModel");
const MarketplaceEventBuffer = require("../models/MarketplaceEventBufferModel");
const MarketplaceAppliedEvent = require("../models/MarketplaceAppliedEventModel");
const MarketplaceAnalyticsHistory = require("../models/MarketplaceAnalyticsHistoryModel");
const Feedback = require("../models/FeedbackModel");
const Payment = require("../models/PaymentModel");
const Subscription = require("../models/SubscriptionModel");
const AdminUser = require("../Admin/models/AdminUserModel");
const { attachAnalyticsToItems } = require("../services/MarketplaceRankingService");
const {
  buildPaymentPurchaseEventId,
  enqueueAnalyticsEvent,
  claimEvent,
  processClaimedEvent,
  reconcileFailedEnqueues,
} = require("../services/MarketplaceEventBufferService");
const { MarketplaceEventWorker } = require("../services/MarketplaceEventWorker");
const { marketplaceTransactionService } = require("../services/MarketplaceTransactionService");
const { marketplaceAdminIntelligenceService } = require("../services/MarketplaceAdminIntelligenceService");
const http = require("http");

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
    Feedback.createIndexes(),
    Payment.createIndexes(),
    Subscription.createIndexes(),
  ]);

  const origAdminFindById = AdminUser.findById;
  AdminUser.findById = async (id) =>
    id === "admin_p648" ? { _id: "admin_p648", email: "admin@naavi.test", role: "admin" } : null;

  const origGetRazorpay = marketplaceTransactionService._getRazorpayClient;
  marketplaceTransactionService._getRazorpayClient = () => ({
    payments: {
      refund: async () => ({ id: "rfnd_p648_001" }),
    },
  });

  const origAxiosPost = axios.post;
  axios.post = async (url, data, cfg) => {
    if (String(url).includes("marketplace-feedback")) {
      return { status: 200, data: { status: true, mocked: true } };
    }
    return origAxiosPost.call(axios, url, data, cfg);
  };

  const adminToken = jwt.sign(
    { id: "admin_p648", role: "admin", email: "admin@naavi.test" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  const app = express();
  app.use(express.json());
  app.use("/api/marketplace", MarketplaceRouter);
  app.use("/api/feedback", FeedbackRouter);
  app.use("/api/payment", PaymentRouter);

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
    console.log("\n=== Phase 6.4.8 Durable Analytics & Worker Integration Suite (MongoDB 8.0 rs0) ===");

    delete process.env.NAAVI_EVENT_BUFFER_MODE;
    delete process.env.NAAVI_EVENT_WORKER_ENABLED;

    const partnerEmail = "partner_p648@test.com";
    const item = await MarketplaceItem.create({
      role: "Courses",
      name: "P648 Durable Course",
      layer: "micro",
      access: "Paid",
      cost: "999",
      partner_email: partnerEmail,
      status: "active",
      step_id: new mongoose.Types.ObjectId(),
    });
    const serviceId = String(item._id);

    // Seed historical uncertain record (must remain excluded throughout)
    await MarketplaceAnalyticsHistory.create({
      service_id: new mongoose.Types.ObjectId(),
      linkedCanonicalId: item._id,
      uncertaintyClass: "POSSIBLE_DUPLICATE_ACTIVITY",
      partner_email: partnerEmail,
      views: 500,
      purchase_count: 42,
    });

    // 1 & 2. Feedback creation enqueues exactly one event; retry does not double-increment
    await test("1 & 2. Feedback creation enqueues 1 durable event and retry does not double-count", async () => {
      const r1 = await httpReq(port, "POST", "/api/feedback", {
        body: {
          studentEmail: "stu_p648@test.com",
          type: "marketplace",
          marketplaceItemId: serviceId,
          action: "helpful",
          providerName: "Partner P648",
        },
      });
      assert.strictEqual(r1.status, 200);

      const r2 = await httpReq(port, "POST", "/api/feedback", {
        body: {
          studentEmail: "stu_p648@test.com",
          type: "marketplace",
          marketplaceItemId: serviceId,
          action: "helpful",
          providerName: "Partner P648",
        },
      });
      assert.strictEqual(r2.status, 200);
      assert.strictEqual(r2.body.duplicate, true);

      const fbDocs = await Feedback.find({ studentEmail: "stu_p648@test.com", resourceId: serviceId }).lean();
      assert.strictEqual(fbDocs.length, 1);
      assert.strictEqual(fbDocs[0].analyticsEnqueueStatus, "enqueued");
      assert.strictEqual(fbDocs[0].analyticsEventId, `feedback:${fbDocs[0]._id}:helpful_feedback`);

      const analytics = await MarketplaceAnalytics.findOne({ service_id: item._id }).lean();
      assert.strictEqual(analytics.helpful_feedback, 1);
    });

    // 3, 4, 5. Payment verification + webhook + PaymentRouter share canonical idempotency identity
    await test("3, 4 & 5. Tx verification, webhook, and PaymentRouter share payment:razorpay:<id>:purchase", async () => {
      const orderId = "order_p648_shared";
      const payId = "pay_p648_shared";
      await Payment.create({
        userEmail: "stu_p648@test.com",
        productId: serviceId,
        productName: item.name,
        billingMethod: "lifetime",
        tier: "micro",
        planTier: "standard",
        amount: 999,
        status: "pending",
        razorpayOrderId: orderId,
        resourceId: serviceId,
        commissionStatus: "pending",
      });

      const sig = crypto
        .createHmac("sha256", process.env.RAZORPAY_SECRET_KEY)
        .update(`${orderId}|${payId}`)
        .digest("hex");

      // A. MarketplaceTransactionService.verifyMarketplacePayment
      const verified = await marketplaceTransactionService.verifyMarketplacePayment({
        razorpay_order_id: orderId,
        razorpay_payment_id: payId,
        razorpay_signature: sig,
      });
      assert.strictEqual(verified.payment.analyticsEventId, buildPaymentPurchaseEventId("razorpay", payId));

      // B. Repeated webhook delivery for same payment
      const whPayload1 = {
        event: "payment.captured",
        payload: { payment: { entity: { id: payId, order_id: orderId, amount: 99900 } } },
      };
      const raw1 = JSON.stringify(whPayload1);
      const whSig1 = crypto.createHmac("sha256", process.env.RAZORPAY_SECRET_KEY).update(raw1).digest("hex");
      await marketplaceTransactionService.handleWebhook({ rawBody: raw1, signature: whSig1, eventId: "wh_1", payload: whPayload1 });
      await marketplaceTransactionService.handleWebhook({ rawBody: raw1, signature: whSig1, eventId: "wh_2", payload: whPayload1 });

      // C. PaymentRouter /marketplace-verify for same razorpay_payment_id
      const prRes = await httpReq(port, "POST", "/api/payment/marketplace-verify", {
        body: {
          razorpay_order_id: orderId,
          razorpay_payment_id: payId,
          razorpay_signature: sig,
          items: [{ _id: serviceId, name: item.name, layer: "micro" }],
        },
      });
      assert.strictEqual(prRes.status, 200);

      const analytics = await MarketplaceAnalytics.findOne({ service_id: item._id }).lean();
      assert.strictEqual(analytics.purchase_count, 1, "Purchase count must increment exactly once");
    });

    // 6. Invalid payment signature creates no purchase event
    await test("6. Invalid payment signature creates no purchase event", async () => {
      const orderId = "order_p648_bad";
      const payId = "pay_p648_bad";
      await Payment.create({
        userEmail: "stu_p648@test.com",
        productId: serviceId,
        productName: item.name,
        billingMethod: "lifetime",
        tier: "micro",
        planTier: "standard",
        amount: 999,
        status: "pending",
        razorpayOrderId: orderId,
        resourceId: serviceId,
      });

      const badRes = await httpReq(port, "POST", "/api/payment/marketplace-verify", {
        body: {
          razorpay_order_id: orderId,
          razorpay_payment_id: payId,
          razorpay_signature: "wrong_sig",
          items: [{ _id: serviceId, name: item.name, layer: "micro" }],
        },
      });
      assert.strictEqual(badRes.status, 400);
      const ev = await MarketplaceEventBuffer.findOne({
        eventId: buildPaymentPurchaseEventId("razorpay", payId),
      }).lean();
      assert.strictEqual(ev, null);
    });

    // 7. Failed enqueue is recoverable via reconcileFailedEnqueues
    await test("7. Failed enqueue records enqueue_failed and reconciles cleanly without loss", async () => {
      const failPay = await Payment.create({
        userEmail: "stu_p648@test.com",
        productId: serviceId,
        productName: item.name,
        billingMethod: "lifetime",
        tier: "micro",
        planTier: "standard",
        amount: 999,
        status: "paid",
        razorpayOrderId: "order_p648_rec",
        razorpayPaymentId: "pay_p648_rec",
        resourceId: serviceId,
        analyticsEventId: buildPaymentPurchaseEventId("razorpay", "pay_p648_rec"),
        analyticsEnqueueStatus: "enqueue_failed",
        analyticsEnqueueError: "Simulated transient enqueue failure",
      });

      const rec = await reconcileFailedEnqueues();
      assert.strictEqual(rec.recoveredPayments, 1);

      const updatedPay = await Payment.findById(failPay._id).lean();
      assert.strictEqual(updatedPay.analyticsEnqueueStatus, "enqueued");

      const worker = new MarketplaceEventWorker({ workerId: "p648_rec_worker" });
      await worker.runOnce();

      const analytics = await MarketplaceAnalytics.findOne({ service_id: item._id }).lean();
      assert.strictEqual(analytics.purchase_count, 2);
    });

    // 8, 9, 10, 11, 12, 13. Background worker lifecycle: pending, backoff retry, lease recovery, fencing, concurrency, shutdown/restart
    await test("8-13. Worker processes pending, retries backoff, recovers expired lease, rejects stale fencing, prevents concurrent dupes, and shuts down/restarts cleanly", async () => {
      // 8. Pending
      await enqueueAnalyticsEvent({ idempotencyKey: "p648-w-pending", serviceId, action: "view" });
      const w1 = new MarketplaceEventWorker({ workerId: "w1", pollIntervalMs: 50, concurrency: 2, leaseMs: 300, maxAttempts: 3 });
      const res1 = await w1.runOnce();
      assert.strictEqual(res1.applied, 1);

      // 9. Backoff retry: force a FAILED event with future nextRetryAt
      await enqueueAnalyticsEvent({ idempotencyKey: "p648-w-backoff", serviceId, action: "view" });
      const cFail = await claimEvent({ eventId: "p648-w-backoff", workerId: "w_fail" });
      await assert.rejects(
        () =>
          processClaimedEvent(cFail, {
            nowMs: Date.now(),
            abortHook: async (stage) => {
              if (stage === "AFTER_ANALYTICS_MUTATION") throw new Error("Transient failure");
            },
          })
      );
      await MarketplaceEventBuffer.updateOne(
        { eventId: "p648-w-backoff" },
        { $set: { nextRetryAt: Date.now() + 200 } }
      );
      // Immediately running worker should NOT claim before nextRetryAt
      const immediate = await w1.runOnce();
      assert.strictEqual(immediate.claimed, 0);
      await new Promise((r) => setTimeout(r, 250));
      const afterBackoff = await w1.runOnce();
      assert.strictEqual(afterBackoff.applied, 1);

      // 10 & 11. Expired lease recovery + stale fencing rejection
      const t0 = Date.now();
      await enqueueAnalyticsEvent({ idempotencyKey: "p648-w-lease", serviceId, action: "view" });
      const oldClaim = await claimEvent({ eventId: "p648-w-lease", workerId: "stale_w", nowMs: t0, leaseMs: 100 });
      await new Promise((r) => setTimeout(r, 140));
      const w2 = new MarketplaceEventWorker({ workerId: "w2", leaseMs: 5000 });
      const recRes = await w2.runOnce();
      assert.strictEqual(recRes.applied, 1);
      await assert.rejects(() => processClaimedEvent(oldClaim, { nowMs: Date.now() }), /STALE_WORKER_FENCING_REJECTED/);

      // 12. Concurrent workers cannot apply same event twice
      await enqueueAnalyticsEvent({ idempotencyKey: "p648-w-conc", serviceId, action: "view" });
      const [cw1, cw2] = await Promise.all([
        new MarketplaceEventWorker({ workerId: "conc1" }).runOnce(),
        new MarketplaceEventWorker({ workerId: "conc2" }).runOnce(),
      ]);
      assert.strictEqual(cw1.applied + cw2.applied, 1);

      // 13. Shutdown and restart do not lose or double-apply events
      const liveWorker = new MarketplaceEventWorker({ workerId: "live_w", pollIntervalMs: 50, concurrency: 1 });
      liveWorker.start();
      await enqueueAnalyticsEvent({ idempotencyKey: "p648-w-restart-1", serviceId, action: "view" });
      await new Promise((r) => setTimeout(r, 120));
      const stopResult = await liveWorker.stop();
      assert.strictEqual(stopResult.drained, true);
      await enqueueAnalyticsEvent({ idempotencyKey: "p648-w-restart-2", serviceId, action: "view" });
      const restartedWorker = new MarketplaceEventWorker({ workerId: "restarted_w", pollIntervalMs: 50 });
      await restartedWorker.runOnce();

      const analytics = await MarketplaceAnalytics.findOne({ service_id: item._id }).lean();
      assert.strictEqual(analytics.views, 6);
    });

    // 14, 15, 16. Dead-letter inspection, replay, already-applied guard, payload conflict
    await test("14, 15 & 16. Dead-letter inspect & replay, already-applied 409, and payload conflict 409", async () => {
      // Exhaust attempts on bad serviceId to create PERMANENTLY_FAILED
      await enqueueAnalyticsEvent({
        idempotencyKey: "p648-dlq-1",
        serviceId: new mongoose.Types.ObjectId().toString(),
        action: "view",
      });
      for (let i = 0; i < 3; i++) {
        const c = await claimEvent({ eventId: "p648-dlq-1", workerId: "dlq_w", nowMs: Date.now() + 5000 * (i + 1) });
        if (c) {
          await processClaimedEvent(c, { nowMs: Date.now() + 5000 * (i + 1), maxAttempts: 3 }).catch(() => {});
        }
      }

      const listRes = await httpReq(port, "GET", "/api/marketplace/admin/analytics/dead-letter", {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(listRes.status, 200);
      assert.strictEqual(listRes.body.data.total, 1);
      assert.strictEqual(listRes.body.data.events[0].eventId, "p648-dlq-1");

      // Replay with reason (preserve eventId & payload, record audit trail)
      const replayRes = await httpReq(port, "POST", "/api/marketplace/admin/analytics/dead-letter/p648-dlq-1/replay", {
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { reason: "Investigated missing item; replaying for verification" },
      });
      assert.strictEqual(replayRes.status, 200);
      assert.strictEqual(replayRes.body.data.status, "PENDING");
      assert.strictEqual(replayRes.body.data.replayHistory.length, 1);
      assert.strictEqual(replayRes.body.data.replayHistory[0].replayedByEmail, "admin@naavi.test");

      // 15. Replaying an already-applied event returns 409 ALREADY_APPLIED and does not change analytics
      const beforeViews = (await MarketplaceAnalytics.findOne({ service_id: item._id }).lean()).views;
      await MarketplaceEventBuffer.updateOne({ eventId: "p648-w-pending" }, { $set: { status: "PERMANENTLY_FAILED" } });
      const alreadyRes = await httpReq(port, "POST", "/api/marketplace/admin/analytics/dead-letter/p648-w-pending/replay", {
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { reason: "Duplicate replay attempt" },
      });
      assert.strictEqual(alreadyRes.status, 409);
      assert.strictEqual(alreadyRes.body.code, "ALREADY_APPLIED");
      const afterViews = (await MarketplaceAnalytics.findOne({ service_id: item._id }).lean()).views;
      assert.strictEqual(afterViews, beforeViews);

      // 16. Payload conflict returns 409 and does not mutate original event
      const conflictRes = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: serviceId, action: "click", idempotencyKey: "p648-w-pending" },
      });
      assert.strictEqual(conflictRes.status, 409);
      assert.strictEqual(conflictRes.body.code, "IDEMPOTENCY_CONFLICT");
    });

    // 17 & 18. Historical exclusion + refund/cancellation unchanged
    await test("17 & 18. Historical analytics remain excluded and refund behavior is unchanged", async () => {
      const ranked = await attachAnalyticsToItems([item.toObject()]);
      assert.strictEqual(ranked[0].analytics.views, 6);
      assert.strictEqual(ranked[0].purchase_count, 2);

      const perf = await marketplaceAdminIntelligenceService.getPartnerPerformance({
        email: partnerEmail,
        partnerId: "P648",
      });
      assert.strictEqual(perf.summary.recommendationImpressions, 6);
      assert.strictEqual(perf.summary.enrollments, 2);

      const paid = await Payment.findOne({ razorpayPaymentId: "pay_p648_shared" });
      const refunded = await marketplaceTransactionService.processRefund({
        paymentId: paid._id,
        reason: "P648 refund check",
      });
      assert.strictEqual(refunded.status, "refunded");
      assert.strictEqual(refunded.commissionStatus, "reversed");
      const analytics = await MarketplaceAnalytics.findOne({ service_id: item._id }).lean();
      assert.strictEqual(analytics.purchase_count, 2);
    });

    // 19. Buffer-only mode enabled + worker disabled: zero direct-write fallback
    await test("19. Buffer-only mode with worker disabled queues 202 PENDING without direct-write fallback", async () => {
      process.env.NAAVI_EVENT_BUFFER_MODE = "true";
      delete process.env.NAAVI_EVENT_WORKER_ENABLED;

      const beforeClicks = (await MarketplaceAnalytics.findOne({ service_id: item._id }).lean()).clicks || 0;
      const res = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: serviceId, action: "click" }, // even without client key!
      });
      assert.strictEqual(res.status, 202);
      assert.strictEqual(res.body.buffered, true);
      assert.strictEqual(res.body.data.status, "PENDING");

      const afterClicks = (await MarketplaceAnalytics.findOne({ service_id: item._id }).lean()).clicks || 0;
      assert.strictEqual(afterClicks, beforeClicks, "Direct write must NOT occur when buffer-only mode is enabled");

      delete process.env.NAAVI_EVENT_BUFFER_MODE;
    });

    console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    delete process.env.NAAVI_EVENT_BUFFER_MODE;
    delete process.env.NAAVI_EVENT_WORKER_ENABLED;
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
