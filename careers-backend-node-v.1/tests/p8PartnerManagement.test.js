const assert = require("assert");
const express = require("express");
const http = require("http");
const jwt = require("jsonwebtoken");
const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || "test_student_jwt_secret_key";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test_admin_jwt_secret_key";
process.env.NAAVI_PLATFORM_COMMISSION_RATE = "0.2";
process.env.NAAVI_MIN_PAYOUT_AMOUNT = "100";

const MarketplaceRouter = require("../routes/MarketplaceRouter");
const Partner = require("../models/PartnerModel");
const PartnerPayout = require("../models/PartnerPayoutModel");
const MarketplaceItem = require("../models/MarketplaceModel");
const Payment = require("../models/PaymentModel");
const AdminUser = require("../Admin/models/AdminUserModel");
const User = require("../models/UsersModel");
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

function makeQuery(result) {
  return {
    select() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    lean: async () => result,
    then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
  };
}

async function runTests() {
  let passed = 0;
  let failed = 0;

  // In-memory stores
  const partnerStore = new Map();
  const itemStore = new Map();
  const paymentStore = [];
  const payoutStore = new Map();
  let seq = 1;
  const nextId = (prefix) => `${prefix}_${seq++}`;

  const wrapPartnerDoc = (data) => {
    const doc = { ...data };
    doc.save = async () => {
      if (!doc._id) doc._id = nextId("prt");
      if (!doc.createdAt) doc.createdAt = new Date();
      doc.updatedAt = new Date();
      partnerStore.set(String(doc._id), doc);
      return doc;
    };
    doc.toObject = () => {
      const copy = { ...doc };
      delete copy.save;
      delete copy.toObject;
      return copy;
    };
    return doc;
  };

  const wrapItemDoc = (data) => {
    const doc = { ...data };
    doc.save = async () => {
      if (!doc._id) doc._id = nextId("itm");
      if (!doc.createdAt) doc.createdAt = new Date();
      doc.updatedAt = new Date();
      itemStore.set(String(doc._id), doc);
      return doc;
    };
    doc.toObject = () => {
      const copy = { ...doc };
      delete copy.save;
      delete copy.toObject;
      return copy;
    };
    return doc;
  };

  const wrapPayoutDoc = (data) => {
    const doc = { ...data };
    doc.save = async () => {
      if (!doc._id) doc._id = nextId("payo");
      if (!doc.createdAt) doc.createdAt = new Date();
      doc.updatedAt = new Date();
      payoutStore.set(String(doc._id), doc);
      return doc;
    };
    doc.toObject = () => {
      const copy = { ...doc };
      delete copy.save;
      delete copy.toObject;
      return copy;
    };
    return doc;
  };

  // Monkeypatch Mongoose model statics / prototypes
  Partner.findOne = async (q = {}) => {
    for (const p of partnerStore.values()) {
      if (q.email && p.email === q.email) return p;
      if (q._id && String(p._id) === String(q._id)) return p;
    }
    return null;
  };
  Partner.findById = async (id) => partnerStore.get(String(id)) || null;
  Partner.find = (q = {}) => {
    const list = [...partnerStore.values()].filter((p) => {
      if (q.onboardingStatus && p.onboardingStatus !== q.onboardingStatus) return false;
      if (q.partnerType && p.partnerType !== q.partnerType) return false;
      if (q.$or) {
        const rx = q.$or[0]?.email;
        if (rx instanceof RegExp) {
          const hit = rx.test(p.email || "") || rx.test(p.businessName || "") || rx.test(p.firstName || "");
          if (!hit) return false;
        }
      }
      return true;
    });
    return makeQuery(list.map((d) => d.toObject()));
  };
  Partner.countDocuments = async (q = {}) => {
    const res = await Partner.find(q).lean();
    return res.length;
  };
  Partner.prototype.save = async function () {
    const doc = wrapPartnerDoc(this.toObject ? this.toObject() : { ...this });
    await doc.save();
    Object.assign(this, doc);
    return this;
  };

  MarketplaceItem.findById = async (id) => itemStore.get(String(id)) || null;
  MarketplaceItem.find = (q = {}) => {
    const list = [...itemStore.values()].filter((it) => {
      if (q.status && it.status !== q.status) return false;
      if (q.$or) {
        const hit = q.$or.some((cond) =>
          (cond.partnerId && String(it.partnerId) === String(cond.partnerId)) ||
          (cond.partnerEmail && String(it.partnerEmail || "").toLowerCase() === String(cond.partnerEmail).toLowerCase()) ||
          (cond.partner_email && String(it.partner_email || "").toLowerCase() === String(cond.partner_email).toLowerCase())
        );
        if (!hit) return false;
      }
      return true;
    });
    return makeQuery(list.map((d) => d.toObject()));
  };
  MarketplaceItem.countDocuments = async (q = {}) => (await MarketplaceItem.find(q).lean()).length;
  MarketplaceItem.prototype.save = async function () {
    const doc = wrapItemDoc(this.toObject ? this.toObject() : { ...this });
    await doc.save();
    Object.assign(this, doc);
    return this;
  };

  Payment.find = (q = {}) => {
    const list = paymentStore.filter((p) => {
      if (q.commissionStatus && p.commissionStatus !== q.commissionStatus) return false;
      if (q.$or) {
        const hit = q.$or.some((cond) =>
          (cond.partnerId && String(p.partnerId) === String(cond.partnerId)) ||
          (cond.partnerEmail && String(p.partnerEmail).toLowerCase() === String(cond.partnerEmail).toLowerCase())
        );
        if (!hit) return false;
      }
      return true;
    });
    return makeQuery(list);
  };

  PartnerPayout.findById = async (id) => payoutStore.get(String(id)) || null;
  PartnerPayout.findOne = (q = {}) => {
    let found = null;
    for (const po of payoutStore.values()) {
      if (q.idempotencyKey && po.idempotencyKey === q.idempotencyKey) {
        found = po.toObject();
        break;
      }
    }
    return makeQuery(found);
  };
  PartnerPayout.find = (q = {}) => {
    const list = [...payoutStore.values()].filter((po) => {
      if (q.$or) {
        return q.$or.some((cond) =>
          (cond.partnerId && String(po.partnerId) === String(cond.partnerId)) ||
          (cond.partnerEmail && String(po.partnerEmail).toLowerCase() === String(cond.partnerEmail).toLowerCase())
        );
      }
      return true;
    });
    return makeQuery(list.map((d) => d.toObject()));
  };
  PartnerPayout.prototype.save = async function () {
    const doc = wrapPayoutDoc(this.toObject ? this.toObject() : { ...this });
    await doc.save();
    Object.assign(this, doc);
    return this;
  };

  AdminUser.findById = async (id) => {
    if (id === "super_admin_1") return { _id: "super_admin_1", email: "super@naavi.ai", role: "super_admin", status: "active" };
    if (id === "admin_1") return { _id: "admin_1", email: "admin@naavi.ai", role: "admin", status: "active" };
    return null;
  };
  User.findById = async (id) => {
    if (id === "student_1") return { _id: "student_1", email: "student@naavi.ai" };
    return null;
  };

  // Stub P6 & P7 analytics methods to return deterministic aggregates
  marketplaceAdminIntelligenceService.getPartnerPerformance = async (partner) => ({
    partnerId: String(partner._id),
    totalResources: [...itemStore.values()].filter((i) => String(i.partnerId) === String(partner._id)).length,
    totalRecommendations: 12,
    totalSaves: 4,
    totalEnrollments: 2
  });
  marketplaceTransactionService.getPartnerTransactionSummary = async (partner) => ({
    partnerId: String(partner._id),
    totalTransactions: paymentStore.filter((p) => String(p.partnerId) === String(partner._id)).length
  });

  const app = express();
  app.use(express.json());
  app.use("/api/marketplace", MarketplaceRouter);

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;

  const secret = process.env.JWT_SECRET_KEY || process.env.JWT_SECRET;
  const adminSecret = process.env.JWT_SECRET || process.env.JWT_SECRET_KEY;
  const superAdminToken = jwt.sign({ id: "super_admin_1", role: "super-admin" }, adminSecret);
  const regularAdminToken = jwt.sign({ id: "admin_1", role: "admin" }, adminSecret);
  const studentToken = jwt.sign({ id: "student_1", role: "student" }, secret);

  const test = async (name, fn) => {
    try {
      await fn();
      console.log(`  ✅ ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ ${name}:`, err.message);
      failed++;
    }
  };

  console.log("\n=== P8 Partner Management & Commission Operations Test Suite ===");

  let partnerAId = null;
  let partnerAToken = null;
  let partnerBId = null;
  let partnerBToken = null;
  let resourceAId = null;
  let payout1Id = null;
  let payout2Id = null;

  await test("1. Partner self-registration creates pending_review & pending accountStatus", async () => {
    const res = await httpReq(port, "POST", "/api/marketplace/partners/register", {
      body: {
        email: "alpha@edtech.com",
        password: "Password123!",
        businessName: "Alpha Physics Lab",
        partnerType: "external",
        services: ["Tutoring", "Mock Tests"],
        categories: ["Physics"],
        supportedDomains: ["Physics"],
        verificationDocuments: [{ docType: "gst_cert", docUrl: "https://docs.alpha.com/gst.pdf" }],
        settlementConfig: { payoutMethod: "bank_transfer", accountLast4: "4321" }
      }
    });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.data.onboardingStatus, "pending_review");
    assert.strictEqual(res.body.data.accountStatus, "pending");
    assert.strictEqual(res.body.data.password, undefined);
    partnerAId = String(res.body.data._id);
    partnerAToken = jwt.sign({ id: partnerAId }, secret);
  });

  await test("2. Duplicate partner registration returns 409 Conflict", async () => {
    const res = await httpReq(port, "POST", "/api/marketplace/partners/register", {
      body: { email: "alpha@edtech.com", password: "Password123!", businessName: "Alpha Clone" }
    });
    assert.strictEqual(res.status, 409);
  });

  await test("3. Pending partner blocked from protected partner APIs (403)", async () => {
    const res = await httpReq(port, "GET", "/api/marketplace/partners/me/resources", {
      headers: { Authorization: `Bearer ${partnerAToken}` }
    });
    assert.strictEqual(res.status, 403);
  });

  await test("4. Super Admin transitions onboarding to under_verification with audit trail", async () => {
    const res = await httpReq(port, "POST", `/api/marketplace/partners/admin/${partnerAId}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "start_verification", comment: "Checking GST certificate" }
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.onboardingStatus, "under_verification");
    assert.ok(res.body.data.auditHistory.length >= 2);
  });

  await test("5. Super Admin rejection requires comment (400 if missing) and transitions to rejected", async () => {
    const bad = await httpReq(port, "POST", `/api/marketplace/partners/admin/${partnerAId}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "reject" }
    });
    assert.strictEqual(bad.status, 400);

    const ok = await httpReq(port, "POST", `/api/marketplace/partners/admin/${partnerAId}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "reject", comment: "Document expired" }
    });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.body.data.onboardingStatus, "rejected");
    assert.strictEqual(ok.body.data.rejectionReason, "Document expired");
  });

  await test("6. Rejected partner blocked from normal APIs (403) but can resubmit onboarding", async () => {
    const blocked = await httpReq(port, "GET", "/api/marketplace/partners/me/earnings", {
      headers: { Authorization: `Bearer ${partnerAToken}` }
    });
    assert.strictEqual(blocked.status, 403);

    const resub = await httpReq(port, "POST", "/api/marketplace/partners/resubmit", {
      headers: { Authorization: `Bearer ${partnerAToken}` },
      body: {
        verificationDocuments: [{ docType: "gst_cert", docUrl: "https://docs.alpha.com/gst-new.pdf" }],
        comment: "Uploaded renewed certificate"
      }
    });
    assert.strictEqual(resub.status, 200);
    assert.strictEqual(resub.body.data.onboardingStatus, "pending_review");
    assert.strictEqual(resub.body.data.rejectionReason, null);
  });

  await test("7. Super Admin approves partner with configured commission rate and activates account", async () => {
    const res = await httpReq(port, "POST", `/api/marketplace/partners/admin/${partnerAId}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "approve", comment: "Verified and approved", commissionRate: 0.15 }
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.onboardingStatus, "approved");
    assert.strictEqual(res.body.data.accountStatus, "active");
    assert.strictEqual(res.body.data.settlementConfig.commissionRate, 0.15);
  });

  await test("8. Super Admin suspension blocks active partner immediately and reactivation restores access", async () => {
    const sus = await httpReq(port, "POST", `/api/marketplace/partners/admin/${partnerAId}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "suspend", comment: "Compliance check" }
    });
    assert.strictEqual(sus.status, 200);
    assert.strictEqual(sus.body.data.onboardingStatus, "suspended");

    const blocked = await httpReq(port, "GET", "/api/marketplace/partners/me/resources", {
      headers: { Authorization: `Bearer ${partnerAToken}` }
    });
    assert.strictEqual(blocked.status, 403);

    const react = await httpReq(port, "POST", `/api/marketplace/partners/admin/${partnerAId}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "reactivate", comment: "Cleared" }
    });
    assert.strictEqual(react.status, 200);
    assert.strictEqual(react.body.data.onboardingStatus, "approved");
  });

  await test("9. Partner resource submission creates pending_review (never auto-approved)", async () => {
    const res = await httpReq(port, "POST", "/api/marketplace/partners/me/resources", {
      headers: { Authorization: `Bearer ${partnerAToken}` },
      body: {
        title: "AP Physics Mechanics Bootcamp",
        description: "Comprehensive prep",
        category: "Physics",
        domain: "Physics",
        cost: 1000,
        external_url: "https://alpha.edtech.com/physics"
      }
    });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.data.status, "pending_review");
    assert.strictEqual(res.body.data.access, "External");
    resourceAId = String(res.body.data._id);
  });

  await test("10. Partner cannot self-approve or activate unapproved resources (403)", async () => {
    const res = await httpReq(port, "PATCH", `/api/marketplace/partners/me/resources/${resourceAId}`, {
      headers: { Authorization: `Bearer ${partnerAToken}` },
      body: { status: "active" }
    });
    assert.strictEqual(res.status, 403);
  });

  await test("11. Partner ownership enforcement: Partner B cannot edit Partner A resource (403)", async () => {
    const regB = await httpReq(port, "POST", "/api/marketplace/partners/register", {
      body: { email: "beta@naavi.ai", password: "Password123!", businessName: "Beta Internal", partnerType: "internal" }
    });
    partnerBId = String(regB.body.data._id);
    await httpReq(port, "POST", `/api/marketplace/partners/admin/${partnerBId}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "approve" }
    });
    partnerBToken = jwt.sign({ id: partnerBId }, secret);

    const res = await httpReq(port, "PATCH", `/api/marketplace/partners/me/resources/${resourceAId}`, {
      headers: { Authorization: `Bearer ${partnerBToken}` },
      body: { title: "Hijacked Title" }
    });
    assert.strictEqual(res.status, 403);
  });

  await test("12. Partner can edit rejected resource to resubmit and toggle availability on approved resource", async () => {
    // Simulate admin rejecting then approving
    const doc = itemStore.get(resourceAId);
    doc.status = "rejected";
    const resub = await httpReq(port, "PATCH", `/api/marketplace/partners/me/resources/${resourceAId}`, {
      headers: { Authorization: `Bearer ${partnerAToken}` },
      body: { description: "Updated syllabus" }
    });
    assert.strictEqual(resub.status, 200);
    assert.strictEqual(resub.body.data.status, "pending_review");

    doc.status = "approved";
    const toggleOff = await httpReq(port, "PATCH", `/api/marketplace/partners/me/resources/${resourceAId}`, {
      headers: { Authorization: `Bearer ${partnerAToken}` },
      body: { availability: "inactive" }
    });
    assert.strictEqual(toggleOff.status, 200);
    assert.strictEqual(toggleOff.body.data.status, "inactive");

    const toggleOn = await httpReq(port, "PATCH", `/api/marketplace/partners/me/resources/${resourceAId}`, {
      headers: { Authorization: `Bearer ${partnerAToken}` },
      body: { availability: "active" }
    });
    assert.strictEqual(toggleOn.status, 200);
    assert.strictEqual(toggleOn.body.data.status, "active");
  });

  await test("13. Commission & earnings ledger accuracy from P7 PaymentModel", async () => {
    paymentStore.push({
      _id: "tx_1",
      partnerId: partnerAId,
      partnerEmail: "alpha@edtech.com",
      resourceId: resourceAId,
      workflowType: "internal_purchase",
      status: "paid",
      commissionStatus: "approved",
      grossAmount: 1000,
      commissionRate: 0.15,
      platformFee: 150,
      partnerAmount: 850,
      refundAmount: 0,
      currency: "INR",
      createdAt: new Date()
    });

    const res = await httpReq(port, "GET", "/api/marketplace/partners/me/earnings", {
      headers: { Authorization: `Bearer ${partnerAToken}` }
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.summary.grossEarnings, 1000);
    assert.strictEqual(res.body.data.summary.totalPlatformFee, 150);
    assert.strictEqual(res.body.data.summary.totalPartnerNet, 850);
    assert.strictEqual(res.body.data.summary.withdrawableBalance, 850);
  });

  await test("14. Full & partial refund adjustments update partner net payable accurately", async () => {
    paymentStore.push({
      _id: "tx_2",
      partnerId: partnerAId,
      partnerEmail: "alpha@edtech.com",
      resourceId: resourceAId,
      workflowType: "internal_purchase",
      status: "partially_refunded",
      commissionStatus: "approved",
      grossAmount: 1000,
      commissionRate: 0.15,
      platformFee: 150,
      partnerAmount: 850,
      refundAmount: 500, // 50% refund -> partner net 425
      currency: "INR",
      createdAt: new Date()
    });

    const res = await httpReq(port, "GET", "/api/marketplace/partners/me/earnings", {
      headers: { Authorization: `Bearer ${partnerAToken}` }
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.summary.totalPartnerNet, 1275); // 850 + 425
    assert.strictEqual(res.body.data.summary.totalRefundedPartnerShare, 425);
    assert.strictEqual(res.body.data.summary.withdrawableBalance, 1275);
  });

  await test("15. Payout validation: rejects <= 0, below min payout, and > withdrawableBalance", async () => {
    const zero = await httpReq(port, "POST", "/api/marketplace/partners/me/payouts", {
      headers: { Authorization: `Bearer ${partnerAToken}` },
      body: { amount: 0 }
    });
    assert.strictEqual(zero.status, 400);

    const belowMin = await httpReq(port, "POST", "/api/marketplace/partners/me/payouts", {
      headers: { Authorization: `Bearer ${partnerAToken}` },
      body: { amount: 50 }
    });
    assert.strictEqual(belowMin.status, 400);

    const over = await httpReq(port, "POST", "/api/marketplace/partners/me/payouts", {
      headers: { Authorization: `Bearer ${partnerAToken}` },
      body: { amount: 5000 }
    });
    assert.strictEqual(over.status, 400);
  });

  await test("16. Payout idempotency returns replay without double-reserving balance", async () => {
    const first = await httpReq(port, "POST", "/api/marketplace/partners/me/payouts", {
      headers: { Authorization: `Bearer ${partnerAToken}` },
      body: { amount: 500, idempotencyKey: "idem_payout_1" }
    });
    assert.strictEqual(first.status, 201);
    assert.strictEqual(first.body.data.idempotentReplay, false);
    payout1Id = String(first.body.data.payout._id);

    const replay = await httpReq(port, "POST", "/api/marketplace/partners/me/payouts", {
      headers: { Authorization: `Bearer ${partnerAToken}` },
      body: { amount: 500, idempotencyKey: "idem_payout_1" }
    });
    assert.strictEqual(replay.status, 200);
    assert.strictEqual(replay.body.data.idempotentReplay, true);
    assert.strictEqual(String(replay.body.data.payout._id), payout1Id);
  });

  await test("17. Concurrent payout double-spend prevention via per-partner lock", async () => {
    // Remaining withdrawableBalance = 1275 - 500 = 775
    const [r1, r2] = await Promise.all([
      httpReq(port, "POST", "/api/marketplace/partners/me/payouts", {
        headers: { Authorization: `Bearer ${partnerAToken}` },
        body: { amount: 775, idempotencyKey: "idem_conc_a" }
      }),
      httpReq(port, "POST", "/api/marketplace/partners/me/payouts", {
        headers: { Authorization: `Bearer ${partnerAToken}` },
        body: { amount: 775, idempotencyKey: "idem_conc_b" }
      })
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepStrictEqual(statuses, [201, 400]);
    payout2Id = String((r1.status === 201 ? r1 : r2).body.data.payout._id);
  });

  await test("18. Payout lifecycle state machine: requested -> under_review -> approved -> processing -> failed -> retry -> completed", async () => {
    const step1 = await httpReq(port, "POST", `/api/marketplace/partners/admin/payouts/${payout1Id}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "start_review" }
    });
    assert.strictEqual(step1.body.data.status, "under_review");

    const step2 = await httpReq(port, "POST", `/api/marketplace/partners/admin/payouts/${payout1Id}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "approve" }
    });
    assert.strictEqual(step2.body.data.status, "approved");

    const step3 = await httpReq(port, "POST", `/api/marketplace/partners/admin/payouts/${payout1Id}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "process" }
    });
    assert.strictEqual(step3.body.data.status, "processing");

    const step4 = await httpReq(port, "POST", `/api/marketplace/partners/admin/payouts/${payout1Id}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "fail", failureReason: "Bank gateway timeout" }
    });
    assert.strictEqual(step4.body.data.status, "failed");

    const step5 = await httpReq(port, "POST", `/api/marketplace/partners/admin/payouts/${payout1Id}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "retry" }
    });
    assert.strictEqual(step5.body.data.status, "processing");
    assert.strictEqual(step5.body.data.retryCount, 1);

    const step6 = await httpReq(port, "POST", `/api/marketplace/partners/admin/payouts/${payout1Id}/review`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: { action: "complete", settlementRef: "UTR123456789" }
    });
    assert.strictEqual(step6.body.data.status, "completed");
    assert.strictEqual(step6.body.data.settlementRef, "UTR123456789");
    assert.ok(payout2Id);
  });

  await test("19. Super Admin partner listing with filters and pagination", async () => {
    const res = await httpReq(port, "GET", "/api/marketplace/partners/admin/all?partnerType=external&search=Alpha", {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.partners.length, 1);
    assert.strictEqual(res.body.data.partners[0].email, "alpha@edtech.com");
  });

  await test("20. Extended partner analytics and Super Admin RBAC isolation", async () => {
    const analytics = await httpReq(port, "GET", "/api/marketplace/partners/me/analytics", {
      headers: { Authorization: `Bearer ${partnerAToken}` }
    });
    assert.strictEqual(analytics.status, 200);
    assert.strictEqual(analytics.body.data.performance.totalRecommendations, 12);
    assert.strictEqual(analytics.body.data.earningsSummary.completedPayouts, 500);
    assert.strictEqual(analytics.body.data.earningsSummary.reservedPayouts, 775);

    const studentBlocked = await httpReq(port, "GET", "/api/marketplace/partners/admin/all", {
      headers: { Authorization: `Bearer ${studentToken}` }
    });
    assert.ok([401, 403].includes(studentBlocked.status));

    const regularAdminBlocked = await httpReq(port, "POST", `/api/marketplace/partners/admin/${partnerAId}/review`, {
      headers: { Authorization: `Bearer ${regularAdminToken}` },
      body: { action: "suspend" }
    });
    assert.strictEqual(regularAdminBlocked.status, 403);
  });

  server.close();
  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
