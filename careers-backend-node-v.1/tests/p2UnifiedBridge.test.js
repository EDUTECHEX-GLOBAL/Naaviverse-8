const assert = require("assert");
const express = require("express");
const http = require("http");
const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
if (!process.env.AWS_S3_BUCKET || !process.env.AWS_ACCESS_KEY_ID || !process.env.GROQ_API_KEY_1) {
  require("dotenv").config({ path: path.join(__dirname, "..", "..", "navi-agent", "code", ".env"), override: false });
}
process.env.AWS_MARKETPLACE_FILE_KEY = process.env.AWS_MARKETPLACE_FILE_KEY || "US_Class9_12_College_Prep_Institutions_1000_v2.xlsx";
process.env.INTERNAL_SERVICE_SECRET = "test_internal_secret_p2_999";

const MarketplaceRouter = require("../routes/MarketplaceRouter");
const MarketplaceModel = require("../models/MarketplaceModel");
const MarketplaceAnalyticsModel = require("../models/MarketplaceAnalyticsModel");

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
  let passed = 0;
  let failed = 0;

  // Mock MarketplaceModel.find to supply realistic multi-category DB items alongside live S3
  const mockDbItems = [
    { _id: "db_acad_free", name: "AP Physics OpenCourse", role: "resource", category: "resource", layer: "macro", access: "Free", cost: "0", goal: "Physics Olympiad and AP Physics Mechanics prep", status: "active" },
    { _id: "db_acad_micro", name: "Physics Mock Test Series", role: "vendor", category: "vendor", layer: "micro", access: "Paid", cost: "1500", goal: "Affordable AP Physics practice tests", status: "active" },
    { _id: "db_acad_nano", name: "1-on-1 Physics Olympiad Mentor", role: "mentor", category: "mentor", layer: "nano", access: "Paid", cost: "12000", goal: "Personalized 1-on-1 Physics coaching", status: "active" },
    { _id: "db_jobs_free", name: "Software Engineer Resume Checklist", role: "distributor", category: "distributor", layer: "macro", access: "Free", cost: "Free", goal: "Tech resume and interview preparation", status: "active" },
    { _id: "db_jobs_micro", name: "System Design Interview Prep Course", role: "vendor", category: "vendor", layer: "micro", access: "Paid", cost: "2500", goal: "Backend system design interviews for software jobs", status: "active" },
    { _id: "db_mh_free", name: "Student Stress & Mindfulness Toolkit", role: "distributor", category: "distributor", layer: "macro", access: "Free", cost: "0", goal: "Mental health, anxiety management, and counselling support", status: "active" },
    { _id: "db_k12_free", name: "CBSE Class 8 Science Workbook", role: "resource", category: "resource", layer: "macro", access: "Free", cost: "0", goal: "Middle school K-12 science fundamentals", status: "active" },
    { _id: "db_missing_price_url", name: "Career Coaching Unknown Price", role: "mentor", category: "mentor", layer: "micro", access: "Paid", cost: "", goal: "Career coaching for job seekers", status: "active" },
    { _id: "db_career_coach_alt", name: "Career Coaching & Interview Strategy", role: "mentor", category: "mentor", layer: "micro", access: "Paid", cost: "40", currency: "USD", goal: "Career coaching for job seekers", status: "active" },
    { _id: "db_dup_1", name: "Crash Course AP Physics", role: "resource", category: "resource", layer: "macro", access: "Free", cost: "0", goal: "AP Physics mechanics prep", status: "active" },
    { _id: "db_dup_2", name: "Crash Course AP Physics!", role: "resource", category: "resource", layer: "macro", access: "Free", cost: "0", goal: "AP Physics mechanics prep", status: "active" },
    { _id: "db_dup_mentor", name: "Crash Course AP Physics", role: "mentor", category: "mentor", layer: "macro", access: "Free", cost: "0", goal: "AP Physics mechanics 1-on-1 mentor", status: "active" },
    { _id: "db_gpa_news", name: "Academic Target & GPA Excellence Newsletter", role: "distributor", category: "distributor", layer: "macro", access: "Free", cost: "0", goal: "GPA and exam stress newsletter", status: "active" },
    { _id: "db_micro_expensive_inr", name: "Expensive SAT Bootcamp", role: "vendor", category: "vendor", layer: "micro", access: "Paid", cost: "30000", currency: "INR", goal: "SAT prep", status: "active" },
    { _id: "db_micro_usd", name: "Affordable US SAT Guide", role: "vendor", category: "vendor", layer: "micro", access: "Paid", cost: "25", currency: "USD", goal: "SAT prep", status: "active" },
  ];

  MarketplaceModel.find = () => ({
    select() { return this; },
    limit() { return this; },
    lean: async () => mockDbItems,
  });

  MarketplaceAnalyticsModel.find = () => ({
    select() { return this; },
    lean: async () => [],
    then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); },
  });

  const app = express();
  app.use(express.json());
  app.use("/api/marketplace", MarketplaceRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const request = (method, reqPath, body) =>
    httpReq(port, method, reqPath, {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body,
    });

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

  console.log("\n=== Phase 2 Unified Marketplace Bridge Test Suite ===");

  await test("1. Internal endpoint rejects missing (401) and wrong (403) secret", async () => {
    const r401 = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      body: { stepTitle: "AP Physics", view: "macro" }
    });
    assert.strictEqual(r401.status, 401);

    const r403 = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": "wrong_secret" },
      body: { stepTitle: "AP Physics", view: "macro" }
    });
    assert.strictEqual(r403.status, 403);
  });

  await test("2. Academic category + Macro/Micro/Nano strict view separation (live S3 + DB)", async () => {
    const macro = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "AP Physics Mechanics", contentCategory: "academic", view: "macro", budgetTier: "free", limit: 5 }
    });
    assert.strictEqual(macro.status, 200);
    assert.ok(macro.body.recommendations.every((r) => r.price === 0 || r.source_type === "generated"));

    const micro = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "AP Physics Mechanics", contentCategory: "academic", view: "micro", budgetTier: "low_cost", limit: 5 }
    });
    assert.strictEqual(micro.status, 200);
    assert.ok(micro.body.recommendations.every((r) => r.price === null || r.price > 0));

    const nano = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "AP Physics Mechanics", contentCategory: "academic", view: "nano", budgetTier: "premium", limit: 5 }
    });
    assert.strictEqual(nano.status, 200);
    assert.ok(nano.body.recommendations.every((r) => r.price === null || r.price > 0));
  });

  await test("3. Jobs & Careers category excludes unrelated academic items and preserves source_type", async () => {
    const res = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "Software Engineer System Design Interview", contentCategory: "jobs", view: "micro", budgetTier: "low_cost", limit: 5 }
    });
    assert.strictEqual(res.status, 200);
    for (const r of res.body.recommendations) {
      assert.ok(["dataset", "external", "generated"].includes(r.source_type));
      assert.ok(!/cbse|ncert|ap physics|f-1 visa/i.test(r.name));
    }
  });

  await test("4. Non-Academic Counselling / Mental Health blocks academic leakage", async () => {
    const res = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "Exam Stress and Anxiety Counselling", contentCategory: "non_academic", view: "macro", budgetTier: "free", limit: 5 }
    });
    assert.strictEqual(res.status, 200);
    for (const r of res.body.recommendations) {
      assert.ok(!/cbse|ncert|sat|usaco|ap physics/i.test(r.name));
    }
  });

  await test("5. School K-12 blocks auto-populated US college-prep items", async () => {
    const res = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "Class 8 Science Lab Experiments", contentCategory: "school_k12", view: "macro", budgetTier: "free", limit: 5 }
    });
    assert.strictEqual(res.status, 200);
    for (const r of res.body.recommendations) {
      assert.ok(!/common app|f-1 visa|bluebook/i.test(r.name));
    }
  });

  await test("6. Missing price is NOT labeled Free, missing URL is null, and excludeIds deduplicates across steps", async () => {
    const res = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "Career Coaching for Job Seekers", contentCategory: "jobs", view: "micro", budgetTier: "low_cost", limit: 1 }
    });
    assert.strictEqual(res.status, 200);
    const missingItem = res.body.recommendations.find((r) => r.id === "db_missing_price_url");
    if (missingItem) {
      assert.strictEqual(missingItem.price, null);
      assert.strictEqual(missingItem.costDisplay, "Price unavailable");
      assert.strictEqual(missingItem.url, null);
    }

    const firstIds = res.body.recommendations.map((r) => r.id);
    if (firstIds.length > 0) {
      const step2 = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
        headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
        body: { stepTitle: "Career Coaching for Job Seekers", contentCategory: "jobs", view: "micro", excludeIds: firstIds, limit: 1 }
      });
      assert.strictEqual(step2.status, 200);
      for (const r of step2.body.recommendations) {
        assert.ok(!firstIds.includes(r.id));
      }
    }
  });

  await test("7. Normalized name+partnerCategory deduplication preserves distinct categories", async () => {
    const res = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "AP Physics Mechanics", contentCategory: "academic", view: "macro", limit: 10 }
    });
    assert.strictEqual(res.status, 200);
    const resources = res.body.recommendations.filter((r) => r.name.toLowerCase().includes("crash course ap physics") && r.partnerCategory === "resource");
    assert.ok(resources.length <= 1, "Same name + same partnerCategory must deduplicate");
  });

  await test("8. School K-12 Class 8 blocks AP Physics while Class 12 preserves it; non_academic blocks GPA newsletter", async () => {
    const k12Middle = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "Class 8 Science Lab Experiments", stage: "Class 8", contentCategory: "school_k12", view: "macro", limit: 10 }
    });
    assert.strictEqual(k12Middle.status, 200);
    assert.ok(k12Middle.body.recommendations.every((r) => !/ap physics/i.test(r.name)));

    const k12Senior = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "Class 12 AP Physics Mechanics", stage: "Class 12", contentCategory: "school_k12", view: "macro", limit: 10 }
    });
    assert.strictEqual(k12Senior.status, 200);
    assert.ok(k12Senior.body.recommendations.some((r) => /ap physics/i.test(r.name)));

    const nonAcad = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "Exam Stress and Anxiety Counselling", contentCategory: "non_academic", view: "macro", limit: 10 }
    });
    assert.strictEqual(nonAcad.status, 200);
    assert.ok(nonAcad.body.recommendations.every((r) => !/gpa|academic target/i.test(r.name)));
  });

  await test("9. Currency-aware Micro threshold & missing threshold reporting", async () => {
    const unconfigured = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "SAT Prep", contentCategory: "academic", view: "micro", limit: 10 }
    });
    assert.strictEqual(unconfigured.status, 200);
    assert.strictEqual(unconfigured.body.thresholdConfigStatus.microMaxInrConfigured, false);
    assert.ok(unconfigured.body.thresholdConfigStatus.warnings.length > 0);

    process.env.NAAVI_MICRO_MAX_PRICE_INR = "5000";
    process.env.NAAVI_MICRO_MAX_PRICE_USD = "60";
    const configured = await httpReq(port, "POST", "/api/marketplace/recommendations/internal-step", {
      headers: { "x-internal-service-secret": process.env.INTERNAL_SERVICE_SECRET },
      body: { stepTitle: "SAT Prep", contentCategory: "academic", view: "micro", limit: 10 }
    });
    assert.strictEqual(configured.status, 200);
    assert.strictEqual(configured.body.thresholdConfigStatus.microMaxInrConfigured, true);
    assert.ok(configured.body.recommendations.every((r) => r.id !== "db_micro_expensive_inr"));
    delete process.env.NAAVI_MICRO_MAX_PRICE_INR;
    delete process.env.NAAVI_MICRO_MAX_PRICE_USD;
  });

  await test("10. External verification time budget does not block dataset recommendations", async () => {
    const { ragMarketplaceService } = require("../services/RagMarketplaceService");
    const origExt = ragMarketplaceService.retrieveVerifiedExternalResources.bind(ragMarketplaceService);
    ragMarketplaceService.retrieveVerifiedExternalResources = () => new Promise((resolve) => setTimeout(() => resolve([]), 3500));
    const t0 = Date.now();
    const res = await ragMarketplaceService.recommendForStep(
      { step: { title: "Xylophone Basketweaving 999" }, layer: "macro", externalVerifyBudgetMs: 200 },
      { dbItems: [], dbSignature: "test_budget_empty" }
    );
    const elapsed = Date.now() - t0;
    ragMarketplaceService.retrieveVerifiedExternalResources = origExt;
    assert.ok(elapsed < 3000, `Expected <3000ms (without waiting 3500ms), got ${elapsed}ms`);
    assert.ok(res.telemetry.externalVerificationMs < 1000, `Expected externalVerificationMs < 1000, got ${res.telemetry.externalVerificationMs}`);
    assert.strictEqual(res.telemetry.externalVerificationTimedOut, true);
  });

  await test("11. Currency detection handles ambiguous $, explicit codes, symbols, Free, and unavailable", async () => {
    const { resolvePriceAndCurrency } = require("../controllers/MarketPlaceController");
    const ambig = resolvePriceAndCurrency("$49", undefined, undefined);
    assert.strictEqual(ambig.price, 49);
    assert.strictEqual(ambig.currency, null);
    assert.strictEqual(ambig.costDisplay, "$49");

    const usCtx = resolvePriceAndCurrency("$49", undefined, undefined, { source: "s3" });
    assert.strictEqual(usCtx.price, 49);
    assert.strictEqual(usCtx.currency, "USD");
    assert.strictEqual(usCtx.costDisplay, "USD 49");

    assert.strictEqual(resolvePriceAndCurrency("USD 150", undefined, undefined).currency, "USD");
    assert.strictEqual(resolvePriceAndCurrency("$100", undefined, "CAD").currency, "CAD");
    assert.strictEqual(resolvePriceAndCurrency("CAD 100", undefined, undefined).currency, "CAD");
    assert.strictEqual(resolvePriceAndCurrency("A$120", undefined, undefined).currency, "AUD");
    assert.strictEqual(resolvePriceAndCurrency("AUD 120", undefined, undefined).currency, "AUD");
    assert.strictEqual(resolvePriceAndCurrency("₹1,299", undefined, undefined).currency, "INR");
    assert.strictEqual(resolvePriceAndCurrency("S$100", undefined, undefined).currency, "SGD");

    const bare = resolvePriceAndCurrency("499", undefined, undefined);
    assert.strictEqual(bare.price, 499);
    assert.strictEqual(bare.currency, null);
    assert.strictEqual(bare.costDisplay, "499");

    const free = resolvePriceAndCurrency("Free", undefined, undefined);
    assert.strictEqual(free.price, 0);
    assert.strictEqual(free.costDisplay, "Free");

    const unavail = resolvePriceAndCurrency("NA", undefined, undefined);
    assert.strictEqual(unavail.price, null);
    assert.strictEqual(unavail.currency, null);
    assert.strictEqual(unavail.costDisplay, "Price unavailable");
  });

  await test("12. Cross-step deduplication prefers fresh items and allows relevant reuse when no alternative exists", async () => {
    const step1 = await request("POST", "/api/marketplace/recommendations/internal-step", {
      stepTitle: "AP Physics Mechanics",
      contentCategory: "academic",
      view: "micro",
      limit: 5,
    });
    assert.strictEqual(step1.status, 200);
    assert.ok(step1.body.recommendations.length > 0);
    const step1Ids = step1.body.recommendations.map((r) => r.id);

    const step2 = await request("POST", "/api/marketplace/recommendations/internal-step", {
      stepTitle: "AP Physics Electricity and Magnetism",
      contentCategory: "academic",
      view: "micro",
      excludeIds: step1Ids,
      limit: 5,
    });
    assert.strictEqual(step2.status, 200);
    assert.ok(step2.body.recommendations.length > 0, "Should retain relevant AP Physics items when no alternative exists");
    assert.ok(step2.body.recommendations.some((r) => r.reusedAcrossSteps === true && r.dedupStatus === "reused_relevant_no_alternative"));
  });

  await test("13. Deduplication null-score guard rejects null and below-threshold, allows >= 40", async () => {
    const { isRepeatedCandidateEligible } = require("../controllers/MarketPlaceController");
    assert.strictEqual(isRepeatedCandidateEligible({ relevanceScore: null }), false, "null score must not qualify");
    assert.strictEqual(isRepeatedCandidateEligible({ relevanceScore: undefined }), false, "undefined score must not qualify");
    assert.strictEqual(isRepeatedCandidateEligible({ relevanceScore: 39 }), false, "below-threshold 39 must not qualify");
    assert.strictEqual(isRepeatedCandidateEligible({ relevanceScore: 40 }), true, "at-threshold 40 must qualify");
    assert.strictEqual(isRepeatedCandidateEligible({ relevanceScore: 75 }), true, "above-threshold 75 must qualify");
  });

  await test("14. Phase 3 exact step-to-resource relevance blocks false positives and tags matchTier", async () => {
    const dsa = await request("POST", "/api/marketplace/recommendations/internal-step", {
      stepTitle: "Data Structures and Algorithms",
      contentCategory: "academic",
      view: "macro",
      limit: 5,
    });
    assert.strictEqual(dsa.status, 200);
    const dsaNames = (dsa.body.recommendations || []).map((r) => r.name);
    assert.ok(!dsaNames.some((n) => /Data Science Peer Group|Kaggle Learn/i.test(n)), "DSA must not match generic Data Science items");

    const sat = await request("POST", "/api/marketplace/recommendations/internal-step", {
      stepTitle: "SAT Mathematics Preparation",
      contentCategory: "academic",
      view: "micro",
      limit: 5,
    });
    assert.strictEqual(sat.status, 200);
    const satNames = (sat.body.recommendations || []).map((r) => r.name);
    assert.ok(!satNames.includes("Mathematics and Physics Readiness Assessment"), "SAT Math must not include Engineering Readiness Assessment");
    assert.ok((sat.body.recommendations || []).every((r) => ["strong", "acceptable"].includes(r.matchTier)), "Items must have matchTier strong/acceptable");

    const career = await request("POST", "/api/marketplace/recommendations/internal-step", {
      stepTitle: "Career Confusion Counselling",
      contentCategory: "non_academic",
      view: "micro",
      limit: 5,
    });
    assert.strictEqual(career.status, 200);
    const careerNames = (career.body.recommendations || []).map((r) => r.name);
    assert.ok(!careerNames.some((n) => /Economics Program/i.test(n)), "General Career Confusion Counselling must not match Economics Program items");

    const daResume = await request("POST", "/api/marketplace/recommendations/internal-step", {
      stepTitle: "Data Analyst Resume and Portfolio Review",
      contentCategory: "jobs",
      view: "nano",
      limit: 5,
    });
    assert.strictEqual(daResume.status, 200);
    assert.ok(!(daResume.body.recommendations || []).some((r) => /IEEE Software/i.test(r.name)), "Title-only IEEE Software must not match Data Analyst Resume");
  });

  await test("15. Phase 6.1 strict S3 layer classification maps paid structured programs to micro, explicit 1:1 mentors to nano, general advisory/missing fee to unclassified", async () => {
    const { classifyS3Layer } = require("../services/S3MarketplaceService");
    assert.strictEqual(
      classifyS3Layer({ rawLayer: "", feeValue: 6895, hasValidFee: true, isFree: false, mappedCategory: "vendor", rawCategory: "Vendor (Test Prep/Platform)", servicesOffered: "Adaptive SAT/ACT Prep", notes: "Test prep platform" }),
      "micro"
    );
    assert.strictEqual(
      classifyS3Layer({ rawLayer: "", feeValue: 64000, hasValidFee: true, isFree: false, mappedCategory: "institution", rawCategory: "Institution (Prep/Boarding School)", servicesOffered: "Harkness Method Secondary Curriculum", notes: "Top-ranked US boarding school" }),
      "micro"
    );
    assert.strictEqual(
      classifyS3Layer({ rawLayer: "", feeValue: 8500, hasValidFee: true, isFree: false, mappedCategory: "mentor", rawCategory: "Mentor Network / Advisory", servicesOffered: "Former Admissions Officer 1-on-1 Counseling & Essay Strategy", notes: "Admissions mentor network" }),
      "nano"
    );
    assert.strictEqual(
      classifyS3Layer({ rawLayer: "", feeValue: 25000, hasValidFee: true, isFree: false, mappedCategory: "mentor", rawCategory: "Mentor Network / Advisory", servicesOffered: "Full-Service Admissions Consulting, Former Deans Guidance", notes: "Elite private advisory" }),
      "unclassified"
    );
    assert.strictEqual(
      classifyS3Layer({ rawLayer: "", feeValue: 0, hasValidFee: true, isFree: true, mappedCategory: "vendor", rawCategory: "Open Resource", servicesOffered: "Free guide", notes: "" }),
      "macro"
    );
    assert.strictEqual(
      classifyS3Layer({ rawLayer: "", feeValue: 0, hasValidFee: false, isFree: false, mappedCategory: "resource", rawCategory: "General", servicesOffered: "", notes: "" }),
      "unclassified"
    );
  });

  server.close();
  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
