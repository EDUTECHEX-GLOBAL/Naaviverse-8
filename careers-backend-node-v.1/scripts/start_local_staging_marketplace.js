const path = require("path");
const fs = require("fs");
const dotenv = require("dotenv");
const express = require("express");
const mongoose = require("mongoose");
const AWS = require("aws-sdk");

const READ_ONLY_MONGO_ROLES = new Set(["read", "readAnyDatabase"]);

function isStrictReadOnlyMongoRoles(roles) {
  if (!Array.isArray(roles) || roles.length === 0) return false;
  return roles.every((r) => r && READ_ONLY_MONGO_ROLES.has(String(r.role || "").trim()));
}

function isReadOnlyS3PolicyDocument(policyDoc) {
  if (!policyDoc || !Array.isArray(policyDoc.Statement)) return false;
  let hasRead = false;
  for (const stmt of policyDoc.Statement) {
    if (!stmt || stmt.Effect !== "Allow") continue;
    const actions = Array.isArray(stmt.Action) ? stmt.Action : [stmt.Action];
    for (const rawAct of actions) {
      const act = String(rawAct || "").toLowerCase().trim();
      if (!act) continue;
      if (act === "*" || act === "s3:*") return false;
      if (act.startsWith("s3:")) {
        if (/^s3:(put|delete|create|update|abort|replicate|restore|bypass|objectownership)/.test(act)) {
          return false;
        }
        if (/^s3:(get|list|head)/.test(act)) {
          hasRead = true;
        }
      }
    }
  }
  return hasRead;
}

async function verifyStagingS3ReadOnly({ stsClient, iamClient } = {}) {
  const hasCreds = Boolean(
    process.env.AWS_ACCESS_KEY_ID &&
    process.env.AWS_SECRET_ACCESS_KEY &&
    process.env.AWS_REGION &&
    process.env.AWS_S3_BUCKET
  );
  if (!hasCreds) {
    return { s3Enabled: false, s3ReadOnlyVerified: false, reason: "MISSING_STAGING_AWS_CREDENTIALS" };
  }

  try {
    const sts = stsClient || new AWS.STS({
      region: process.env.AWS_REGION,
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    });
    const iam = iamClient || new AWS.IAM({
      region: process.env.AWS_REGION,
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    });

    const caller = await sts.getCallerIdentity().promise();
    const arn = String(caller?.Arn || "");
    if (!arn.includes(":user/")) {
      return { s3Enabled: false, s3ReadOnlyVerified: false, reason: "UNVERIFIED_NON_USER_PRINCIPAL" };
    }
    const userName = arn.split("/").pop();
    const attached = await iam.listAttachedUserPolicies({ UserName: userName }).promise();
    const attachedList = attached?.AttachedPolicies || [];
    if (attachedList.length === 0) {
      return { s3Enabled: false, s3ReadOnlyVerified: false, reason: "NO_ATTACHED_IAM_POLICIES" };
    }

    let verifiedReadOnly = false;
    for (const pol of attachedList) {
      const name = String(pol.PolicyName || "");
      if (/fullaccess|admin/i.test(name)) {
        return { s3Enabled: false, s3ReadOnlyVerified: false, reason: `PRIVILEGED_IAM_POLICY:${name}` };
      }
      if (name === "AmazonS3ReadOnlyAccess") {
        verifiedReadOnly = true;
        continue;
      }
      const meta = await iam.getPolicy({ PolicyArn: pol.PolicyArn }).promise();
      const ver = await iam.getPolicyVersion({
        PolicyArn: pol.PolicyArn,
        VersionId: meta.Policy.DefaultVersionId,
      }).promise();
      const doc = JSON.parse(decodeURIComponent(ver.PolicyVersion.Document));
      if (!isReadOnlyS3PolicyDocument(doc)) {
        return { s3Enabled: false, s3ReadOnlyVerified: false, reason: `NON_READONLY_IAM_POLICY:${name}` };
      }
      verifiedReadOnly = true;
    }

    return verifiedReadOnly
      ? { s3Enabled: true, s3ReadOnlyVerified: true, reason: "VERIFIED_S3_READONLY" }
      : { s3Enabled: false, s3ReadOnlyVerified: false, reason: "S3_READONLY_NOT_PROVEN" };
  } catch (err) {
    return {
      s3Enabled: false,
      s3ReadOnlyVerified: false,
      reason: `IAM_VERIFICATION_UNAVAILABLE:${err.code || err.name || "ERROR"}`,
    };
  }
}

