const assert = require("assert");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const express = require("express");
const http = require("http");
const jwt = require("jsonwebtoken");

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

const { RagMarketplaceService } = require("../services/RagMarketplaceService");
const { s3MarketplaceService } = require("../services/S3MarketplaceService");
const { SharedCacheService } = require("../services/SharedCacheService");
const { RagTelemetryService } = require("../services/RagTelemetryService");
const { createRateLimiter } = require("../middlewares/rateLimiter");
const { verifyToken } = require("../middlewares/authJwt");
const MarketPlaceController = require("../controllers/MarketPlaceController");
const User = require("../models/UsersModel");
const marketplaceModel = require("../models/MarketplaceModel");
const PartnerModel = require("../models/PartnerModel");
const MarketplaceAnalyticsModel = require("../models/MarketplaceAnalyticsModel");
const SubscriptionModel = require("../models/SubscriptionModel");

const dataset = JSON.parse(
  fs.readFileSync(path.join(__dirname, "ragEvaluationDataset.json"), "utf8")
);

function percentile(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = Math.min(sortedArr.length - 1, Math.ceil((p / 100) * sortedArr.length) - 1);
  return sortedArr[Math.max(0, idx)];
}

/**
 * Minimal RESP2 TCP server for testing real `ioredis` multi-instance
 * GET / SET EX / SCAN / DEL / QUIT / INFO over TCP sockets.
 */
function startResp2TestServer() {
  const store = new Map();
  const server = net.createServer((socket) => {
    let buf = "";
    socket.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      while (buf.length > 0) {
        if (!buf.startsWith("*")) {
          buf = "";
          break;
        }
        const firstCrlf = buf.indexOf("\r\n");
        if (firstCrlf === -1) break;
        const argc = parseInt(buf.slice(1, firstCrlf), 10);
        let pos = firstCrlf + 2;
        const args = [];
        let incomplete = false;
        for (let i = 0; i < argc; i++) {
          if (buf[pos] !== "$") { incomplete = true; break; }
          const lenEnd = buf.indexOf("\r\n", pos);
          if (lenEnd === -1) { incomplete = true; break; }
          const len = parseInt(buf.slice(pos + 1, lenEnd), 10);
          const valStart = lenEnd + 2;
          if (buf.length < valStart + len + 2) { incomplete = true; break; }
          args.push(buf.slice(valStart, valStart + len));
          pos = valStart + len + 2;
        }
        if (incomplete) break;
        buf = buf.slice(pos);

        const cmd = (args[0] || "").toUpperCase();
        if (cmd === "PING") {
          socket.write("+PONG\r\n");
        } else if (cmd === "QUIT") {
          socket.write("+OK\r\n");
          socket.end();
        } else if (cmd === "INFO" || cmd === "CLIENT" || cmd === "SELECT") {
          socket.write("+OK\r\n");
        } else if (cmd === "SET") {
          const key = args[1];
          const val = args[2];
          let expiresAt = Infinity;
          if ((args[3] || "").toUpperCase() === "EX" && args[4]) {
            expiresAt = Date.now() + Number(args[4]) * 1000;
          }
          store.set(key, { val, expiresAt });
          socket.write("+OK\r\n");
        } else if (cmd === "GET") {
          const entry = store.get(args[1]);
          if (!entry || Date.now() >= entry.expiresAt) {
            store.delete(args[1]);
            socket.write("$-1\r\n");
          } else {
            socket.write(`$${Buffer.byteLength(entry.val)}\r\n${entry.val}\r\n`);
          }
        } else if (cmd === "SCAN") {
          const matchIdx = args.findIndex((a) => a.toUpperCase() === "MATCH");
          const pattern = matchIdx >= 0 ? args[matchIdx + 1].replace("*", "") : "";
          const keys = [...store.keys()].filter((k) => k.startsWith(pattern));
          let resp = `*2\r\n$1\r\n0\r\n*${keys.length}\r\n`;
          for (const k of keys) resp += `$${Buffer.byteLength(k)}\r\n${k}\r\n`;
          socket.write(resp);
        } else if (cmd === "DEL") {
          let deleted = 0;
          for (const k of args.slice(1)) {
            if (store.delete(k)) deleted++;
          }
          socket.write(`:${deleted}\r\n`);
        } else {
          socket.write("+OK\r\n");
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port, store }));
  });
}

