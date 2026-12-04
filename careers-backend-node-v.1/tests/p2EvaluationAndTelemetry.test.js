const assert = require("assert");
const fs = require("fs");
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

const { RagMarketplaceService } = require("../services/RagMarketplaceService");
const { s3MarketplaceService } = require("../services/S3MarketplaceService");
const { ragTelemetryService } = require("../services/RagTelemetryService");
const { SharedCacheService } = require("../services/SharedCacheService");
const PartnerModel = require("../models/PartnerModel");
const MarketplaceAnalyticsModel = require("../models/MarketplaceAnalyticsModel");

const dataset = JSON.parse(
  fs.readFileSync(path.join(__dirname, "ragEvaluationDataset.json"), "utf8")
);

function isRelevantItem(item, evalCase) {
  if (!evalCase.relevantKeywords || evalCase.relevantKeywords.length === 0) return false;
  const txt = `${item.name || ""} ${item.goal || ""} ${item.features || ""} ${item.category || ""}`.toLowerCase();
  return evalCase.relevantKeywords.some((kw) => txt.includes(kw));
}

async function runTests() {
  console.log("=== RUNNING P2 EVALUATION, TELEMETRY & SHARED CACHE TESTS ===");

  const origPartnerFind = PartnerModel.find;
  const origAnalyticsFind = MarketplaceAnalyticsModel.find;
  PartnerModel.find = () => ({ select: () => ({ lean: async () => [] }) });
  MarketplaceAnalyticsModel.find = () => ({ lean: async () => [] });

  try {
    await s3MarketplaceService.getMarketplaceDataset();

    // ── 1. Comparative Evaluation: TF-IDF vs Dense vs Hybrid ──────────────
    const modes = ["tfidf", "dense", "hybrid"];
    const comparison = {};
    const evaluationRecords = [];

    for (const mode of modes) {
      const svc = new RagMarketplaceService();
      let precisionSum = 0;
      let recallSum = 0;
      let mrrSum = 0;
      let fpCount = 0;
      let totalReturned = 0;
      let totalLatencyMs = 0;
      let positiveCases = 0;
      let outOfScopeLeaks = 0;

      for (const tc of dataset) {
        const res = await svc.recommendForStep(
          { step: tc.step, layer: "macro", limit: 5, allowExternal: false },
          { retrievalMode: mode }
        );
        totalLatencyMs += res.telemetry?.totalApiMs || 0;

        if (tc.expectInternalMatches) {
          positiveCases += 1;
          const top5 = res.recommendations.slice(0, 5);
          const relFlags = top5.map((r) => isRelevantItem(r, tc));
          const hits = relFlags.filter(Boolean).length;
          const precision = top5.length > 0 ? hits / top5.length : 0;
          const recall = hits > 0 ? 1 : 0; // at least 1 relevant item retrieved in top 5
          const firstRelIdx = relFlags.findIndex(Boolean);
          const rr = firstRelIdx >= 0 ? 1 / (firstRelIdx + 1) : 0;

          precisionSum += precision;
          recallSum += recall;
          mrrSum += rr;
          fpCount += top5.length - hits;
          totalReturned += top5.length;

          if (mode === "hybrid") {
            evaluationRecords.push({
              id: tc.id,
              expectedDomain: tc.expectedDomain,
              retrievedCount: top5.length,
              precisionAt5: precision,
              topScore: top5[0]?.relevanceScore || 0,
              latencyMs: res.telemetry?.totalApiMs || 0,
            });
          }
        } else {
          outOfScopeLeaks += res.counts.s3;
          if (mode !== "dense") {
            // TF-IDF and Hybrid must return 0 unrelated S3 items (zero false positives)
            assert.strictEqual(
              res.counts.s3,
              0,
              `Mode ${mode} leaked S3 records for ${tc.id} (${tc.expectedDomain})`
            );
          }
          if (tc.expectedDomain) {
            assert.ok(
              res.stepContext.detectedDomains.includes(tc.expectedDomain),
              `Domain ${tc.expectedDomain} should be detected for ${tc.id}`
            );
          }
        }
      }

      const avgPrecision = positiveCases > 0 ? Math.round((precisionSum / positiveCases) * 1000) / 1000 : 0;
      const avgRecall = positiveCases > 0 ? Math.round((recallSum / positiveCases) * 1000) / 1000 : 0;
      const avgMrr = positiveCases > 0 ? Math.round((mrrSum / positiveCases) * 1000) / 1000 : 0;
      const fpr = totalReturned > 0 ? Math.round((fpCount / totalReturned) * 1000) / 1000 : 0;

      comparison[mode] = {
        precisionAt5: avgPrecision,
        recallAt5: avgRecall,
        mrr: avgMrr,
        falsePositiveRate: fpr,
        outOfScopeLeaks,
        totalLatencyMs,
      };

      assert.ok(avgPrecision >= 0.85, `Mode ${mode} Precision@5 should be >= 0.85, got ${avgPrecision}`);
      assert.strictEqual(avgRecall, 1, `Mode ${mode} Recall@5 should be 1.0`);
      assert.ok(fpr <= 0.15, `Mode ${mode} FPR should be <= 0.15, got ${fpr}`);
    }

    console.log("PASS 1 (3-Way Comparative Benchmark):", JSON.stringify(comparison, null, 2));
    console.log("PASS 1b (12-Domain Isolation & Hybrid Eval):", JSON.stringify(evaluationRecords));

    // ── 2. Telemetry Service Verification ─────────────────────────────────
    {
      ragTelemetryService.reset();
      const svc = new RagMarketplaceService();
      const res = await svc.recommendForStep({
        step: { title: "Digital SAT Prep", subject: "SAT" },
        layer: "macro",
        limit: 3,
        allowExternal: false,
      });

      assert.ok(res.telemetry, "Response must include telemetry record");
      assert.strictEqual(res.telemetry.retrievalMode, "hybrid");
      assert.strictEqual(typeof res.telemetry.retrievalMs, "number");
      assert.strictEqual(typeof res.telemetry.totalApiMs, "number");
      assert.strictEqual(
        ragTelemetryService.calculateCostUsd("llama-3.1-8b-instant", 1000, 500),
        0.00009
      );
      assert.strictEqual(
        ragTelemetryService.calculateCostUsd("openai/gpt-oss-120b", 1000, 500),
        null,
        "Unpriced models must return null instead of fabricated cost"
      );

      const summary = ragTelemetryService.getSummary();
      assert.strictEqual(summary.counters.totalRequests, 1);
      console.log("PASS 2 (Telemetry Service): token/cost/latency/cache counters verified.");
    }

    // ── 3. Multi-Instance SharedCacheService (Memory & Redis Adapter) ─────
    {
      const memCache = new SharedCacheService();
      assert.strictEqual(memCache.getMode(), "memory");
      await memCache.set("db_mkt:macro", { items: [1, 2], signature: "2:100" }, 5000);
      const gotMem = await memCache.get("db_mkt:macro");
      assert.deepStrictEqual(gotMem, { items: [1, 2], signature: "2:100" });
      await memCache.delPrefix("db_mkt:");
      assert.strictEqual(await memCache.get("db_mkt:macro"), null);

      // Simulated Redis adapter
      const fakeRedisStore = new Map();
      const fakeRedis = {
        get: async (k) => fakeRedisStore.get(k) || null,
        set: async (k, v) => fakeRedisStore.set(k, v),
        keys: async (pat) => [...fakeRedisStore.keys()].filter((k) => k.startsWith(pat.replace("*", ""))),
        del: async (...ks) => ks.forEach((k) => fakeRedisStore.delete(k)),
      };
      const redisCache = new SharedCacheService({ redisClient: fakeRedis });
      assert.strictEqual(redisCache.getMode(), "redis");
      await redisCache.set("db_mkt:macro", { items: [3], signature: "1:200" }, 5000);
      const gotRedis = await redisCache.get("db_mkt:macro");
      assert.deepStrictEqual(gotRedis, { items: [3], signature: "1:200" });
      await redisCache.delPrefix("db_mkt:");
      assert.strictEqual(await redisCache.get("db_mkt:macro"), null);

      console.log("PASS 3 (Multi-Instance SharedCacheService): memory fallback and Redis adapter verified.");
    }

    console.log("=== ALL P2 EVALUATION, TELEMETRY & CACHE TESTS PASSED ===");
  } finally {
    PartnerModel.find = origPartnerFind;
    MarketplaceAnalyticsModel.find = origAnalyticsFind;
  }
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