function loadStagingOnlyEnv(backendRoot) {
  // Never load base .env or navi-agent/code/.env
  const localStagingEnvPath = path.join(backendRoot, "staging.local.env");
  if (fs.existsSync(localStagingEnvPath)) {
    dotenv.config({ path: localStagingEnvPath, override: false });
  }
  process.env.NODE_ENV = "staging";
  process.env.PORT = "4599";
  process.env.NAAVI_EVENT_WORKER_ENABLED = "false";
  process.env.NAAVI_EVENT_BUFFER_MODE = "false";
}

function disableS3Credentials() {
  delete process.env.AWS_ACCESS_KEY_ID;
  delete process.env.AWS_SECRET_ACCESS_KEY;
  delete process.env.AWS_SESSION_TOKEN;
}

async function startLocalStagingServer(options = {}) {
  const backendRoot = options.backendRoot || path.resolve(__dirname, "..");
  loadStagingOnlyEnv(backendRoot);

  const dbUri = String(process.env.DATABASE_URI || "").trim();
  if (!dbUri) {
    const err = new Error("MISSING_STAGING_DATABASE_URI");
    err.code = "MISSING_STAGING_DATABASE_URI";
    throw err;
  }

  const mongoClient = options.mongoose || mongoose;
  await mongoClient.connect(dbUri, {
    readPreference: "secondaryPreferred",
    autoIndex: false,
  });

  const connStatus = await mongoClient.connection.db.command({ connectionStatus: 1 });
  const roles = connStatus?.authInfo?.authenticatedUserRoles || [];
  if (!isStrictReadOnlyMongoRoles(roles)) {
    await mongoClient.connection.close(false).catch(() => {});
    const err = new Error(`PRIVILEGED_MONGO_ROLE_REJECTED: ${JSON.stringify(roles)}`);
    err.code = "PRIVILEGED_MONGO_ROLE_REJECTED";
    err.roles = roles;
    throw err;
  }

  const s3Status = await verifyStagingS3ReadOnly({
    stsClient: options.stsClient,
    iamClient: options.iamClient,
  });
  if (!s3Status.s3Enabled) {
    disableS3Credentials();
  }

  const { ragMarketplaceService } = require("../services/RagMarketplaceService");
  const MarketPlaceController = require("../controllers/MarketPlaceController");
  const MarketplaceRouter = require("../routes/MarketplaceRouter");
  const internalLayer = MarketplaceRouter.stack.find((l) => l.route && l.route.path === "/recommendations/internal-step");
  const internalHandlers = internalLayer
    ? internalLayer.route.stack.map((s) => s.handle)
    : [MarketPlaceController.getInternalStepRecommendations];

  const app = express();
  app.use(express.json({ limit: "256kb" }));

  const groqConfigured = Boolean(ragMarketplaceService._getGroqClient());
  const readOnlyEnforced = true; // MongoDB verified read-only AND S3 is either verified read-only or disabled

  app.get("/health", (_req, res) => {
    return res.json({
      status: "ok",
      env: process.env.NODE_ENV,
      port: Number(process.env.PORT),
      workerEnabled: false,
      eventBufferMode: false,
      readOnlyEnforced,
      mongoReadOnlyVerified: true,
      s3Enabled: s3Status.s3Enabled,
      s3StatusReason: s3Status.reason,
      groqConfigured,
      timestamp: new Date().toISOString(),
    });
  });

  app.post("/api/marketplace/recommendations/internal-step", ...internalHandlers);
  app.use((_req, res) => res.status(403).json({ status: false, message: "Staging isolation: route blocked" }));

  const port = Number(process.env.PORT) || 4599;
  const server = await new Promise((resolve) => {
    const s = app.listen(port, "127.0.0.1", () => resolve(s));
  });

  return { app, server, s3Status, groqConfigured, roles };
}

if (require.main === module) {
  startLocalStagingServer()
    .then(({ s3Status, groqConfigured }) => {
      console.log(
        JSON.stringify({
          event: "LOCAL_STAGING_MARKETPLACE_READY",
          port: 4599,
          workerEnabled: false,
          readOnlyEnforced: true,
          s3Enabled: s3Status.s3Enabled,
          s3StatusReason: s3Status.reason,
          groqConfigured,
        })
      );
    })
    .catch((err) => {
      console.error(JSON.stringify({ event: "LOCAL_STAGING_BLOCKED", code: err.code || "STARTUP_ERROR", message: err.message }));
      process.exit(1);
    });
}

module.exports = {
  isStrictReadOnlyMongoRoles,
  isReadOnlyS3PolicyDocument,
  verifyStagingS3ReadOnly,
  startLocalStagingServer,
};
