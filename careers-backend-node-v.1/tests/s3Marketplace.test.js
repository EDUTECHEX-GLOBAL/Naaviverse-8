const assert = require("assert");
const path = require("path");
const XLSX = require("xlsx");

// Load AWS env vars from backend .env or navi-agent/code/.env if not already set
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
if (!process.env.AWS_S3_BUCKET || !process.env.AWS_ACCESS_KEY_ID) {
  require("dotenv").config({
    path: path.join(__dirname, "..", "..", "navi-agent", "code", ".env"),
    override: true,
  });
}
if (!process.env.AWS_MARKETPLACE_FILE_KEY) {
  process.env.AWS_MARKETPLACE_FILE_KEY = "US_Class9_12_College_Prep_Institutions_1000_v2.xlsx";
}

const { S3MarketplaceService, S3MarketplaceError, s3MarketplaceService } = require("../services/S3MarketplaceService");
const { getRankedMarketplaceItems, calculateMarketplaceScore, applyDiversityRule } = require("../services/MarketplaceRankingService");
const MarketPlaceController = require("../controllers/MarketPlaceController");
const marketplaceModel = require("../models/MarketplaceModel");
const stepModel = require("../models/StepsModel");
const PartnerModel = require("../models/PartnerModel");
const MarketplaceAnalyticsModel = require("../models/MarketplaceAnalyticsModel");

function buildXlsxBuffer(rows, sheetName = "US Prep Directory (1000)") {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
}

