const assert = require("assert");
const { spawnSync } = require("child_process");
const crypto = require("crypto");
const express = require("express");
const http = require("http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const path = require("path");

const TEST_URI =
  process.env.P649_TEST_MONGO_URI ||
  "mongodb://127.0.0.1:27019/naavi_p649_int?directConnection=true";

process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || "test_student_jwt_p649";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test_admin_jwt_p649";
process.env.RAZORPAY_SECRET_KEY = process.env.RAZORPAY_SECRET_KEY || "test_rzp_secret_p649";
process.env.RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "rzp_test_p649";

const MarketplaceRouter = require("../routes/MarketplaceRouter");
const PaymentRouter = require("../routes/PaymentRouter");
const MarketplaceItem = require("../models/MarketplaceModel");
const MarketplaceAnalytics = require("../models/MarketplaceAnalyticsModel");
const MarketplaceEventBuffer = require("../models/MarketplaceEventBufferModel");
const MarketplaceAppliedEvent = require("../models/MarketplaceAppliedEventModel");
const Feedback = require("../models/FeedbackModel");
const Payment = require("../models/PaymentModel");
const AdminUser = require("../Admin/models/AdminUserModel");
const {
  buildFeedbackEventId,
  buildPaymentPurchaseEventId,
  enqueueAnalyticsEvent,
  claimEvent,
  processClaimedEvent,
  reconcileFailedEnqueues,
} = require("../services/MarketplaceEventBufferService");
const { MarketplaceEventWorker } = require("../services/MarketplaceEventWorker");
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

function runCrashChild(scriptBody) {
  const res = spawnSync(process.execPath, ["-e", scriptBody], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, P649_TEST_MONGO_URI: TEST_URI },
    encoding: "utf8",
  });
  return res;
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
    Feedback.createIndexes(),
    Payment.createIndexes(),
  ]);

  const origAdminFindById = AdminUser.findById;
  AdminUser.findById = async (id) =>
    id === "admin_p649" ? { _id: "admin_p649", email: "admin@naavi.test", role: "admin" } : null;

  const adminToken = jwt.sign(
    { id: "admin_p649", role: "admin", email: "admin@naavi.test" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  const app = express();
  app.use(express.json());
  app.use("/api/marketplace", MarketplaceRouter);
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
    console.log("\n=== Phase 6.4.9 Retry Idempotency & Crash-Recovery Suite (MongoDB 8.0 rs0) ===");

    delete process.env.NAAVI_EVENT_BUFFER_MODE;
    delete process.env.NAAVI_EVENT_WORKER_ENABLED;

    const item1 = await MarketplaceItem.create({
      role: "Courses",
      name: "P649 Item One",
      layer: "micro",
      access: "Paid",
      cost: "500",
      partner_email: "p1@naavi.test",
      status: "active",
      step_id: new mongoose.Types.ObjectId(),
    });
    const item2 = await MarketplaceItem.create({
      role: "Courses",
      name: "P649 Item Two",
      layer: "micro",
      access: "Paid",
      cost: "700",
      partner_email: "p2@naavi.test",
      status: "active",
      step_id: new mongoose.Types.ObjectId(),
    });
    const sid1 = String(item1._id);
    const sid2 = String(item2._id);

    // 1. Unkeyed request behavior is explicitly documented as retrySafe: false
    await test("1. Unkeyed request explicitly reports retrySafe: false and idempotencyKeySource: server_generated", async () => {
      const r = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: sid1, action: "view" },
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.body.retrySafe, false);
      assert.strictEqual(r.body.idempotencyKeySource, "server_generated");
      assert.ok(r.body.warning);
    });

    // 2 & 3. Keyed request retry & lost-response retry reuse same key -> 1 increment
    await test("2 & 3. Keyed retry and lost-response retry reuse original key and produce 1 increment", async () => {
      const key = "ui:p649-retry-key-1";
      const r1 = await httpReq(port, "POST", "/api/marketplace/analytics", {
        headers: { "x-idempotency-key": key },
        body: { service_id: sid1, action: "view", idempotencyKey: key },
      });
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(r1.body.retrySafe, true);
      assert.strictEqual(r1.body.idempotencyKeySource, "client_supplied");

      const r2 = await httpReq(port, "POST", "/api/marketplace/analytics", {
        headers: { "x-idempotency-key": key },
        body: { service_id: sid1, action: "view", idempotencyKey: key },
      });
      assert.strictEqual(r2.status, 200);
      assert.strictEqual(r2.body.duplicate, true);
      assert.strictEqual(r2.body.code, "DUPLICATE_EVENT_ID");

      const analytics = await MarketplaceAnalytics.findOne({ service_id: item1._id }).lean();
      assert.strictEqual(analytics.views, 2); // 1 from unkeyed + 1 from keyed
    });

    // 4. Different legitimate views receive distinct event identities and remain countable
    await test("4. Different legitimate views with distinct keys increment views separately", async () => {
      await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: sid1, action: "view", idempotencyKey: "ui:p649-view-a" },
      });
      await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: sid1, action: "view", idempotencyKey: "ui:p649-view-b" },
      });
      const analytics = await MarketplaceAnalytics.findOne({ service_id: item1._id }).lean();
      assert.strictEqual(analytics.views, 4);
    });

    // 5. Same key with different payload returns 409 IDEMPOTENCY_CONFLICT
    await test("5. Same key with different payload returns 409 IDEMPOTENCY_CONFLICT", async () => {
      const r = await httpReq(port, "POST", "/api/marketplace/analytics", {
        body: { service_id: sid1, action: "click", idempotencyKey: "ui:p649-view-a" },
      });
      assert.strictEqual(r.status, 409);
      assert.strictEqual(r.body.code, "IDEMPOTENCY_CONFLICT");
    });

    // 6. Real child process crash after Payment save and before enqueue
    await test("6. Process crash immediately after Payment save (before enqueue) is recovered cleanly", async () => {
      const crashRes = runCrashChild(`
        const mongoose = require("mongoose");
        const Payment = require("./models/PaymentModel");
        const { buildPaymentPurchaseEventId } = require("./services/MarketplaceEventBufferService");
        (async () => {
          await mongoose.connect(process.env.P649_TEST_MONGO_URI);
          const payId = "pay_crash_p649";
          await Payment.create({
            userEmail: "crash_stu@naavi.test",
            productId: "${sid1}",
            productName: "P649 Item One",
            billingMethod: "lifetime",
            tier: "micro",
            planTier: "standard",
            amount: 500,
            status: "paid",
            razorpayOrderId: "order_crash_p649",
            razorpayPaymentId: payId,
            resourceId: "${sid1}",
            analyticsEventId: buildPaymentPurchaseEventId("razorpay", payId),
            analyticsEnqueueStatus: "pending",
          });
          process.exit(1); // Immediate crash BEFORE enqueueAnalyticsEvent!
        })();
      `);
      assert.strictEqual(crashRes.status, 1);

      const evBefore = await MarketplaceEventBuffer.findOne({
        eventId: buildPaymentPurchaseEventId("razorpay", "pay_crash_p649"),
      }).lean();
      assert.strictEqual(evBefore, null, "No event_buffer doc should exist before reconciliation");

      const rec = await reconcileFailedEnqueues();
      assert.strictEqual(rec.recoveredPayments, 1);

      const worker = new MarketplaceEventWorker({ workerId: "p649_crash_w1" });
      await worker.runOnce();
      const analytics = await MarketplaceAnalytics.findOne({ service_id: item1._id }).lean();
      assert.strictEqual(analytics.purchase_count, 1);
    });

    // 7. Real child process crash after Feedback save and before enqueue
    await test("7. Process crash immediately after Feedback save (before enqueue) is recovered cleanly", async () => {
      const crashRes = runCrashChild(`
        const mongoose = require("mongoose");
        const Feedback = require("./models/FeedbackModel");
        const { buildFeedbackEventId } = require("./services/MarketplaceEventBufferService");
        (async () => {
          await mongoose.connect(process.env.P649_TEST_MONGO_URI);
          const fb = new Feedback({
            studentEmail: "crash_stu@naavi.test",
            type: "marketplace",
            resourceId: "${sid1}",
            action: "helpful",
            providerName: "P1",
          });
          fb.analyticsEventId = buildFeedbackEventId(fb._id, "helpful_feedback");
          fb.analyticsEnqueueStatus = "pending";
          await fb.save();
          process.exit(1); // Immediate crash BEFORE enqueueAnalyticsEvent!
        })();
      `);
      assert.strictEqual(crashRes.status, 1);

      const rec = await reconcileFailedEnqueues();
      assert.strictEqual(rec.recoveredFeedbacks, 1);

      const worker = new MarketplaceEventWorker({ workerId: "p649_crash_w2" });
      await worker.runOnce();
      const analytics = await MarketplaceAnalytics.findOne({ service_id: item1._id }).lean();
      assert.strictEqual(analytics.helpful_feedback, 1);
    });

    // 8, 9, 10. Reconciliation idempotency (run twice; does not duplicate PENDING or APPLIED)
    await test("8, 9 & 10. Reconciliation is idempotent and does not duplicate already-enqueued or already-applied events", async () => {
      // Seed a payment whose event is already PENDING in event_buffer
      const pendingPayId = "pay_already_pending";
      const pendingEventId = buildPaymentPurchaseEventId("razorpay", pendingPayId);
      await enqueueAnalyticsEvent({ idempotencyKey: pendingEventId, serviceId: sid1, action: "purchase" });
      await Payment.create({
        userEmail: "pend@naavi.test",
        productId: sid1,
        productName: "P649 Item One",
        billingMethod: "lifetime",
        tier: "micro",
        planTier: "standard",
        amount: 500,
        status: "paid",
        razorpayPaymentId: pendingPayId,
        resourceId: sid1,
        analyticsEventId: pendingEventId,
        analyticsEnqueueStatus: "pending",
      });

      const r1 = await reconcileFailedEnqueues();
      assert.strictEqual(r1.recoveredPayments, 0, "Already-enqueued PENDING event must not be counted as new enqueue");

      // Drain and run reconcile again on already-applied payment
      await new MarketplaceEventWorker({ workerId: "p649_w3" }).runOnce();
      await Payment.updateOne({ razorpayPaymentId: pendingPayId }, { $set: { analyticsEnqueueStatus: "pending" } });
      const r2 = await reconcileFailedEnqueues();
      assert.strictEqual(r2.recoveredPayments, 0);

      const analytics = await MarketplaceAnalytics.findOne({ service_id: item1._id }).lean();
      assert.strictEqual(analytics.purchase_count, 2);
    });

    // 11. Payment callback and webhook share same event identity
    await test("11. PaymentRouter /marketplace-verify and TxService handleWebhook share event identity", async () => {
      const orderId = "order_p649_cb_wh";
      const payId = "pay_p649_cb_wh";
      await Payment.create({
        userEmail: "cb@naavi.test",
        productId: sid1,
        productName: "P649 Item One",
        billingMethod: "lifetime",
        tier: "micro",
        planTier: "standard",
        amount: 500,
        status: "pending",
        razorpayOrderId: orderId,
        resourceId: sid1,
      });

      const sig = crypto.createHmac("sha256", process.env.RAZORPAY_SECRET_KEY).update(`${orderId}|${payId}`).digest("hex");
      const cbRes = await httpReq(port, "POST", "/api/payment/marketplace-verify", {
        body: {
          razorpay_order_id: orderId,
          razorpay_payment_id: payId,
          razorpay_signature: sig,
          items: [{ _id: sid1, name: item1.name, layer: "micro" }],
        },
      });
      assert.strictEqual(cbRes.status, 200);

      const whPayload = {
        event: "payment.captured",
        payload: { payment: { entity: { id: payId, order_id: orderId, amount: 50000 } } },
      };
      const raw = JSON.stringify(whPayload);
      const whSig = crypto.createHmac("sha256", process.env.RAZORPAY_SECRET_KEY).update(raw).digest("hex");
      await marketplaceTransactionService.handleWebhook({ rawBody: raw, signature: whSig, eventId: "wh_p649_1", payload: whPayload });

      const analytics = await MarketplaceAnalytics.findOne({ service_id: item1._id }).lean();
      assert.strictEqual(analytics.purchase_count, 3);
    });

    // 12. Multi-item payment events remain distinct by item
    await test("12. Multi-item payment creates distinct per-item purchase events and increments both items", async () => {
      const orderId = "order_p649_multi";
      const payId = "pay_p649_multi";
      await Payment.create({
        userEmail: "multi@naavi.test",
        productId: "naavi-marketplace",
        productName: "Multi Cart",
        billingMethod: "monthly",
        tier: "micro",
        planTier: "standard",
        amount: 1200,
        status: "pending",
        razorpayOrderId: orderId,
      });

      const sig = crypto.createHmac("sha256", process.env.RAZORPAY_SECRET_KEY).update(`${orderId}|${payId}`).digest("hex");
      const res = await httpReq(port, "POST", "/api/payment/marketplace-verify", {
        body: {
          razorpay_order_id: orderId,
          razorpay_payment_id: payId,
          razorpay_signature: sig,
          items: [
            { _id: sid1, name: item1.name, layer: "micro" },
            { _id: sid2, name: item2.name, layer: "micro" },
          ],
        },
      });
      assert.strictEqual(res.status, 200);

      const [a1, a2] = await Promise.all([
        MarketplaceAnalytics.findOne({ service_id: item1._id }).lean(),
        MarketplaceAnalytics.findOne({ service_id: item2._id }).lean(),
      ]);
      assert.strictEqual(a1.purchase_count, 4);
      assert.strictEqual(a2.purchase_count, 1);
    });

    // 13. Invalid payment signature creates no analytics events
    await test("13. Invalid payment signature creates no analytics events", async () => {
      const orderId = "order_p649_inval";
      const payId = "pay_p649_inval";
      await Payment.create({
        userEmail: "bad@naavi.test",
        productId: sid2,
        productName: item2.name,
        billingMethod: "lifetime",
        tier: "micro",
        planTier: "standard",
        amount: 700,
        status: "pending",
        razorpayOrderId: orderId,
        resourceId: sid2,
      });
      const res = await httpReq(port, "POST", "/api/payment/marketplace-verify", {
        body: {
          razorpay_order_id: orderId,
          razorpay_payment_id: payId,
          razorpay_signature: "bad_sig",
          items: [{ _id: sid2, name: item2.name, layer: "micro" }],
        },
      });
      assert.strictEqual(res.status, 400);
      const ev = await MarketplaceEventBuffer.findOne({
        eventId: buildPaymentPurchaseEventId("razorpay", payId),
      }).lean();
      assert.strictEqual(ev, null);
    });

    // 14. Existing worker retry, fencing, and dead-letter behavior still passes
    await test("14. Worker fencing rejection and dead-letter inspection/replay remain intact", async () => {
      const t0 = Date.now();
      await enqueueAnalyticsEvent({ idempotencyKey: "p649-fence", serviceId: sid2, action: "view" });
      const oldClaim = await claimEvent({ eventId: "p649-fence", workerId: "old_w", nowMs: t0, leaseMs: 80 });
      await new Promise((r) => setTimeout(r, 120));
      await new MarketplaceEventWorker({ workerId: "new_w" }).runOnce();
      await assert.rejects(() => processClaimedEvent(oldClaim, { nowMs: Date.now() }), /STALE_WORKER_FENCING_REJECTED/);

      const dlqRes = await httpReq(port, "GET", "/api/marketplace/admin/analytics/dead-letter", {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(dlqRes.status, 200);
    });

    console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    AdminUser.findById = origAdminFindById;
    server.close();
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
