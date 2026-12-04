const assert = require("assert");
const path = require("path");
const mongoose = require("mongoose");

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
const { SharedCacheService } = require("../services/SharedCacheService");
const MarketPlaceController = require("../controllers/MarketPlaceController");
const FeedbackController = require("../controllers/FeedbackController");
const Feedback = require("../models/FeedbackModel");
const PathModel = require("../models/PathModel");
const StepsModel = require("../models/StepsModel");
const marketplaceModel = require("../models/MarketplaceModel");
const PartnerModel = require("../models/PartnerModel");
const MarketplaceAnalyticsModel = require("../models/MarketplaceAnalyticsModel");
const SubscriptionModel = require("../models/SubscriptionModel");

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

function percentile(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = Math.min(sortedArr.length - 1, Math.ceil((p / 100) * sortedArr.length) - 1);
  return sortedArr[Math.max(0, idx)];
}

function build108StepPathway() {
  const templates = [
    { title: "Digital SAT Preparation & Mock Exams", description: "Adaptive SAT Math and Reading drills", subject: "SAT", expectInternal: true, kws: ["sat", "test prep", "exam", "standardized"] },
    { title: "US University Application & Common App Strategy", description: "College shortlist and admissions essay coaching", subject: "University Application", expectInternal: true, kws: ["admission", "application", "essay", "counsel", "advisory"] },
    { title: "AP Physics 1 & Classical Mechanics", description: "Kinematics, dynamics, and physics lab", subject: "Physics", expectInternal: false, kws: ["physics", "mechanics"] },
    { title: "AP Calculus BC & Linear Algebra", description: "Differential equations and quantitative math", subject: "Mathematics", expectInternal: false, kws: ["math", "calculus"] },
    { title: "IELTS Academic English Proficiency", description: "Speaking, listening, and academic writing", subject: "IELTS", expectInternal: false, kws: ["ielts", "english"] },
    { title: "USACO Competitive Programming & Algorithms", description: "C++ data structures and algorithms", subject: "Computer Science", expectInternal: false, kws: ["computer science", "programming", "algorithms"] },
    { title: "US F-1 Student Visa & SEVIS Pre-Departure", description: "I-20, DS-160, and consular interview prep", subject: "Visa", expectInternal: false, kws: ["visa", "f-1", "sevis", "ds-160"] },
    { title: "AP Biology & Genetics Lab", description: "Molecular genetics and cellular biology", subject: "Biology", expectInternal: false, kws: ["biology", "genetics"] },
    { title: "Zyxelqwkjhgfd Unmatchable Step 999", description: "Nonexistent topic", subject: "Zyxelqwkjhgfd", expectInternal: false, kws: [] },
  ];

  const steps = [];
  for (let i = 0; i < 108; i++) {
    const tpl = templates[i % templates.length];
    steps.push({
      _id: `step_${i + 1}`,
      name: `${tpl.title} (Module ${i + 1})`,
      description: tpl.description,
      subject: tpl.subject,
      step_order: i + 1,
      _evalMeta: tpl,
    });
  }
  return steps;
}