function isRelevantItem(item, evalCase) {
  if (!evalCase.relevantKeywords || evalCase.relevantKeywords.length === 0) return false;
  const txt = `${item.name || ""} ${item.goal || ""} ${item.features || ""} ${item.category || ""}`.toLowerCase();
  return evalCase.relevantKeywords.some((kw) => txt.includes(kw));
}

async function runTests() {
  console.log("=== RUNNING P3 PRODUCTION READINESS VALIDATION ===");
  const reportSummary = {};

  const origPartnerFind = PartnerModel.find;
  const origAnalyticsFind = MarketplaceAnalyticsModel.find;
  PartnerModel.find = () => ({ select: () => ({ lean: async () => [] }) });
  MarketplaceAnalyticsModel.find = () => ({ lean: async () => [] });

  try {
    await s3MarketplaceService.getMarketplaceDataset();

    // ── PHASE 1: Redis Multi-Instance Validation & Graceful Fallback ──────
    {
      // 1a. Graceful fallback when Redis is unreachable
      const downCache = new SharedCacheService({ redisUrl: "redis://127.0.0.1:6399" });
      await downCache.set("k1", { ok: true }, 5000);
      const fallbackVal = await downCache.get("k1");
      assert.deepStrictEqual(fallbackVal, { ok: true }, "Must fall back gracefully to memory when Redis is down");
      await downCache.disconnect();

      // 1b. Two independent SharedCacheService instances via real ioredis TCP
      const { server: respServer, port: redisPort } = await startResp2TestServer();
      try {
        const instA = new SharedCacheService({ redisUrl: `redis://127.0.0.1:${redisPort}` });
        const instB = new SharedCacheService({ redisUrl: `redis://127.0.0.1:${redisPort}` });
        assert.strictEqual(instA.getMode(), "redis");
        assert.strictEqual(instB.getMode(), "redis");

        await instA.set("db_mkt:macro", { items: [{ _id: "m1", name: "SAT Pro" }], signature: "1:100" }, 30000);
        const readByB = await instB.get("db_mkt:macro");
        assert.deepStrictEqual(readByB, { items: [{ _id: "m1", name: "SAT Pro" }], signature: "1:100" }, "Instance B must read Instance A's Redis entry");

        // Invalidation via SCAN + DEL
        await instA.delPrefix("db_mkt:");
        // Clear B's local fallback map to verify Redis key was deleted
        instB._memory.clear();
        const afterDelB = await instB.get("db_mkt:macro");
        assert.strictEqual(afterDelB, null, "Invalidation on A must evict key for B");

        await instA.disconnect();
        await instB.disconnect();
      } finally {
        respServer.close();
      }
      reportSummary.redisMultiInstance = {
        realLocalRedisDaemonPresent: false,
        ioredisTcpMultiInstanceValidated: true,
        gracefulFallbackValidated: true,
      };
      console.log("PASS Phase 1: Redis multi-instance sharing, SCAN invalidation, and unreachable-Redis fallback verified.");
    }

    // ── PHASE 2: 116-Case Dev vs Held-Out Evaluation (TF-IDF vs Dense vs Hybrid)
    {
      const evalResults = {};
      for (const splitName of ["dev", "held_out"]) {
        const splitCases = dataset.filter((c) => c.split === splitName);
        evalResults[splitName] = {};

        for (const mode of ["tfidf", "dense", "hybrid"]) {
          const svc = new RagMarketplaceService();
          let pSum = 0, rSum = 0, mrrSum = 0, fp = 0, totalRet = 0, posCount = 0, leaks = 0, latMs = 0;

          for (const tc of splitCases) {
            const res = await svc.recommendForStep(
              { step: tc.step, layer: "macro", limit: 5, allowExternal: false },
              { retrievalMode: mode }
            );
            latMs += res.telemetry?.totalApiMs || 0;
            if (tc.expectInternalMatches) {
              posCount++;
              const top5 = res.recommendations.slice(0, 5);
              const flags = top5.map((r) => isRelevantItem(r, tc));
              const hits = flags.filter(Boolean).length;
              pSum += top5.length > 0 ? hits / top5.length : 0;
              rSum += hits > 0 ? 1 : 0;
              const firstIdx = flags.findIndex(Boolean);
              mrrSum += firstIdx >= 0 ? 1 / (firstIdx + 1) : 0;
              fp += top5.length - hits;
              totalRet += top5.length;
            } else {
              leaks += res.counts.s3;
            }
          }

          evalResults[splitName][mode] = {
            cases: splitCases.length,
            precisionAt5: Math.round((pSum / posCount) * 1000) / 1000,
            recallAt5: Math.round((rSum / posCount) * 1000) / 1000,
            mrr: Math.round((mrrSum / posCount) * 1000) / 1000,
            inDomainFpr: totalRet > 0 ? Math.round((fp / totalRet) * 1000) / 1000 : 0,
            outOfScopeS3Leaks: leaks,
            totalLatencyMs: latMs,
          };

          if (mode === "hybrid") {
            assert.ok(evalResults[splitName][mode].precisionAt5 >= 0.9, `Hybrid ${splitName} P@5 >= 0.9`);
            assert.strictEqual(evalResults[splitName][mode].recallAt5, 1, `Hybrid ${splitName} R@5 == 1.0`);
            assert.strictEqual(evalResults[splitName][mode].outOfScopeS3Leaks, 0, `Hybrid ${splitName} 0 S3 leaks`);
          }
        }
      }
      reportSummary.evaluation = evalResults;
      console.log("PASS Phase 2 (116-Case Dev & Held-Out Eval):", JSON.stringify(evalResults, null, 2));
    }

    // ── PHASE 3: Concurrent Rate Limits & External Verification Edge Cases ─
    {
      // Concurrent rate limit: 25 concurrent requests against max 10 -> 10 x 200, 15 x 429
      const app = express();
      app.use(express.json());
      const limiter = createRateLimiter({ windowMs: 60000, max: 10, keyPrefix: "p3_conc_rl" });
      app.post("/api/rl-test", limiter, (_req, res) => res.json({ ok: true }));
      const srv = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
      });
      const p = srv.address().port;
      try {
        const reqs = Array.from({ length: 25 }, () =>
          new Promise((resolve, reject) => {
            const req = http.request({ hostname: "127.0.0.1", port: p, path: "/api/rl-test", method: "POST" }, (res) => {
              res.resume();
              res.on("end", () => resolve(res.statusCode));
            });
            req.on("error", reject);
            req.end();
          })
        );
        const statuses = await Promise.all(reqs);
        assert.strictEqual(statuses.filter((s) => s === 200).length, 10);
        assert.strictEqual(statuses.filter((s) => s === 429).length, 15);
      } finally {
        srv.close();
      }

      // Bounded external URL verification concurrency (max 5 in-flight for 10 URLs)
      let inFlight = 0;
      let maxObservedInFlight = 0;
      const svc = new RagMarketplaceService({
        groqClient: {
          chat: {
            completions: {
              create: async () => ({
                choices: [{
                  message: {
                    content: JSON.stringify({
                      candidates: Array.from({ length: 10 }, (_, i) => ({
                        name: `Physics Org ${i}`,
                        website: `https://physics-org-${i}.example.com`,
                        category: "resource",
                        services: "AP Physics",
                        isFree: true,
                        why: "Physics",
                      })),
                    }),
                  },
                }],
              }),
            },
          },
        },
        dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
        httpClient: {
          get: async (url) => {
            inFlight++;
            if (inFlight > maxObservedInFlight) maxObservedInFlight = inFlight;
            await new Promise((r) => setTimeout(r, 40));
            inFlight--;
            return { status: 200, headers: {}, data: `<title>${url} Physics</title><p>Physics Org</p>` };
          },
        },
      });
      const extCtx = svc.extractStepContext({ step: { title: "AP Physics", subject: "Physics" }, layer: "macro" });
      await svc.retrieveVerifiedExternalResources(extCtx, 10);
      assert.ok(maxObservedInFlight <= 5, `Max concurrent external checks must be <= 5, got ${maxObservedInFlight}`);
      reportSummary.boundedExternalConcurrency = maxObservedInFlight;
      console.log(`PASS Phase 3: Concurrent rate limiting (10/25 allowed, 15/25 429) & bounded external concurrency (max=${maxObservedInFlight} <= 5) verified.`);
    }

    // ── PHASE 4: Concurrency Load (10, 25, 50, 100) & Failure Modes ───────
    {
      const svc = new RagMarketplaceService();
      // Warm up index once
      await svc.recommendForStep({ step: { title: "SAT Prep", subject: "SAT" }, layer: "macro", limit: 5, allowExternal: false });

      const loadMetrics = {};
      const memBefore = process.memoryUsage().heapUsed;
      for (const n of [10, 25, 50, 100]) {
        const latencies = [];
        const tBatch = Date.now();
        await Promise.all(
          Array.from({ length: n }, async (_, i) => {
            const t0 = Date.now();
            const q = i % 2 === 0
              ? { title: "Digital SAT Preparation", subject: "SAT" }
              : { title: "University Application Strategy", subject: "University Application" };
            const r = await svc.recommendForStep({ step: q, layer: "macro", limit: 5, allowExternal: false });
            assert.strictEqual(r.recommendations.length, 5);
            latencies.push(Date.now() - t0);
          })
        );
        latencies.sort((a, b) => a - b);
        loadMetrics[`c${n}`] = {
          totalMs: Date.now() - tBatch,
          p50Ms: percentile(latencies, 50),
          p95Ms: percentile(latencies, 95),
          p99Ms: percentile(latencies, 99),
        };
      }
      const memDeltaMb = Math.round(((process.memoryUsage().heapUsed - memBefore) / (1024 * 1024)) * 100) / 100;
      reportSummary.concurrency = { ...loadMetrics, heapDeltaMb: memDeltaMb };

      // Failure mode: S3 unavailable + Groq unavailable -> graceful empty result, no crash, no secret leak
      const prevKey = process.env.AWS_MARKETPLACE_FILE_KEY;
      process.env.AWS_MARKETPLACE_FILE_KEY = "MISSING_P3_TEST_FILE.xlsx";
      s3MarketplaceService.clearCache();
      const failSvc = new RagMarketplaceService({
        groqClient: { chat: { completions: { create: async () => { throw new Error("Groq 503"); } } } },
      });
      const failRes = await failSvc.recommendForStep({ step: { title: "SAT Prep", subject: "SAT" }, layer: "macro" });
      assert.strictEqual(failRes.recommendations.length, 0);
      assert.ok(failRes.s3Error && failRes.s3Error.code === "NOT_FOUND");
      process.env.AWS_MARKETPLACE_FILE_KEY = prevKey;
      await s3MarketplaceService.getMarketplaceDataset();

      console.log("PASS Phase 4 (Concurrency P50/P95/P99 & Failure Modes):", JSON.stringify(reportSummary.concurrency));
    }

    // ── PHASE 5: Persistent Telemetry Across Restart ──────────────────────
    {
      const tmpLog = path.join(os.tmpdir(), `naavi_p3_telemetry_${Date.now()}.jsonl`);
      try {
        const t1 = new RagTelemetryService({ persistPath: tmpLog, persistEnabled: true });
        t1.recordEvent({
          retrievalMode: "hybrid",
          groqModel: "llama-3.1-8b-instant",
          groqInputTokens: 400,
          groqOutputTokens: 100,
          s3CacheHit: true,
          vectorIndexHit: true,
          retrievalMs: 12,
          totalApiMs: 15,
          resultCount: 5,
        });
        assert.strictEqual(t1.getSummary().counters.totalRequests, 1);

        // Simulate backend restart with a fresh RagTelemetryService instance
        const t2 = new RagTelemetryService({ persistPath: tmpLog, persistEnabled: true });
        const sum2 = t2.getSummary();
        assert.strictEqual(sum2.counters.totalRequests, 1, "Telemetry must survive backend restart");
        assert.strictEqual(sum2.counters.groqInputTokens, 400);
        assert.strictEqual(sum2.counters.groqOutputTokens, 100);
        assert.strictEqual(t2.getRecentEvents(5)[0].groqCostUsd, 0.000028);
        reportSummary.telemetryPersistence = { survivedRestart: true, counters: sum2.counters };
        console.log("PASS Phase 5 (Persistent Telemetry): survived restart with exact token & cost counts.");
      } finally {
        if (fs.existsSync(tmpLog)) fs.unlinkSync(tmpLog);
      }
    }

    console.log("P3_SUMMARY_JSON:", JSON.stringify(reportSummary));
    console.log("=== ALL P3 PRODUCTION VALIDATION TESTS PASSED ===");
  } finally {
    PartnerModel.find = origPartnerFind;
    MarketplaceAnalyticsModel.find = origAnalyticsFind;
  }
}

runTests().catch((err) => {
  console.error("P3 TEST FAILED:", err);
  process.exit(1);
});
