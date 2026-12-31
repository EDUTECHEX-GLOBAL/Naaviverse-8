const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/UsersModel");
const Partner = require("../models/PartnerModel");
const Admin = require("../models/AdminModel");
const Approval = require("../models/ApprovalModel");

const escapeRegex = (val) => String(val).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Resolves live Superadmin approval and account status for a User or Partner.
 * Preserves legacy active accounts while enforcing Superadmin rejection/deactivation.
 */
const resolveAccountStatus = async (role, identifier = {}) => {
  const normRole = role === "Partner" ? "Partner" : "User";
  const { id, email, partnerId } = identifier || {};

  let query = null;
  if (id && mongoose.Types.ObjectId.isValid(String(id))) {
    query = { _id: id };
  } else if (normRole === "Partner" && partnerId) {
    query = { partnerId: String(partnerId).trim() };
  } else if (email && String(email).trim()) {
    const clean = String(email).trim().toLowerCase();
    query = { email: new RegExp(`^${escapeRegex(clean)}$`, "i") };
  }

  if (!query) {
    return { found: false, approved: false, approvalStatus: "not_found", reason: "", account: null, approval: null };
  }

  const Model = normRole === "Partner" ? Partner : User;
  let account = await Model.findOne(query);

  // Fallback: if lookup by id failed for Partner and email was also supplied
  if (!account && id && email && String(email).trim()) {
    const clean = String(email).trim().toLowerCase();
    account = await Model.findOne({ email: new RegExp(`^${escapeRegex(clean)}$`, "i") });
  }

  if (!account) {
    return { found: false, approved: false, approvalStatus: "not_found", reason: "", account: null, approval: null };
  }

  const cleanEmail = (account.email || "").trim().toLowerCase();
  const emailRegex = cleanEmail ? new RegExp(`^${escapeRegex(cleanEmail)}$`, "i") : null;
  const approval = emailRegex
    ? await Approval.findOne({ email: emailRegex, role: normRole })
    : null;

  if (normRole === "Partner") {
    const isInternal = account.creationSource === "admin_created";
    let approvalStatus = "pending";

    if (approval && approval.status) {
      approvalStatus = approval.status;
    } else if (isInternal || (account.accountStatus === "active" && account.status === true)) {
      approvalStatus = "approved";
    } else if (account.accountStatus === "inactive") {
      approvalStatus = "deactivated";
    }

    if (account.isBlocked || account.accountStatus === "inactive") {
      if (approvalStatus !== "rejected") approvalStatus = "deactivated";
    }

    const approved = Boolean(
      !account.isBlocked &&
      account.accountStatus !== "inactive" &&
      approvalStatus === "approved" &&
      (isInternal || approval ? true : account.status === true)
    );

    return {
      found: true,
      approved,
      approvalStatus,
      reason: approval?.reason || "",
      account,
      approval,
    };
  }

  // User resolution
  let approvalStatus = "pending";
  if (approval && approval.status) {
    approvalStatus = approval.status;
  } else if (account.status === "active" || account.status === "approved") {
    approvalStatus = "approved";
  } else if (account.status === "rejected") {
    approvalStatus = "rejected";
  } else if (account.status === "inactive" || account.accountStatus === "inactive") {
    approvalStatus = "deactivated";
  }

  if (account.isBlocked || account.accountStatus === "inactive" || account.status === "inactive") {
    if (approvalStatus !== "rejected") approvalStatus = "deactivated";
  } else if (account.status === "rejected") {
    approvalStatus = "rejected";
  }

  const approved = Boolean(
    !account.isBlocked &&
    account.accountStatus !== "inactive" &&
    account.status !== "inactive" &&
    account.status !== "rejected" &&
    approvalStatus === "approved"
  );

  return {
    found: true,
    approved,
    approvalStatus,
    reason: approval?.reason || "",
    account,
    approval,
  };
};

