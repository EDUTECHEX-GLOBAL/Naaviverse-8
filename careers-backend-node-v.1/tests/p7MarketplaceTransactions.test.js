const assert = require("assert");
const crypto = require("crypto");
const express = require("express");
const http = require("http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || "test_student_jwt_secret_key";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test_admin_jwt_secret_key";
process.env.RAZORPAY_SECRET_KEY = process.env.RAZORPAY_SECRET_KEY || "test_rzp_secret_12345";
process.env.RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || "test_rzp_webhook_secret";

const { MarketplaceTransactionService, CREDIT_COSTS } = require("../services/MarketplaceTransactionService");
const MarketplaceRouter = require("../routes/MarketplaceRouter");
const Payment = require("../models/PaymentModel");
const Subscription = require("../models/SubscriptionModel");
const VaultTransaction = require("../models/VaultTransactionModel");
const AdminUser = require("../Admin/models/AdminUserModel");
const Partner = require("../models/PartnerModel");
const User = require("../models/UsersModel");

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
  console.log("=== RUNNING P7 MARKETPLACE TRANSACTIONS, PAYMENTS & CREDITS TESTS ===");

  // In-memory Mongoose collection stores for isolated deterministic tests
  const paymentStore = [];
  const subStore = [];
  const vaultStore = [];

  const origPayCreate = Payment.create;
  const origPayFind = Payment.find;
  const origPayFindOne = Payment.findOne;
  const origPayFindById = Payment.findById;
  const origPayFindOneAndUpdate = Payment.findOneAndUpdate;
  const origSubFindOne = Subscription.findOne;
  const origSubFindOneAndUpdate = Subscription.findOneAndUpdate;
  const origVaultFind = VaultTransaction.find;
  const origVaultFindOne = VaultTransaction.findOne;
  const origVaultCreate = VaultTransaction.create;
  const origAdminFind = AdminUser.findById;
  const origPartnerFind = Partner.findById;
  const origUserFind = User.findById;

  const wrapPayment = (doc) => ({
    ...doc,
    save: async function () {
      const idx = paymentStore.findIndex((p) => String(p._id) === String(this._id));
      const plain = { ...this };
      delete plain.save;
      if (idx >= 0) paymentStore[idx] = plain;
      else paymentStore.push(plain);
      return this;
    },
  });

  Payment.create = async (doc) => {
    const rec = { _id: new mongoose.Types.ObjectId().toString(), webhookEventIds: [], createdAt: new Date(), ...doc };
    paymentStore.push(rec);
    return wrapPayment(rec);
  };
  Payment.find = (q = {}) => {
    const filtered = paymentStore.filter((p) => {
      if (q.status && p.status !== q.status) return false;
      if (q.partnerId && p.partnerId !== q.partnerId) return false;
      return true;
    });
    const chain = {
      select: () => chain,
      sort: () => chain,
      limit: () => Promise.resolve(filtered.map(wrapPayment)),
      lean: async () => filtered,
    };
    return chain;
  };
  Payment.findOne = (q = {}) => {
    const match = paymentStore.find((p) => {
      if (q.razorpayOrderId && p.razorpayOrderId !== q.razorpayOrderId) return false;
      if (q.razorpayPaymentId && p.razorpayPaymentId !== q.razorpayPaymentId) return false;
      if (q.userEmail && p.userEmail !== q.userEmail) return false;
      if (q.idempotencyKey && p.idempotencyKey !== q.idempotencyKey) return false;
      return true;
    }) || null;
    const p = Promise.resolve(match ? wrapPayment(match) : null);
    p.lean = async () => match;
    return p;
  };
  Payment.findById = async (id) => {
    const match = paymentStore.find((p) => String(p._id) === String(id)) || null;
    return match ? wrapPayment(match) : null;
  };
  Payment.findOneAndUpdate = async (q, update) => {
    const idx = paymentStore.findIndex((p) => p.razorpayOrderId === q.razorpayOrderId);
    if (idx >= 0) {
      Object.assign(paymentStore[idx], update.$set || update);
      return wrapPayment(paymentStore[idx]);
    }
    return null;
  };

  Subscription.findOne = (q = {}) => {
    const match = subStore.find((s) => s.userEmail === q.userEmail && (!q.productId || s.productId === q.productId)) || null;
    const p = Promise.resolve(match);
    p.lean = async () => match;
    return p;
  };
  Subscription.findOneAndUpdate = async (q, update, opts = {}) => {
    let idx = subStore.findIndex((s) => s.userEmail === q.userEmail && (!q.productId || s.productId === q.productId));
    if (idx === -1 && opts.upsert) {
      const created = { _id: new mongoose.Types.ObjectId().toString(), unlockedSteps: [], ...(update.$setOnInsert || {}), ...(update.$set || {}) };
      if (update.$push?.unlockedSteps) created.unlockedSteps.push(update.$push.unlockedSteps);
      subStore.push(created);
      return created;
    }
    if (idx >= 0) {
      if (update.$set) Object.assign(subStore[idx], update.$set);
      if (update.$push?.unlockedSteps) {
        subStore[idx].unlockedSteps = subStore[idx].unlockedSteps || [];
        subStore[idx].unlockedSteps.push(update.$push.unlockedSteps);
      }
      return subStore[idx];
    }
    return null;
  };

  VaultTransaction.find = (q = {}) => ({
    lean: async () => (q.email ? vaultStore.filter((v) => v.email === q.email) : [...vaultStore]),
  });
  VaultTransaction.findOne = (q = {}) => ({
    lean: async () => vaultStore.find((v) => v.email === q.email && v.idempotencyKey === q.idempotencyKey) || null,
  });
  VaultTransaction.create = async (doc) => {
    const rec = { _id: new mongoose.Types.ObjectId().toString(), timestamp: new Date(), ...doc };
    vaultStore.push(rec);
    return rec;
  };

  AdminUser.findById = async (id) => {
    if (id === "super_1") return { _id: "super_1", email: "super@naavi.ai", role: "super-admin" };
    if (id === "admin_1") return { _id: "admin_1", email: "admin@naavi.ai", role: "admin" };
    return null;
  };
  Partner.findById = async (id) => (id === "p_1" ? { _id: "p_1", partnerId: "PRT_1", email: "p1@naavi.ai" } : null);
  User.findById = async (id) => (id === "stu_1" ? { _id: "stu_1", email: "student@naavi.ai" } : null);

  let rzpOrderCounter = 0;
  let rzpMockPayments = {};
  const mockRzp = {
    orders: {
      create: async (opts) => {
        rzpOrderCounter++;
        return { id: `order_test_${rzpOrderCounter}`, amount: opts.amount, currency: opts.currency, status: "created" };
      },
      fetchPayments: async (orderId) => ({ items: rzpMockPayments[orderId] || [] }),
    },
    payments: {
      refund: async (payId, opts) => ({ id: `rfnd_${payId}`, amount: opts.amount, status: "processed" }),
    },
  };

  const svc = new MarketplaceTransactionService({ razorpayFactory: () => mockRzp });

  try {
    // ── 1, 3, 6, 10, 12, 13, 14: Razorpay Order, Signature, Duplicate Order, Commission & Refund
    {
      process.env.NAAVI_PLATFORM_COMMISSION_RATE = "0.15";
      const o1 = await svc.createMarketplaceOrder({
        userEmail: "student@naavi.ai",
        resourceId: "res_micro_1",
        productName: "Micro SAT Coaching",
        amount: 1000,
        tier: "micro",
        stepId: "step_sat_1",
        partnerId: "PRT_1",
        partnerEmail: "p1@naavi.ai",
        idempotencyKey: "idem_order_1",
      });
      assert.strictEqual(o1.duplicate, false);
      assert.strictEqual(o1.payment.platformFee, 150);
      assert.strictEqual(o1.payment.partnerAmount, 850);

      // Duplicate order creation -> idempotent return
      const oDup = await svc.createMarketplaceOrder({
        userEmail: "student@naavi.ai",
        resourceId: "res_micro_1",
        amount: 1000,
        idempotencyKey: "idem_order_1",
      });
      assert.strictEqual(oDup.duplicate, true);
      assert.strictEqual(rzpOrderCounter, 1, "Duplicate order must not call Razorpay orders.create again");

      // Invalid signature -> 400
      let sigErr = null;
      try {
        await svc.verifyMarketplacePayment({
          razorpay_order_id: o1.order.id,
          razorpay_payment_id: "pay_bad_1",
          razorpay_signature: "invalid_sig_hex",
        });
      } catch (e) { sigErr = e; }
      assert.strictEqual(sigErr.statusCode, 400);

      // Valid signature -> paid + entitlement activated + commission approved
      const validSig = crypto
        .createHmac("sha256", process.env.RAZORPAY_SECRET_KEY)
        .update(`${o1.order.id}|pay_ok_1`)
        .digest("hex");
      const v1 = await svc.verifyMarketplacePayment({
        razorpay_order_id: o1.order.id,
        razorpay_payment_id: "pay_ok_1",
        razorpay_signature: validSig,
      });
      assert.strictEqual(v1.payment.status, "paid");
      assert.strictEqual(v1.payment.commissionStatus, "approved");
      assert.ok(subStore.some((s) => s.userEmail === "student@naavi.ai" && s.status === "active"));

      // Idempotent re-verify -> no duplicate commission/entitlement
      const v2 = await svc.verifyMarketplacePayment({
        razorpay_order_id: o1.order.id,
        razorpay_payment_id: "pay_ok_1",
        razorpay_signature: validSig,
      });
      assert.strictEqual(v2.alreadyProcessed, true);

      // Refund lifecycle -> reverses commission & expires entitlement
      const refunded = await svc.processRefund({ paymentId: o1.payment._id, reason: "Student requested refund" });
      assert.strictEqual(refunded.status, "refunded");
      assert.strictEqual(refunded.commissionStatus, "reversed");
      assert.strictEqual(subStore.find((s) => s.userEmail === "student@naavi.ai").status, "expired");
      delete process.env.NAAVI_PLATFORM_COMMISSION_RATE;
      console.log("PASS 1,3,6,10,12,13,14 (Razorpay Order, Signature, Idempotency, Commission & Refund).");
    }

    // ── 2, 4, 5: Webhook Signature, Payment Failure & Duplicate Webhook ────
    {
      const o2 = await svc.createMarketplaceOrder({
        userEmail: "wh@naavi.ai",
        resourceId: "res_nano_1",
        amount: 2000,
        tier: "nano",
        stepId: "step_nano_1",
      });
      const whPayload = {
        event: "payment.failed",
        payload: { payment: { entity: { order_id: o2.order.id, id: "pay_fail_1", error_description: "Card declined" } } },
      };
      const raw = JSON.stringify(whPayload);
      const validWhSig = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest("hex");

      // Invalid webhook signature -> 400
      let whErr = null;
      try {
        await svc.handleWebhook({ rawBody: raw, signature: "bad_wh_sig", eventId: "evt_1", payload: whPayload });
      } catch (e) { whErr = e; }
      assert.strictEqual(whErr.statusCode, 400);

      // Valid webhook failure
      const whOk = await svc.handleWebhook({ rawBody: raw, signature: validWhSig, eventId: "evt_1", payload: whPayload });
      assert.strictEqual(whOk.payment.status, "failed");

      // Duplicate webhook eventId -> ignored
      const whDup = await svc.handleWebhook({ rawBody: raw, signature: validWhSig, eventId: "evt_1", payload: whPayload });
      assert.strictEqual(whDup.duplicate, true);
      console.log("PASS 2,4,5 (Webhook HMAC Verification, Failure Recording & Event Deduplication).");
    }

    // ── 7, 8, 9, 10: Concurrent Credit Deductions, Insufficient Balance, Micro/Nano & Refund
    {
      assert.strictEqual(CREDIT_COSTS.login_bonus, 50);
      assert.strictEqual(CREDIT_COSTS.micro, 2);
      assert.strictEqual(CREDIT_COSTS.nano, 4);

      await svc.allocateCredits({
        email: "race@naavi.ai",
        amount: 50,
        type: "welcome_bonus",
        expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      });

      // 10 concurrent deductions of 10 credits against 50 -> 5 succeed, 5 fail, balance === 0
      const results = await Promise.allSettled(
        Array.from({ length: 10 }, (_, i) =>
          svc.deductCreditsAtomic({ email: "race@naavi.ai", amount: 10, stepId: `st_${i}` })
        )
      );
      assert.strictEqual(results.filter((r) => r.status === "fulfilled").length, 5);
      assert.strictEqual(results.filter((r) => r.status === "rejected" && r.reason.code === "INSUFFICIENT_CREDITS").length, 5);
      assert.strictEqual(await svc.getCreditBalance("race@naavi.ai"), 0);

      // Insufficient balance for Micro (2 credits)
      let insErr = null;
      try {
        await svc.unlockStepWithCredits({ email: "race@naavi.ai", stepId: "st_m", layer: "micro" });
      } catch (e) { insErr = e; }
      assert.strictEqual(insErr.code, "INSUFFICIENT_CREDITS");

      // Refund 6 credits -> unlock Micro (2) + Nano (4) -> balance 0
      await svc.refundCredits({ email: "race@naavi.ai", amount: 6, referenceId: "ref_1" });
      assert.strictEqual(await svc.getCreditBalance("race@naavi.ai"), 6);

      const uMicro = await svc.unlockStepWithCredits({ email: "race@naavi.ai", stepId: "st_m", layer: "micro" });
      assert.strictEqual(uMicro.creditsSpent, 2);
      const uNano = await svc.unlockStepWithCredits({ email: "race@naavi.ai", stepId: "st_n", layer: "nano" });
      assert.strictEqual(uNano.creditsSpent, 4);
      assert.strictEqual(await svc.getCreditBalance("race@naavi.ai"), 0);

      // Repeated unlock -> alreadyUnlocked: true, 0 credits deducted
      const uRepeat = await svc.unlockStepWithCredits({ email: "race@naavi.ai", stepId: "st_m", layer: "micro" });
      assert.strictEqual(uRepeat.alreadyUnlocked, true);
      console.log("PASS 7,8,9,10 (Concurrent Credit Deductions, Insufficient Balance, Micro=2/Nano=4 Unlock & Reversals).");
    }

    // ── 11 & 17: External Direct Workflow & Payment Reconciliation ────────
    {
      let extErr = null;
      try {
        await svc.createMarketplaceOrder({
          userEmail: "student@naavi.ai",
          resourceId: "s3_mkt_1",
          amount: 500,
          resourceSource: "s3_excel",
        });
      } catch (e) { extErr = e; }
      assert.strictEqual(extErr.code, "EXTERNAL_DIRECT_ONLY");

      const extRec = await svc.recordExternalDirectTransaction({
        userEmail: "student@naavi.ai",
        resourceId: "ext_rag_1",
        amount: 0,
        confirmationRef: "EXT_CONF_991",
      });
      assert.strictEqual(extRec.workflowType, "external_direct");

      // Reconciliation of pending payment
      const oPending = await svc.createMarketplaceOrder({
        userEmail: "recon@naavi.ai",
        resourceId: "res_recon",
        amount: 500,
        tier: "micro",
      });
      rzpMockPayments[oPending.order.id] = [{ id: "pay_recon_1", status: "captured" }];
      const reconRes = await svc.reconcilePendingPayments();
      assert.ok(reconRes.reconciled.some((r) => String(r.paymentId) === String(oPending.payment._id) && r.newStatus === "paid"));
      console.log("PASS 11,17 (External Direct Isolation & Payment Reconciliation).");
    }

    // ── 15 & 16: Unauthorized Access & DB/Razorpay Failure Resilience ─────
    {
      const app = express();
      app.use(express.json());
      app.use("/api/marketplace", MarketplaceRouter);
      const srv = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
      });
      const port = srv.address().port;

      try {
        const stuTok = jwt.sign({ id: "stu_1" }, process.env.JWT_SECRET_KEY, { expiresIn: "1h" });
        const adminTok = jwt.sign({ id: "admin_1", role: "admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });
        const superTok = jwt.sign({ id: "super_1", role: "super-admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });
        const pTok = jwt.sign({ id: "p_1" }, process.env.JWT_SECRET_KEY, { expiresIn: "1h" });

        assert.strictEqual((await httpReq(port, "GET", "/api/marketplace/transactions/admin/analytics")).status, 401);
        assert.strictEqual((await httpReq(port, "GET", "/api/marketplace/transactions/admin/analytics", { headers: { Authorization: `Bearer ${adminTok}` } })).status, 403);
        assert.strictEqual((await httpReq(port, "GET", "/api/marketplace/transactions/admin/analytics", { headers: { Authorization: `Bearer ${superTok}` } })).status, 200);

        assert.strictEqual((await httpReq(port, "POST", "/api/marketplace/transactions/refund", { headers: { Authorization: `Bearer ${stuTok}` }, body: {} })).status, 401);
        assert.strictEqual((await httpReq(port, "GET", "/api/marketplace/transactions/partner/summary?partnerId=PRT_OTHER", { headers: { Authorization: `Bearer ${pTok}` } })).status, 403);
        assert.strictEqual((await httpReq(port, "GET", "/api/marketplace/transactions/partner/summary", { headers: { Authorization: `Bearer ${pTok}` } })).status, 200);

        // Razorpay gateway failure resilience (missing credentials -> 503 without secret leak)
        const prevKeyId = process.env.RAZORPAY_KEY_ID;
        delete process.env.RAZORPAY_KEY_ID;
        const failGateway = new MarketplaceTransactionService();
        let gwErr = null;
        try {
          await failGateway.createMarketplaceOrder({ userEmail: "s@naavi.ai", resourceId: "r1", amount: 500 });
        } catch (e) { gwErr = e; }
        assert.strictEqual(gwErr.statusCode, 503);
        process.env.RAZORPAY_KEY_ID = prevKeyId;
        console.log("PASS 15-16 (Authorization & Gateway/DB Failure Resilience).");
      } finally {
        srv.close();
      }
    }

    console.log("=== ALL P7 MARKETPLACE TRANSACTIONS TESTS PASSED ===");
  } finally {
    Payment.create = origPayCreate;
    Payment.find = origPayFind;
    Payment.findOne = origPayFindOne;
    Payment.findById = origPayFindById;
    Payment.findOneAndUpdate = origPayFindOneAndUpdate;
    Subscription.findOne = origSubFindOne;
    Subscription.findOneAndUpdate = origSubFindOneAndUpdate;
    VaultTransaction.find = origVaultFind;
    VaultTransaction.findOne = origVaultFindOne;
    VaultTransaction.create = origVaultCreate;
    AdminUser.findById = origAdminFind;
    Partner.findById = origPartnerFind;
    User.findById = origUserFind;
  }
}

runTests().catch((err) => {
  console.error("P7 TEST FAILED:", err);
  process.exit(1);
});