async function runTests() {
  console.log("=== RUNNING P4 END-TO-END PATHWAY & MARKETPLACE VALIDATION ===");
  const metrics = {};

  const origMktFind = marketplaceModel.find;
  const origPartnerFind = PartnerModel.find;
  const origAnalyticsFind = MarketplaceAnalyticsModel.find;
  const origSubFind = SubscriptionModel.find;

  marketplaceModel.find = () => ({ select: () => ({ lean: async () => [] }), lean: async () => [] });
  PartnerModel.find = () => ({ select: () => ({ lean: async () => [] }) });
  MarketplaceAnalyticsModel.find = () => ({ lean: async () => [] });
  SubscriptionModel.find = async () => [];

  try {
    await s3MarketplaceService.getMarketplaceDataset();

    // ── 1. Grade 9, 10, 11, 12 US Bachelor's Student Journeys ─────────────
    {
      const svc = new RagMarketplaceService();
      const grades = ["9", "10", "11", "12"];
      const gradeResults = {};

      for (const grade of grades) {
        const steps = [
          { _id: `g${grade}_s1`, name: "Digital SAT Foundation", description: "Standardized SAT test prep", subject: "SAT" },
          { _id: `g${grade}_s2`, name: "US University Admissions Strategy", description: "Common App and college fit advisory", subject: "University Application" },
          { _id: `g${grade}_s3`, name: "AP Physics & Mechanics", description: "High school physics lab", subject: "Physics" },
          { _id: `g${grade}_s4`, name: "F-1 Visa & Pre-Departure Briefing", description: "DS-160 and SEVIS I-901", subject: "Visa" },
        ];
        const res = await svc.recommendForPathway({
          pathId: `path_grade_${grade}`,
          studentProfile: { grade, curriculum: "CBSE", goal: "US Bachelor's in Computer Science", email: `g${grade}@student.naavi` },
          steps,
          layer: "macro",
          limitPerStep: 5,
          allowExternal: false,
        });

        assert.strictEqual(res.summary.totalSteps, 4);
        assert.ok(res.stepResults[0].recommendations.length === 5, `Grade ${grade} SAT step must return 5 recs`);
        assert.ok(res.stepResults[1].recommendations.length === 5, `Grade ${grade} Admissions step must return 5 recs`);
        assert.strictEqual(res.stepResults[2].counts.s3, 0, `Grade ${grade} Physics step must have 0 unrelated S3 leaks`);
        assert.strictEqual(res.stepResults[3].counts.s3, 0, `Grade ${grade} Visa step must have 0 unrelated S3 leaks`);

        // Verify no cross-step contamination between SAT and Admissions
        assert.notStrictEqual(res.stepResults[0].recommendations[0]._id, res.stepResults[1].recommendations[0]._id);
        gradeResults[`grade_${grade}`] = res.summary;
      }
      metrics.gradeJourneys = gradeResults;
      console.log("PASS 1 (Grades 9-12 US Bachelor's Journeys):", JSON.stringify(gradeResults));
    }

    // ── 2. External Discovery (Physics & Visa) + Honest Empty Result ──────
    {
      const svc = new RagMarketplaceService();
      const physRes = await svc.recommendForStep({
        step: { name: "AP Physics 1 & Mechanics", subject: "Physics", description: "Kinematics and electromagnetism" },
        layer: "macro",
        limit: 3,
      });
      assert.strictEqual(physRes.counts.s3, 0);
      assert.ok(physRes.counts.verifiedExternal > 0, "Physics step should retrieve verified external resources");
      assert.ok(physRes.recommendations.every((r) => r.source === "verified_external" && r.checkoutType === "external" && r.average_rating === null));

      const visaRes = await svc.recommendForStep({
        step: { name: "US F-1 Student Visa Guidance", subject: "Visa", description: "DS-160, SEVIS, and US Embassy interview" },
        layer: "macro",
        limit: 3,
      });
      assert.strictEqual(visaRes.counts.s3, 0);
      if (visaRes.recommendations.length > 0) {
        assert.ok(visaRes.recommendations.every((r) => r.source === "verified_external"));
      }

      const emptyRes = await svc.recommendForStep({
        step: { name: "Zyxelqwkjhgfd Nonexistent 999", subject: "Zyxelqwkjhgfd" },
        layer: "macro",
        limit: 3,
      });
      assert.strictEqual(emptyRes.recommendations.length, 0);
      assert.strictEqual(emptyRes.noReliableMatches, true);
      console.log("PASS 2 (External Discovery for Physics/Visa & Honest Empty Result):", {
        physicsExternal: physRes.counts.verifiedExternal,
        visaExternal: visaRes.counts.verifiedExternal,
        emptyReturned: emptyRes.recommendations.length,
      });
    }

    // ── 3. 108-Step Pathway Benchmark & Individual vs Full-Pathway Eval ───
    {
      const svc = new RagMarketplaceService();
      const steps108 = build108StepPathway();

      // Warm up index
      await svc.recommendForStep({ step: steps108[0], layer: "macro", limit: 5, allowExternal: false });

      // Full-pathway retrieval (with cross-step deduplication)
      const pathwayRes = await svc.recommendForPathway({
        pathId: "pathway_108_steps",
        studentProfile: { grade: "11", curriculum: "CBSE", goal: "US Bachelor's Degree" },
        steps: steps108,
        layer: "macro",
        limitPerStep: 5,
        deduplicateAcrossSteps: true,
        allowExternal: false,
      });

      // Individual-step retrieval comparison on first 9 representative steps
      const indivLatencies = [];
      let pSum = 0, rSum = 0, mrrSum = 0, posSteps = 0, intraStepDups = 0;

      for (let i = 0; i < 9; i++) {
        const s = steps108[i];
        const t0 = Date.now();
        const indiv = await svc.recommendForStep({ step: s, layer: "macro", limit: 5, allowExternal: false });
        indivLatencies.push(Date.now() - t0);

        // Verify zero contamination: full-pathway top rec matches individual-step domain
        const pwStep = pathwayRes.stepResults[i];
        assert.strictEqual(
          pwStep.counts.s3 > 0,
          s._evalMeta.expectInternal,
          `Step ${i} (${s.subject}): s3Count=${pwStep.counts.s3}, first=${pwStep.recommendations[0]?.name}`
        );

        // Check intra-step duplicates
        const ids = pwStep.recommendations.map((r) => r._id);
        if (new Set(ids).size !== ids.length) intraStepDups++;

        if (s._evalMeta.expectInternal) {
          posSteps++;
          const flags = indiv.recommendations.map((r) => {
            const txt = `${r.name} ${r.goal} ${r.features}`.toLowerCase();
            return s._evalMeta.kws.some((kw) => txt.includes(kw));
          });
          const hits = flags.filter(Boolean).length;
          pSum += indiv.recommendations.length > 0 ? hits / indiv.recommendations.length : 0;
          rSum += hits > 0 ? 1 : 0;
          const firstIdx = flags.findIndex(Boolean);
          mrrSum += firstIdx >= 0 ? 1 / (firstIdx + 1) : 0;
        }
      }

      // Measure latency distribution across all 108 steps individually
      const allStepLatencies = [];
      for (const s of steps108) {
        const t0 = Date.now();
        await svc.recommendForStep({ step: s, layer: "macro", limit: 5, allowExternal: false });
        allStepLatencies.push(Date.now() - t0);
      }
      allStepLatencies.sort((a, b) => a - b);

      assert.strictEqual(pathwayRes.summary.totalSteps, 108);
      assert.strictEqual(intraStepDups, 0, "Zero intra-step duplicates allowed");
      assert.ok(pSum / posSteps >= 0.9, "Precision@5 must be >= 0.9");

      metrics.pathway108 = {
        totalSteps: pathwayRes.summary.totalSteps,
        stepsWithRecommendations: pathwayRes.summary.stepsWithRecommendations,
        emptySteps: pathwayRes.summary.emptySteps,
        emptyRate: Math.round((pathwayRes.summary.emptySteps / 108) * 1000) / 1000,
        totalRecommendations: pathwayRes.summary.totalRecommendations,
        crossStepDuplicatesSkipped: pathwayRes.summary.crossStepDuplicates,
        intraStepDuplicates: intraStepDups,
        precisionAt5: Math.round((pSum / posSteps) * 1000) / 1000,
        recallAt5: Math.round((rSum / posSteps) * 1000) / 1000,
        mrr: Math.round((mrrSum / posSteps) * 1000) / 1000,
        fullPathwayTotalMs: pathwayRes.summary.totalPathwayMs,
        stepP50Ms: percentile(allStepLatencies, 50),
        stepP95Ms: percentile(allStepLatencies, 95),
        stepP99Ms: percentile(allStepLatencies, 99),
      };
      console.log("PASS 3 (108-Step Pathway Benchmark):", JSON.stringify(metrics.pathway108));
    }

    // ── 4. Pathway Controller: Macro/Micro/Nano + Missing/Invalid Input ───
    {
      const origPathFindById = PathModel.findById;
      const origStepFind = StepsModel.find;
      const pid = new mongoose.Types.ObjectId().toString();
      const sid1 = new mongoose.Types.ObjectId().toString();
      const sid2 = new mongoose.Types.ObjectId().toString();

      PathModel.findById = () => ({
        lean: async () => ({
          _id: pid,
          nameOfPath: "US CS Bachelor's Pathway",
          current_coordinates: { grade: ["11"], curriculum: ["CBSE"] },
          feature_coordinates: { destination_degree: "Bachelor in CS" },
          the_ids: [{ step_id: sid1 }, { step_id: sid2 }],
        }),
      });
      StepsModel.find = () => ({
        lean: async () => [
          { _id: sid1, name: "SAT Prep", description: "Digital SAT Math", status: "active" },
          { _id: sid2, name: "College Applications", description: "Common App counseling", status: "active" },
        ],
      });

      try {
        MarketPlaceController.invalidateDbMarketplaceCache();

        // Macro unlocked
        const resMacro = createMockRes();
        await MarketPlaceController.getPathwayMarketplaceRecommendations(
          { body: { pathId: pid, layer: "macro", allowExternal: false } },
          resMacro
        );
        assert.strictEqual(resMacro.statusCode, 200);
        assert.strictEqual(resMacro.body.summary.totalSteps, 2);
        assert.strictEqual(resMacro.body.stepResults[0].layerLocked, false);

        // Micro locked without subscription
        const resMicroLocked = createMockRes();
        await MarketPlaceController.getPathwayMarketplaceRecommendations(
          { body: { pathId: pid, layer: "micro", email: "locked@student.naavi", allowExternal: false } },
          resMicroLocked
        );
        assert.strictEqual(resMicroLocked.body.stepResults[0].layerLocked, true);
        assert.strictEqual(resMicroLocked.body.stepResults[0].recommendations.length, 0);

        // Nano unlocked via active subscription
        SubscriptionModel.find = async () => [{ status: "active", tier: "nano", unlockedSteps: [] }];
        const resNanoUnlocked = createMockRes();
        await MarketPlaceController.getPathwayMarketplaceRecommendations(
          { body: { pathId: pid, layer: "nano", email: "pro@student.naavi", allowExternal: false } },
          resNanoUnlocked
        );
        assert.strictEqual(resNanoUnlocked.body.stepResults[0].layerLocked, false);

        // Invalid pathId -> 400
        const resBadId = createMockRes();
        await MarketPlaceController.getPathwayMarketplaceRecommendations(
          { body: { pathId: "not_an_object_id" } },
          resBadId
        );
        assert.strictEqual(resBadId.statusCode, 400);

        console.log("PASS 4 (Pathway Controller Macro/Micro/Nano & Invalid Input Handling).");
      } finally {
        PathModel.findById = origPathFindById;
        StepsModel.find = origStepFind;
        SubscriptionModel.find = async () => [];
      }
    }

    // ── 5. Complete Feedback Lifecycle (6 actions + Duplicate Prevention) ─
    {
      const origPathFindById = PathModel.findById;
      const origStepFindById = StepsModel.findById;
      const origFbFindOne = Feedback.findOne;
      const origFbSave = Feedback.prototype.save;

      const savedDocs = [];
      const pid = new mongoose.Types.ObjectId().toString();
      const sid = new mongoose.Types.ObjectId().toString();

      PathModel.findById = () => ({ lean: async () => ({ _id: pid, email: "pathengine.admin@gmail.com", nameOfPath: "AI CS Path" }) });
      StepsModel.findById = () => ({ lean: async () => ({ _id: sid, name: "SAT Prep", step_order: 1 }) });
      Feedback.findOne = (q) => ({
        lean: async () =>
          savedDocs.find(
            (d) =>
              d.studentEmail === q.studentEmail &&
              d.type === q.type &&
              String(d.pathId) === String(q.pathId) &&
              String(d.stepId) === String(q.stepId) &&
              d.providerName === q.providerName &&
              d.action === q.action
          ) || null,
      });
      Feedback.prototype.save = async function saveStub() {
        const plain = this.toObject();
        const idx = savedDocs.findIndex((d) => String(d._id) === String(plain._id));
        if (idx >= 0) savedDocs[idx] = plain;
        else savedDocs.push(plain);
        return this;
      };

      // Partner path avoids external Agent HTTP call in unit test
      PathModel.findById = () => ({ lean: async () => ({ _id: pid, email: "partner@naavi.ai", nameOfPath: "Partner CS Path" }) });

      try {
        const actions = ["helpful", "notRelevant", "save", "enroll", "skip", "comment"];
        for (const action of actions) {
          const res = createMockRes();
          await FeedbackController.createFeedback(
            {
              body: {
                type: "marketplace",
                studentEmail: "student@naavi.ai",
                pathId: pid,
                stepId: sid,
                providerName: "PrepScholar",
                providerType: "vendor",
                marketplaceItemId: "s3_mkt_4",
                resourceSource: "s3_excel",
                action,
                comment: action === "comment" ? "Very relevant SAT drills" : "",
              },
            },
            res
          );
          assert.strictEqual(res.statusCode, 200);
          assert.strictEqual(res.body.status, true);
        }
        assert.strictEqual(savedDocs.length, 6, "All 6 feedback actions must persist");
        assert.strictEqual(savedDocs[0].resourceId, "s3_mkt_4");
        assert.strictEqual(savedDocs[0].resourceSource, "s3_excel");
        assert.strictEqual(savedDocs[0].path_source, "PARTNER");

        // Duplicate non-comment feedback -> safely ignored
        const dupRes = createMockRes();
        await FeedbackController.createFeedback(
          {
            body: {
              type: "marketplace",
              studentEmail: "student@naavi.ai",
              pathId: pid,
              stepId: sid,
              providerName: "PrepScholar",
              providerType: "vendor",
              marketplaceItemId: "s3_mkt_4",
              action: "helpful",
            },
          },
          dupRes
        );
        assert.strictEqual(dupRes.body.duplicate, true);
        assert.strictEqual(savedDocs.length, 6, "Duplicate helpful feedback must not create a 7th row");

        console.log("PASS 5 (Feedback Lifecycle: helpful, notRelevant, save, enroll, skip, comment + deduplication).");
      } finally {
        PathModel.findById = origPathFindById;
        StepsModel.findById = origStepFindById;
        Feedback.findOne = origFbFindOne;
        Feedback.prototype.save = origFbSave;
      }
    }

    // ── 6. MongoDB, S3, Groq & Redis Failure Handling ─────────────────────
    {
      // Redis down fallback
      const downCache = new SharedCacheService({ redisUrl: "redis://127.0.0.1:6399" });
      await downCache.set("p4_test", { ok: true }, 5000);
      assert.deepStrictEqual(await downCache.get("p4_test"), { ok: true });
      await downCache.disconnect();

      // S3 + Groq failure -> graceful empty response, no crash, no secret leak
      const prevKey = process.env.AWS_MARKETPLACE_FILE_KEY;
      process.env.AWS_MARKETPLACE_FILE_KEY = "MISSING_P4_FILE.xlsx";
      s3MarketplaceService.clearCache();
      const failSvc = new RagMarketplaceService({
        groqClient: { chat: { completions: { create: async () => { throw new Error("Groq offline"); } } } },
      });
      const failRes = await failSvc.recommendForPathway({
        steps: [{ _id: "s1", name: "SAT Prep", subject: "SAT" }],
        layer: "macro",
      });
      assert.strictEqual(failRes.summary.totalRecommendations, 0);
      assert.strictEqual(failRes.summary.emptySteps, 1);

      process.env.AWS_MARKETPLACE_FILE_KEY = prevKey;
      await s3MarketplaceService.getMarketplaceDataset();
      console.log("PASS 6 (Infrastructure Failure Resilience: Redis, S3, Groq).");
    }

    console.log("P4_METRICS_JSON:", JSON.stringify(metrics));
    console.log("=== ALL P4 PATHWAY & MARKETPLACE INTEGRATION TESTS PASSED ===");
  } finally {
    marketplaceModel.find = origMktFind;
    PartnerModel.find = origPartnerFind;
    MarketplaceAnalyticsModel.find = origAnalyticsFind;
    SubscriptionModel.find = origSubFind;
  }
}

runTests().catch((err) => {
  console.error("P4 TEST FAILED:", err);
  process.exit(1);
});