function createMockRes() {
  const res = {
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
  return res;
}

async function runTests() {
  console.log("=== RUNNING S3 MARKETPLACE INTEGRATION TESTS ===");

  // 1 & 2 & 3 & 4: Real S3 Connection, Download, Sheet & Row Counts, Column Mapping
  {
    s3MarketplaceService.clearCache();
    const { items, metadata } = await s3MarketplaceService.getMarketplaceDataset();

    assert.strictEqual(metadata.cacheHit, false, "First fetch should not be a cache hit");
    assert.strictEqual(metadata.bucket, process.env.AWS_S3_BUCKET, "Bucket metadata should match env");
    assert.strictEqual(metadata.key, process.env.AWS_MARKETPLACE_FILE_KEY, "Key metadata should match env");
    assert.ok(Array.isArray(metadata.sheetNames) && metadata.sheetNames.includes("US Prep Directory (1000)"), "Should include US Prep Directory (1000) sheet");
    assert.ok(metadata.sheetNames.includes("Executive Summary"), "Should include Executive Summary sheet");
    assert.strictEqual(metadata.sheetRowCounts["US Prep Directory (1000)"], 1001, "Raw directory sheet has 1001 rows (1000 entities + TOTAL/AVG)");
    assert.strictEqual(metadata.validRowCount, 1000, "Should validate exactly 1000 valid records");
    assert.strictEqual(metadata.skippedRowCount, 1, "Should skip the 1 TOTAL/AVG footer row");
    assert.strictEqual(metadata.duplicateCount, 0, "Should have 0 duplicate records in clean dataset");
    assert.strictEqual(items.length, 1000, "Returned items array should have 1000 records");

    // Verify category distribution
    const categoryCounts = items.reduce((acc, it) => {
      acc[it.category] = (acc[it.category] || 0) + 1;
      return acc;
    }, {});
    assert.strictEqual(categoryCounts.mentor, 254, "Should have 254 mentor records");
    assert.strictEqual(categoryCounts.vendor, 252, "Should have 252 vendor records");
    assert.strictEqual(categoryCounts.institution, 253, "Should have 253 institution records");
    assert.strictEqual(categoryCounts.distributor, 241, "Should have 241 distributor records");

    // Verify column mapping on first item
    const first = items[0];
    assert.strictEqual(first._id, "s3_mkt_1");
    assert.strictEqual(first.name, "Deans of Admissions");
    assert.strictEqual(first.category, "mentor");
    assert.strictEqual(first.layer, "macro");
    assert.strictEqual(first.website, "https://www.deansofadmissions.com");
    assert.strictEqual(first.estimatedCostUsd, 25000);
    assert.ok(first.rawColumns["Organization Name"] === "Deans of Admissions", "Original Excel column names must be preserved");
    assert.ok(first.rawColumns["Top-Choice Placement Rate"] === 0.965, "Original placement rate must be preserved");
    console.log("PASS Test 1-4: Real S3 connection, Excel download, sheet/row counts (1000), and column mapping verified.");
  }

  // 5: Missing or inaccessible S3 object (real S3 NoSuchKey + Auth error)
  {
    const missingSvc = new S3MarketplaceService();
    let caughtMissing = null;
    try {
      await missingSvc.getMarketplaceDataset({
        configOverrides: { fileKey: "NON_EXISTENT_MARKETPLACE_FILE_999.xlsx" },
      });
    } catch (err) {
      caughtMissing = err;
    }
    assert.ok(caughtMissing instanceof S3MarketplaceError, "Should throw S3MarketplaceError for missing S3 object");
    assert.strictEqual(caughtMissing.code, "NOT_FOUND", "Missing S3 key should map to NOT_FOUND");
    assert.strictEqual(caughtMissing.statusCode, 404);

    // Invalid credentials -> AUTH_ERROR
    let caughtAuth = null;
    try {
      await missingSvc.getMarketplaceDataset({
        configOverrides: {
          accessKeyId: "AKIAINVALIDKEYEXAMPLE",
          secretAccessKey: "invalidSecretKeyExample1234567890",
        },
      });
    } catch (err) {
      caughtAuth = err;
    }
    assert.ok(caughtAuth instanceof S3MarketplaceError, "Should throw S3MarketplaceError for invalid credentials");
    assert.strictEqual(caughtAuth.code, "AUTH_ERROR", "Invalid credentials should map to AUTH_ERROR");
    console.log("PASS Test 5: Missing S3 object (NOT_FOUND) and authentication failure (AUTH_ERROR) handled safely.");
  }

  // 6: Invalid Excel file
  {
    const svc = new S3MarketplaceService();
    assert.throws(
      () => svc.parseWorkbookBuffer(Buffer.from("not-an-excel-file")),
      (err) => err instanceof S3MarketplaceError && err.code === "INVALID_EXCEL"
    );
    assert.throws(
      () => svc.parseWorkbookBuffer(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00])),
      (err) => err instanceof S3MarketplaceError && err.code === "INVALID_EXCEL"
    );
    console.log("PASS Test 6: Invalid/corrupt Excel payloads rejected with INVALID_EXCEL.");
  }

  // 7: Empty dataset & duplicate deduplication
  {
    const svc = new S3MarketplaceService();
    const emptyBuf = buildXlsxBuffer([]);
    assert.throws(
      () => svc.parseWorkbookBuffer(emptyBuf),
      (err) => err instanceof S3MarketplaceError && err.code === "EMPTY_DATASET"
    );

    const footerOnlyBuf = buildXlsxBuffer([{ ID: "TOTAL / AVG", "Organization Name": "", Category: "" }]);
    assert.throws(
      () => svc.parseWorkbookBuffer(footerOnlyBuf),
      (err) => err instanceof S3MarketplaceError && err.code === "EMPTY_DATASET"
    );

    const dupBuf = buildXlsxBuffer([
      { ID: 1, "Organization Name": "Alpha Prep", Category: "Vendor (Test Prep/Platform)", "Est. Annual Program Fee (USD)": 0 },
      { ID: 1, "Organization Name": "Alpha Prep", Category: "Vendor (Test Prep/Platform)", "Est. Annual Program Fee (USD)": 0 },
    ]);
    const parsedDup = svc.parseWorkbookBuffer(dupBuf);
    assert.strictEqual(parsedDup.items.length, 1, "Duplicate records must be deduplicated");
    assert.strictEqual(parsedDup.metadata.duplicateCount, 1);
    assert.strictEqual(parsedDup.items[0].access, "Free");
    console.log("PASS Test 7: Empty dataset rejected and duplicate records deduplicated.");
  }

  // 8 & 9: Cache behavior & dataset refresh after Excel replacement
  {
    // Second call on singleton should hit cache
    const cached = await s3MarketplaceService.getMarketplaceDataset();
    assert.strictEqual(cached.metadata.cacheHit, true, "Second call within TTL should hit cache");

    // Controlled S3 replacement simulation (ETag change after TTL expiry)
    let getObjectCalls = 0;
    let headObjectCalls = 0;
    let currentEtag = '"etag-v1"';
    let currentRows = [
      { ID: 1, "Organization Name": "Org V1", Category: "Mentor Network / Advisory", "Est. Annual Program Fee (USD)": 500 },
    ];

    const svc = new S3MarketplaceService({
      cacheTtlMs: 20,
      s3ClientFactory: () => ({
        headObject: () => ({
          promise: async () => {
            headObjectCalls++;
            return { ETag: currentEtag, LastModified: new Date("2026-11-25T05:00:00Z"), ContentLength: 100 };
          },
        }),
        getObject: () => ({
          promise: async () => {
            getObjectCalls++;
            return {
              ETag: currentEtag,
              LastModified: new Date("2026-11-25T05:00:00Z"),
              ContentLength: 100,
              Body: buildXlsxBuffer(currentRows),
            };
          },
        }),
      }),
    });

    const r1 = await svc.getMarketplaceDataset({
      configOverrides: { region: "us-west-1", bucket: "b", accessKeyId: "k", secretAccessKey: "s", fileKey: "f.xlsx" },
    });
    assert.strictEqual(r1.metadata.cacheHit, false);
    assert.strictEqual(getObjectCalls, 1);

    // Wait past TTL -> ETag unchanged -> headObject only, no getObject
    await new Promise((r) => setTimeout(r, 35));
    const r2 = await svc.getMarketplaceDataset({
      configOverrides: { region: "us-west-1", bucket: "b", accessKeyId: "k", secretAccessKey: "s", fileKey: "f.xlsx" },
    });
    assert.strictEqual(r2.metadata.cacheHit, true);
    assert.strictEqual(r2.metadata.revalidated, true);
    assert.strictEqual(headObjectCalls, 1);
    assert.strictEqual(getObjectCalls, 1);

    // Replace Excel in S3 (new ETag + new row) -> wait past TTL -> triggers re-download
    currentEtag = '"etag-v2"';
    currentRows = [
      { ID: 1, "Organization Name": "Org V1", Category: "Mentor Network / Advisory", "Est. Annual Program Fee (USD)": 500 },
      { ID: 2, "Organization Name": "Org V2", Category: "Vendor (Test Prep/Platform)", "Est. Annual Program Fee (USD)": 0 },
    ];
    await new Promise((r) => setTimeout(r, 35));
    const r3 = await svc.getMarketplaceDataset({
      configOverrides: { region: "us-west-1", bucket: "b", accessKeyId: "k", secretAccessKey: "s", fileKey: "f.xlsx" },
    });
    assert.strictEqual(r3.metadata.cacheHit, false);
    assert.strictEqual(r3.items.length, 2);
    assert.strictEqual(getObjectCalls, 2);
    assert.notStrictEqual(r3.metadata.datasetVersion, r1.metadata.datasetVersion);
    console.log("PASS Test 8-9: Cache hit, ETag revalidation, and dataset refresh after Excel replacement verified.");
  }

  // 10 & 11: Marketplace API integration & Ranking regression tests (stubbing Mongoose DB calls)
  {
    const origFind = marketplaceModel.find;
    const origStepFindById = stepModel.findById;
    const origStepFindOne = stepModel.findOne;
    const origPartnerFind = PartnerModel.find;
    const origAnalyticsFind = MarketplaceAnalyticsModel.find;

    marketplaceModel.find = () => ({ lean: async () => [] });
    stepModel.findById = () => ({ lean: async () => null });
    stepModel.findOne = () => ({ lean: async () => null });
    PartnerModel.find = () => ({ select: () => ({ lean: async () => [] }) });
    MarketplaceAnalyticsModel.find = () => ({ lean: async () => [] });

    try {
      // getAllMarketplaceItems with category=mentor
      const resAll = createMockRes();
      await MarketPlaceController.getAllMarketplaceItems({ query: { category: "mentor" } }, resAll);
      assert.strictEqual(resAll.statusCode, 200);
      assert.strictEqual(resAll.body.status, true);
      assert.strictEqual(resAll.body.data.length, 254, "Filtered mentor count should be 254");
      assert.ok(resAll.body.data[0].naavi_score > 0, "Items should be scored by MarketplaceRankingService");

      // getMarketplaceRankings
      const resRank = createMockRes();
      await MarketPlaceController.getMarketplaceRankings({ query: { searchQ: "Ivy League" } }, resRank);
      assert.strictEqual(resRank.statusCode, 200);
      assert.strictEqual(resRank.body.data.length, 1000);

      // getMarketplaceItemsByStep preserves Macro/Micro/Nano distinction
      const resMacro = createMockRes();
      await MarketPlaceController.getMarketplaceItemsByStep({ params: { step_id: "step_1" }, query: { layer: "macro" } }, resMacro);
      assert.strictEqual(resMacro.body.data.length, 1000, "Macro layer should include all 1000 macro items");

      const resMicro = createMockRes();
      await MarketPlaceController.getMarketplaceItemsByStep({ params: { step_id: "step_1" }, query: { layer: "micro" } }, resMicro);
      assert.strictEqual(resMicro.body.data.length, 0, "Micro layer must not receive macro-only S3 items");

      // getMarketplaceItemById for s3_mkt_1
      const resById = createMockRes();
      await MarketPlaceController.getMarketplaceItemById({ params: { id: "s3_mkt_1" } }, resById);
      assert.strictEqual(resById.statusCode, 200);
      assert.strictEqual(resById.body.data.name, "Deans of Admissions");

      // getS3MarketplaceStatus
      const resStatus = createMockRes();
      await MarketPlaceController.getS3MarketplaceStatus({}, resStatus);
      assert.strictEqual(resStatus.statusCode, 200);
      assert.strictEqual(resStatus.body.data.cached, true);

      // Verify ranking & diversity rule regression
      const { items: rawItems } = await s3MarketplaceService.getMarketplaceDataset();
      const scoreObj = calculateMarketplaceScore(rawItems[0], null, { searchQuery: "Deans" });
      assert.ok(scoreObj.naavi_score >= 60 && scoreObj.naavi_score <= 100);
      const rankedSample = await getRankedMarketplaceItems(rawItems.slice(0, 20), {});
      assert.strictEqual(rankedSample.length, 20);
      const diversified = applyDiversityRule(rankedSample);
      assert.strictEqual(diversified.length, 20);

      // Verify error handling when S3 is unavailable (no fabricated fallback data)
      const prevKey = process.env.AWS_MARKETPLACE_FILE_KEY;
      process.env.AWS_MARKETPLACE_FILE_KEY = "MISSING_KEY_FOR_TEST.xlsx";
      s3MarketplaceService.clearCache();
      const resErr = createMockRes();
      await MarketPlaceController.getAllMarketplaceItems({ query: {} }, resErr);
      assert.strictEqual(resErr.statusCode, 404);
      assert.strictEqual(resErr.body.status, false);
      assert.strictEqual(resErr.body.code, "NOT_FOUND");
      process.env.AWS_MARKETPLACE_FILE_KEY = prevKey;

      console.log("PASS Test 10-11: Marketplace APIs, Macro/Micro/Nano preservation, ranking, and error handling verified.");
    } finally {
      marketplaceModel.find = origFind;
      stepModel.findById = origStepFindById;
      stepModel.findOne = origStepFindOne;
      PartnerModel.find = origPartnerFind;
      MarketplaceAnalyticsModel.find = origAnalyticsFind;
    }
  }

  console.log("=== ALL S3 MARKETPLACE INTEGRATION TESTS PASSED ===");
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
