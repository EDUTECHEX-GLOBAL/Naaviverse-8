const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { MongoClient, ObjectId } = require("mongodb");

const DEFAULT_MANIFEST_PATH = path.resolve(
  __dirname,
  "..",
  "..",
  "MARKETPLACE_PHASE6_5_0_DRY_RUN_MANIFEST.json"
);
const APPROVED_MANIFEST_SHA256 = "6bab64a718aa4f67f11375954acfe8ec5dbb543a9e01a9a5243be49b289aa95b";
const APPROVED_DB_NAME = "naavi-mock";
const LEDGER_COLLECTION = "marketplace_migration_ledger";
const REQUIRED_COLLECTIONS = [
  "marketplace_items",
  "marketplace_analytics",
  "payments",
  "platformsubscriptions",
  "event_buffer",
  "applied_events",
  "marketplace_analytics_history",
  "users",
  "Users",
];

function parseArgs(argv) {
  const args = {
    executeProduction: false,
    rollback: false,
    confirmDb: "",
    expectedSetName: "",
    maintenanceWindowId: "",
    maxBackupAgeHours: 24,
    manifestPath: DEFAULT_MANIFEST_PATH,
    manifestSha256: "",
    backupManifestPath: "",
  };
  for (const raw of argv) {
    if (raw === "--execute-production") args.executeProduction = true;
    else if (raw === "--rollback") args.rollback = true;
    else if (raw.startsWith("--confirm-db=")) args.confirmDb = raw.split("=", 2)[1];
    else if (raw.startsWith("--expected-set-name=")) args.expectedSetName = raw.split("=", 2)[1];
    else if (raw.startsWith("--maintenance-window-id=")) args.maintenanceWindowId = raw.split("=", 2)[1];
    else if (raw.startsWith("--max-backup-age-hours=")) args.maxBackupAgeHours = Number(raw.split("=", 2)[1]);
    else if (raw.startsWith("--manifest=")) args.manifestPath = path.resolve(raw.split("=", 2)[1]);
    else if (raw.startsWith("--manifest-sha256=")) args.manifestSha256 = raw.split("=", 2)[1].trim().toLowerCase();
    else if (raw.startsWith("--backup-manifest=")) args.backupManifestPath = path.resolve(raw.split("=", 2)[1]);
  }
  return args;
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function validateManifestStructure(manifestPath, expectedSha256) {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`GUARD_FAILED: Manifest not found at ${manifestPath}`);
  }
  const actualSha = sha256File(manifestPath);
  if (actualSha !== APPROVED_MANIFEST_SHA256) {
    throw new Error(
      `GUARD_FAILED: Manifest SHA-256 ${actualSha} does not match approved Phase 6.5.0 checksum ${APPROVED_MANIFEST_SHA256}`
    );
  }
  if (expectedSha256 && expectedSha256 !== actualSha) {
    throw new Error(`GUARD_FAILED: --manifest-sha256 mismatch (${expectedSha256} !== ${actualSha})`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const ops = manifest.operations || [];
  if (ops.length !== 167) {
    throw new Error(`GUARD_FAILED: Expected exactly 167 operations, got ${ops.length}`);
  }

  let analytics46 = 0;
  let payments2 = 0;
  let subs1 = 0;
  let history118 = 0;
  const seenOpIds = new Set();

  for (const op of ops) {
    if (!op.operationId || seenOpIds.has(op.operationId)) {
      throw new Error(`GUARD_FAILED: Duplicate or missing operationId: ${op.operationId}`);
    }
    seenOpIds.add(op.operationId);
    if (op.category === "SAFE_REFERENCE_MIGRATION") {
      if (op.collection === "marketplace_analytics" && op.field === "service_id") analytics46++;
      else if (op.collection === "payments" && op.field === "productId") payments2++;
      else if (op.collection === "platformsubscriptions" && op.field === "productId") subs1++;
      else throw new Error(`GUARD_FAILED: Out-of-scope migration operation ${op.operationId}`);
    } else if (op.category === "HISTORICAL_ANALYTICS_PRESERVATION") {
      history118++;
    } else {
      throw new Error(`GUARD_FAILED: Out-of-scope category ${op.category}`);
    }
  }

  if (analytics46 !== 46 || payments2 !== 2 || subs1 !== 1 || history118 !== 118) {
    throw new Error(
      `GUARD_FAILED: Scope breakdown mismatch (${analytics46}/${payments2}/${subs1}/${history118})`
    );
  }
  return { manifest, actualSha, counts: { analytics46, payments2, subs1, history118 } };
}

function validateBackupManifest(
  backupManifestPath,
  { expectedDbName = APPROVED_DB_NAME, maxAgeHours = 24, maintenanceWindowId = "", verifyDiskChecksums = true } = {}
) {
  if (!backupManifestPath || !fs.existsSync(backupManifestPath)) {
    throw new Error("GUARD_FAILED: --backup-manifest=<path> pointing to a fresh verified BACKUP_MANIFEST.json is required");
  }
  let bm;
  try {
    bm = JSON.parse(fs.readFileSync(backupManifestPath, "utf8"));
  } catch (err) {
    throw new Error(`GUARD_FAILED: Malformed backup manifest JSON: ${err.message}`);
  }

  if (!bm || !bm.summary || !Array.isArray(bm.collections)) {
    throw new Error("GUARD_FAILED: Malformed backup manifest (missing summary or collections)");
  }
  if (bm.databaseName !== expectedDbName) {
    throw new Error(
      `GUARD_FAILED: Backup belongs to database "${bm.databaseName}", expected "${expectedDbName}"`
    );
  }
  if (bm.summary.integrityPassed !== true || bm.summary.roundTripBsonMismatches !== 0) {
    throw new Error("GUARD_FAILED: Backup failed integrityPassed or has BSON round-trip mismatches");
  }
  if (!bm.generatedAt || Number.isNaN(Date.parse(bm.generatedAt))) {
    throw new Error("GUARD_FAILED: Backup manifest missing valid generatedAt timestamp");
  }
  const ageMs = Date.now() - Date.parse(bm.generatedAt);
  if (ageMs < -60000 || ageMs > maxAgeHours * 3600 * 1000) {
    throw new Error(
      `GUARD_FAILED: Backup is stale or clock-invalid (ageHours=${(ageMs / 3600000).toFixed(2)}, max=${maxAgeHours})`
    );
  }
  if (maintenanceWindowId && bm.maintenanceWindowId !== maintenanceWindowId) {
    throw new Error(
      `GUARD_FAILED: Backup maintenanceWindowId "${bm.maintenanceWindowId || ""}" !== "${maintenanceWindowId}"`
    );
  }

  const colNames = new Set(bm.collections.map((c) => c.collection));
  if (colNames.size !== bm.collections.length) {
    throw new Error("GUARD_FAILED: Duplicate collection entries in backup manifest");
  }
  for (const reqCol of REQUIRED_COLLECTIONS) {
    if (!colNames.has(reqCol)) {
      throw new Error(`GUARD_FAILED: Backup missing required collection "${reqCol}"`);
    }
  }

  const backupDir = path.dirname(backupManifestPath);
  for (const col of bm.collections) {
    if (
      typeof col.liveDocumentCount !== "number" ||
      col.verifiedBackupDocumentCount !== col.liveDocumentCount ||
      typeof col.indexCount !== "number" ||
      col.indexCount < 1 ||
      !col.ejsonSha256 ||
      !col.metaSha256
    ) {
      throw new Error(`GUARD_FAILED: Incomplete or mismatched metadata for backup collection "${col.collection}"`);
    }
    if (verifyDiskChecksums && col.ejsonFile && col.metaFile) {
      const ejsonPath = path.join(backupDir, col.ejsonFile);
      const metaPath = path.join(backupDir, col.metaFile);
      if (!fs.existsSync(ejsonPath) || !fs.existsSync(metaPath)) {
        throw new Error(`GUARD_FAILED: Missing backup file on disk for "${col.collection}"`);
      }
      if (sha256File(ejsonPath) !== col.ejsonSha256 || sha256File(metaPath) !== col.metaSha256) {
        throw new Error(`GUARD_FAILED: SHA-256 checksum mismatch for backup collection "${col.collection}"`);
      }
    }
  }

  return bm;
}

async function verifyDatabaseTarget(
  db,
  { confirmDb, approvedDbName = APPROVED_DB_NAME, manifest = null, backupManifest = null, expectedSetName = "" } = {}
) {
  if (!db || !db.databaseName) {
    throw new Error("GUARD_FAILED: Connected MongoDB database identity is missing");
  }
  if (db.databaseName !== approvedDbName) {
    throw new Error(
      `GUARD_FAILED: Connected database "${db.databaseName}" !== approved target "${approvedDbName}"`
    );
  }
  if (confirmDb && confirmDb !== db.databaseName) {
    throw new Error(`GUARD_FAILED: Connected database "${db.databaseName}" !== --confirm-db "${confirmDb}"`);
  }
  if (manifest && manifest.databaseName && manifest.databaseName !== db.databaseName) {
    throw new Error(
      `GUARD_FAILED: Manifest databaseName "${manifest.databaseName}" !== connected "${db.databaseName}"`
    );
  }
  if (backupManifest && backupManifest.databaseName !== db.databaseName) {
    throw new Error(
      `GUARD_FAILED: Backup databaseName "${backupManifest.databaseName}" !== connected "${db.databaseName}"`
    );
  }

  const hello = await db.admin().command({ hello: 1 });
  if (!hello || !hello.setName) {
    throw new Error("GUARD_FAILED: Deployment is not a replica set (transactions unsupported)");
  }
  if (expectedSetName && hello.setName !== expectedSetName) {
    throw new Error(
      `GUARD_FAILED: Deployment replicaSet "${hello.setName}" !== expected "${expectedSetName}"`
    );
  }
  return { databaseName: db.databaseName, setName: hello.setName };
}

async function preflightEventReconciliation(db) {
  const unresolvedBuffer = await db.collection("event_buffer").countDocuments({
    status: { $in: ["PENDING", "PROCESSING", "FAILED"] },
  });
  if (unresolvedBuffer > 0) {
    throw new Error(`STOP_CONDITION: event_buffer has ${unresolvedBuffer} unresolved event(s)`);
  }

  const pendingPayments = await db.collection("payments").countDocuments({
    analyticsEnqueueStatus: { $in: ["pending", "enqueue_failed"] },
  });
  if (pendingPayments > 0) {
    throw new Error(
      `STOP_CONDITION: payments has ${pendingPayments} record(s) with analyticsEnqueueStatus pending/enqueue_failed`
    );
  }

  const pendingFeedbacks = await db.collection("feedbacks").countDocuments({
    analyticsEnqueueStatus: { $in: ["pending", "enqueue_failed"] },
  });
  if (pendingFeedbacks > 0) {
    throw new Error(
      `STOP_CONDITION: feedbacks has ${pendingFeedbacks} record(s) with analyticsEnqueueStatus pending/enqueue_failed`
    );
  }

  const enqueuedPayments = await db
    .collection("payments")
    .find({ status: "paid", analyticsEnqueueStatus: "enqueued" })
    .toArray();
  for (const p of enqueuedPayments) {
    if (!p.analyticsEventId) {
      throw new Error(`STOP_CONDITION: Payment ${p._id} is enqueued without analyticsEventId`);
    }
    const buf = await db.collection("event_buffer").findOne({ eventId: p.analyticsEventId });
    const appEv = await db.collection("applied_events").findOne({ eventId: p.analyticsEventId });
    if (!buf || buf.status !== "APPLIED" || !appEv) {
      throw new Error(
        `STOP_CONDITION: Inconsistent event status for Payment ${p._id} (eventId=${p.analyticsEventId})`
      );
    }
  }

  const missingKeyPayments = await db.collection("payments").countDocuments({
    status: "paid",
    resourceId: { $nin: ["", null] },
    analyticsEnqueueStatus: { $in: ["enqueued", "pending", "enqueue_failed"] },
    $or: [{ analyticsEventId: null }, { analyticsEventId: "" }, { analyticsEventId: { $exists: false } }],
  });
  if (missingKeyPayments > 0) {
    throw new Error(`STOP_CONDITION: ${missingKeyPayments} eligible Payment record(s) missing analyticsEventId`);
  }

  const enqueuedFeedbacks = await db
    .collection("feedbacks")
    .find({ type: "marketplace", analyticsEnqueueStatus: "enqueued" })
    .toArray();
  for (const fb of enqueuedFeedbacks) {
    if (!fb.analyticsEventId) {
      throw new Error(`STOP_CONDITION: Feedback ${fb._id} is enqueued without analyticsEventId`);
    }
    const buf = await db.collection("event_buffer").findOne({ eventId: fb.analyticsEventId });
    const appEv = await db.collection("applied_events").findOne({ eventId: fb.analyticsEventId });
    if (!buf || buf.status !== "APPLIED" || !appEv) {
      throw new Error(
        `STOP_CONDITION: Inconsistent event status for Feedback ${fb._id} (eventId=${fb.analyticsEventId})`
      );
    }
  }

  const missingKeyFeedbacks = await db.collection("feedbacks").countDocuments({
    type: "marketplace",
    resourceId: { $nin: ["", null] },
    analyticsEnqueueStatus: { $in: ["enqueued", "pending", "enqueue_failed"] },
    $or: [{ analyticsEventId: null }, { analyticsEventId: "" }, { analyticsEventId: { $exists: false } }],
  });
  if (missingKeyFeedbacks > 0) {
    throw new Error(`STOP_CONDITION: ${missingKeyFeedbacks} eligible Feedback record(s) missing analyticsEventId`);
  }
}

async function preflightLiveChecks(db, ops) {
  await preflightEventReconciliation(db);

  for (const op of ops) {
    const canDoc = await db.collection("marketplace_items").findOne({ _id: new ObjectId(op.canonicalTargetId) });
    if (!canDoc) {
      throw new Error(`STOP_CONDITION: Canonical target missing: ${op.canonicalTargetId} (${op.operationId})`);
    }
    const srcColName =
      op.category === "HISTORICAL_ANALYTICS_PRESERVATION" ? "marketplace_analytics" : op.collection;
    const srcDoc = await db.collection(srcColName).findOne({ _id: new ObjectId(op.docId) });
    if (!srcDoc) {
      throw new Error(`STOP_CONDITION: Source document missing: ${srcColName} ${op.docId} (${op.operationId})`);
    }
    if (op.category === "SAFE_REFERENCE_MIGRATION") {
      if (String(srcDoc[op.field]) !== String(op.beforeValue)) {
        throw new Error(`STOP_CONDITION: ${op.operationId} value changed (expected ${op.beforeValue}, got ${srcDoc[op.field]})`);
      }
      if (op.collection === "marketplace_analytics") {
        const occupied = await db.collection("marketplace_analytics").findOne({
          service_id: new ObjectId(op.canonicalTargetId),
        });
        if (occupied) {
          throw new Error(`STOP_CONDITION: Target ${op.canonicalTargetId} already occupied (${op.operationId})`);
        }
      }
    } else if (String(srcDoc.service_id) !== String(op.sourceCandidateId)) {
      throw new Error(`STOP_CONDITION: ${op.operationId} service_id changed`);
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { manifest, actualSha, counts } = validateManifestStructure(args.manifestPath, args.manifestSha256);

  if (!args.executeProduction) {
    console.log(
      JSON.stringify(
        {
          mode: "DRY_RUN_DEFAULT",
          executeProduction: false,
          rollback: args.rollback,
          manifestPath: args.manifestPath,
          manifestSha256: actualSha,
          scopeCounts: counts,
          message:
            "No production writes executed. Pass --execute-production --confirm-db=naavi-mock --manifest-sha256=" +
            actualSha +
            " --backup-manifest=<fresh_BACKUP_MANIFEST.json> during an approved maintenance window.",
        },
        null,
        2
      )
    );
    return;
  }

  if (args.confirmDb !== APPROVED_DB_NAME) {
    throw new Error(`GUARD_FAILED: --confirm-db=${APPROVED_DB_NAME} is required (got "${args.confirmDb}")`);
  }
  if (!args.manifestSha256) {
    throw new Error("GUARD_FAILED: --manifest-sha256=<sha256> is required for production execution");
  }
  const backupManifest = validateBackupManifest(args.backupManifestPath, {
    expectedDbName: APPROVED_DB_NAME,
    maxAgeHours: args.maxBackupAgeHours,
    maintenanceWindowId: args.maintenanceWindowId,
  });

  const uri = process.env.DATABASE_URI;
  if (!uri) {
    throw new Error("GUARD_FAILED: DATABASE_URI environment variable is required");
  }

  const client = new MongoClient(uri, { useNewUrlParser: true, useUnifiedTopology: true });
  await client.connect();
  try {
    const db = client.db();
    await verifyDatabaseTarget(db, {
      confirmDb: args.confirmDb,
      approvedDbName: APPROVED_DB_NAME,
      manifest,
      backupManifest,
      expectedSetName: args.expectedSetName,
    });

    await db.collection(LEDGER_COLLECTION).createIndex({ operationId: 1 }, { unique: true });

    if (!args.rollback) {
      await preflightLiveChecks(db, manifest.operations);
      for (const op of manifest.operations) {
        const session = client.startSession();
        try {
          await session.withTransaction(async () => {
            const done = await db
              .collection(LEDGER_COLLECTION)
              .findOne({ operationId: op.operationId, status: "APPLIED" }, { session });
            if (done) return;

            const docId = new ObjectId(op.docId);
            if (op.category === "SAFE_REFERENCE_MIGRATION") {
              const nextVal =
                op.externalReferenceType === "ObjectId"
                  ? new ObjectId(op.proposedAfterValue)
                  : String(op.proposedAfterValue);
              const res = await db
                .collection(op.collection)
                .updateOne(
                  { _id: docId, [op.field]: op.externalReferenceType === "ObjectId" ? new ObjectId(op.beforeValue) : String(op.beforeValue) },
                  { $set: { [op.field]: nextVal } },
                  { session }
                );
              if (res.matchedCount !== 1) {
                throw new Error(`STOP_CONDITION: Concurrent modification on ${op.operationId}`);
              }
            } else {
              const liveDoc = await db.collection("marketplace_analytics").findOne({ _id: docId }, { session });
              if (!liveDoc || String(liveDoc.service_id) !== String(op.sourceCandidateId)) {
                throw new Error(`STOP_CONDITION: Missing/changed analytics doc on ${op.operationId}`);
              }
              await db.collection("marketplace_analytics_history").insertOne(
                {
                  ...liveDoc,
                  linkedCanonicalId: new ObjectId(op.canonicalTargetId),
                  uncertaintyClass: op.proposedAfterValue.uncertaintyClass,
                  originalAnalyticsId: liveDoc._id,
                  manualApprovalRequired: Boolean(op.manualApprovalRequired),
                },
                { session }
              );
              await db.collection("marketplace_analytics").deleteOne({ _id: docId }, { session });
            }

            await db.collection(LEDGER_COLLECTION).updateOne(
              { operationId: op.operationId },
              { $set: { operationId: op.operationId, category: op.category, status: "APPLIED", appliedAt: new Date() } },
              { upsert: true, session }
            );
          });
        } finally {
          await session.endSession();
        }
      }
      console.log("EXECUTION_COMPLETE: 167/167 operations applied.");
    } else {
      for (const op of [...manifest.operations].reverse()) {
        const session = client.startSession();
        try {
          await session.withTransaction(async () => {
            const docId = new ObjectId(op.docId);
            if (op.category === "SAFE_REFERENCE_MIGRATION") {
              const curVal =
                op.externalReferenceType === "ObjectId"
                  ? new ObjectId(op.proposedAfterValue)
                  : String(op.proposedAfterValue);
              const origVal =
                op.externalReferenceType === "ObjectId"
                  ? new ObjectId(op.beforeValue)
                  : String(op.beforeValue);
              await db
                .collection(op.collection)
                .updateOne({ _id: docId, [op.field]: curVal }, { $set: { [op.field]: origVal } }, { session });
            } else {
              const histDoc = await db.collection("marketplace_analytics_history").findOne({ _id: docId }, { session });
              if (histDoc) {
                const restored = { ...histDoc };
                delete restored.linkedCanonicalId;
                delete restored.uncertaintyClass;
                delete restored.originalAnalyticsId;
                delete restored.manualApprovalRequired;
                const exists = await db.collection("marketplace_analytics").findOne({ _id: docId }, { session });
                if (!exists) {
                  await db.collection("marketplace_analytics").insertOne(restored, { session });
                }
                await db.collection("marketplace_analytics_history").deleteOne({ _id: docId }, { session });
              }
            }
            await db.collection(LEDGER_COLLECTION).updateOne(
              { operationId: op.operationId },
              { $set: { status: "ROLLED_BACK", rolledBackAt: new Date() } },
              { session }
            );
          });
        } finally {
          await session.endSession();
        }
      }
      console.log("ROLLBACK_COMPLETE: 167/167 operations rolled back.");
    }
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}

module.exports = {
  APPROVED_MANIFEST_SHA256,
  APPROVED_DB_NAME,
  REQUIRED_COLLECTIONS,
  parseArgs,
  validateManifestStructure,
  validateBackupManifest,
  verifyDatabaseTarget,
  preflightEventReconciliation,
  preflightLiveChecks,
};
