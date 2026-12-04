const assert = require("assert");
const http = require("http");
const { spawnSync } = require("child_process");
const path = require("path");
const {
  isStrictReadOnlyMongoRoles,
  isReadOnlyS3PolicyDocument,
  verifyStagingS3ReadOnly,
  startLocalStagingServer,
} = require("../scripts/start_local_staging_marketplace");

function reqJson(method, url) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method }, (res) => {
      let raw = "";
      res.on("data", (c) => (raw += c));
      res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(raw) }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function run() {
  let passed = 0;
  const check = async (name, fn) => {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  };

  // 1. Missing staging MongoDB credentials refuses startup (does NOT fall back to base .env)
  await check("1. Missing staging DATABASE_URI refuses startup without base .env fallback", async () => {
    const cleanEnv = { ...process.env };
    delete cleanEnv.DATABASE_URI;
    delete cleanEnv.AWS_ACCESS_KEY_ID;
    delete cleanEnv.AWS_SECRET_ACCESS_KEY;
    delete cleanEnv.GROQ_API_KEY;
    const res = spawnSync("node", [path.resolve(__dirname, "../scripts/start_local_staging_marketplace.js")], {
      cwd: path.resolve(__dirname, ".."),
      env: cleanEnv,
      encoding: "utf8",
    });
    assert.strictEqual(res.status, 1);
    assert.ok(res.stderr.includes("MISSING_STAGING_DATABASE_URI"));
  });

  // 2. Privileged MongoDB roles rejected (atlasAdmin / readWrite)
  await check("2. Privileged MongoDB credentials (atlasAdmin / readWrite) are rejected", async () => {
    assert.strictEqual(isStrictReadOnlyMongoRoles([{ role: "atlasAdmin", db: "admin" }]), false);
    assert.strictEqual(isStrictReadOnlyMongoRoles([{ role: "readWrite", db: "naavi-mock" }]), false);
    assert.strictEqual(isStrictReadOnlyMongoRoles([]), false);
    assert.strictEqual(isStrictReadOnlyMongoRoles([{ role: "read", db: "naavi-mock" }]), true);

    process.env.DATABASE_URI = "mongodb://staging_ro:dummy@127.0.0.1:27017/naavi-mock";
    let closed = false;
    await assert.rejects(
      () => startLocalStagingServer({
        mongoose: {
          connect: async () => {},
          connection: {
            db: { command: async () => ({ authInfo: { authenticatedUserRoles: [{ role: "atlasAdmin", db: "admin" }] } }) },
            close: async () => { closed = true; },
          },
        },
      }),
      (err) => err.code === "PRIVILEGED_MONGO_ROLE_REJECTED"
    );
    assert.strictEqual(closed, true);
  });

  // 3. Missing S3 credentials & privileged S3 policy checks
  await check("3. Missing S3 credentials or privileged IAM policies disable S3 retrieval", async () => {
    delete process.env.AWS_ACCESS_KEY_ID;
    delete process.env.AWS_SECRET_ACCESS_KEY;
    const missingRes = await verifyStagingS3ReadOnly({});
    assert.strictEqual(missingRes.s3Enabled, false);
    assert.strictEqual(missingRes.reason, "MISSING_STAGING_AWS_CREDENTIALS");

    assert.strictEqual(isReadOnlyS3PolicyDocument({ Statement: [{ Effect: "Allow", Action: ["s3:GetObject", "s3:ListBucket"] }] }), true);
    assert.strictEqual(isReadOnlyS3PolicyDocument({ Statement: [{ Effect: "Allow", Action: ["s3:GetObject", "s3:PutObject"] }] }), false);
    assert.strictEqual(isReadOnlyS3PolicyDocument({ Statement: [{ Effect: "Allow", Action: "s3:*" }] }), false);
  });

  // 4, 5, 6. Valid read-only MongoDB + missing S3 + missing Groq + unrelated routes blocked
  await check("4,5,6. Valid read-only MongoDB starts on 4599, disables unverified S3/missing Groq, blocks unrelated routes", async () => {
    process.env.DATABASE_URI = "mongodb://staging_ro:dummy@127.0.0.1:27017/naavi-mock";
    delete process.env.AWS_ACCESS_KEY_ID;
    delete process.env.AWS_SECRET_ACCESS_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY_1;
    delete process.env.GROQ_API_KEY1;

    const { server } = await startLocalStagingServer({
      mongoose: {
        connect: async () => {},
        connection: {
          readyState: 1,
          db: { command: async () => ({ authInfo: { authenticatedUserRoles: [{ role: "read", db: "naavi-mock" }] } }) },
          close: async () => {},
        },
      },
    });
    try {
      const health = await reqJson("GET", "http://127.0.0.1:4599/health");
      assert.strictEqual(health.status, 200);
      assert.strictEqual(health.body.port, 4599);
      assert.strictEqual(health.body.workerEnabled, false);
      assert.strictEqual(health.body.readOnlyEnforced, true);
      assert.strictEqual(health.body.s3Enabled, false);
      assert.strictEqual(health.body.groqConfigured, false);

      const blocked = await reqJson("GET", "http://127.0.0.1:4599/api/marketplace/accountant/get-all");
      assert.strictEqual(blocked.status, 403);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  console.log(`\nALL ${passed} PHASE 6.6.3.5 ISOLATION TESTS PASSED.`);
}

run().catch((err) => {
  console.error("P6635 TEST FAILED:", err);
  process.exit(1);
});
