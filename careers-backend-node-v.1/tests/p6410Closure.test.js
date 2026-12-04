const assert = require("assert");
const crypto = require("crypto");
const express = require("express");
const http = require("http");
const mongoose = require("mongoose");

const TEST_URI =
  process.env.P6410_TEST_MONGO_URI ||
  "mongodb://127.0.0.1:27019/naavi_p6410_int?directConnection=true";

process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || "test_student_jwt_p6410";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test_admin_jwt_p6410";
process.env.RAZORPAY_SECRET_KEY = process.env.RAZORPAY_SECRET_KEY || "test_rzp_secret_p6410";
process.env.RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "rzp_test_p6410";

const PaymentRouter = require("../routes/PaymentRouter");
const MarketplaceItem = require("../models/MarketplaceModel");
const MarketplaceAnalytics = require("../models/MarketplaceAnalyticsModel");
const MarketplaceEventBuffer = require("../models/MarketplaceEventBufferModel");
const MarketplaceAppliedEvent = require("../models/MarketplaceAppliedEventModel");
const Feedback = require("../models/FeedbackModel");
const Payment = require("../models/PaymentModel");
const Subscription = require("../models/SubscriptionModel");
const {
  buildPaymentPurchaseEventId,
  buildFeedbackEventId,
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
    Subscription.createIndexes(),
  ]);

  const app = express();
  app.use(express.json());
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
    console.log("\n=== Phase 6.4.10 Closure Test Suite (Isolated MongoDB 8.0 rs0) ===");

    delete process.env.NAAVI_EVENT_BUFFER_MODE;
    delete process.env.NAAVI_EVENT_WORKER_ENABLED;

    const item1 = await MarketplaceItem.create({
      role: "Courses",
      name: "P6410 Item A",
      layer: "micro",
      access: "Paid",
      cost: "400",
      partner_email: "pa@naavi.test",
      status: "active",
      step_id: new mongoose.Types.ObjectId(),
    });
    const item2 = await MarketplaceItem.create({
      role: "Courses",
      name: "P6410 Item B",
      layer: "micro",
      access: "Paid",
      cost: "600",
      partner_email: "pb@naavi.test",
      status: "active",
      step_id: new mongoose.Types.ObjectId(),
    });
    const sid1 = String(item1._id);
    const sid2 = String(item2._id);

    // 1. Automatic worker reconciliation on start() + periodic interval + non-overlap + safe shutdown
    await test("1. Worker auto-reconciles pending Payment/Feedback on start() & periodic timer without overlap", async () => {
      await Payment.create({
        userEmail: "auto1@naavi.test",
        productId: sid1,
        productName: item1.name,
        billingMethod: "lifetime",
        tier: "micro",
        planTier: "standard",
        amount: 400,
        status: "paid",
        razorpayPaymentId: "pay_auto_rec_1",
        resourceId: sid1,
        analyticsEventId: buildPaymentPurchaseEventId("razorpay", "pay_auto_rec_1"),
        analyticsEnqueueStatus: "pending",
      });
      const fb = new Feedback({
        studentEmail: "auto1@naavi.test",
        type: "marketplace",
        resourceId: sid1,
        action: "helpful",
        providerName: "PA",
      });
      fb.analyticsEventId = buildFeedbackEventId(fb._id, "helpful_feedback");
      fb.analyticsEnqueueStatus = "enqueue_failed";
      await fb.save();

      const worker = new MarketplaceEventWorker({
        workerId: "auto_rec_w1",
        pollIntervalMs: 60,
        reconcileIntervalMs: 120,
        shutdownTimeoutMs: 3000,
      });
      worker.start();

      // Calling reconcileOnce concurrently while running/starting should never overlap
      const [rA, rB] = await Promise.all([worker.reconcileOnce(), worker.reconcileOnce()]);
      assert.ok(rA.skipped || rB.skipped || (rA.recoveredPayments + rB.recoveredPayments) <= 1);

      await new Promise((r) => setTimeout(r, 400));
      const stopRes = await worker.stop();
      assert.strictEqual(stopRes.drained, true);
      assert.ok(worker.getStatus().reconcileRuns >= 1);

      const analytics = await MarketplaceAnalytics.findOne({ service_id: item1._id }).lean();
      assert.strictEqual(analytics.purchase_count, 1);
      assert.strictEqual(analytics.helpful_feedback, 1);
    });

    // 2. Worker restart discovers new pending records without re-applying already-applied ones
    await test("2. Worker restart discovers new pending record and does not double-apply prior records", async () => {
      await Payment.create({
        userEmail: "auto2@naavi.test",
        productId: sid1,
        productName: item1.name,
        billingMethod: "lifetime",
        tier: "micro",
        planTier: "standard",
        amount: 400,
        status: "paid",
        razorpayPaymentId: "pay_auto_rec_2",
        resourceId: sid1,
        analyticsEventId: buildPaymentPurchaseEventId("razorpay", "pay_auto_rec_2"),
        analyticsEnqueueStatus: "pending",
      });

      const restarted = new MarketplaceEventWorker({
        workerId: "auto_rec_w2",
        pollIntervalMs: 60,
        reconcileIntervalMs: 150,
      });
      restarted.start();
      await new Promise((r) => setTimeout(r, 350));
      await restarted.stop();

      const analytics = await MarketplaceAnalytics.findOne({ service_id: item1._id }).lean();
      assert.strictEqual(analytics.purchase_count, 2);
    });

    // 3. Multi-item payment: verification followed by repeated webhook delivery -> 1 increment per item
    await test("3. Multi-item payment: /marketplace-verify followed by repeated payment.captured webhooks increments each item once", async () => {
      const orderId = "order_multi_vf_wh";
      const payId = "pay_multi_vf_wh";
      await Payment.create({
        userEmail: "m1@naavi.test",
        productId: "naavi-marketplace",
        productName: "Multi Cart 1",
        billingMethod: "monthly",
        tier: "micro",
        planTier: "standard",
        amount: 1000,
        status: "pending",
        razorpayOrderId: orderId,
        resourceIds: [sid1, sid2],
      });

      const sig = crypto.createHmac("sha256", process.env.RAZORPAY_SECRET_KEY).update(`${orderId}|${payId}`).digest("hex");
      const vRes = await httpReq(port, "POST", "/api/payment/marketplace-verify", {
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
      assert.strictEqual(vRes.status, 200);

      const whPayload = {
        event: "payment.captured",
        payload: { payment: { entity: { id: payId, order_id: orderId, amount: 100000 } } },
      };
      const raw = JSON.stringify(whPayload);
      const whSig = crypto.createHmac("sha256", process.env.RAZORPAY_SECRET_KEY).update(raw).digest("hex");

      await marketplaceTransactionService.handleWebhook({ rawBody: raw, signature: whSig, eventId: "wh_m1_a", payload: whPayload });
      await marketplaceTransactionService.handleWebhook({ rawBody: raw, signature: whSig, eventId: "wh_m1_b", payload: whPayload });

      const [a1, a2] = await Promise.all([
        MarketplaceAnalytics.findOne({ service_id: item1._id }).lean(),
        MarketplaceAnalytics.findOne({ service_id: item2._id }).lean(),
      ]);
      assert.strictEqual(a1.purchase_count, 3);
      assert.strictEqual(a2.purchase_count, 1);
    });

    // 4. Multi-item payment: webhook delivery FIRST followed by verification -> 1 increment per item
    await test("4. Multi-item payment: payment.captured webhook FIRST followed by /marketplace-verify increments each item once", async () => {
      const orderId = "order_multi_wh_vf";
      const payId = "pay_multi_wh_vf";
      await Payment.create({
        userEmail: "m2@naavi.test",
        productId: "naavi-marketplace",
        productName: "Multi Cart 2",
        billingMethod: "monthly",
        tier: "micro",
        planTier: "standard",
        amount: 1000,
        status: "pending",
        razorpayOrderId: orderId,
        resourceIds: [sid1, sid2],
      });

      const whPayload = {
        event: "payment.captured",
        payload: { payment: { entity: { id: payId, order_id: orderId, amount: 100000 } } },
      };
      const raw = JSON.stringify(whPayload);
      const whSig = crypto.createHmac("sha256", process.env.RAZORPAY_SECRET_KEY).update(raw).digest("hex");
      await marketplaceTransactionService.handleWebhook({ rawBody: raw, signature: whSig, eventId: "wh_m2_a", payload: whPayload });

      const sig = crypto.createHmac("sha256", process.env.RAZORPAY_SECRET_KEY).update(`${orderId}|${payId}`).digest("hex");
      const vRes = await httpReq(port, "POST", "/api/payment/marketplace-verify", {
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
      assert.strictEqual(vRes.status, 200);

      // Repeated webhook AFTER worker/inline applied
      await marketplaceTransactionService.handleWebhook({ rawBody: raw, signature: whSig, eventId: "wh_m2_b", payload: whPayload });

      const [a1, a2] = await Promise.all([
        MarketplaceAnalytics.findOne({ service_id: item1._id }).lean(),
        MarketplaceAnalytics.findOne({ service_id: item2._id }).lean(),
      ]);
      assert.strictEqual(a1.purchase_count, 4);
      assert.strictEqual(a2.purchase_count, 2);
    });

    // 5. Invalid webhook signature & payment.failed create zero purchase analytics
    await test("5. Invalid webhook signature and payment.failed event create zero purchase analytics", async () => {
      const orderId = "order_multi_fail";
      const payId = "pay_multi_fail";
      await Payment.create({
        userEmail: "m3@naavi.test",
        productId: "naavi-marketplace",
        productName: "Failed Multi Cart",
        billingMethod: "monthly",
        tier: "micro",
        planTier: "standard",
        amount: 1000,
        status: "pending",
        razorpayOrderId: orderId,
        resourceIds: [sid1, sid2],
      });

      const failPayload = {
        event: "payment.failed",
        payload: { payment: { entity: { id: payId, order_id: orderId, error_description: "Bank declined" } } },
      };
      const raw = JSON.stringify(failPayload);
      const validSig = crypto.createHmac("sha256", process.env.RAZORPAY_SECRET_KEY).update(raw).digest("hex");

      // Invalid signature rejected
      await assert.rejects(
        () =>
          marketplaceTransactionService.handleWebhook({
            rawBody: raw,
            signature: "bad_wh_sig",
            eventId: "wh_bad_sig",
            payload: failPayload,
          }),
        /Invalid webhook signature/i
      );

      // Valid payment.failed webhook creates no purchase events
      await marketplaceTransactionService.handleWebhook({
        rawBody: raw,
        signature: validSig,
        eventId: "wh_fail_ok",
        payload: failPayload,
      });

      const [a1, a2] = await Promise.all([
        MarketplaceAnalytics.findOne({ service_id: item1._id }).lean(),
        MarketplaceAnalytics.findOne({ service_id: item2._id }).lean(),
      ]);
      assert.strictEqual(a1.purchase_count, 4);
      assert.strictEqual(a2.purchase_count, 2);
    });

    console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    server.close();
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
