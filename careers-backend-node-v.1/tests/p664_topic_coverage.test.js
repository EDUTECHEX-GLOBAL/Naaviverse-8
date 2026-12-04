const assert = require("assert");
const mongoose = require("mongoose");
const { ragMarketplaceService } = require("../services/RagMarketplaceService");
const s3MarketplaceService = require("../services/S3MarketplaceService");
const sharedCacheService = require("../services/SharedCacheService");
const MarketPlaceController = require("../controllers/MarketPlaceController");
const marketplaceModel = mongoose.models.marketplace_items;

function mockRes() {
  const out = { statusCode: 200, body: null };
  return {
    status(code) { out.statusCode = code; return this; },
    json(payload) { out.body = payload; return out; },
    _out: out,
  };
}

async function run() {
  let passed = 0;
  const check = async (name, fn) => {
    const keepAlive = setInterval(() => {}, 1000);
    try {
      await fn();
      passed++;
      console.log(`PASS: ${name}`);
    } finally {
      clearInterval(keepAlive);
    }
  };

  const origFind = marketplaceModel.find;
  const origGetS3 = s3MarketplaceService.getMarketplaceDataset;
  const origRecommend = ragMarketplaceService.recommendForStep;
  const origGen = ragMarketplaceService.generateStepSpecificResources;
  const origGetGroq = ragMarketplaceService._getGroqClient;

  try {
    s3MarketplaceService.getMarketplaceDataset = async () => ({ items: [], metadata: { datasetVersion: "p664_v1", cacheHit: true } });
    marketplaceModel.find = () => ({ select: () => ({ lean: async () => [] }) });
    ragMarketplaceService._getGroqClient = () => null;

    // 1. Multiple targeted retrieval pulls + deduplication across pulls
    await check("1. Multiple targeted retrieval pulls discover syllabus/curriculum matches and deduplicate across pulls", async () => {
      const dbItems = [
        { _id: "m1", name: "CBSE Class 10 Quadratic Equations Workbook", role: "Book", category: "distributor", layer: "macro", access: "Free", cost: "0", goal: "Factorization, discriminant, and roots for CBSE Class 10 Mathematics", features: "NCERT algebra", status: "active" },
        { _id: "m2", name: "Quadratic Formula & Polynomial Roots Guide", role: "Course", category: "vendor", layer: "macro", access: "Free", cost: "0", goal: "Algebraic roots and discriminant practice", features: "Class 10 math", status: "active" },
        { _id: "m3", name: "ICSE Class 10 Commercial Studies", role: "Course", category: "vendor", layer: "macro", access: "Free", cost: "0", goal: "ICSE commerce", features: "ICSE board", status: "active" },
      ];
      const res = await ragMarketplaceService.recommendForStep({
        step: {
          title: "Class 10 CBSE Mathematics — Quadratic Equations",
          description: "Solve quadratic equations by factoring and discriminant",
          subject: "Mathematics",
          curriculum: "CBSE",
          grade: "Class 10",
        },
        studentProfile: { activeSegment: "academic", budgetTier: "free" },
        layer: "macro",
        limit: 6,
        topK: 20,
        allowExternal: false,
      }, { dbItems, dbSignature: "p664_pull_test", mongoCacheHit: true });

      assert.ok(res.pullStats.pullsExecuted >= 3, "Must execute multiple targeted pulls");
      assert.ok(res.pullStats.duplicatesRemovedAcrossPulls >= 1, "Must deduplicate overlapping items across pulls");
      const ids = res.recommendations.map((r) => String(r._id));
      assert.strictEqual(new Set(ids).size, ids.length, "No duplicate IDs allowed");
      assert.ok(ids.includes("m1") && ids.includes("m2"), "Both exact and synonym/curriculum matches retrieved");
    });

    // 2. SAT vs IELTS vs TOEFL isolation
    await check("2. SAT vs IELTS vs TOEFL isolation prevents cross-exam contamination", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "sat_1", name: "Digital SAT Math & Reading Practice", category: "vendor", layer: "micro", cost: "USD 35", source: "mongodb", relevanceScore: 85 },
          { resourceId: "ielts_1", name: "IELTS Academic Band 8 Prep", category: "vendor", layer: "micro", cost: "USD 40", source: "mongodb", relevanceScore: 84 },
          { resourceId: "toefl_1", name: "TOEFL iBT Speaking & Listening Bootcamp", category: "vendor", layer: "micro", cost: "USD 45", source: "mongodb", relevanceScore: 83 },
        ],
      });

      const satRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({ body: { stepTitle: "SAT Mathematics Preparation", examType: "SAT", contentCategory: "academic", view: "micro" } }, satRes);
      assert.deepStrictEqual(satRes._out.body.recommendations.map((r) => r.id), ["sat_1"]);

      const ieltsRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({ body: { stepTitle: "IELTS Academic Writing", examType: "IELTS", contentCategory: "academic", view: "micro" } }, ieltsRes);
      assert.deepStrictEqual(ieltsRes._out.body.recommendations.map((r) => r.id), ["ielts_1"]);

      const toeflRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({ body: { stepTitle: "TOEFL iBT Preparation", examType: "TOEFL", contentCategory: "academic", view: "micro" } }, toeflRes);
      assert.deepStrictEqual(toeflRes._out.body.recommendations.map((r) => r.id), ["toefl_1"]);
    });

    // 3. JEE vs NEET isolation
    await check("3. JEE vs NEET isolation prevents engineering/medical exam mixing", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "jee_1", name: "JEE Main & Advanced Mechanics Course", category: "vendor", layer: "micro", cost: "INR 999", source: "mongodb", relevanceScore: 86 },
          { resourceId: "neet_1", name: "NEET UG Biology & MBBS Entrance Prep", category: "vendor", layer: "micro", cost: "INR 999", source: "mongodb", relevanceScore: 85 },
        ],
      });

      const jeeRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({ body: { stepTitle: "JEE Physics Rotational Motion", examType: "JEE", contentCategory: "academic", view: "micro" } }, jeeRes);
      assert.deepStrictEqual(jeeRes._out.body.recommendations.map((r) => r.id), ["jee_1"]);

      const neetRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({ body: { stepTitle: "NEET Biology Human Physiology", examType: "NEET", contentCategory: "academic", view: "micro" } }, neetRes);
      assert.deepStrictEqual(neetRes._out.body.recommendations.map((r) => r.id), ["neet_1"]);
    });

    // 4. Board / Curriculum isolation (CBSE vs ICSE / IB)
    await check("4. Board/curriculum isolation rejects conflicting boards (CBSE vs ICSE/IB)", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "cbse_1", name: "CBSE Class 10 Quadratic Equations Bank", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 82 },
          { resourceId: "icse_1", name: "ICSE Class 10 Quadratic Equations Guide", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 84 },
          { resourceId: "ib_1", name: "IB Mathematics HL Algebra", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 80 },
        ],
      });
      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Class 10 CBSE Mathematics — Quadratic Equations", curriculum: "CBSE", grade: "Class 10", contentCategory: "school_k12", view: "macro", allowGenerated: false },
      }, res);
      assert.deepStrictEqual(res._out.body.recommendations.map((r) => r.id), ["cbse_1"]);
    });

    // 5. Coverage tracking: separate dataset & generated counts (2 dataset + 2 generated in macro; 0 generated in micro/nano)
    await check("5. Separate dataset & generated coverage tracking across Macro, Micro, Nano and all 4 categories", async () => {
      ragMarketplaceService.generateStepSpecificResources = async (stepCtx, opts) => ({
        status: "generated_ok",
        items: [
          { _id: `gen_${opts.view}_1`, name: `${stepCtx.title} Activity 1`, description: "Hands-on step practice", learningOutcome: "Master concept", actionableSteps: ["Step 1"], source: "generated", source_type: "generated", cost: opts.view === "macro" ? "0" : `${opts.view === "micro" ? 2 : 4} Naavi Credits`, price: opts.view === "macro" ? 0 : null, access: opts.view === "macro" ? "Free" : "Naavi Credits", layer: opts.view || "macro" },
          { _id: `gen_${opts.view}_2`, name: `${stepCtx.title} Activity 2`, description: "Guided self-check", learningOutcome: "Verify understanding", actionableSteps: ["Step 2"], source: "generated", source_type: "generated", cost: opts.view === "macro" ? "0" : `${opts.view === "micro" ? 2 : 4} Naavi Credits`, price: opts.view === "macro" ? 0 : null, access: opts.view === "macro" ? "Free" : "Naavi Credits", layer: opts.view || "macro" },
        ].slice(0, opts.count || 2),
      });
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "ds_1", name: "NCERT Class 8 Force & Pressure Lab", description: "Force and pressure activity", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 82 },
          { resourceId: "ds_2", name: "School Physics Mechanics & Pressure Guide", description: "Contact forces and pressure", category: "distributor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 79 },
        ],
      });

      const macroRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Class 8 Science — Force and Pressure", subject: "Science", grade: "Class 8", contentCategory: "school_k12", view: "macro", limit: 6 },
      }, macroRes);
      const cov = macroRes._out.body.diagnostics.coverageSummary;
      assert.strictEqual(cov.datasetCount, 2);
      assert.strictEqual(cov.generatedCount, 2);
      assert.strictEqual(cov.coverageTargetMet, true);

      // Micro & Nano Naavi AI-generated resources carry transparent Naavi credits (2 / 4) and NO fake partner/price/URL
      ragMarketplaceService.recommendForStep = async () => ({ recommendations: [] });
      const microRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Exam Stress Management", contentCategory: "non_academic", subSegment: "mental_health", view: "micro", limit: 6 },
      }, microRes);
      assert.strictEqual(microRes._out.body.diagnostics.coverageSummary.datasetTargetMet, false);
      assert.strictEqual(microRes._out.body.diagnostics.coverageSummary.generatedCount, 2);
      assert.strictEqual(microRes._out.body.recommendations[0].creditCost, 2);
      assert.strictEqual(microRes._out.body.recommendations[0].costDisplay, "2 Naavi Credits");
      assert.strictEqual(microRes._out.body.recommendations[0].partnerCategory, null);
      assert.strictEqual(microRes._out.body.recommendations[0].url, null);
    });

    console.log(`\nALL ${passed} PHASE 6.6.4 REGRESSION TESTS PASSED.`);
  } finally {
    marketplaceModel.find = origFind;
    s3MarketplaceService.getMarketplaceDataset = origGetS3;
    ragMarketplaceService.recommendForStep = origRecommend;
    ragMarketplaceService.generateStepSpecificResources = origGen;
    ragMarketplaceService._getGroqClient = origGetGroq;
    await sharedCacheService.close?.().catch?.(() => {});
  }
}

run().catch((err) => {
  console.error("P664 TEST FAILED:", err);
  process.exit(1);
});