const extractTokenContext = (req) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { hasToken: false, tokenError: false, decoded: null };
  }
  const token = authHeader.split(" ")[1];
  if (!token || token === "null" || token === "undefined") {
    return { hasToken: false, tokenError: false, decoded: null };
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY);
    return { hasToken: true, tokenError: false, decoded };
  } catch (err) {
    return { hasToken: true, tokenError: true, decoded: null };
  }
};

const buildApprovalMiddleware = (role) => async (req, res, next) => {
  try {
    const { tokenError, decoded } = extractTokenContext(req);
    if (tokenError) {
      return res.status(401).json({
        success: false,
        status: false,
        code: "INVALID_TOKEN",
        message: "Invalid or expired authentication token",
      });
    }

    const emailCandidate =
      role === "Partner"
        ? (
          decoded?.email ||
          req.body?.partnerEmail ||
          req.query?.partnerEmail ||
          req.body?.creatoremail ||
          req.query?.creatoremail ||
          req.body?.creatorEmail ||
          req.query?.creatorEmail ||
          req.body?.productcreatoremail ||
          req.query?.productcreatoremail ||
          req.body?.partner_email ||
          req.query?.partner_email ||
          req.body?.email ||
          req.query?.email ||
          req.headers["x-user-email"]
        )
        : (
          decoded?.email ||
          req.body?.userEmail ||
          req.query?.userEmail ||
          req.body?.email ||
          req.query?.email ||
          req.headers["x-user-email"]
        );

    const idCandidate =
      decoded?.id ||
      (role === "User"
        ? req.body?.userId || req.query?.userId || req.params?.userId
        : req.body?.partnerId || req.query?.partnerId || req.params?.partnerId);

    const partnerIdCandidate =
      role === "Partner"
        ? req.body?.partnerId || req.query?.partnerId || req.params?.partnerId
        : undefined;

    if (!emailCandidate && !idCandidate && !partnerIdCandidate) {
      return res.status(401).json({
        success: false,
        status: false,
        code: "AUTH_REQUIRED",
        message: `Authentication required for ${role} access`,
      });
    }

    const resolved = await resolveAccountStatus(role, {
      id: idCandidate,
      email: emailCandidate,
      partnerId: partnerIdCandidate,
    });

    if (!resolved.found) {
      return res.status(403).json({
        success: false,
        status: false,
        code: "ACCOUNT_NOT_FOUND",
        message: `${role} account not found or unauthorized`,
      });
    }

    if (!resolved.approved) {
      const code =
        resolved.approvalStatus === "rejected"
          ? `${role.toUpperCase()}_APPROVAL_REJECTED`
          : resolved.approvalStatus === "deactivated"
            ? `${role.toUpperCase()}_ACCOUNT_DEACTIVATED`
            : `${role.toUpperCase()}_APPROVAL_PENDING`;

      const message =
        resolved.approvalStatus === "rejected"
          ? `Your ${role} account application was rejected by Super Admin.${resolved.reason ? " Reason: " + resolved.reason : ""}`
          : resolved.approvalStatus === "deactivated"
            ? `Your ${role} account has been deactivated. Please contact administrator.`
            : `Your ${role} account is pending Super Admin approval.`;

      return res.status(403).json({
        success: false,
        status: false,
        code,
        approvalStatus: resolved.approvalStatus,
        reason: resolved.reason,
        message,
      });
    }

    if (role === "User") {
      req.userId = resolved.account._id;
      req.approvedUser = resolved.account;
    } else {
      req.partnerId = resolved.account._id;
      req.approvedPartner = resolved.account;
    }

    next();
  } catch (err) {
    console.error(`[authJwt] requireApproved${role} error:`, err);
    return res.status(500).json({
      success: false,
      status: false,
      message: "Authorization check failed",
    });
  }
};

const requireApprovedUser = buildApprovalMiddleware("User");
const requireApprovedPartner = buildApprovalMiddleware("Partner");

