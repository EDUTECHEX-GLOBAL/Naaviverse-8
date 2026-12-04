const assert = require("assert");
const express = require("express");
const fs = require("fs");
const http = require("http");
const jwt = require("jsonwebtoken");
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
process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || "test_student_jwt_secret_key";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test_admin_jwt_secret_key";

const { RagMarketplaceService } = require("../services/RagMarketplaceService");
const { MarketplaceIntelligenceService, MIN_FEEDBACK_THRESHOLD } = require("../services/MarketplaceIntelligenceService");
const { s3MarketplaceService } = require("../services/S3MarketplaceService");
const MarketplaceRouter = require("../routes/MarketplaceRouter");
const User = require("../models/UsersModel");
const AdminUser = require("../Admin/models/AdminUserModel");
const marketplaceModel = require("../models/MarketplaceModel");
const PartnerModel = require("../models/PartnerModel");
const MarketplaceAnalyticsModel = require("../models/MarketplaceAnalyticsModel");

const evalData = JSON.parse(
  fs.readFileSync(path.join(__dirname, "p5FeedbackEvalDataset.json"), "utf8")
);

function httpJson(port, method, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port, path: reqPath, method, headers }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch (_) { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

async function runTests() {
  console.log("=== RUNNING P5 MARKETPLACE INTELLIGENCE TESTS ===");

  const origMktFind = marketplaceModel.find;
  const origPartnerFind = PartnerModel.find;
  const origAnalyticsFind = MarketplaceAnalyticsModel.find;
  marketplaceModel.find = () => ({ select: () => ({ lean: async () => [] }), lean: async () => [] });
  PartnerModel.find = () => ({ select: () => ({ lean: async () => [] }) });
  MarketplaceAnalyticsModel.find = () => ({ lean: async () => [] });

  try {
    await s3MarketplaceService.getMarketplaceDataset();

    // ── 1. Student Personalization (Same Step, Different Profiles) ────────
    {
      const intel = new MarketplaceIntelligenceService({ persistEnabled: false });
      const svc = new RagMarketplaceService({ intelligence: intel });

      const step = { title: "Digital SAT Preparation", subject: "SAT", description: "SAT Math and Reading drills" };

      const budgetStudent = await svc.recommendForStep(
        {
          step,
          studentProfile: { grade: "11", financialSituation: "0-25L", budgetMaxUsd: 3000, learningPreferences: ["adaptive"] },
          layer: "macro",
          limit: 5,
          allowExternal: false,
        },
        { rankingMode: "personalized" }
      );

      const premiumStudent = await svc.recommendForStep(
        {
          step,
          studentProfile: { grade: "12", financialSituation: "75L+", budgetMaxUsd: 30000, learningPreferences: ["1-on-1"] },
          layer: "macro",
          limit: 5,
          allowExternal: false,
        },
        { rankingMode: "personalized" }
      );

      assert.strictEqual(budgetStudent.recommendations.length, 5);
      assert.strictEqual(premiumStudent.recommendations.length, 5);
      // Budget student must not receive resources exceeding budgetMaxUsd=3000
      assert.ok(budgetStudent.recommendations.every((r) => r.estimatedCostUsd <= 3000));
      // Rankings should differ between different student preferences
      const budgetIds = budgetStudent.recommendations.map((r) => r._id).join(",");
      const premiumIds = premiumStudent.recommendations.map((r) => r._id).join(",");
      assert.notStrictEqual(budgetIds, premiumIds, "Different student profiles should receive personalized rankings");

      // Personalization must NEVER bypass strict subject relevance (Physics step with SAT interest)
      const physLeakCheck = await svc.recommendForStep(
        {
          step: { title: "AP Physics 1", subject: "Physics" },
          studentProfile: { subjectInterests: ["sat", "admissions"] },
          layer: "macro",
          limit: 5,
          allowExternal: false,
        },
        { rankingMode: "personalized" }
      );
      assert.strictEqual(physLeakCheck.counts.s3, 0, "Profile interests must not bypass strict step subject relevance");
      console.log("PASS 1 (Personalization & Strict Subject Gate): verified distinct profile rankings without subject leaks.");
    }

    // ── 2. Feedback Learning, Minimum Threshold & Duplicate Protection ────
    {
      const intel = new MarketplaceIntelligenceService({ persistEnabled: false });
      // Below threshold (< 5): usefulnessScore stays neutral 50.0
      for (let i = 0; i < MIN_FEEDBACK_THRESHOLD - 1; i++) {
        const res = intel.ingestFeedbackEvent({
          studentEmail: `u${i}@naavi.ai`,
          resourceId: "s3_mkt_4",
          category: "vendor",
          domain: "sat",
          stepId: "step_1",
          action: "notRelevant",
        });
        assert.strictEqual(res.recorded, true);
      }
      const below = intel.getResourceFeedbackSignal("s3_mkt_4");
      assert.strictEqual(below.thresholdMet, false);
      assert.strictEqual(below.usefulnessScore, 50);

      // Duplicate non-comment feedback from same student is rejected
      const dup = intel.ingestFeedbackEvent({
        studentEmail: "u0@naavi.ai",
        resourceId: "s3_mkt_4",
        stepId: "step_1",
        action: "notRelevant",
      });
      assert.strictEqual(dup.duplicate, true);
      assert.strictEqual(intel.getResourceFeedbackSignal("s3_mkt_4").sampleSize, MIN_FEEDBACK_THRESHOLD - 1);

      // Crossing threshold (>= 5) activates usefulness & frequentlyRejected flag
      intel.ingestFeedbackEvent({
        studentEmail: "u99@naavi.ai",
        resourceId: "s3_mkt_4",
        category: "vendor",
        domain: "sat",
        stepId: "step_1",
        action: "notRelevant",
      });
      const above = intel.getResourceFeedbackSignal("s3_mkt_4");
      assert.strictEqual(above.thresholdMet, true);
      assert.strictEqual(above.flags.frequentlyRejected, true);
      assert.ok(above.usefulnessScore < 50);
      console.log("PASS 2 (Feedback Learning & Threshold):", { below: below.usefulnessScore, above: above.usefulnessScore, rejectedFlag: above.flags.frequentlyRejected });
    }

    // ── 3 & 4. Quality Scoring, External Trust & Explanations ────────────
    {
      const intel = new MarketplaceIntelligenceService({ persistEnabled: false });
      const internalQuality = intel.computeResourceQualityScore(
        { _id: "s3_mkt_1", name: "Deans", goal: "Admissions", outcomes: "Top 10", website: "https://deans.com", cost: "25000", placementRate: 0.965, source: "s3_excel", status: "active" },
        { normSem: 0.9 }
      );
      const unverifiedExtQuality = intel.computeResourceQualityScore(
        { _id: "ext_1", name: "Unknown Site", goal: "Physics", source: "verified_external", verificationStatus: { httpStatus: 200, identityMatched: false }, status: "active" },
        { normSem: 0.9 }
      );
      assert.strictEqual(internalQuality.provenance, "s3_directory");
      assert.strictEqual(unverifiedExtQuality.provenance, "external_ai_verified");
      assert.ok(internalQuality.qualityScore > unverifiedExtQuality.qualityScore, "HTTP 200 without identity match must score lower than verified internal");

      const svc = new RagMarketplaceService({ intelligence: intel });
      const satRes = await svc.recommendForStep({
        step: { title: "Digital SAT Prep", subject: "SAT" },
        studentProfile: { grade: "11", email: "alice@naavi.ai" },
        layer: "macro",
        limit: 3,
        allowExternal: false,
      });
      const first = satRes.recommendations[0];
      assert.ok(first.explanationDetails && first.explanationDetails.matchesStep);
      assert.ok(first.explanationDetails.supportsGoal);
      assert.ok(first.explanationDetails.profileFit);
      assert.strictEqual(first.explanationDetails.source, "s3_excel");
      assert.ok(!first.explanation.includes("alice@naavi.ai"), "Explanation must not leak private student email");
      console.log("PASS 3-4 (Quality Score, External Provenance & Explainability):", { internalQ: internalQuality.qualityScore, unverifiedExtQ: unverifiedExtQuality.qualityScore });
    }

    // ── 5. History Isolation, Auth & Analytics Endpoints ─────────────────
    {
      const origUserFind = User.findById;
      const origAdminFind = AdminUser.findById;
      User.findById = async (id) => {
        if (id === "u_alice") return { _id: "u_alice", email: "alice@naavi.ai" };
        if (id === "u_bob") return { _id: "u_bob", email: "bob@naavi.ai" };
        return null;
      };
      AdminUser.findById = async (id) => (id === "adm_1" ? { _id: "adm_1", role: "admin" } : null);

      const app = express();
      app.use(express.json());
      app.use("/api/marketplace", MarketplaceRouter);
      const srv = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
      });
      const port = srv.address().port;

      try {
        const aliceTok = jwt.sign({ id: "u_alice" }, process.env.JWT_SECRET_KEY, { expiresIn: "1h" });
        const adminTok = jwt.sign({ id: "adm_1", role: "admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });

        // Record history for alice via global singleton
        const svc = new RagMarketplaceService();
        await svc.recommendForStep({
          step: { title: "SAT Prep", subject: "SAT", _id: "st_1", path_id: "p_1" },
          studentProfile: { email: "alice@naavi.ai", grade: "11" },
          layer: "macro",
          limit: 2,
          allowExternal: false,
        });

        assert.strictEqual((await httpJson(port, "GET", "/api/marketplace/intelligence/history")).status, 401);
        assert.strictEqual(
          (await httpJson(port, "GET", "/api/marketplace/intelligence/history?email=bob@naavi.ai", { Authorization: `Bearer ${aliceTok}` })).status,
          403,
          "Student must not read another student's history"
        );
        const aliceHist = await httpJson(port, "GET", "/api/marketplace/intelligence/history", { Authorization: `Bearer ${aliceTok}` });
        assert.strictEqual(aliceHist.status, 200);
        assert.ok(aliceHist.body.data.length >= 2);
        assert.ok(aliceHist.body.data.every((h) => h.studentEmail === "alice@naavi.ai"));

        assert.strictEqual(
          (await httpJson(port, "GET", "/api/marketplace/intelligence/analytics", { Authorization: `Bearer ${aliceTok}` })).status,
          401
        );
        const adminAnalytics = await httpJson(port, "GET", "/api/marketplace/intelligence/analytics", { Authorization: `Bearer ${adminTok}` });
        assert.strictEqual(adminAnalytics.status, 200);
        assert.ok(adminAnalytics.body.data.totalHistoryRecords >= 2);
        console.log("PASS 5 (Student History Isolation & Admin Analytics Authorization).");
      } finally {
        srv.close();
        User.findById = origUserFind;
        AdminUser.findById = origAdminFind;
      }
    }

    // ── 6 & 7. Continuous Evaluation: Baseline vs Personalized vs Feedback-Enhanced
    {
      const intel = new MarketplaceIntelligenceService({ persistEnabled: false });
      for (const ev of evalData.trainFeedbackEvents) {
        intel.ingestFeedbackEvent(ev);
      }
      const svc = new RagMarketplaceService({ intelligence: intel });
      const rankingModes = ["baseline", "personalized", "feedback_enhanced"];
      const comparison = {};

      for (const rMode of rankingModes) {
        let pSum = 0, rSum = 0, mrrSum = 0, engSum = 0, saveHits = 0, enrollHits = 0, nrHits = 0, divSum = 0;
        const n = evalData.heldOutQueries.length;

        for (const q of evalData.heldOutQueries) {
          const res = await svc.recommendForStep(
            { step: q.step, studentProfile: q.studentProfile, layer: "macro", limit: 5, allowExternal: false },
            { rankingMode: rMode }
          );
          const top5 = res.recommendations.slice(0, 5);
          const relFlags = top5.map((r) => {
            const txt = `${r.name} ${r.goal} ${r.features}`.toLowerCase();
            return q.relevantKeywords.some((kw) => txt.includes(kw));
          });
          const hits = relFlags.filter(Boolean).length;
          pSum += top5.length > 0 ? hits / top5.length : 0;
          rSum += hits > 0 ? 1 : 0;
          const firstRel = relFlags.findIndex(Boolean);
          mrrSum += firstRel >= 0 ? 1 / (firstRel + 1) : 0;

          // Engagement / Save / Enroll against held-out labels
          let qSaves = 0, qEnrolls = 0, qNr = 0;
          for (const r of top5) {
            const sig = q.engagementSignals[r._id];
            if (sig) {
              qSaves += sig.save || 0;
              qEnrolls += sig.enroll || 0;
              qNr += sig.notRelevant || 0;
            }
          }
          if (qSaves > 0) saveHits++;
          if (qEnrolls > 0) enrollHits++;
          if (qNr > 0) nrHits++;
          engSum += (qSaves + qEnrolls) / Math.max(1, Object.keys(q.engagementSignals).length);

          // Category diversity in top 5
          const uniqueCats = new Set(top5.map((r) => r.category)).size;
          divSum += uniqueCats / Math.max(1, top5.length);
        }

        comparison[rMode] = {
          precisionAt5: Math.round((pSum / n) * 1000) / 1000,
          recallAt5: Math.round((rSum / n) * 1000) / 1000,
          mrr: Math.round((mrrSum / n) * 1000) / 1000,
          engagementScore: Math.round((engSum / n) * 1000) / 1000,
          saveHitRate: Math.round((saveHits / n) * 1000) / 1000,
          enrollHitRate: Math.round((enrollHits / n) * 1000) / 1000,
          notRelevantRate: Math.round((nrHits / n) * 1000) / 1000,
          diversityRatio: Math.round((divSum / n) * 1000) / 1000,
        };
      }

      console.log("PASS 6-7 (Baseline vs Personalized vs Feedback-Enhanced):", JSON.stringify(comparison, null, 2));
    }

    // ── 8. Resilience: Invalid/Unwritable History Path ───────────────────
    {
      const badPathIntel = new MarketplaceIntelligenceService({
        historyPath: path.join(__dirname, "nonexistent_dir_?invalid*", "hist.jsonl"),
        persistEnabled: true,
      });
      badPathIntel.recordRecommendationHistory({
        studentEmail: "resilient@naavi.ai",
        recommendations: [{ _id: "x1", name: "Test" }],
      });
      assert.strictEqual(badPathIntel.getStudentHistory("resilient@naavi.ai").length, 1);
      console.log("PASS 8 (Telemetry/History Persistence Failure Resilience).");
    }

    console.log("=== ALL P5 MARKETPLACE INTELLIGENCE TESTS PASSED ===");
  } finally {
    marketplaceModel.find = origMktFind;
    PartnerModel.find = origPartnerFind;
    MarketplaceAnalyticsModel.find = origAnalyticsFind;
  }
}

runTests().catch((err) => {
  console.error("P5 TEST FAILED:", err);
  process.exit(1);
});
