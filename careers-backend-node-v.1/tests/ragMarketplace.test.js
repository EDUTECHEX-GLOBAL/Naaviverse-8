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

const { ragMarketplaceService } = require("../services/RagMarketplaceService");
const { s3MarketplaceService } = require("../services/S3MarketplaceService");
const MarketPlaceController = require("../controllers/MarketPlaceController");
const marketplaceModel = require("../models/MarketplaceModel");
const PartnerModel = require("../models/PartnerModel");
const MarketplaceAnalyticsModel = require("../models/MarketplaceAnalyticsModel");
const SubscriptionModel = require("../models/SubscriptionModel");

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

async function runTests() {
  console.log("=== RUNNING RAG SMART MARKETPLACE RECOMMENDATION TESTS ===");

  // Stub Mongoose DB calls for controller-level tests
  const origFind = marketplaceModel.find;
  const origPartnerFind = PartnerModel.find;
  const origAnalyticsFind = MarketplaceAnalyticsModel.find;
  const origSubFind = SubscriptionModel.find;

  marketplaceModel.find = () => ({ lean: async () => [] });
  PartnerModel.find = () => ({ select: () => ({ lean: async () => [] }) });
  MarketplaceAnalyticsModel.find = () => ({ lean: async () => [] });
  SubscriptionModel.find = async () => [];

  try {
    // Ensure S3 dataset is loaded once and cached
    const { metadata: s3Meta } = await s3MarketplaceService.getMarketplaceDataset();
    assert.strictEqual(s3Meta.validRowCount, 1000);

    // ── Scenario 1: Physics Step -> Physics-related resources only ──────────
    {
      const res = createMockRes();
      await MarketPlaceController.getSmartStepRecommendations(
        {
          body: {
            step: {
              title: "AP Physics 1 & Mechanics Mastery",
              description: "Master kinematics, dynamics, electromagnetism, and laboratory problem solving",
              subject: "Physics",
              grade: "11",
              curriculum: "CBSE / AP",
              goal: "Score 5 on AP Physics and excel in Class 11 Physics",
            },
            layer: "macro",
            limit: 5,
          },
        },
        res
      );

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.status, true);
      assert.strictEqual(res.body.counts.s3, 0, "S3 has 0 Physics records; must NOT return generic admissions firms");
      assert.ok(res.body.recommendations.length > 0, "Should retrieve verified external Physics resources");
      for (const rec of res.body.recommendations) {
        assert.strictEqual(rec.source, "verified_external");
        assert.strictEqual(rec.aiSuggested, true);
        assert.strictEqual(rec.verified, true);
        assert.strictEqual(rec.average_rating, null, "Must not fabricate ratings for external resources");
        const txt = `${rec.name} ${rec.goal} ${rec.explanation}`.toLowerCase();
        assert.ok(
          ["physics", "mechanics", "kinematics", "electromagnetism", "optics", "thermodynamics"].some((kw) => txt.includes(kw)),
          `Physics rec must be physics-relevant: ${rec.name}`
        );
      }
      console.log("PASS Scenario 1 (Physics):", res.body.recommendations.map((r) => ({ name: r.name, website: r.website, source: r.source, score: r.relevanceScore })));
    }

    // ── Scenario 2: SAT Preparation Step -> SAT-specific S3 resources ───────
    {
      const res = createMockRes();
      await MarketPlaceController.getSmartStepRecommendations(
        {
          body: {
            step: {
              title: "Digital SAT Preparation & Practice Exams",
              description: "Adaptive SAT Math and Reading/Writing drills with full-length mock tests",
              subject: "SAT",
              grade: "11",
              goal: "Achieve 1500+ on the Digital SAT",
            },
            layer: "macro",
            limit: 5,
          },
        },
        res
      );

      assert.strictEqual(res.statusCode, 200);
      assert.ok(res.body.counts.s3 >= 3, "Should retrieve SAT-specific records from S3");
      let satMatches = 0;
      for (const rec of res.body.recommendations) {
        const txt = `${rec.name} ${rec.goal} ${rec.features || ""}`.toLowerCase();
        if (txt.includes("sat") || txt.includes("standardized test")) satMatches++;
        assert.ok(rec.relevanceScore > 0);
        assert.ok(rec.explanation.length > 10);
      }
      const satPrecision = satMatches / res.body.recommendations.length;
      assert.ok(satPrecision >= 0.8, `SAT precision@5 should be >= 0.8, got ${satPrecision}`);
      console.log(`PASS Scenario 2 (SAT, precision@5=${satPrecision}):`, res.body.recommendations.map((r) => ({ name: r.name, source: r.source, score: r.relevanceScore, category: r.category })));
    }

    // ── Scenario 3: IELTS Step -> IELTS-specific resources ──────────────────
    {
      const res = createMockRes();
      await MarketPlaceController.getSmartStepRecommendations(
        {
          body: {
            step: {
              title: "IELTS Academic English Proficiency Preparation",
              description: "IELTS speaking, listening, academic writing, and reading practice for Band 7.5+",
              subject: "IELTS",
              grade: "12",
              goal: "Achieve IELTS Band 7.5+ for US university admissions",
            },
            layer: "macro",
            limit: 5,
          },
        },
        res
      );

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.counts.s3, 0, "S3 has 0 IELTS records; must not return unrelated S3 firms");
      assert.ok(res.body.recommendations.length > 0, "Should retrieve verified external IELTS resources");
      for (const rec of res.body.recommendations) {
        assert.strictEqual(rec.source, "verified_external");
        const txt = `${rec.name} ${rec.goal} ${rec.explanation}`.toLowerCase();
        assert.ok(txt.includes("ielts") || txt.includes("english"), `IELTS rec must be IELTS/English relevant: ${rec.name}`);
      }
      console.log("PASS Scenario 3 (IELTS):", res.body.recommendations.map((r) => ({ name: r.name, website: r.website, source: r.source })));
    }

    // ── Scenario 4: University Application Step -> Admission-related S3 resources
    {
      const res = createMockRes();
      await MarketPlaceController.getSmartStepRecommendations(
        {
          body: {
            step: {
              title: "US University Application & Admissions Essay Strategy",
              description: "Common App counseling, Ivy League admissions consulting, and personal statement review",
              subject: "University Application",
              grade: "12",
              goal: "Submit competitive applications to Top 20 US Universities",
            },
            layer: "macro",
            limit: 5,
          },
        },
        res
      );

      assert.strictEqual(res.statusCode, 200);
      assert.ok(res.body.counts.s3 >= 3, "Should retrieve admission-related S3 records");
      let admMatches = 0;
      for (const rec of res.body.recommendations) {
        const txt = `${rec.name} ${rec.goal} ${rec.features || ""}`.toLowerCase();
        if (txt.includes("admission") || txt.includes("application") || txt.includes("essay") || txt.includes("counsel")) {
          admMatches++;
        }
      }
      const admPrecision = admMatches / res.body.recommendations.length;
      assert.ok(admPrecision >= 0.8, `Admissions precision@5 should be >= 0.8, got ${admPrecision}`);
      console.log(`PASS Scenario 4 (University Application, precision@5=${admPrecision}):`, res.body.recommendations.map((r) => ({ name: r.name, source: r.source, score: r.relevanceScore })));
    }

    // ── Scenario 5: No relevant S3 records -> External retrieval clearly labelled
    {
      const result = await ragMarketplaceService.recommendForStep({
        step: {
          title: "Quantum Computing Fundamentals with Qiskit",
          description: "Learn quantum circuits and qubits for high school research",
          subject: "Quantum Computing",
        },
        layer: "macro",
        limit: 3,
      });
      assert.strictEqual(result.counts.s3, 0, "Should not return unrelated S3 college prep firms");
      if (result.recommendations.length > 0) {
        assert.ok(result.recommendations.every((r) => r.source === "verified_external" && r.aiSuggested === true));
      }
      console.log("PASS Scenario 5 (No relevant S3 records -> clearly labelled external):", result.counts);
    }

    // ── Scenario 6: No reliable matches -> Honest empty result ──────────────
    {
      const result = await ragMarketplaceService.recommendForStep({
        step: {
          title: "Zyxelqwkjhgfd Nonexistent Certification 99999",
          description: "Fictional impossible topic xqz987654",
          subject: "Zyxelqwkjhgfd",
        },
        layer: "macro",
        limit: 5,
      });
      assert.strictEqual(result.recommendations.length, 0, "Must return empty array instead of irrelevant matches");
      assert.strictEqual(result.noReliableMatches, true);
      console.log("PASS Scenario 6 (No reliable matches -> honest empty result).");
    }

    // ── Scenario 7: Micro / Nano layer access restrictions remain active ────
    {
      const resLocked = createMockRes();
      await MarketPlaceController.getSmartStepRecommendations(
        {
          body: {
            email: "student@example.com",
            stepId: "507f1f77bcf86cd799439011",
            layer: "micro",
            step: { title: "SAT Prep", subject: "SAT" },
          },
        },
        resLocked
      );
      assert.strictEqual(resLocked.statusCode, 200);
      assert.strictEqual(resLocked.body.layerLocked, true, "Micro layer must remain locked without unlock/subscription");
      assert.strictEqual(resLocked.body.recommendations.length, 0);

      // Simulate active Nano subscription -> unlocked
      SubscriptionModel.find = async () => [{ status: "active", tier: "nano", unlockedSteps: [] }];
      const resUnlocked = createMockRes();
      await MarketPlaceController.getSmartStepRecommendations(
        {
          body: {
            email: "student@example.com",
            stepId: "507f1f77bcf86cd799439011",
            layer: "micro",
            step: { title: "SAT Prep", subject: "SAT" },
          },
        },
        resUnlocked
      );
      assert.strictEqual(resUnlocked.body.layerLocked, false, "Active nano subscription unlocks micro layer");
      console.log("PASS Scenario 7 (Micro/Nano layer access restrictions preserved).");
    }

    console.log("=== ALL RAG SMART MARKETPLACE TESTS PASSED ===");
  } finally {
    marketplaceModel.find = origFind;
    PartnerModel.find = origPartnerFind;
    MarketplaceAnalyticsModel.find = origAnalyticsFind;
    SubscriptionModel.find = origSubFind;
  }
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
