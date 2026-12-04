const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const User = require("../models/UsersModel");
const AdminUser = require("../Admin/models/AdminUserModel");
const Partner = require("../models/PartnerModel");

const extractBearerToken = (req) => {
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith("Bearer ")
  ) {
    return req.headers.authorization.split(" ")[1];
  }
  return null;
};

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

const verifyAdmin = async (req, res, next) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ status: false, message: "No token provided" });
    }

    const secret = process.env.JWT_SECRET || process.env.JWT_SECRET_KEY;
    if (!secret) {
      return res.status(500).json({ status: false, message: "Authentication configuration error" });
    }

    const decoded = jwt.verify(token, secret);
    if (!decoded || !["admin", "super-admin"].includes(decoded.role)) {
      return res.status(403).json({ status: false, message: "Admin access required" });
    }

    const admin = await AdminUser.findById(decoded.id);
    if (!admin) {
      return res.status(403).json({ status: false, message: "Admin account not found" });
    }

    req.adminId = decoded.id;
    req.adminRole = decoded.role;
    req.adminEmail = admin.email || "";
    next();
  } catch (err) {
    console.error("[Auth] verifyAdmin failed:", err.message);
    return res.status(401).json({ status: false, message: "Unauthorized" });
  }
};

const verifySuperAdmin = async (req, res, next) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ status: false, message: "No token provided" });
    }

    const secret = process.env.JWT_SECRET || process.env.JWT_SECRET_KEY;
    if (!secret) {
      return res.status(500).json({ status: false, message: "Authentication configuration error" });
    }

    const decoded = jwt.verify(token, secret);
    if (!decoded || decoded.role !== "super-admin") {
      return res.status(403).json({ status: false, message: "Super Admin access required" });
    }

    const admin = await AdminUser.findById(decoded.id);
    if (!admin) {
      return res.status(403).json({ status: false, message: "Super Admin account not found" });
    }

    req.adminId = decoded.id;
    req.adminRole = decoded.role;
    req.adminEmail = admin.email || "";
    next();
  } catch (err) {
    console.error("[Auth] verifySuperAdmin failed:", err.message);
    return res.status(401).json({ status: false, message: "Unauthorized" });
  }
};

const verifyPartner = async (req, res, next) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ status: false, message: "No token provided" });
    }

    const secret = process.env.JWT_SECRET_KEY || process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ status: false, message: "Authentication configuration error" });
    }

    const decoded = jwt.verify(token, secret);
    const partner = await Partner.findById(decoded.id);
    if (!partner) {
      return res.status(403).json({ status: false, message: "Partner access required" });
    }

    const blockedStatuses = new Set(["pending_review", "under_verification", "rejected", "suspended"]);
    if (
      partner.isBlocked ||
      partner.accountStatus === "inactive" ||
      (partner.onboardingStatus && blockedStatuses.has(partner.onboardingStatus))
    ) {
      return res.status(403).json({
        status: false,
        message: `Partner account is not active (status: ${partner.onboardingStatus || partner.accountStatus || "blocked"})`,
      });
    }

    req.partnerId = partner.partnerId || String(partner._id);
    req.partnerObjectId = String(partner._id);
    req.partnerEmail = String(partner.email || "").trim().toLowerCase();
    req.partner = partner;
    next();
  } catch (err) {
    console.error("[Auth] verifyPartner failed:", err.message);
    return res.status(401).json({ status: false, message: "Unauthorized" });
  }
};

const verifyInternalService = (req, res, next) => {
  const configuredSecret = String(process.env.INTERNAL_SERVICE_SECRET || "").trim();
  if (!configuredSecret) {
    return res.status(503).json({ status: false, message: "Internal service authentication is not configured" });
  }
  const provided = String(req.headers["x-internal-service-secret"] || "").trim();
  if (!provided) {
    return res.status(401).json({ status: false, message: "Missing internal service credentials" });
  }
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(configuredSecret, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ status: false, message: "Invalid internal service credentials" });
  }
  req.isInternalService = true;
  next();
};

module.exports = {
  verifyToken,
  verifyAdmin,
  verifySuperAdmin,
  verifyPartner,
  verifyInternalService,
};
