const assert = require("assert");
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

function makeFixtureResources(topic, tag) {
  return [
    {
      title: `${topic} — Core Concept Guide (${tag})`,
      description: `Step-specific Naavi learning resource for ${topic} with worked examples and structured practice.`,
      learningOutcome: `Master foundational ${topic} concepts.`,
      actionableSteps: [`Review ${topic} core rules`, `Complete 5 targeted practice problems`],
      safetyNote: /stress|anxiety|burnout/i.test(topic) ? "For serious distress, please consult a trusted adult or qualified counselor." : "",
    },
    {
      title: `${topic} — Applied Practice Plan (${tag})`,
      description: `Guided ${topic} exercise set designed for the exact student grade, board, and exam goal.`,
      learningOutcome: `Apply ${topic} techniques independently.`,
      actionableSteps: [`Attempt timed ${topic} drill`, `Check explanations and log weak areas`],
      safetyNote: /stress|anxiety|burnout/i.test(topic) ? "If anxiety feels overwhelming, reach out to a school counselor or healthcare professional." : "",
    },
  ];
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
  const origGetGroq = ragMarketplaceService._getGroqClient;

  try {
    s3MarketplaceService.getMarketplaceDataset = async () => ({ items: [], metadata: { datasetVersion: "p666_offline", cacheHit: true } });
    marketplaceModel.find = () => ({ select: () => ({ lean: async () => [] }) });

    // 1. Transient 429 retry with backoff succeeds
    await check("1. Bounded retry with backoff recovers from transient 429 rate-limit", async () => {
      let calls = 0;
      const svc = new RagMarketplaceService({
        groqClient: {
          chat: {
            completions: {
              create: async () => {
                calls++;
                if (calls === 1) throw new Error("429 Rate limit exceeded");
                return { choices: [{ message: { content: JSON.stringify({ resources: makeFixtureResources("NEET Biology Human Physiology", "Micro") }) } }] };
              },
            },
          },
        },
      });
      const res = await svc.generateStepSpecificResources(
        { title: "NEET UG Biology — Human Physiology", subject: "Biology", examType: "NEET" },
        { view: "macro", count: 2, timeoutMs: 4000 }
      );
      assert.strictEqual(res.status, "generated_ok");
      assert.strictEqual(res.items.length, 2);
      assert.strictEqual(res.retries, 1);
    });

    // 2. Per-attempt timeout prevents hung primary model from stalling fallback model
    await check("2. Per-attempt timeout recovers via fast fallback model", async () => {
      const svc = new RagMarketplaceService({
        groqClient: {
          chat: {
            completions: {
              create: async ({ model }) => {
                if (model === "llama-3.1-8b-instant") return new Promise(() => {}); // hung
                return { choices: [{ message: { content: JSON.stringify({ resources: makeFixtureResources("ICSE Class 10 Chemistry", "Macro") }) } }] };
              },
            },
          },
        },
      });
      const res = await svc.generateStepSpecificResources(
        { title: "ICSE Class 10 Chemistry — Acids, Bases and Salts", subject: "Chemistry", curriculum: "ICSE", grade: "Class 10" },
        { view: "macro", count: 2, timeoutMs: 3000, perAttemptTimeoutMs: 800 }
      );
      assert.strictEqual(res.status, "generated_ok");
      assert.strictEqual(res.items.length, 2);
      assert.strictEqual(res.timedOut, true);
      assert.strictEqual(res.model, "llama-3.3-70b-versatile");
    });

    // 3. Partial valid results preserved when top-up fails
    await check("3. Partial valid result preserved when top-up fails (no fabricated filler)", async () => {
      let calls = 0;
      const svc = new RagMarketplaceService({
        groqClient: {
          chat: {
            completions: {
              create: async () => {
                calls++;
                if (calls === 1) {
                  return { choices: [{ message: { content: JSON.stringify({ resources: [makeFixtureResources("Exam Stress Management", "Nano")[0]] }) } }] };
                }
                throw new Error("503 Service Unavailable");
              },
            },
          },
        },
      });
      const res = await svc.generateStepSpecificResources(
        { title: "Exam Stress Management", subject: "Mental Wellbeing" },
        { view: "nano", count: 2, timeoutMs: 4000 }
      );
      assert.strictEqual(res.status, "generated_partial");
      assert.strictEqual(res.partialPreserved, true);
      assert.strictEqual(res.items.length, 1);
      assert.strictEqual(res.items[0].creditCost, 4);
    });

    // 4. In-flight deduplication coalesces identical concurrent generation requests
    await check("4. In-flight deduplication coalesces identical concurrent requests", async () => {
      let calls = 0;
      const svc = new RagMarketplaceService({
        groqClient: {
          chat: {
            completions: {
              create: async () => {
                calls++;
                await new Promise((r) => setTimeout(r, 80));
                return { choices: [{ message: { content: JSON.stringify({ resources: makeFixtureResources("Class 8 Science Force and Pressure", "Micro") }) } }] };
              },
            },
          },
        },
      });
      const ctx = { title: "Class 8 Science — Force and Pressure", subject: "Science", curriculum: "NCERT" };
      const [a, b] = await Promise.all([
        svc.generateStepSpecificResources(ctx, { view: "micro", count: 2 }),
        svc.generateStepSpecificResources(ctx, { view: "micro", count: 2 }),
      ]);
      assert.strictEqual(calls, 1);
      assert.strictEqual(a.items.length, 2);
      assert.strictEqual(b.items.length, 2);
    });

    // 5. Retest all 7 previously failing cases + previously passing cases through Controller
    await check("5. All 7 previously failing cases + regression cases produce 2 validated Naavi AI resources", async () => {
      ragMarketplaceService._getGroqClient = () => ({
        chat: {
          completions: {
            create: async ({ messages }) => {
              const prompt = messages[0].content;
              const titleMatch = prompt.match(/Step Title:\s*(.+)/);
              const title = titleMatch ? titleMatch[1].trim() : "Step";
              return { choices: [{ message: { content: JSON.stringify({ resources: makeFixtureResources(title, "Naavi") }) } }] };
            },
          },
        },
      });

      const retestCases = [
        { title: "NEET UG Biology — Human Physiology", subject: "Biology", examType: "NEET", cat: "academic", view: "macro", ds: [], expectedCost: "Free" },
        { title: "US Bachelor of Computer Science Admission", subject: "Computer Science", cat: "academic", view: "micro", ds: [{ resourceId: "u1", name: "Udemy CS Fundamentals", category: "vendor", layer: "micro", cost: "USD 200", source: "mongodb" }, { resourceId: "u2", name: "Coursera AP CS", category: "vendor", layer: "micro", cost: "USD 49", source: "mongodb" }], expectedCost: "2 Naavi Credits" },
        { title: "Resume Preparation for Software Developer", subject: "Software Engineering", cat: "jobs", view: "macro", ds: [], expectedCost: "Free" },
        { title: "Resume Preparation for Software Developer", subject: "Software Engineering", cat: "jobs", view: "nano", ds: [{ resourceId: "j1", name: "Industry Mock Interview Coach", category: "mentor", layer: "nano", cost: "USD 175", source: "mongodb" }], expectedCost: "4 Naavi Credits" },
        { title: "Exam Stress Management", subject: "Mental Wellbeing", cat: "non_academic", sub: "mental_health", view: "nano", ds: [], expectedCost: "4 Naavi Credits" },
        { title: "Class 8 Science — Force and Pressure", subject: "Science", curriculum: "NCERT", grade: "Class 8", cat: "school_k12", view: "micro", ds: [], expectedCost: "2 Naavi Credits" },
        { title: "ICSE Class 10 Chemistry — Acids, Bases and Salts", subject: "Chemistry", curriculum: "ICSE", grade: "Class 10", cat: "school_k12", view: "macro", ds: [], expectedCost: "Free" },
        { title: "SAT Mathematics Preparation", subject: "Mathematics", examType: "SAT", cat: "academic", view: "micro", ds: [], expectedCost: "2 Naavi Credits" },
      ];

      for (const tc of retestCases) {
        ragMarketplaceService.recommendForStep = async () => ({ recommendations: tc.ds });
        const res = mockRes();
        await MarketPlaceController.getInternalStepRecommendations({
          body: {
            stepTitle: tc.title,
            subject: tc.subject,
            examType: tc.examType || "",
            curriculum: tc.curriculum || "",
            grade: tc.grade || "",
            contentCategory: tc.cat,
            subSegment: tc.sub || "",
            view: tc.view,
            limit: 6,
          },
        }, res);
        const body = res._out.body;
        assert.strictEqual(body.counts.generated, 2, `${tc.title} (${tc.view}) must have 2 generated`);
        assert.strictEqual(body.counts.dataset, tc.ds.length, `${tc.title} (${tc.view}) dataset count preserved`);
        const gens = body.recommendations.filter((r) => r.source_type === "generated");
        assert.ok(gens.every((g) => g.costDisplay === tc.expectedCost && g.url === null && g.partnerCategory === null));
      }
    });

    console.log(`\nALL ${passed} PHASE 6.6.6 RELIABILITY TESTS PASSED.`);
  } finally {
    marketplaceModel.find = origFind;
    s3MarketplaceService.getMarketplaceDataset = origGetS3;
    ragMarketplaceService.recommendForStep = origRecommend;
    ragMarketplaceService._getGroqClient = origGetGroq;
    await sharedCacheService.close?.().catch?.(() => {});
  }
}

run().catch((err) => {
  console.error("P666 TEST FAILED:", err);
  process.exit(1);
});
