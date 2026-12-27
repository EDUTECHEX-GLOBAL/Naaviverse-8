const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const jwt = require("jsonwebtoken");

// Configure test secrets before requiring authJwt / NaliProxyRouter
process.env.JWT_SECRET = "test_jwt_secret_p8b";
process.env.INTERNAL_SERVICE_SECRET = "test_internal_secret_p8b";
process.env.NALI_PROXY_TIMEOUT_MS = "250";

const AdminUser = require("../Admin/models/AdminUserModel");
const origFindById = AdminUser.findById;

function startMockUpstream(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(handler);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      resolve({ server: srv, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function startExpressApp(router) {
  return new Promise((resolve) => {
    const app = express();
    app.use(express.json());
    app.use("/api/nali", router);
    const srv = app.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      resolve({ server: srv, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test("Node NaliProxyRouter admin routes: auth, forwarding, query params, and error handling", async (t) => {
  const receivedRequests = [];
  let upstreamMode = "ok";

  const upstream = await startMockUpstream((req, res) => {
    receivedRequests.push({ url: req.url, headers: req.headers });
    if (upstreamMode === "timeout") {
      // Never respond before proxy timeout (250ms)
      setTimeout(() => {
        if (!res.writableEnded) res.end("{}");
      }, 600);
      return;
    }
    if (upstreamMode === "malformed") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html>Not JSON</html>");
      return;
    }
    if (upstreamMode === "error500") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: "upstream failure" }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, path: req.url }));
  });

  process.env.AGENT_API_URL = upstream.url;
  delete require.cache[require.resolve("../routes/NaliProxyRouter")];
  const naliProxyRouter = require("../routes/NaliProxyRouter");

  AdminUser.findById = async (id) => (id === "admin_1" ? { _id: "admin_1", email: "admin@naavi.test" } : null);
  const proxyApp = await startExpressApp(naliProxyRouter);

  t.after(() => {
    AdminUser.findById = origFindById;
    upstream.server.close();
    proxyApp.server.close();
  });

  const adminToken = jwt.sign({ id: "admin_1", role: "admin" }, process.env.JWT_SECRET);
  const studentToken = jwt.sign({ id: "stu_1", role: "student" }, process.env.JWT_SECRET);

  // 1. Unauthenticated -> 401
  const rUnauth = await fetch(`${proxyApp.url}/api/nali/content/coverage`);
  assert.equal(rUnauth.status, 401);

  // 2. Non-admin student JWT -> 403
  const rForbid = await fetch(`${proxyApp.url}/api/nali/calibration/audit`, {
    headers: { Authorization: `Bearer ${studentToken}` },
  });
  assert.equal(rForbid.status, 403);

  // 3. All 4 admin endpoints forward cleanly with query params & internal secret (and never expose secret)
  const paths = [
    "/api/nali/content/coverage",
    "/api/nali/content/quality",
    "/api/nali/calibration/audit?curriculum=IGCSE&subject=Mathematics",
    "/api/nali/reflection/analytics?curriculum=CBSE&grade=Grade+11&student_email=s%40test.com",
  ];
  for (const p of paths) {
    const res = await fetch(`${proxyApp.url}${p}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const bodyText = await res.text();
    assert.equal(bodyText.includes(process.env.INTERNAL_SERVICE_SECRET), false);
    const body = JSON.parse(bodyText);
    assert.equal(body.ok, true);
  }
  assert.equal(receivedRequests.length, 4);
  assert.equal(receivedRequests[0].headers["x-internal-service-secret"], process.env.INTERNAL_SERVICE_SECRET);
  assert.equal(receivedRequests[0].headers["x-verified-admin-email"], "admin@naavi.test");
  assert.ok(receivedRequests[2].url.includes("curriculum=IGCSE&subject=Mathematics"));
  assert.ok(receivedRequests[3].url.includes("student_email=s%40test.com"));

  // 4. Malformed upstream JSON -> 502
  upstreamMode = "malformed";
  const rMal = await fetch(`${proxyApp.url}/api/nali/content/quality`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(rMal.status, 502);

  // 5. Upstream timeout -> 504
  upstreamMode = "timeout";
  const rTo = await fetch(`${proxyApp.url}/api/nali/calibration/audit`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(rTo.status, 504);

  // 6. Upstream unavailable (closed) -> 502
  upstream.server.close();
  const rDown = await fetch(`${proxyApp.url}/api/nali/content/coverage`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(rDown.status, 502);
});
