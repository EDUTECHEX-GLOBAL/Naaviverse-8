const express = require("express");
const router = express.Router();
const { verifyToken, verifyPartner, verifyAdmin } = require("../middlewares/authJwt");
const UserPaths = require("../models/UserPathsModel");

async function hasStudentPathAccess(user, pathId) {
  const pid = String(pathId || "").split("::")[0].trim();
  if (!user || !pid) return false;
  if (user.selectedPath && String(user.selectedPath) === pid) return true;
  try {
    const email = String(user.email || "").trim();
    if (!email) return false;
    const exists = await UserPaths.exists({
      email: { $regex: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
      pathId: pid,
    });
    return Boolean(exists);
  } catch (_e) {
    return false;
  }
}

const AGENT_API_URL = (process.env.AGENT_API_URL || "http://localhost:8001").replace(/\/+$/, "");

function buildQueryString(queryObj, allowedKeys) {
  const params = new URLSearchParams();
  for (const key of allowedKeys) {
    if (queryObj && queryObj[key] !== undefined && queryObj[key] !== null && String(queryObj[key]).trim() !== "") {
      params.set(key, String(queryObj[key]).trim());
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

async function forwardToPythonNali(req, res, targetPath, verifiedEmail, options = {}) {
  const internalSecret = (process.env.INTERNAL_SERVICE_SECRET || "").trim();
  if (!internalSecret) {
    return res.status(503).json({ status: false, message: "INTERNAL_SERVICE_SECRET not configured" });
  }
  const timeoutMs = Number(options.timeoutMs || process.env.NALI_PROXY_TIMEOUT_MS || 30000);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const fetchImpl = options.fetchImpl || fetch;
    const baseUrl = (options.agentApiUrl || AGENT_API_URL).replace(/\/+$/, "");
    const fetchOpts = {
      method: req.method,
      headers: {
        "Content-Type": "application/json",
        "x-internal-service-secret": internalSecret,
        "x-verified-student-email": String(verifiedEmail || "").toLowerCase().trim(),
      },
      signal: controller.signal,
    };
    if (options.isAdmin) {
      fetchOpts.headers["x-verified-admin-email"] = String(verifiedEmail || "").toLowerCase().trim();
    }
    if (options.verifiedPathId) {
      fetchOpts.headers["x-verified-path-id"] = String(options.verifiedPathId).trim();
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      fetchOpts.body = JSON.stringify(req.body || {});
    }
    const upstream = await fetchImpl(`${baseUrl}/api/nali${targetPath}`, fetchOpts);
    const rawText = await upstream.text();
    let data = {};
    if (rawText && rawText.trim().length > 0) {
      try {
        data = JSON.parse(rawText);
      } catch (_parseErr) {
        return res.status(502).json({
          status: false,
          message: "Malformed JSON response from NALI upstream",
        });
      }
    }
    return res.status(upstream.status).json(data);
  } catch (err) {
    const isTimeout = err && err.name === "AbortError";
    return res.status(isTimeout ? 504 : 502).json({
      status: false,
      message: isTimeout ? "NALI upstream timeout" : "NALI upstream unavailable",
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

router.post("/steps/classify", verifyToken, (req, res) =>
  forwardToPythonNali(req, res, "/steps/classify", req.user.email)
);

router.post("/assessments/start", verifyToken, async (req, res) => {
  const pid = req.body && req.body.path_id;
  const hasAccess = await hasStudentPathAccess(req.user, pid);
  return forwardToPythonNali(req, res, "/assessments/start", req.user.email, hasAccess ? { verifiedPathId: pid } : {});
});

router.post("/assessments/:assessmentId/answer", verifyToken, (req, res) =>
  forwardToPythonNali(req, res, `/assessments/${encodeURIComponent(req.params.assessmentId)}/answer`, req.user.email)
);

router.get("/mastery/:pathId", verifyToken, async (req, res) => {
  const hasAccess = await hasStudentPathAccess(req.user, req.params.pathId);
  return forwardToPythonNali(req, res, `/mastery/${encodeURIComponent(req.params.pathId)}`, req.user.email, hasAccess ? { verifiedPathId: req.params.pathId } : {});
});

router.get("/context/:pathId", verifyToken, async (req, res) => {
  const stepQ = req.query.step_id ? `?step_id=${encodeURIComponent(req.query.step_id)}` : "";
  const hasAccess = await hasStudentPathAccess(req.user, req.params.pathId);
  return forwardToPythonNali(req, res, `/context/${encodeURIComponent(req.params.pathId)}${stepQ}`, req.user.email, hasAccess ? { verifiedPathId: req.params.pathId } : {});
});

router.post("/agent/guidance", verifyToken, async (req, res) => {
  const pid = req.body && req.body.path_id;
  const hasAccess = await hasStudentPathAccess(req.user, pid);
  return forwardToPythonNali(req, res, "/agent/guidance", req.user.email, hasAccess ? { verifiedPathId: pid } : {});
});

router.post("/agent/chat", verifyToken, async (req, res) => {
  const pid = req.body && req.body.path_id;
  const hasAccess = await hasStudentPathAccess(req.user, pid);
  return forwardToPythonNali(req, res, "/agent/chat", req.user.email, hasAccess ? { verifiedPathId: pid } : {});
});

router.post("/interventions/generate", verifyToken, async (req, res) => {
  const pid = req.body && req.body.path_id;
  const hasAccess = await hasStudentPathAccess(req.user, pid);
  return forwardToPythonNali(req, res, "/interventions/generate", req.user.email, hasAccess ? { verifiedPathId: pid } : {});
});

router.post("/interventions/:interventionId/complete", verifyToken, (req, res) =>
  forwardToPythonNali(req, res, `/interventions/${encodeURIComponent(req.params.interventionId)}/complete`, req.user.email)
);

router.get("/mentor/students/:studentEmail/gaps", verifyPartner, (req, res) =>
  forwardToPythonNali(req, res, `/mentor/students/${encodeURIComponent(req.params.studentEmail)}/gaps`, req.partnerEmail)
);

// Admin NALI Observability Routes (read-only)
router.get("/admin/students/:studentEmail/gaps", verifyAdmin, (req, res) =>
  forwardToPythonNali(
    req,
    res,
    `/mentor/students/${encodeURIComponent(req.params.studentEmail)}/gaps`,
    req.adminEmail,
    { isAdmin: true }
  )
);

router.get("/content/coverage", verifyAdmin, (req, res) =>
  forwardToPythonNali(req, res, "/content/coverage", req.adminEmail, { isAdmin: true })
);

router.get("/content/quality", verifyAdmin, (req, res) =>
  forwardToPythonNali(req, res, "/content/quality", req.adminEmail, { isAdmin: true })
);

router.get("/calibration/audit", verifyAdmin, (req, res) => {
  const qs = buildQueryString(req.query, ["curriculum", "subject"]);
  return forwardToPythonNali(req, res, `/calibration/audit${qs}`, req.adminEmail, { isAdmin: true });
});

router.get("/reflection/analytics", verifyAdmin, (req, res) => {
  const qs = buildQueryString(req.query, ["curriculum", "grade", "student_email", "limit"]);
  return forwardToPythonNali(req, res, `/reflection/analytics${qs}`, req.adminEmail, { isAdmin: true });
});

router.forwardToPythonNali = forwardToPythonNali;
router.buildQueryString = buildQueryString;

module.exports = router;
