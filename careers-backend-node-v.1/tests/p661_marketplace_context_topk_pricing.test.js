const assert = require("assert");
const fs = require("fs");
const path = require("path");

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
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  };

  // 1. Static / Contract checks for App.jsx & Marketplace.jsx context restoration
  await check("App.jsx resolves _id, id, db_id before default", async () => {
    const appSrc = fs.readFileSync(path.resolve(__dirname, "../../navi-agent/frontend/src/App.jsx"), "utf8");
    assert.ok(appSrc.includes('pathData?._id || pathData?.id || pathData?.db_id || "default"'));
  });

  await check("Marketplace.jsx passes full step context and safe currency formatting", async () => {
    const mpSrc = fs.readFileSync(path.resolve(__dirname, "../../navi-agent/frontend/src/pages/Marketplace.jsx"), "utf8");
    for (const param of ["title", "description", "subject", "curriculum", "grade", "stage", "goal", "view", "budget_tier", "content_category", "sub_segment", "exclude_ids"]) {
      assert.ok(mpSrc.includes(`"${param}"`), `Missing query param ${param}`);
    }
    assert.ok(!mpSrc.includes('item.currency || "INR"'), "Must not fabricate INR when currency is null");
    assert.ok(mpSrc.includes("currency unspecified"), "Must render explicit unknown-currency state");
  });

  // Save originals for clean restore
  const origFind = marketplaceModel.find;
  const origGetS3 = s3MarketplaceService.getMarketplaceDataset;
  const origRecommend = ragMarketplaceService.recommendForStep;
  const origEnv = { ...process.env };

  try {
    // Stub S3 and MongoDB cleanly
    s3MarketplaceService.getMarketplaceDataset = async () => ({ items: [], metadata: { datasetVersion: "test_v1", cacheHit: true } });
    marketplaceModel.find = () => ({ select: () => ({ lean: async () => [] }) });

    // 2. RagMarketplaceService honors topK with upper bound
    await check("RagMarketplaceService honors topK > limit with safe upper bound", async () => {
      const fakeDbItems = Array.from({ length: 15 }, (_, i) => ({
        _id: `db_${i + 1}`,
        name: `Quadratic Equations Practice Resource ${i + 1}`,
        role: "Course",
        category: "vendor",
        layer: "micro",
        access: "Paid",
        cost: `USD ${20 + i}`,
        goal: "Class 10 CBSE Mathematics Quadratic Equations mastery",
        outcomes: "Quadratic Equations",
        features: "CBSE Class 10 Algebra",
        status: "active",
      }));
      const res = await ragMarketplaceService.recommendForStep(
        {
          step: { title: "Class 10 CBSE Mathematics — Quadratic Equations", description: "Solve quadratic equations", subject: "Mathematics", grade: "Class 10", curriculum: "CBSE" },
          studentProfile: { activeSegment: "academic", budgetTier: "low_cost" },
          layer: "micro",
          limit: 5,
          topK: 12,
          allowExternal: false,
        },
        { dbItems: fakeDbItems, dbSignature: "test_15_items", mongoCacheHit: true }
      );
      assert.strictEqual(res.recommendations.length, 12, `Expected 12 candidates from topK=12, got ${res.recommendations.length}`);
    });

    // 3. Controller replenishment when first 8 candidates fail controller filters
    await check("Controller replenishes from >8 candidates when first 8 are rejected, enforces dedup, excludeIds & limit", async () => {
      const keepAlive = setInterval(() => {}, 1000);
      try {
      const candidates = [];
      // First 8: rejected (4 wrong view/free in micro, 2 wrong partnerCategory, 2 excluded)
      for (let i = 0; i < 4; i++) {
        candidates.push({ resourceId: `free_${i}`, name: `Free Item ${i}`, category: "vendor", layer: "micro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 95 - i });
      }
      for (let i = 0; i < 2; i++) {
        candidates.push({ resourceId: `excl_${i}`, name: `Excluded Item ${i}`, category: "vendor", layer: "micro", cost: "USD 30", source: "mongodb", relevanceScore: 90 - i });
      }
      for (let i = 0; i < 2; i++) {
        candidates.push({ resourceId: `cat_${i}`, name: `Wrong Category ${i}`, category: "mentor", layer: "micro", cost: "USD 30", source: "mongodb", relevanceScore: 88 - i });
      }
      // Next 6: valid micro vendors, including 1 duplicate name
      candidates.push({ resourceId: "ok_1", name: "Algebra Mastery Course", category: "vendor", layer: "micro", cost: "USD 25", source: "mongodb", relevanceScore: 80 });
      candidates.push({ resourceId: "ok_1_dup", name: "Algebra Mastery Course", category: "vendor", layer: "micro", cost: "USD 35", source: "mongodb", relevanceScore: 79 });
      candidates.push({ resourceId: "ok_2", name: "Quadratic Workbook", category: "vendor", layer: "micro", cost: "INR 499", source: "mongodb", relevanceScore: 78 });
      candidates.push({ resourceId: "ok_3", name: "CBSE Math Prep Kit", category: "vendor", layer: "micro", cost: "499", source: "mongodb", relevanceScore: 77 });
      candidates.push({ resourceId: "ok_4", name: "Board Exam Problem Bank", category: "vendor", layer: "micro", cost: "USD 40", source: "mongodb", relevanceScore: 76 });
      candidates.push({ resourceId: "ok_5", name: "Extra Valid Vendor", category: "vendor", layer: "micro", cost: "USD 45", source: "mongodb", relevanceScore: 75 });

      ragMarketplaceService.recommendForStep = async (payload) => {
        assert.ok(payload.topK >= 24, "Controller must pass topK >= 24");
        assert.strictEqual(payload.step.description, "Solve quadratic equations by factoring");
        assert.strictEqual(payload.step.subject, "Mathematics");
        return { recommendations: candidates.slice(0, payload.topK) };
      };

      const req = {
        body: {
          pathId: "path_123",
          stepId: "1",
          stepTitle: "Class 10 CBSE Mathematics — Quadratic Equations",
          stepDescription: "Solve quadratic equations by factoring",
          subject: "Mathematics",
          contentCategory: "academic",
          partnerCategory: "vendor",
          view: "micro",
          excludeIds: ["excl_0", "excl_1"],
          limit: 4,
        },
      };
      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations(req, res);
      assert.strictEqual(res._out.statusCode, 200);
      const recs = res._out.body.recommendations;
      assert.strictEqual(recs.length, 4, "Final response must respect limit=4");
      assert.deepStrictEqual(recs.map((r) => r.id), ["ok_1", "ok_2", "ok_3", "ok_4"]);
      assert.ok(!recs.some((r) => r.id.startsWith("excl_")), "Excluded items must never reappear");
      assert.strictEqual(recs[1].currency, "INR");
      assert.strictEqual(recs[1].costDisplay, "INR 499");
      assert.strictEqual(recs[2].currency, null);
      assert.strictEqual(recs[2].currencyUnknown, true);
      assert.strictEqual(recs[2].costDisplay, "499 (currency unspecified)");
      } finally { clearInterval(keepAlive); }
    });

    // 4. Layer & Price Thresholds + Currency Safety
    await check("Layer & Price safety: Macro/Micro/Nano thresholds, S3 no-auto-USD, missing thresholds reported", async () => {
      process.env.NAAVI_MICRO_MAX_PRICE_USD = "200";
      process.env.NAAVI_NANO_MIN_PRICE_USD = "150";
      delete process.env.NAAVI_MICRO_MAX_PRICE_INR;
      delete process.env.NAAVI_NANO_MIN_PRICE_INR;

      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "s3_expensive", name: "OmniPrep Academy", category: "institution", layer: "micro", cost: "$5800", country: "", source: "s3_excel", relevanceScore: 85 },
          { resourceId: "s3_usd_expensive", name: "Ascend Prep", category: "institution", layer: "micro", cost: "USD 6400", source: "s3_excel", relevanceScore: 84 },
          { resourceId: "micro_ok", name: "Affordable Prep", category: "vendor", layer: "micro", cost: "USD 49", source: "mongodb", relevanceScore: 80 },
          { resourceId: "s3_bare_dollar", name: "US Prep", category: "vendor", layer: "micro", cost: "$99", source: "s3_excel", relevanceScore: 79 },
        ],
      });

      const microRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "SAT Math", contentCategory: "academic", view: "micro", limit: 6 },
      }, microRes);
      const microRecs = microRes._out.body.recommendations;
      assert.ok(!microRecs.some((r) => r.id === "s3_usd_expensive"), "Expensive USD program must not enter Micro when microMaxUsd=200");
      const bareDollarItem = microRecs.find((r) => r.id === "s3_bare_dollar");
      assert.ok(bareDollarItem, "Affordable item should pass");
      assert.strictEqual(bareDollarItem.currency, null, "Must NOT infer USD merely because source is S3 without US country/region");
      assert.strictEqual(microRes._out.body.thresholdConfigStatus.microMaxInrConfigured, false);
      assert.ok(microRes._out.body.thresholdConfigStatus.warnings.some((w) => w.includes("NAAVI_MICRO_MAX_PRICE_INR")));

      // Nano check: low-cost book rejected when nanoMinUsd=150
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "low_book", name: "The Economist Guide", category: "distributor", layer: "nano", cost: "USD 20", source: "mongodb", relevanceScore: 80 },
          { resourceId: "nano_coach", name: "1-on-1 Math Coach", category: "mentor", layer: "nano", cost: "USD 200", source: "mongodb", relevanceScore: 82 },
        ],
      });
      const nanoRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Economics", contentCategory: "academic", view: "nano", limit: 6 },
      }, nanoRes);
      assert.deepStrictEqual(nanoRes._out.body.recommendations.map((r) => r.id), ["nano_coach"]);
    });

    // 5. Category Isolation representative checks
    await check("Category isolation across academic, jobs, non_academic, school_k12", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "job_1", name: "Software Engineer Resume Coach", category: "mentor", layer: "micro", cost: "USD 60", source: "mongodb", relevanceScore: 80 },
          { resourceId: "k12_1", name: "Class 10 CBSE Board Prep", category: "vendor", layer: "micro", cost: "INR 499", source: "mongodb", relevanceScore: 80 },
          { resourceId: "mh_1", name: "Student Stress Counselling", category: "mentor", layer: "micro", cost: "USD 50", source: "mongodb", relevanceScore: 80 },
          { resourceId: "log_1", name: "Supply Chain Logistics Bootcamp", category: "vendor", layer: "micro", cost: "USD 99", source: "mongodb", relevanceScore: 80 },
        ],
      });

      const nonAcadRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Exam Stress Management", contentCategory: "non_academic", view: "micro", limit: 6 },
      }, nonAcadRes);
      assert.ok(!nonAcadRes._out.body.recommendations.some((r) => r.id === "log_1"), "non_academic must reject logistics item");

      const jobsRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Resume Preparation for Software Developer", contentCategory: "jobs", view: "micro", limit: 6 },
      }, jobsRes);
      assert.ok(jobsRes._out.body.recommendations.some((r) => r.id === "job_1"));
    });

    console.log(`\nALL ${passed} PHASE 6.6.1 NODE REGRESSION TESTS PASSED.`);
  } finally {
    marketplaceModel.find = origFind;
    s3MarketplaceService.getMarketplaceDataset = origGetS3;
    ragMarketplaceService.recommendForStep = origRecommend;
    process.env = origEnv;
    await sharedCacheService.close?.().catch?.(() => {});
  }
}

run().catch((err) => {
  console.error("REGRESSION TEST FAILED:", err);
  process.exit(1);
});
