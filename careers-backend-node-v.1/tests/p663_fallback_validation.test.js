const assert = require("assert");
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const { ragMarketplaceService, RagMarketplaceService } = require("../services/RagMarketplaceService");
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
  const origCreate = marketplaceModel.create;
  const origInsertMany = marketplaceModel.insertMany;
  const origGetS3 = s3MarketplaceService.getMarketplaceDataset;
  const origRecommend = ragMarketplaceService.recommendForStep;
  const origRetrieveExt = ragMarketplaceService.retrieveVerifiedExternalResources;
  const origGen = ragMarketplaceService.generateStepSpecificResources;
  const origGetGroq = ragMarketplaceService._getGroqClient;

  let writeAttempted = false;
  marketplaceModel.create = async () => { writeAttempted = true; throw new Error("DB write forbidden"); };
  marketplaceModel.insertMany = async () => { writeAttempted = true; throw new Error("DB write forbidden"); };

  try {
    s3MarketplaceService.getMarketplaceDataset = async () => ({ items: [], metadata: { datasetVersion: "p663_v1", cacheHit: true } });
    marketplaceModel.find = () => ({ select: () => ({ lean: async () => [] }) });
    ragMarketplaceService._getGroqClient = () => ({ chat: { completions: { create: async () => ({ choices: [{ message: { content: "{}" } }] }) } } });

    // 1. Dataset coverage sufficient: no external call; Naavi AI resources may still supplement without fake partners
    await check("1. Sufficient dataset coverage skips external calls and preserves dataset", async () => {
      let extCalled = false;
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "d1", name: "US CS Common App Guide", category: "vendor", layer: "micro", cost: "USD 49", source: "mongodb", relevanceScore: 85 },
          { resourceId: "d2", name: "US CS Admissions Counseling", category: "mentor", layer: "micro", cost: "USD 120", source: "mongodb", relevanceScore: 82 },
        ],
      });
      ragMarketplaceService.retrieveVerifiedExternalResources = async () => { extCalled = true; return []; };
      ragMarketplaceService.generateStepSpecificResources = async () => ({ status: "generated_ok", items: [] });

      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "US Bachelor of Computer Science Admission", contentCategory: "academic", subSegment: "study_abroad", view: "micro", limit: 2 },
      }, res);
      assert.strictEqual(extCalled, false);
      assert.strictEqual(res._out.body.diagnostics.fallbackStatus, "dataset_covered");
      assert.strictEqual(res._out.body.counts.dataset, 2);
    });

    // 2. Dataset missing: external retrieval is attempted
    await check("2. Missing dataset coverage triggers external retrieval", async () => {
      let extCalled = false;
      ragMarketplaceService.recommendForStep = async () => ({ recommendations: [] });
      ragMarketplaceService.retrieveVerifiedExternalResources = async () => {
        extCalled = true;
        return [{
          resourceId: "ext_1",
          name: "PhET Interactive Simulations: Forces and Motion",
          website: "https://phet.colorado.edu/en/simulations/forces-and-motion-basics",
          description: "School science force and pressure interactive physics simulation",
          category: "vendor",
          layer: "macro",
          cost: "0",
          access: "Free",
          source: "verified_external",
          verified: true,
          relevanceScore: 84,
        }];
      };
      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Class 8 Science — Force and Pressure", subject: "Science", grade: "Class 8", contentCategory: "school_k12", view: "macro", limit: 1 },
      }, res);
      assert.strictEqual(extCalled, true);
      assert.strictEqual(res._out.body.counts.external, 1);
      assert.strictEqual(res._out.body.diagnostics.fallbackStatus, "external_fallback_used");
    });

    // 3 & 4 & 7. External URL verification rejects inaccessible URLs, irrelevant pages, and search/fabricated URLs
    await check("3,4,7. External verification rejects inaccessible URLs, irrelevant HTTP 200 pages, and search-engine URLs", async () => {
      const svc = new RagMarketplaceService({
        groqClient: {
          chat: {
            completions: {
              create: async () => ({
                choices: [{
                  message: {
                    content: JSON.stringify({
                      candidates: [
                        { name: "Google Search", website: "https://www.google.com/search?q=force+and+pressure", category: "resource", services: "Physics", isFree: true },
                        { name: "Broken Portal", website: "https://broken.example.org/404", category: "resource", services: "Physics", isFree: true },
                        { name: "Cooking Blog", website: "https://cooking.example.org/recipes", category: "resource", services: "Physics", isFree: true },
                        { name: "PhET Physics", website: "https://phet.colorado.edu/physics", category: "resource", services: "Physics force and pressure", isFree: true },
                      ],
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
            if (url.includes("broken.example.org")) return { status: 404, data: "<title>404 Not Found</title>" };
            if (url.includes("cooking.example.org")) return { status: 200, data: "<title>Best Pasta Recipes</title><body>Italian cooking</body>" };
            return { status: 200, data: "<title>PhET Physics Simulations</title><body>Force, pressure, and motion physics</body>" };
          },
        },
      });
      const stepCtx = svc.extractStepContext({ step: { title: "Class 8 Science — Force and Pressure", subject: "Physics", grade: "Class 8" }, layer: "macro" });
      const extTelemetry = {};
      const verified = await svc.retrieveVerifiedExternalResources(stepCtx, 5, extTelemetry);
      assert.strictEqual(verified.length, 1);
      assert.strictEqual(verified[0].name, "PhET Physics");
      assert.ok(extTelemetry.externalRejectionReasons.HTTP_404 >= 1 || extTelemetry.externalRejectionReasons.soft_404 >= 1 || extTelemetry.externalRejectionReasons.unreachable_url >= 1);
      assert.ok(extTelemetry.externalRejectionReasons.identity_mismatch >= 1 || extTelemetry.externalRejectionReasons.irrelevant_page_content >= 1);
    });

    // 5 & 6. External candidates cannot bypass category isolation or grade/stage checks
    await check("5,6. External candidates cannot bypass category isolation or grade/stage checks", async () => {
      ragMarketplaceService.recommendForStep = async () => ({ recommendations: [] });
      ragMarketplaceService.retrieveVerifiedExternalResources = async () => ([
        { resourceId: "ext_ds", name: "Coursera Data Science Specialization", website: "https://www.coursera.org/specializations/data-science", description: "Data science career", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "verified_external", verified: true },
        { resourceId: "ext_grad", name: "MIT Linear Algebra Graduate Lectures", website: "https://ocw.mit.edu/linear-algebra", description: "University-level linear algebra", category: "institution", layer: "macro", cost: "0", access: "Free", source: "verified_external", verified: true },
      ]);
      ragMarketplaceService.generateStepSpecificResources = async () => ({ status: "generation_unavailable", items: [] });

      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Class 8 Science — Force and Pressure", subject: "Science", grade: "Class 8", contentCategory: "school_k12", view: "macro", limit: 3 },
      }, res);
      assert.strictEqual(res._out.body.counts.external, 0);
      assert.ok(res._out.body.diagnostics.externalRejected >= 2);
    });

    // 8, 9, 10, 11. Step-specific generation & strict validation
    await check("8,9,10,11. Generated output is step-specific, rejects malformed/fabricated claims, and is labelled generated", async () => {
      const svc = new RagMarketplaceService({});
      const stepCtx = { title: "Class 8 Science — Force and Pressure", subject: "Science", grade: "Class 8", curriculum: "NCERT", contentCategory: "school_k12", subSegment: "middle_school" };

      assert.strictEqual(svc.validateGeneratedResource(null, stepCtx, "macro").valid, false);
      assert.strictEqual(svc.validateGeneratedResource({ title: "A", description: "Short", learningOutcome: "X", actionableSteps: [] }, stepCtx, "macro").valid, false);
      assert.strictEqual(svc.validateGeneratedResource({ title: "Force Lab", description: "Visit https://fake.com to learn force and pressure.", learningOutcome: "Learn force", actionableSteps: ["Step 1"] }, stepCtx, "macro").reason, "fabricated_url_claim");
      assert.strictEqual(svc.validateGeneratedResource({ title: "Force Course", description: "Enroll now for USD 99 to master force and pressure.", learningOutcome: "Learn force", actionableSteps: ["Step 1"] }, stepCtx, "macro").reason, "fabricated_price_or_provider_claim");
      assert.strictEqual(svc.validateGeneratedResource({ title: "Stress Cure", description: "This program will cure anxiety and provide clinical therapy.", learningOutcome: "Calm", actionableSteps: ["Breathe"] }, { title: "Exam Stress Management" }, "macro").reason, "unsafe_clinical_claim");

      const valid = svc.validateGeneratedResource({
        title: "Plastic Bottle Atmospheric Pressure Lab",
        description: "Hands-on Class 8 NCERT experiment demonstrating force per unit area and atmospheric pressure using a plastic bottle and water.",
        learningOutcome: "Understand how pressure depends on force and surface area.",
        actionableSteps: ["Fill a bottle with water", "Observe water stream pressure at different depths"],
      }, stepCtx, "macro");
      assert.strictEqual(valid.valid, true);
    });

    // 12. Generated resources do NOT appear as paid Micro/Nano third-party partner services
    await check("12. Generated resources do not appear as paid Micro/Nano partner services", async () => {
      ragMarketplaceService.recommendForStep = async () => ({ recommendations: [] });
      ragMarketplaceService.retrieveVerifiedExternalResources = async () => [];
      ragMarketplaceService.generateStepSpecificResources = async (ctx, opts) => ({
        status: "generated_ok",
        items: [{ _id: "gen_m1", name: `${ctx.title} Study Pack`, description: "Structured Naavi study pack", learningOutcome: "Master quadratic equations", actionableSteps: ["Step 1"], source: "generated", source_type: "generated", layer: opts.view, cost: "2 Naavi Credits", price: null }],
      });

      const microRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Class 10 CBSE Mathematics — Quadratic Equations", contentCategory: "academic", view: "micro", limit: 3 },
      }, microRes);
      const genItem = microRes._out.body.recommendations[0];
      assert.strictEqual(genItem.source_type, "generated");
      assert.strictEqual(genItem.partnerCategory, null);
      assert.strictEqual(genItem.providerName, null);
      assert.strictEqual(genItem.price, null);
      assert.strictEqual(genItem.costDisplay, "2 Naavi Credits");
    });

    // 13 & 14. Missing Groq config, timeout, and rate-limit errors handled safely
    await check("13,14. Missing Groq config, timeout, and rate-limit errors handled safely", async () => {
      const noGroqSvc = new RagMarketplaceService({ groqClient: null });
      const origKey = process.env.GROQ_API_KEY;
      const origKey1 = process.env.GROQ_API_KEY_1;
      const origKey1b = process.env.GROQ_API_KEY1;
      delete process.env.GROQ_API_KEY;
      delete process.env.GROQ_API_KEY_1;
      delete process.env.GROQ_API_KEY1;
      const missingRes = await noGroqSvc.generateStepSpecificResources({ title: "Exam Stress Management" }, { view: "macro" });
      assert.strictEqual(missingRes.status, "generation_unavailable");
      assert.strictEqual(missingRes.items.length, 0);
      if (origKey) process.env.GROQ_API_KEY = origKey;
      if (origKey1) process.env.GROQ_API_KEY_1 = origKey1;
      if (origKey1b) process.env.GROQ_API_KEY1 = origKey1b;

      const rateSvc = new RagMarketplaceService({
        groqClient: { chat: { completions: { create: async () => { throw new Error("429 Rate limit exceeded"); } } } },
      });
      const rateRes = await rateSvc.generateStepSpecificResources({ title: "Exam Stress Management" }, { view: "macro" });
      assert.strictEqual(rateRes.status, "generation_rate_limited");
      assert.strictEqual(rateRes.items.length, 0);

      const slowSvc = new RagMarketplaceService({
        groqClient: { chat: { completions: { create: () => new Promise(() => {}) } } },
      });
      const timeoutRes = await slowSvc.generateStepSpecificResources({ title: "Exam Stress Management" }, { view: "macro", timeoutMs: 1000 });
      assert.strictEqual(timeoutRes.status, "generation_timeout");
      assert.strictEqual(timeoutRes.items.length, 0);
    });

    // 15 & 16. Dataset resources preserved when fallback fails; exclusion & URL/name dedup across sources
    await check("15,16. Dataset preserved when fallback fails; exclusion and URL/name dedup work across sources", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "ds_ok", name: "NCERT Physics Force Lab", website: "https://ncert.nic.in/force", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 80 },
        ],
      });
      ragMarketplaceService.retrieveVerifiedExternalResources = async () => ([
        { resourceId: "ext_dup_url", name: "NCERT Mirror", website: "https://ncert.nic.in/force/", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "verified_external", verified: true },
        { resourceId: "ext_excl", name: "Excluded Physics Site", website: "https://physics.example.org", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "verified_external", verified: true },
      ]);
      ragMarketplaceService.generateStepSpecificResources = async () => { throw new Error("Groq down"); };

      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Class 8 Science — Force and Pressure", contentCategory: "school_k12", view: "macro", excludeIds: ["ext_excl"], limit: 4 },
      }, res);
      assert.deepStrictEqual(res._out.body.recommendations.map((r) => r.id), ["ds_ok"]);
      assert.strictEqual(res._out.body.diagnostics.rejectionReasonCounts.duplicate, 1);
      assert.strictEqual(res._out.body.diagnostics.rejectionReasonCounts.excluded, 1);
    });

    // 17. Ranking formulas unchanged + Marketplace.jsx provenance check
    await check("17. Ranking formulas unchanged and UI provenance labels AI Generated", async () => {
      const ragSrc = fs.readFileSync(path.resolve(__dirname, "../services/RagMarketplaceService.js"), "utf8");
      assert.ok(ragSrc.includes("0.55 * tfidfScore + 0.45 * denseScore"));
      assert.ok(ragSrc.includes("0.65 * semPct + 0.35 * naaviScore"));
      const mpSrc = fs.readFileSync(path.resolve(__dirname, "../../navi-agent/frontend/src/pages/Marketplace.jsx"), "utf8");
      assert.ok(mpSrc.includes('return "Naavi AI Generated";') || mpSrc.includes('return "AI Generated";'));
    });

    // 18. No generated or external item persisted to MongoDB or S3
    await check("18. No generated or external recommendation persisted to MongoDB or S3", async () => {
      assert.strictEqual(writeAttempted, false);
    });

    console.log(`\nALL ${passed} PHASE 6.6.3 REGRESSION CHECKS PASSED.`);
  } finally {
    marketplaceModel.find = origFind;
    marketplaceModel.create = origCreate;
    marketplaceModel.insertMany = origInsertMany;
    s3MarketplaceService.getMarketplaceDataset = origGetS3;
    ragMarketplaceService.recommendForStep = origRecommend;
    ragMarketplaceService.retrieveVerifiedExternalResources = origRetrieveExt;
    ragMarketplaceService.generateStepSpecificResources = origGen;
    ragMarketplaceService._getGroqClient = origGetGroq;
    await sharedCacheService.close?.().catch?.(() => {});
  }
}

run().catch((err) => {
  console.error("P663 REGRESSION FAILED:", err);
  process.exit(1);
});
