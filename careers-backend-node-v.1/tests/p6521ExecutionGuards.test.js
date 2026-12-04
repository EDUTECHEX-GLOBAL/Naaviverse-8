const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { MongoClient, ObjectId } = require("mongodb");

const {
  APPROVED_MANIFEST_SHA256,
  REQUIRED_COLLECTIONS,
  validateManifestStructure,
  validateBackupManifest,
  verifyDatabaseTarget,
  preflightEventReconciliation,
} = require("../migrations/p652_production_migration_runner");

const TEST_URI =
  process.env.P6521_TEST_MONGO_URI ||
  "mongodb://127.0.0.1:27019/naavi-mock?directConnection=true";

const MANIFEST_PATH = path.resolve(__dirname, "..", "..", "MARKETPLACE_PHASE6_5_0_DRY_RUN_MANIFEST.json");

function buildValidBackupDir(tmpDir, overrides = {}) {
  const colsDir = path.join(tmpDir, "collections");
  fs.mkdirSync(colsDir, { recursive: true });
  const collections = [];
  const names = overrides.collectionNames || REQUIRED_COLLECTIONS;

  for (const name of names) {
    const ejsonFile = `collections/${name}.ejson`;
    const metaFile = `collections/${name}.meta.json`;
    fs.writeFileSync(path.join(tmpDir, ejsonFile), "");
    fs.writeFileSync(path.join(tmpDir, metaFile), JSON.stringify({ indexes: [{ name: "_id_", key: { _id: 1 } }] }));
    collections.push({
      collection: name,
      liveDocumentCount: 0,
      verifiedBackupDocumentCount: 0,
      indexCount: 1,
      ejsonFile,
      ejsonSha256: crypto.createHash("sha256").update("").digest("hex"),
      metaFile,
      metaSha256: crypto
        .createHash("sha256")
        .update(fs.readFileSync(path.join(tmpDir, metaFile)))
        .digest("hex"),
    });
  }

  if (overrides.corruptChecksum) {
    collections[0].ejsonSha256 = "0000000000000000000000000000000000000000000000000000000000000000";
  }

  const bm = {
    generatedAt: overrides.generatedAt || new Date().toISOString(),
    databaseName: overrides.databaseName || "naavi-mock",
    maintenanceWindowId: overrides.maintenanceWindowId || "MW-P6521-01",
    summary: {
      totalCollectionsBackedUp: collections.length,
      integrityPassed: overrides.integrityPassed !== undefined ? overrides.integrityPassed : true,
      roundTripBsonMismatches: overrides.roundTripBsonMismatches !== undefined ? overrides.roundTripBsonMismatches : 0,
    },
    collections,
  };
  const bmPath = path.join(tmpDir, "BACKUP_MANIFEST.json");
  fs.writeFileSync(bmPath, overrides.rawJson || JSON.stringify(bm, null, 2));
  return bmPath;
}

