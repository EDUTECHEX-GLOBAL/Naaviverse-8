const assert = require("assert");
const express = require("express");
const http = require("http");
const jwt = require("jsonwebtoken");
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

const { RagMarketplaceService, isBlockedIp } = require("../services/RagMarketplaceService");
const { createRateLimiter } = require("../middlewares/rateLimiter");
const MarketplaceRouter = require("../routes/MarketplaceRouter");
const User = require("../models/UsersModel");
const AdminUser = require("../Admin/models/AdminUserModel");
const marketplaceModel = require("../models/MarketplaceModel");
const PartnerModel = require("../models/PartnerModel");
const MarketplaceAnalyticsModel = require("../models/MarketplaceAnalyticsModel");
const SubscriptionModel = require("../models/SubscriptionModel");

function httpJsonRequest(port, method, reqPath, { headers = {}, body = null } = {}) {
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
          try {
            resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(data) });
          } catch (_) {
            resolve({ status: res.statusCode, headers: res.headers, body: data });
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
  console.log("=== RUNNING P0 SECURITY TESTS ===");

  // ── 1. SSRF IP & Hostname Blocking ────────────────────────────────────────
  {
    const blockedIps = [
      "127.0.0.1",
      "127.0.1.1",
      "0.0.0.0",
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "::1",
      "::",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:7f00:1",
    ];
    for (const ip of blockedIps) {
      assert.strictEqual(isBlockedIp(ip), true, `IP must be blocked: ${ip}`);
    }
    assert.strictEqual(isBlockedIp("8.8.8.8"), false, "Public IPv4 should be allowed");
    assert.strictEqual(isBlockedIp("2606:4700:4700::1111"), false, "Public IPv6 should be allowed");

    const svc = new RagMarketplaceService({
      dnsLookup: async (host) => {
        if (host === "rebind.attacker.test") return [{ address: "127.0.0.1", family: 4 }];
        if (host === "public.example.com") return [{ address: "93.184.216.34", family: 4 }];
        return [{ address: "93.184.216.34", family: 4 }];
      },
      httpClient: {
        get: async (url) => {
          if (url.startsWith("https://public.example.com/redirect-internal")) {
            return { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" }, data: "" };
          }
          if (url.startsWith("https://public.example.com/redirect-loopback")) {
            return { status: 301, headers: { location: "http://127.0.0.1:4545/api/admin" }, data: "" };
          }
          return { status: 200, headers: {}, data: "<html><title>Example Physics</title></html>" };
        },
      },
    });

    const maliciousUrls = [
      "http://127.0.0.1:4545/api/marketplace",
      "http://localhost:4545/admin",
      "http://sub.localhost/test",
      "http://169.254.169.254/latest/meta-data/",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://10.0.0.5/internal",
      "http://172.16.10.2/internal",
      "http://192.168.1.100/router",
      "http://[::1]:8080/",
      "http://[::ffff:127.0.0.1]/",
      "http://[fe80::1]/",
      "http://[fd00::1]/",
      "file:///etc/passwd",
      "ftp://example.com/file",
      "https://user:pass@public.example.com/",
      "https://rebind.attacker.test/",
      "https://public.example.com/redirect-internal",
      "https://public.example.com/redirect-loopback",
    ];

    for (const badUrl of maliciousUrls) {
      const res = await svc._verifyExternalUrl(badUrl, {});
      assert.strictEqual(res.reachable, false, `Malicious/SSRF URL must be blocked: ${badUrl}`);
    }

    const goodRes = await svc._verifyExternalUrl("https://public.example.com/physics", {});
    assert.strictEqual(goodRes.reachable, true, "Safe public URL must pass verification");
    assert.strictEqual(goodRes.pageTitle, "Example Physics");
    console.log("PASS 1: SSRF blocking (localhost, 127.0.0.1, 169.254.169.254, private IPv4/IPv6, DNS rebinding, redirects) verified.");
  }

  // ── 2. Auth, Admin Auth, Rate Limiting & Production Error Handler ─────────
  {
    const origUserFindById = User.findById;
    const origAdminFindById = AdminUser.findById;
    const origMktFind = marketplaceModel.find;
    const origPartnerFind = PartnerModel.find;
    const origAnalyticsFind = MarketplaceAnalyticsModel.find;
    const origSubFind = SubscriptionModel.find;

    User.findById = async (id) => (id === "student_1" ? { _id: "student_1", email: "student@example.com" } : null);
    AdminUser.findById = async (id) => (id === "admin_1" ? { _id: "admin_1", role: "admin" } : null);
    marketplaceModel.find = () => ({
      lean: async () => [
        {
          _id: "db_sat_macro",
          name: "Official Digital SAT Study Guide",
          role: "resource",
          category: "resource",
          layer: "macro",
          access: "Free",
          cost: "0",
          goal: "Digital SAT Prep and practice",
          status: "active",
        },
      ],
    });
    PartnerModel.find = () => ({ select: () => ({ lean: async () => [] }) });
    MarketplaceAnalyticsModel.find = () => ({ lean: async () => [] });
    SubscriptionModel.find = async () => [];

    const app = express();
    app.use(express.json());
    app.use("/api/marketplace", MarketplaceRouter);
    app.get("/api/test-boom", (_req, _res, next) => next(new Error("SENSITIVE_DB_URI_OR_AWS_DETAIL")));

    // Rate-limit test route (max 3)
    const testLimiter = createRateLimiter({ windowMs: 60000, max: 3, keyPrefix: "test_rl" });
    app.post("/api/test-rl", testLimiter, (_req, res) => res.json({ ok: true }));

    // Mirror production error handler from app.js
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    app.use((err, req, res, _next) => {
      const status = err.status || err.statusCode || 500;
      const isProd = process.env.NODE_ENV === "production";
      const safeMessage = status >= 500 && isProd ? "Internal server error" : err.message || "Request failed";
      res.status(status).json({ status: false, error: safeMessage });
    });

    const server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const port = server.address().port;

    try {
      const studentToken = jwt.sign({ id: "student_1" }, process.env.JWT_SECRET_KEY, { expiresIn: "1h" });
      const adminToken = jwt.sign({ id: "admin_1", role: "admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });

      // Unauthorized recommendation request -> 401
      const unauthRec = await httpJsonRequest(port, "POST", "/api/marketplace/recommendations/step", {
        body: { step: { title: "SAT Prep", subject: "SAT" } },
      });
      assert.strictEqual(unauthRec.status, 401, "Unauthenticated /recommendations/step must return 401");

      // Unauthorized S3 refresh -> 401; student token on S3 refresh -> 403
      const unauthRefresh = await httpJsonRequest(port, "POST", "/api/marketplace/s3/refresh");
      assert.strictEqual(unauthRefresh.status, 401, "Unauthenticated /s3/refresh must return 401");

      const nonAdminAdminKeyToken = jwt.sign({ id: "student_1", role: "student" }, process.env.JWT_SECRET, { expiresIn: "1h" });

      const studentRefresh = await httpJsonRequest(port, "POST", "/api/marketplace/s3/refresh", {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.ok([401, 403].includes(studentRefresh.status), "Student token on /s3/refresh must be rejected (401/403)");

      const roleBlockedRefresh = await httpJsonRequest(port, "POST", "/api/marketplace/s3/refresh", {
        headers: { Authorization: `Bearer ${nonAdminAdminKeyToken}` },
      });
      assert.strictEqual(roleBlockedRefresh.status, 403, "Non-admin role on /s3/refresh must return 403");

      // Unauthorized /s3/status -> 401; student token -> 401/403; non-admin role -> 403; admin token -> 200
      const unauthStatus = await httpJsonRequest(port, "GET", "/api/marketplace/s3/status");
      assert.strictEqual(unauthStatus.status, 401);
      const studentStatus = await httpJsonRequest(port, "GET", "/api/marketplace/s3/status", {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.ok([401, 403].includes(studentStatus.status));
      const roleBlockedStatus = await httpJsonRequest(port, "GET", "/api/marketplace/s3/status", {
        headers: { Authorization: `Bearer ${nonAdminAdminKeyToken}` },
      });
      assert.strictEqual(roleBlockedStatus.status, 403);
      const adminStatus = await httpJsonRequest(port, "GET", "/api/marketplace/s3/status", {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.strictEqual(adminStatus.status, 200, "Admin token on /s3/status must return 200");

      // Valid authenticated student request on /recommendations/step -> 200
      const validRec = await httpJsonRequest(port, "POST", "/api/marketplace/recommendations/step", {
        headers: { Authorization: `Bearer ${studentToken}` },
        body: { step: { title: "Digital SAT Prep", subject: "SAT" }, layer: "macro", limit: 3 },
      });
      assert.strictEqual(validRec.status, 200, "Valid student token on /recommendations/step must return 200");
      assert.strictEqual(validRec.body.status, true);
      assert.ok(validRec.body.recommendations.length > 0);

      // Micro layer remains locked for student without unlock
      const lockedMicro = await httpJsonRequest(port, "POST", "/api/marketplace/recommendations/step", {
        headers: { Authorization: `Bearer ${studentToken}` },
        body: { email: "student@example.com", stepId: "507f1f77bcf86cd799439011", layer: "micro", step: { title: "SAT Prep", subject: "SAT" } },
      });
      assert.strictEqual(lockedMicro.status, 200);
      assert.strictEqual(lockedMicro.body.layerLocked, true);

      // Rate-limit enforcement -> 429 on 4th request
      for (let i = 0; i < 3; i++) {
        const okRl = await httpJsonRequest(port, "POST", "/api/test-rl");
        assert.strictEqual(okRl.status, 200);
      }
      const blockedRl = await httpJsonRequest(port, "POST", "/api/test-rl");
      assert.strictEqual(blockedRl.status, 429, "Rate limiter must enforce 429 after max requests");

      // Production error handler hides internal details
      const boomRes = await httpJsonRequest(port, "GET", "/api/test-boom");
      assert.strictEqual(boomRes.status, 500);
      assert.strictEqual(boomRes.body.error, "Internal server error");
      assert.ok(!JSON.stringify(boomRes.body).includes("SENSITIVE_DB_URI"), "Internal error message must not leak in production");

      console.log("PASS 2: Auth (401/403/200), rate limiting (429), Macro/Micro gating, and production error masking verified.");
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      server.close();
      User.findById = origUserFindById;
      AdminUser.findById = origAdminFindById;
      marketplaceModel.find = origMktFind;
      PartnerModel.find = origPartnerFind;
      MarketplaceAnalyticsModel.find = origAnalyticsFind;
      SubscriptionModel.find = origSubFind;
    }
  }

  console.log("=== ALL P0 SECURITY TESTS PASSED ===");
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
