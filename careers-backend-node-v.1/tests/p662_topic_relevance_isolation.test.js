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

  try {
    s3MarketplaceService.getMarketplaceDataset = async () => ({ items: [], metadata: { datasetVersion: "p662_v1", cacheHit: true } });
    marketplaceModel.find = () => ({ select: () => ({ lean: async () => [] }) });

    // Scenario 1: Class 8 Science — Force and Pressure
    await check("1. Class 8 Science — Force and Pressure rejects Data Science and accepts school Physics/Science", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "ds_1", name: "Free Data Science Career Starter Guide", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 84 },
          { resourceId: "phys_1", name: "NCERT Class 8 Science: Force, Pressure & Newton's Laws", description: "Covers contact forces, pressure, and motion for middle school", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 81 },
        ],
      });
      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Class 8 Science — Force and Pressure", stepDescription: "Understand forces and atmospheric pressure", subject: "Science", grade: "Class 8", curriculum: "NCERT", contentCategory: "school_k12", subSegment: "middle_school", view: "macro", limit: 6 },
      }, res);
      assert.deepStrictEqual(res._out.body.recommendations.map((r) => r.id), ["phys_1"]);
      assert.ok(res._out.body.diagnostics.rejectionReasonCounts.wrong_content_category >= 1 || res._out.body.diagnostics.rejectionReasonCounts.unrelated_topic >= 1);
    });

    // Scenario 2: Class 10 CBSE Mathematics — Quadratic Equations
    await check("2. Class 10 CBSE Math — Quadratic Equations rejects Linear Algebra/Calculus/Readiness & accepts Quadratic Equations", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "la_1", name: "Linear Algebra Done Right", description: "Graduate vector spaces", category: "distributor", layer: "micro", cost: "USD 30", source: "mongodb", relevanceScore: 85 },
          { resourceId: "calc_1", name: "Calculus Workbook", description: "Derivatives and integrals", category: "distributor", layer: "micro", cost: "USD 30", source: "mongodb", relevanceScore: 82 },
          { resourceId: "ready_1", name: "Mathematics and Physics Readiness Assessment", description: "General engineering diagnostic", category: "vendor", layer: "micro", cost: "499", source: "mongodb", relevanceScore: 79 },
          { resourceId: "quad_1", name: "CBSE Class 10 Quadratic Equations & Factoring Mastery", description: "Discriminant, roots, and word problems", category: "vendor", layer: "micro", cost: "INR 499", source: "mongodb", relevanceScore: 76 },
        ],
      });
      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Class 10 CBSE Mathematics — Quadratic Equations", stepDescription: "Factorization and quadratic formula", subject: "Mathematics", grade: "Class 10", curriculum: "CBSE", contentCategory: "academic", view: "micro", limit: 6 },
      }, res);
      assert.deepStrictEqual(res._out.body.recommendations.map((r) => r.id), ["quad_1"]);
      assert.strictEqual(res._out.body.diagnostics.rejectedCount, 3);
    });

    // Scenario 3: Exam Stress Management
    await check("3. Exam Stress Management rejects generic academic courses & accepts mental-wellbeing resources", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "acad_1", name: "Khan Academy High School Orientation Modules", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 80 },
          { resourceId: "acad_2", name: "Stanford Online Free High School Seminars", category: "institution", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 78 },
          { resourceId: "mh_1", name: "Student Exam Anxiety & Mindfulness Toolkit", description: "Cognitive reframing and breathing exercises for exam stress", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 74 },
        ],
      });
      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Exam Stress Management", stepDescription: "Reduce exam anxiety with mindfulness", subject: "Mental Wellbeing", contentCategory: "non_academic", subSegment: "mental_health", view: "macro", limit: 6 },
      }, res);
      assert.deepStrictEqual(res._out.body.recommendations.map((r) => r.id), ["mh_1"]);
    });

    // Scenario 4: Resume Preparation for Software Developer
    await check("4. Resume Preparation for Software Developer rejects university rankings & accepts resume/job resources", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "rank_1", name: "Niche - University Rankings", category: "distributor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 86 },
          { resourceId: "club_1", name: "Application Writing Club", description: "College admissions essays", category: "mentor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 81 },
          { resourceId: "res_1", name: "Tech Interview Handbook: Software Engineer Resume Guide", description: "ATS-friendly resume templates and project bullets", category: "distributor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 77 },
        ],
      });
      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Resume Preparation for Software Developer", stepDescription: "Build ATS software engineering resume", subject: "Software Engineering", contentCategory: "jobs", subSegment: "career_prep", view: "macro", limit: 6 },
      }, res);
      assert.deepStrictEqual(res._out.body.recommendations.map((r) => r.id), ["res_1"]);
    });

    // Scenario 5: US Bachelor of Computer Science Admission
    await check("5. US Bachelor of Computer Science Admission accepts US undergrad CS admissions & rejects job/middle-school items", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "job_only", name: "Senior Software Engineer ATS Resume Coach", category: "mentor", layer: "micro", cost: "USD 120", source: "mongodb", relevanceScore: 84 },
          { resourceId: "k8_only", name: "Middle School Grade 7 Coding Club", gradeFocus: "Grade 7", category: "vendor", layer: "micro", cost: "USD 20", source: "mongodb", relevanceScore: 80 },
          { resourceId: "us_cs_1", name: "Common App & US CS Undergraduate Admissions Counseling", description: "University shortlisting and CS essay review", category: "mentor", layer: "micro", cost: "USD 150", source: "mongodb", relevanceScore: 79 },
        ],
      });
      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "US Bachelor of Computer Science Admission", stepDescription: "Apply to US BS Computer Science programs", subject: "Computer Science", grade: "Class 12", contentCategory: "academic", subSegment: "study_abroad", view: "micro", limit: 6 },
      }, res);
      assert.deepStrictEqual(res._out.body.recommendations.map((r) => r.id), ["us_cs_1"]);
    });

    // Scenario 6: Category Isolation across all 4 content categories
    await check("6. Category isolation prevents cross-category leakage across all 4 segments", async () => {
      const mixedPool = [
        { resourceId: "c_k12", name: "Class 8 NCERT Science Lab", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 80 },
        { resourceId: "c_ds", name: "Data Science Career Starter Guide", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 80 },
        { resourceId: "c_mh", name: "Burnout & Stress Mindfulness Workshop", category: "mentor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 80 },
        { resourceId: "c_adm", name: "Common App US Admissions Guide", category: "distributor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 80 },
      ];
      ragMarketplaceService.recommendForStep = async () => ({ recommendations: mixedPool });

      const k12Res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({ body: { stepTitle: "Class 8 Science Lab", contentCategory: "school_k12", view: "macro" } }, k12Res);
      assert.ok(!k12Res._out.body.recommendations.some((r) => r.id === "c_ds" || r.id === "c_adm"));

      const mhRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({ body: { stepTitle: "Academic Burnout Counselling", contentCategory: "non_academic", subSegment: "mental_health", view: "macro" } }, mhRes);
      assert.deepStrictEqual(mhRes._out.body.recommendations.map((r) => r.id), ["c_mh"]);

      const jobsRes = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({ body: { stepTitle: "Data Science Career Prep", contentCategory: "jobs", subSegment: "career_prep", view: "macro" } }, jobsRes);
      assert.ok(!jobsRes._out.body.recommendations.some((r) => r.id === "c_adm" || r.id === "c_k12"));
    });

    // Scenario 7: Grade & missing metadata handling (do not auto-reject when grade metadata is absent)
    await check("7. Grade mismatch rejects university-level math for Class 8 while preserving items with missing grade metadata", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "univ_math", name: "Linear Algebra Done Right", description: "University-level vector spaces", category: "distributor", layer: "micro", cost: "USD 30", source: "mongodb", relevanceScore: 85 },
          { resourceId: "no_grade", name: "Quadratic & Algebra Problem Solving Guide", description: "Step-by-step algebra equations practice", category: "vendor", layer: "micro", cost: "USD 15", source: "mongodb", relevanceScore: 78 },
        ],
      });
      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Class 9 Mathematics — Quadratic Equations", grade: "Class 9", contentCategory: "school_k12", view: "micro" },
      }, res);
      assert.deepStrictEqual(res._out.body.recommendations.map((r) => r.id), ["no_grade"]);
      assert.strictEqual(res._out.body.diagnostics.missingGradeMetadataCount, 1);
      assert.strictEqual(res._out.body.diagnostics.coverageStatus, "covered_with_missing_grade_metadata");
    });

    // Scenario 8: Candidate replenishment, strict exclusion, fewer cards allowed on coverage gap
    await check("8. Replenishment works after rejections, excluded items never return, and fewer cards allowed on gap", async () => {
      ragMarketplaceService.recommendForStep = async () => ({
        recommendations: [
          { resourceId: "rej_1", name: "Free Data Science Career Starter Guide", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 90 },
          { resourceId: "excl_1", name: "NCERT Physics Force & Motion Guide", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 88 },
          { resourceId: "ok_1", name: "School Physics Mechanics & Pressure Lab", description: "Force, pressure, and Newton's laws", category: "vendor", layer: "macro", cost: "0", access: "Free", source: "mongodb", relevanceScore: 72 },
        ],
      });
      const res = mockRes();
      await MarketPlaceController.getInternalStepRecommendations({
        body: { stepTitle: "Class 8 Science — Force and Pressure", contentCategory: "school_k12", view: "macro", excludeIds: ["excl_1"], limit: 6 },
      }, res);
      assert.deepStrictEqual(res._out.body.recommendations.map((r) => r.id), ["ok_1"]);
      assert.strictEqual(res._out.body.recommendations.length, 1);
      assert.strictEqual(res._out.body.diagnostics.rejectionReasonCounts.excluded, 1);
    });

    // Scenario 9: Ranking formula preservation (0.55 TF-IDF + 0.45 dense, 0.65 semantic + 0.35 naaviScore)
    await check("9. Ranking formulas and weights remain unchanged (0.55/0.45 and 0.65/0.35)", async () => {
      const fs = require("fs");
      const ragSrc = fs.readFileSync(require("path").resolve(__dirname, "../services/RagMarketplaceService.js"), "utf8");
      assert.ok(ragSrc.includes("0.55 * tfidfScore + 0.45 * denseScore"), "Hybrid 0.55/0.45 formula must be preserved");
      assert.ok(ragSrc.includes("0.65 * semPct + 0.35 * naaviScore"), "Final 0.65/0.35 ranking formula must be preserved");
    });

    console.log(`\nALL ${passed} PHASE 6.6.2 REGRESSION SCENARIOS PASSED.`);
  } finally {
    marketplaceModel.find = origFind;
    s3MarketplaceService.getMarketplaceDataset = origGetS3;
    ragMarketplaceService.recommendForStep = origRecommend;
    await sharedCacheService.close?.().catch?.(() => {});
  }
}

run().catch((err) => {
  console.error("P662 REGRESSION FAILED:", err);
  process.exit(1);
});