const verifyToken = async (req, res, next) => {
  try {
    const token = extractBearerToken(req);

    if (!token) return res.status(401).json({ status: false, message: "No token provided" });

    const secret = process.env.JWT_SECRET_KEY || process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ status: false, message: "Authentication configuration error" });
    }

    const decoded = jwt.verify(token, secret);

    req.userId = decoded.id;

    const user = await User.findById(req.userId);

    if (!user) return res.status(404).json({ status: false, message: "No user found" });

    req.user = user;
    next();
  } catch (err) {
    console.error("[Auth] verifyToken failed:", err.message);
    res.status(401).json({ status: false, message: "Unauthorized" });
  }
};

const verifyPartner = async (req, res, next) => {
  try {
    const token = extractBearerToken(req);
    if (!token) return res.status(401).json({ status: false, message: "No token provided" });

    const secret = process.env.JWT_SECRET_KEY || process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ status: false, message: "Authentication configuration error" });
    }

    const decoded = jwt.verify(token, secret);
    const partner = await Partner.findById(decoded.id);
    if (!partner) return res.status(403).json({ status: false, message: "Partner access required" });
    if (partner.isBlocked || partner.onboardingStatus === "suspended") {
      return res.status(403).json({ status: false, message: "Partner account is suspended or blocked" });
    }

    req.partner = partner;
    req.partnerId = partner.partnerId || String(partner._id);
    req.partnerEmail = String(partner.email || "").trim().toLowerCase();
    req.userId = decoded.id;
    next();
  } catch (err) {
    console.error("[Auth] verifyPartner failed:", err.message);
    res.status(401).json({ status: false, message: "Unauthorized" });
  }
};

const verifyAdmin = async (req, res, next) => {
  try {
    const token = extractBearerToken(req);
    if (!token) return res.status(401).json({ status: false, message: "No token provided" });

    const secret = process.env.JWT_SECRET_KEY || process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ status: false, message: "Authentication configuration error" });
    }

    const decoded = jwt.verify(token, secret);
    const role = String(decoded.role || "").toLowerCase();
    const admin = decoded.id ? await Admin.findById(decoded.id) : null;
    if (!admin && !["admin", "super_admin", "superadmin"].includes(role)) {
      return res.status(403).json({ status: false, message: "Admin access required" });
    }

    req.admin = admin || { _id: decoded.id, email: decoded.email, role };
    req.userId = decoded.id;
    next();
  } catch (err) {
    console.error("[Auth] verifyAdmin failed:", err.message);
    res.status(401).json({ status: false, message: "Unauthorized" });
  }
};

const verifySuperAdmin = async (req, res, next) => {
  try {
    const token = extractBearerToken(req);
    if (!token) return res.status(401).json({ status: false, message: "No token provided" });

    const secret = process.env.JWT_SECRET_KEY || process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ status: false, message: "Authentication configuration error" });
    }

    const decoded = jwt.verify(token, secret);
    const role = String(decoded.role || "").toLowerCase();
    const admin = decoded.id ? await Admin.findById(decoded.id) : null;
    if (!admin && !["super_admin", "superadmin", "admin"].includes(role)) {
      return res.status(403).json({ status: false, message: "Super Admin access required" });
    }

    req.admin = admin || { _id: decoded.id, email: decoded.email, role };
    req.userId = decoded.id;
    next();
  } catch (err) {
    console.error("[Auth] verifySuperAdmin failed:", err.message);
    res.status(401).json({ status: false, message: "Unauthorized" });
  }
};

const verifyInternalService = (req, res, next) => {
  const expected = String(process.env.INTERNAL_SERVICE_SECRET || "").trim();
  const provided = String(req.headers["x-internal-service-secret"] || "").trim();
  if (!expected || !provided) {
    return res.status(401).json({ status: false, message: "Internal service authentication required" });
  }
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ status: false, message: "Invalid internal service secret" });
  }
  next();
};

module.exports = {
  verifyToken,
  verifyPartner,
  verifyAdmin,
  verifySuperAdmin,
  verifyInternalService,
  resolveAccountStatus,
  requireApprovedUser,
  requireApprovedPartner,
};