async function runTests() {
  if (/mongodb\+srv/i.test(TEST_URI) || /cluster0\.o9lpe/i.test(TEST_URI)) {
    throw new Error("Refusing to run against Atlas production URI");
  }

  const client = new MongoClient(TEST_URI, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  const db = client.db("naavi-mock");
  await db.dropDatabase();

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "naavi_p6521_"));
  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  ✅ ${name}`);
      passed += 1;
    } catch (err) {
      console.error(`  ❌ ${name}:`, err);
      failed += 1;
    }
  }

  async function resetEventCols() {
    for (const c of ["event_buffer", "applied_events", "payments", "feedbacks"]) {
      await db.collection(c).deleteMany({});
    }
  }

  try {
    console.log("\n=== Phase 6.5.2.1 Offline Execution Guard Test Suite (17 Scenarios) ===");

    // 1. Empty event_buffer with Payment in pending
    await test("1. Blocks when event_buffer is empty but Payment has analyticsEnqueueStatus: pending", async () => {
      await resetEventCols();
      await db.collection("payments").insertOne({
        userEmail: "a@test.com",
        status: "paid",
        resourceId: "item1",
        analyticsEventId: "payment:razorpay:p1:purchase",
        analyticsEnqueueStatus: "pending",
      });
      await assert.rejects(() => preflightEventReconciliation(db), /payments has 1 record\(s\) with analyticsEnqueueStatus pending\/enqueue_failed/);
    });

    // 2. Empty event_buffer with Payment in enqueue_failed
    await test("2. Blocks when event_buffer is empty but Payment has analyticsEnqueueStatus: enqueue_failed", async () => {
      await resetEventCols();
      await db.collection("payments").insertOne({
        userEmail: "a@test.com",
        status: "paid",
        resourceId: "item1",
        analyticsEventId: "payment:razorpay:p2:purchase",
        analyticsEnqueueStatus: "enqueue_failed",
      });
      await assert.rejects(() => preflightEventReconciliation(db), /pending\/enqueue_failed/);
    });

    // 3. Empty event_buffer with Feedback in pending
    await test("3. Blocks when event_buffer is empty but Feedback has analyticsEnqueueStatus: pending", async () => {
      await resetEventCols();
      await db.collection("feedbacks").insertOne({
        studentEmail: "a@test.com",
        type: "marketplace",
        resourceId: "item1",
        analyticsEventId: "feedback:f1:helpful_feedback",
        analyticsEnqueueStatus: "pending",
      });
      await assert.rejects(() => preflightEventReconciliation(db), /feedbacks has 1 record\(s\) with analyticsEnqueueStatus pending\/enqueue_failed/);
    });

    // 4. Empty event_buffer with Feedback in enqueue_failed
    await test("4. Blocks when event_buffer is empty but Feedback has analyticsEnqueueStatus: enqueue_failed", async () => {
      await resetEventCols();
      await db.collection("feedbacks").insertOne({
        studentEmail: "a@test.com",
        type: "marketplace",
        resourceId: "item1",
        analyticsEventId: "feedback:f2:helpful_feedback",
        analyticsEnqueueStatus: "enqueue_failed",
      });
      await assert.rejects(() => preflightEventReconciliation(db), /pending\/enqueue_failed/);
    });

    // 5. Missing event identity for an eligible business record
    await test("5. Blocks when eligible Payment has analyticsEnqueueStatus: enqueued but missing analyticsEventId", async () => {
      await resetEventCols();
      await db.collection("payments").insertOne({
        userEmail: "a@test.com",
        status: "paid",
        resourceId: "item1",
        analyticsEnqueueStatus: "enqueued",
        analyticsEventId: null,
      });
      await assert.rejects(() => preflightEventReconciliation(db), /enqueued without analyticsEventId/);
    });

    // 6. Inconsistent event status between source record and event_buffer
    await test("6. Blocks when Payment is enqueued but event_buffer/applied_events record is missing or not APPLIED", async () => {
      await resetEventCols();
      await db.collection("payments").insertOne({
        userEmail: "a@test.com",
        status: "paid",
        resourceId: "item1",
        analyticsEnqueueStatus: "enqueued",
        analyticsEventId: "payment:razorpay:p6:purchase",
      });
      await db.collection("event_buffer").insertOne({
        eventId: "payment:razorpay:p6:purchase",
        status: "APPLIED",
      });
      // Missing applied_events doc!
      await assert.rejects(() => preflightEventReconciliation(db), /Inconsistent event status/);
    });

    // 7. Backup missing a required collection
    await test("7. Rejects backup missing a required collection (e.g., event_buffer)", async () => {
      const dir = path.join(tmpRoot, "b7");
      const bmPath = buildValidBackupDir(dir, {
        collectionNames: REQUIRED_COLLECTIONS.filter((c) => c !== "event_buffer"),
      });
      assert.throws(() => validateBackupManifest(bmPath), /missing required collection "event_buffer"/);
    });

    // 8. Backup with correct collection count (9) but incorrect collection names
    await test("8. Rejects backup with same collection count but wrong collection names", async () => {
      const dir = path.join(tmpRoot, "b8");
      const wrongNames = [...REQUIRED_COLLECTIONS.slice(0, -1), "fake_collection"];
      const bmPath = buildValidBackupDir(dir, { collectionNames: wrongNames });
      assert.throws(() => validateBackupManifest(bmPath), /missing required collection "Users"/);
    });

    // 9. Backup with checksum failure
    await test("9. Rejects backup with SHA-256 checksum failure", async () => {
      const dir = path.join(tmpRoot, "b9");
      const bmPath = buildValidBackupDir(dir, { corruptChecksum: true });
      assert.throws(() => validateBackupManifest(bmPath), /SHA-256 checksum mismatch/);
    });

    // 10. Backup with BSON round-trip mismatch
    await test("10. Rejects backup with BSON round-trip mismatch", async () => {
      const dir = path.join(tmpRoot, "b10");
      const bmPath = buildValidBackupDir(dir, { roundTripBsonMismatches: 2 });
      assert.throws(() => validateBackupManifest(bmPath), /BSON round-trip mismatches/);
    });

    // 11. Backup belonging to another database
    await test("11. Rejects backup belonging to another database", async () => {
      const dir = path.join(tmpRoot, "b11");
      const bmPath = buildValidBackupDir(dir, { databaseName: "other_db" });
      assert.throws(() => validateBackupManifest(bmPath), /belongs to database "other_db"/);
    });

    // 12. Stale or malformed backup manifest
    await test("12. Rejects stale and malformed backup manifests", async () => {
      const dir1 = path.join(tmpRoot, "b12a");
      const staleDate = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
      const bmStale = buildValidBackupDir(dir1, { generatedAt: staleDate });
      assert.throws(() => validateBackupManifest(bmStale, { maxAgeHours: 24 }), /stale/);

      const dir2 = path.join(tmpRoot, "b12b");
      const bmBad = buildValidBackupDir(dir2, { rawJson: "{ not valid json" });
      assert.throws(() => validateBackupManifest(bmBad), /Malformed backup manifest/);
    });

    // 13. MongoDB URI resolving to wrong database
    await test("13. Rejects MongoDB connection resolving to wrong database", async () => {
      const wrongDb = client.db("wrong_db");
      await assert.rejects(
        () => verifyDatabaseTarget(wrongDb, { confirmDb: "naavi-mock" }),
        /Connected database "wrong_db" !== approved target "naavi-mock"/
      );
    });

    // 14. Unexpected deployment identity (replica set mismatch)
    await test("14. Rejects unexpected deployment replica-set identity", async () => {
      await assert.rejects(
        () => verifyDatabaseTarget(db, { confirmDb: "naavi-mock", expectedSetName: "atlas-prod-wrong" }),
        /Deployment replicaSet "rs0" !== expected "atlas-prod-wrong"/
      );
    });

    // 15. Incorrect manifest checksum
    await test("15. Rejects incorrect manifest checksum", async () => {
      assert.throws(
        () => validateManifestStructure(MANIFEST_PATH, "deadbeef".repeat(8)),
        /mismatch/
      );
    });

    // 16. Operation outside approved 167-operation scope
    await test("16. Rejects manifest containing operation outside approved 167-operation scope", async () => {
      const badManifestPath = path.join(tmpRoot, "bad_manifest.json");
      const m = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
      m.operations.push({ operationId: "DELETE_ITEM_OUT_OF_SCOPE", category: "DELETE_MARKETPLACE_ITEMS" });
      fs.writeFileSync(badManifestPath, JSON.stringify(m));
      assert.throws(
        () => validateManifestStructure(badManifestPath, APPROVED_MANIFEST_SHA256),
        /does not match approved Phase 6\.5\.0 checksum/
      );
    });

    // 17. Fully reconciled isolated test DB with valid backup passes all guards
    await test("17. Fully reconciled isolated test DB with valid backup & approved manifest passes all guards", async () => {
      await resetEventCols();
      await db.collection("payments").insertOne({
        userEmail: "ok@test.com",
        status: "paid",
        resourceId: "item1",
        analyticsEventId: "payment:razorpay:p_ok:purchase",
        analyticsEnqueueStatus: "enqueued",
      });
      await db.collection("event_buffer").insertOne({
        eventId: "payment:razorpay:p_ok:purchase",
        status: "APPLIED",
      });
      await db.collection("applied_events").insertOne({
        eventId: "payment:razorpay:p_ok:purchase",
        serviceId: "item1",
      });

      const dir = path.join(tmpRoot, "b17");
      const bmPath = buildValidBackupDir(dir, { maintenanceWindowId: "MW-P6521-01" });
      const { manifest } = validateManifestStructure(MANIFEST_PATH, APPROVED_MANIFEST_SHA256);
      const bm = validateBackupManifest(bmPath, { maintenanceWindowId: "MW-P6521-01" });
      const target = await verifyDatabaseTarget(db, {
        confirmDb: "naavi-mock",
        manifest,
        backupManifest: bm,
        expectedSetName: "rs0",
      });
      assert.strictEqual(target.databaseName, "naavi-mock");
      assert.strictEqual(target.setName, "rs0");
      await preflightEventReconciliation(db);
    });

    console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    await db.dropDatabase();
    await client.close();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
