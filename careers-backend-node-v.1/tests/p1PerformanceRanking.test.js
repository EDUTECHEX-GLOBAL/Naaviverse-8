const assert = require("assert");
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
const MarketPlaceController = require("../controllers/MarketPlaceController");
const marketplaceModel = require("../models/MarketplaceModel");
const PartnerModel = require("../models/PartnerModel");
const MarketplaceAnalyticsModel = require("../models/MarketplaceAnalyticsModel");

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(p) {
      this.body = p;
      return this;
    },
  };
}

async function runTests() {
  console.log("=== RUNNING P1 PERFORMANCE & RANKING TESTS ===");

  const origPartnerFind = PartnerModel.find;
  const origAnalyticsFind = MarketplaceAnalyticsModel.find;
  PartnerModel.find = () => ({ select: () => ({ lean: async () => [] }) });
  MarketplaceAnalyticsModel.find = () => ({ lean: async () => [] });

  try {
    const { items: s3Items, metadata: s3Meta } = await s3MarketplaceService.getMarketplaceDataset();
    assert.strictEqual(s3Items.length, 1000);

    // ── 1. Vector Index Cache Hit & Invalidation (S3 version & DB updates) ─
    {
      const svc = new RagMarketplaceService();
      let chunkCalls = 0;
      const origPrepare = svc.prepareDocumentChunks.bind(svc);
      svc.prepareDocumentChunks = (...args) => {
        chunkCalls++;
        return origPrepare(...args);
      };

      const ctx = svc.extractStepContext({ step: { title: "Digital SAT Prep", subject: "SAT" }, layer: "macro" });

      // Cold build
      const t0 = Date.now();
      const r1 = await svc.retrieveFromInternalIndex(ctx, {
        s3Items,
        dbItems: [],
        datasetVersion: s3Meta.datasetVersion,
        dbSignature: "0:0",
      });
      const coldMs = Date.now() - t0;
      assert.strictEqual(chunkCalls, 1000, "Cold build prepares 1000 docs");
      assert.ok(r1.length > 0);

      // Warm cache hit -> prepareDocumentChunks MUST NOT be called
      const t1 = Date.now();
      const r2 = await svc.retrieveFromInternalIndex(ctx, {
        s3Items,
        dbItems: [],
        datasetVersion: s3Meta.datasetVersion,
        dbSignature: "0:0",
      });
      const warmMs = Date.now() - t1;
      assert.strictEqual(chunkCalls, 1000, "Warm cache hit must skip prepareDocumentChunks()");
      assert.strictEqual(r2.length, r1.length);

      // S3 dataset version change -> triggers rebuild
      await svc.retrieveFromInternalIndex(ctx, {
        s3Items,
        dbItems: [],
        datasetVersion: `${s3Meta.datasetVersion}_v2`,
        dbSignature: "0:0",
      });
      assert.strictEqual(chunkCalls, 2000, "S3 datasetVersion change must invalidate & rebuild index");

      // MongoDB update (dbSignature change) -> triggers rebuild
      await svc.retrieveFromInternalIndex(ctx, {
        s3Items,
        dbItems: [{ _id: "db_1", name: "SAT Elite", category: "vendor", layer: "macro", goal: "SAT Math" }],
        datasetVersion: `${s3Meta.datasetVersion}_v2`,
        dbSignature: "1:1700000000000",
      });
      assert.strictEqual(chunkCalls, 3001, "MongoDB dbSignature change must invalidate & rebuild index");

      console.log(`PASS 1 (Vector Index Cache): cold=${coldMs}ms, warm=${warmMs}ms, invalidation on S3 & DB changes verified.`);
    }

    // ── 2. MongoDB Short-TTL Caching, Projection & Invalidation ───────────
    {
      const origFind = marketplaceModel.find;
      let dbFindCalls = 0;
      let selectProjectionUsed = null;

      marketplaceModel.find = () => ({
        select(proj) {
          selectProjectionUsed = proj;
          return {
            lean: async () => {
              dbFindCalls++;
              return [
                {
                  _id: "507f1f77bcf86cd799439099",
                  name: "Mongo SAT Mastery",
                  category: "vendor",
                  role: "vendor",
                  layer: "macro",
                  goal: "Digital SAT Prep",
                  status: "active",
                  updatedAt: new Date("2026-11-25T10:00:00Z"),
                },
              ];
            },
          };
        },
      });

      try {
        MarketPlaceController.invalidateDbMarketplaceCache();

        const res1 = createMockRes();
        await MarketPlaceController.getSmartStepRecommendations(
          { body: { step: { title: "SAT Prep", subject: "SAT" }, layer: "macro", limit: 5 } },
          res1
        );
        assert.strictEqual(res1.statusCode, 200);
        assert.strictEqual(dbFindCalls, 1);
        assert.ok(selectProjectionUsed && selectProjectionUsed.includes("name"), "Must use field projection");

        // Second call within TTL -> 0 additional DB queries
        const res2 = createMockRes();
        await MarketPlaceController.getSmartStepRecommendations(
          { body: { step: { title: "SAT Prep", subject: "SAT" }, layer: "macro", limit: 5 } },
          res2
        );
        assert.strictEqual(dbFindCalls, 1, "Second call within TTL must hit MongoDB cache");

        // Invalidate cache -> forces fresh DB read
        MarketPlaceController.invalidateDbMarketplaceCache();
        const res3 = createMockRes();
        await MarketPlaceController.getSmartStepRecommendations(
          { body: { step: { title: "SAT Prep", subject: "SAT" }, layer: "macro", limit: 5 } },
          res3
        );
        assert.strictEqual(dbFindCalls, 2, "Cache invalidation must trigger fresh MongoDB read");
        console.log("PASS 2 (MongoDB Cache & Projection): TTL cache hit, projection, and invalidation verified.");
      } finally {
        marketplaceModel.find = origFind;
      }
    }

    // ── 3 & 4. Parallel External Verification + Parked/Soft-404/Identity ──
    {
      const mockGroq = {
        chat: {
          completions: {
            create: async () => ({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      candidates: [
                        {
                          name: "Khan Academy Physics",
                          website: "https://khanacademy.org/physics",
                          category: "resource",
                          services: "Free AP Physics 1 & Classical Mechanics",
                          isFree: true,
                          why: "Comprehensive free AP Physics curriculum",
                        },
                        {
                          name: "Parked Physics Site",
                          website: "https://parked-physics.example.com",
                          category: "vendor",
                          services: "Physics tutoring",
                          isFree: false,
                          why: "Physics",
                        },
                        {
                          name: "Soft404 Physics",
                          website: "https://soft404.example.com/physics",
                          category: "vendor",
                          services: "Physics tutoring",
                          isFree: false,
                          why: "Physics",
                        },
                        {
                          name: "Mismatched Brand",
                          website: "https://unrelated-cooking.example.com",
                          category: "vendor",
                          services: "Physics",
                          isFree: false,
                          why: "Physics",
                        },
                      ],
                    }),
                  },
                },
              ],
            }),
          },
        },
      };

      const svc = new RagMarketplaceService({
        groqClient: mockGroq,
        dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
        httpClient: {
          get: async (url) => {
            await new Promise((r) => setTimeout(r, 120));
            if (url.includes("parked-physics")) {
              return { status: 200, headers: {}, data: "<title>Buy This Domain - SedoParking</title>" };
            }
            if (url.includes("soft404")) {
              return { status: 200, headers: {}, data: "<title>404 Not Found</title><p>This page does not exist</p>" };
            }
            if (url.includes("unrelated-cooking")) {
              return { status: 200, headers: {}, data: "<title>Gourmet Recipes</title><p>Best pasta</p>" };
            }
            return {
              status: 200,
              headers: {},
              data: "<title>Khan Academy | AP Physics 1 & Mechanics</title><p>Free Physics courses</p>",
            };
          },
        },
      });

      const ctx = svc.extractStepContext({
        step: { title: "AP Physics 1 & Mechanics", subject: "Physics" },
        layer: "macro",
      });
      const tStart = Date.now();
      const verified = await svc.retrieveVerifiedExternalResources(ctx, 4);
      const elapsed = Date.now() - tStart;

      assert.ok(elapsed < 380, `Parallel verification should finish in <380ms (4x120ms=480ms if sequential), got ${elapsed}ms`);
      assert.strictEqual(verified.length, 1, "Only the genuine verified provider should pass");
      assert.strictEqual(verified[0].name, "Khan Academy Physics");
      assert.notStrictEqual(verified[0].relevanceScore, 78, "Must not use hardcoded 78 external score");
      assert.ok(verified[0].relevanceScore >= 50 && verified[0].relevanceScore <= 95);
      console.log(`PASS 3-4 (Parallel Verification & Provider Authenticity): 4 URLs checked in ${elapsed}ms; parked/soft-404/mismatched rejected.`);
    }

    // ── 5. Ranking Normalization & Candidate Pool Retention ───────────────
    {
      const svc = new RagMarketplaceService();
      const ctx = svc.extractStepContext({
        step: { title: "Digital SAT Preparation", description: "SAT Math and Reading mock exams", subject: "SAT" },
        layer: "macro",
      });

      // Add a MongoDB item with modest lexical match so it would have been past rank 40
      const mongoItem = {
        _id: "507f1f77bcf86cd799439088",
        name: "Partner SAT Workshop",
        category: "vendor",
        role: "vendor",
        layer: "macro",
        goal: "SAT",
        status: "active",
      };

      const ranked = await svc.retrieveFromInternalIndex(ctx, {
        s3Items,
        dbItems: [mongoItem],
        datasetVersion: s3Meta.datasetVersion,
        dbSignature: "1:1",
      });

      assert.ok(ranked.length >= 40, "Top candidate pool should retain >40 items");
      assert.ok(ranked[0].relevanceScore >= 55, `Calibrated top SAT score should be >= 55 (was ~33 pre-P1), got ${ranked[0].relevanceScore}`);
      assert.ok(ranked.some((r) => r._id === "507f1f77bcf86cd799439088"), "MongoDB item must not be truncated before analytics");
      console.log(`PASS 5 (Ranking Calibration): top SAT score=${ranked[0].relevanceScore}, normalizedSim=${ranked[0].normalizedSimilarity}, poolSize=${ranked.length}`);
    }

    console.log("=== ALL P1 PERFORMANCE & RANKING TESTS PASSED ===");
  } finally {
    PartnerModel.find = origPartnerFind;
    MarketplaceAnalyticsModel.find = origAnalyticsFind;
  }
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
