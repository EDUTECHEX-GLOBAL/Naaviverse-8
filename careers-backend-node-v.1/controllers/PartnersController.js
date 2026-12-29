// controllers/partners.controller.js
// ─────────────────────────────────────────────────────────────────────────────
// All partner auth + profile logic.
// Activity logging now uses the UNIFIED logEvent from Activity.controller.js
// — no more dependency on partneractivity.controller.js (that file is deleted)
// ─────────────────────────────────────────────────────────────────────────────

const mongoose = require("mongoose");
const Partner  = require("../models/PartnerModel");
const User     = require("../models/UsersModel");
const Approval = require("../models/ApprovalModel");
require("dotenv").config({ path: ".env" });
const jwt    = require("jsonwebtoken");
const bcrypt = require("bcrypt");

const {
  generateOTP,
  sendNotificationMail,
  setPendingRegistration,
  getPendingRegistration,
  deletePendingRegistration,
} = require("../middlewares/verifySignUp");
const { getOtpEmailContent } = require("../utils/otpEmailTemplate");

// [OK] Unified activity — replaces the old partneractivity.controller import
const { logEvent } = require("./ActivityController");
const { validateEmail, validatePersonName, validateBusinessName, validatePostalCode } = require("../utils/emailValidator");


// ─────────────────────────────────────────────────────────────────────────────
// SIGN UP
// ─────────────────────────────────────────────────────────────────────────────
const signUp = async (req, res) => {
  try {
    const { email, username, password, partnerType } = req.body;

    if (!email || !username || !password || !partnerType) {
      return res.status(400).json({
        success: false,
        message: "Email, username, password and partnerType are required",
      });
    }

    if (String(partnerType).trim().toLowerCase() === "internal") {
      return res.status(403).json({
        success: false,
        code: "INTERNAL_PARTNER_RESTRICTED",
        message: "Internal partner accounts can only be created by Super Admin.",
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const emailVal = validateEmail(cleanEmail);
    if (!emailVal.isValid) {
      return res.status(400).json({ success: false, message: emailVal.message });
    }
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');

    // Check if verified partner exists
    const existingPartner = await Partner.findOne({ email: emailRegex, OTPverified: true });
    if (existingPartner) {
      return res.status(400).json({
        success: false,
        code: "ALREADY_REGISTERED",
        registeredRole: "Partner",
        message: "This email is already registered as a Partner account."
      });
    }

    const existingUser = await User.findOne({ email: emailRegex, OTPverified: true });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        code: "REGISTERED_AS_USER",
        registeredRole: "User",
        message: "This email is already registered as a User account."
      });
    }

    // Clean up any old unverified partner record with this email in MongoDB if one existed from before
    await Partner.deleteMany({ email: emailRegex, OTPverified: { $ne: true } });

    const OTP = generateOTP();

    // Store in-memory pending registration ONLY — DO NOT persist to MongoDB until OTP is verified!
    setPendingRegistration(cleanEmail, {
      username: username.trim(),
      email: cleanEmail,
      password,
      partnerType,
      role: "partner",
      otp: OTP,
    });

    const { subject: otpSubject, html: otpHtml } = getOtpEmailContent({
      type: "partner_signup",
      otpCode: OTP,
      recipientName: username,
      expiresIn: "10 minutes",
    });

    sendNotificationMail(cleanEmail, otpSubject, otpHtml)
      .catch((err) => console.error("Mail failed:", err));

    return res.status(200).json({
      success: true,
      otpSent: true,
      message: "OTP sent to your email",
      otp: OTP,
    });
  } catch (error) {
    console.error("SignUp Error:", error);
    return res.status(500).json({ success: false, message: "Something went wrong", error: error.message });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// LOGIN — logs "login" event to unified activity collection
// ─────────────────────────────────────────────────────────────────────────────
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: "Both email and password are required" });
    }

    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');
    const partner = await Partner.findOne({ email: emailRegex });
    if (!partner) {
      // Check if this email is registered as a standard User
      const user = await User.findOne({ email: emailRegex });
      if (user) {
        return res.status(400).json({
          success: false,
          code: "REGISTERED_AS_USER",
          registeredRole: "User",
          message: "This email is registered as a User account. Please switch to User login.",
        });
      }

      return res.status(404).json({
        success: false,
        code: "PARTNER_NOT_FOUND",
        message: "No partner account found with this email. Please check your email or register as a partner.",
      });
    }

    if (!partner.OTPverified) {
      return res.status(401).json({
        success: false,
        message: "Please verify your email via OTP before logging in",
      });
    }

    const isMatch = await partner.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        code: "INVALID_PASSWORD",
        message: "The password you entered is incorrect. Please try again or reset your password.",
      });
    }

    const isInternal = partner.creationSource === "admin_created";

    // ── Check Approval status for this partner without auto-approving ────────
    const existingApproval = await Approval.findOne({
      email: { $regex: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i') },
      role: "Partner",
    });

    const hasRealProfile = Boolean(
      partner.businessName &&
      partner.businessName.trim() !== "" &&
      Boolean(partner.street || partner.city || partner.website || partner.firstName || partner.phone || partner.phoneNumber)
    );

    let approvalStatus = "pending";
    if (partner.isBlocked || partner.accountStatus === "inactive") {
      approvalStatus = existingApproval?.status === "rejected" ? "rejected" : "deactivated";
    } else if (isInternal) {
      approvalStatus = "approved";
    } else if (existingApproval && existingApproval.status) {
      approvalStatus = existingApproval.status;
    } else if (partner.accountStatus === "active" && partner.status === true) {
      approvalStatus = "approved";
    } else {
      approvalStatus = "pending";
      // Create pending Approval record if missing so partner appears in Super Admin approvals
      await Approval.create({
        role: "Partner",
        email: partner.email,
        businessName: partner.businessName || partner.username,
        type: partner.partnerType || "Distributor",
        firstName: partner.firstName || partner.username,
        lastName: partner.lastName || "",
        website: partner.website || "",
        country: partner.country || "India",
        position: partner.yourPosition || "",
        status: "pending",
        date: new Date().toLocaleDateString("en-US", {
          weekday: "short", month: "short", day: "numeric", year: "numeric",
        }),
      }).catch(() => {});
    }

    const effectivePartnerType = partner.partnerType || (existingApproval && existingApproval.type) || "Distributor";
    const effectiveBusinessName = approvalStatus === "approved"
      ? (partner.businessName || (existingApproval && existingApproval.businessName) || partner.username)
      : (partner.businessName || "");
    const effectiveFirstName = approvalStatus === "approved"
      ? (partner.firstName || (existingApproval && existingApproval.firstName) || partner.username)
      : (partner.firstName || "");
    const effectiveLastName = partner.lastName || (existingApproval && existingApproval.lastName) || "";
    const effectiveWebsite = partner.website || (existingApproval && existingApproval.website) || "";
    const effectiveCountry = partner.country || (existingApproval && existingApproval.country) || "";
    const effectivePosition = partner.yourPosition || (existingApproval && existingApproval.position) || "";

    // Sync partner document status strictly with approvalStatus (never auto-approve or reset rejected)
    let needPartnerSave = false;
    if (approvalStatus === "approved" && !partner.isBlocked) {
      if (partner.accountStatus !== "active") { partner.accountStatus = "active"; needPartnerSave = true; }
      if (!partner.status) { partner.status = true; needPartnerSave = true; }
      if (!partner.businessName && effectiveBusinessName) { partner.businessName = effectiveBusinessName; needPartnerSave = true; }
      if (!partner.firstName && effectiveFirstName) { partner.firstName = effectiveFirstName; needPartnerSave = true; }
    } else if (approvalStatus === "rejected" || approvalStatus === "deactivated") {
      if (partner.accountStatus !== "inactive") { partner.accountStatus = "inactive"; needPartnerSave = true; }
      if (partner.status) { partner.status = false; needPartnerSave = true; }
    } else {
      if (partner.accountStatus !== "pending") { partner.accountStatus = "pending"; needPartnerSave = true; }
      if (partner.status) { partner.status = false; needPartnerSave = true; }
    }
    if (needPartnerSave) {
      await partner.save();
    }

    const profileCreated = Boolean(
      approvalStatus === "approved" ||
      hasRealProfile ||
      Boolean(effectiveBusinessName && effectiveBusinessName.trim() !== "" && (partner.street || partner.city || effectiveWebsite || effectiveFirstName || partner.phone || partner.phoneNumber))
    );

    const token = jwt.sign({ id: partner._id }, process.env.JWT_SECRET_KEY, { expiresIn: "1d" });

    // [OK] Fire-and-forget activity log — never blocks the login response
    await logEvent({
      role:        "partner",
      email:       partner.email,
      displayName: effectiveBusinessName || partner.username || email,
      partnerType: effectivePartnerType,
      eventType:   "login",
      title:       "Partner Logged In",
      desc:        `${effectiveBusinessName || partner.username || email} signed in to the portal`,
    }).catch(err => console.error("Partner login activity log error:", err));

    // Ensure partnerId exists on the partner document
    if (!partner.partnerId) {
      const pType = (effectivePartnerType || "GEN").slice(0, 4).toUpperCase();
      const shortId = String(partner._id).slice(-4).toUpperCase();
      partner.partnerId = `NVP-${pType}-${new Date().getFullYear()}-${shortId}`;
      await partner.save();
    }

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      mustChangePassword: partner.mustChangePassword === true || partner.mustChangePassword === "true",
      partner: {
        id:                 partner._id,
        _id:                partner._id,
        partnerId:          partner.partnerId,
        username:           partner.username,
        businessName:       effectiveBusinessName,
        firstName:          effectiveFirstName,
        lastName:           effectiveLastName,
        logo:               partner.logo || "",
        website:            effectiveWebsite,
        email:              partner.email,
        partnerType:        effectivePartnerType,
        type:               effectivePartnerType,
        phone:              partner.phone || partner.phoneNumber || "",
        phoneNumber:        partner.phone || partner.phoneNumber || "",
        country:            partner.country || "",
        city:               partner.city || "",
        state:              partner.state || "",
        street:             partner.street || "",
        pincode:            partner.pincode || "",
        yourPosition:       partner.yourPosition || "",
        description:        partner.description || "",
        creationSource:     partner.creationSource || (isInternal ? "admin_created" : "self_registered"),
        mustChangePassword: partner.mustChangePassword === true || partner.mustChangePassword === "true",
        accountStatus:      partner.accountStatus || "pending",
        profileCreated,
        approvalStatus,
        rejectionReason:    existingApproval?.reason || "",
        status:             approvalStatus === "approved",
      },
    });
  } catch (error) {
    console.error("Login Error:", error);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// FORGOT PASSWORD
// ─────────────────────────────────────────────────────────────────────────────
const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ success: false, message: "Email is required" });

    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');
    const partnerFound = await Partner.findOne({ email: emailRegex });

    if (!partnerFound) {
      return res.status(404).json({ success: false, message: "No partner account found with this email address" });
    }

    const OTP         = generateOTP();
    const currentTime = new Date();
    partnerFound.OTP            = OTP;
    partnerFound.OTPCreatedTime = currentTime;
    await partnerFound.save();

    const { subject: otpSubject, html: otpHtml } = getOtpEmailContent({
      type: "partner_forgot",
      otpCode: OTP,
      recipientName: partnerFound.username || partnerFound.businessName,
      expiresIn: "10 minutes",
    });

    sendNotificationMail(cleanEmail, otpSubject, otpHtml)
      .catch((err) => console.error("Mail failed:", err));

    const token = jwt.sign({ id: partnerFound._id }, process.env.JWT_SECRET_KEY, { expiresIn: 86400 });
    return res.status(200).json({ success: true, token, message: "OTP sent to your emailId" });
  } catch (error) {
    console.error("Partner forgotPassword Error:", error);
    return res.status(500).json({ success: false, message: "Failed to send reset code. Please try again." });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// SEND CONFIRMATION EMAIL
// ─────────────────────────────────────────────────────────────────────────────
const sendConfirmationEmail = async (req, res) => {
  try {
    const partnerFound = await Partner.findOne({ email: req.body.email });
    const token        = partnerFound.emailToken;
    const url          = `${process.env.HOST || "localhost:7000"}/api/auth/verification/${token}`;
    await sendConfirmationEmailFunction(url, partnerFound.email);
    return res.status(200).json({ success: true, message: "Confirmation email sent" });
  } catch (error) {
    console.log(error);
    return res.status(500).json({ message: "Something went wrong" });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// LOGOUT
// ─────────────────────────────────────────────────────────────────────────────
const logout = async (req, res) => {
  try {
    res.clearCookie("delivery-app-session-token");
    return res.status(200).json({ successful: true, message: "Partner logged out successfully" });
  } catch (error) {
    return res.status(500).json({ message: error });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// SEND RESET PASSWORD EMAIL
// ─────────────────────────────────────────────────────────────────────────────
const sendResetPasswordEmail = async (req, res) => {
  try {
    const partnerFound = await Partner.findOne({ email: req.body.email });
    if (!partnerFound)
      return res.status(422).json({ success: false, message: "No account linked to that email" });

    const token = jwt.sign(
      { id: partnerFound._id, expiration: Date.now() + 10 * 60 * 1000 },
      process.env.JWT_SECRET_KEY
    );
    const url = `${process.env.HOST || "localhost:3000"}/#/authentication/resetPassword/${token}`;
    await sendResetPasswordEmailFunction(url, req.body.email);
    return res.status(200).json({ success: true, message: "Reset password email sent" });
  } catch (err) {
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// RESET PASSWORD
// ─────────────────────────────────────────────────────────────────────────────
const resetPassword = async (req, res) => {
  try {
    const { newPassword, confirmPassword } = req.body;
    if (newPassword !== confirmPassword)
      return res.status(400).json({ success: false, message: "Passwords don't match" });
    if (newPassword.length < 5)
      return res.status(400).json({ success: false, message: "Password minimum length is 5" });

    const token = req.params.token;
    if (!token) return res.status(403).json({ success: false, message: "No token provided" });

    const decoded = jwt.verify(token, process.env.JWT_RESET_FORGOTTEN_PASSWORD_KEY);
    if (!decoded) return res.status(401).json({ message: "Invalid token" });
    if (Date.now() > decoded.expiration)
      return res.status(422).json({ success: false, message: "Time to reset password exceeded" });

    const partnerFound = await Partner.findById(decoded.id);
    if (!partnerFound) return res.status(404).json({ message: "User not found" });

    partnerFound.password = newPassword;
    await partnerFound.save();
    return res.status(200).json({ success: true, message: "Password updated successfully" });
  } catch (err) {
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// VERIFY OTP
// ─────────────────────────────────────────────────────────────────────────────
const verifyOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return res.status(400).json({ success: false, message: "Email and OTP are required" });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.toString().trim();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');
    const isForgotFlow = req.body.purpose === "forgot_password" || req.body.type === "forgot_password" || req.body.forReset === true;

    // 1. Check pending registration first (registration flow)
    const pending = getPendingRegistration(cleanEmail);
    if (pending && !isForgotFlow) {
      if (pending.otp.toString().trim() !== cleanOtp) {
        pending.attempts = (pending.attempts || 0) + 1;
        if (pending.attempts >= 5) {
          deletePendingRegistration(cleanEmail);
        }
        return res.status(400).json({ success: false, message: "Invalid OTP. Please enter the correct OTP." });
      }

      // Valid OTP! Create permanent partner in MongoDB now
      const passwordToUse = pending.password || req.body.password;
      const usernameToUse = pending.username || req.body.username || cleanEmail.split("@")[0];
      const partnerTypeToUse = pending.partnerType || req.body.partnerType || "Distributor";

      // Remove any leftover unverified records
      await Partner.deleteMany({ email: emailRegex, OTPverified: { $ne: true } });

      const newPartner = new Partner({
        username: usernameToUse,
        email: cleanEmail,
        password: passwordToUse,
        partnerType: partnerTypeToUse,
        OTPverified: true,
        status: false,
        accountStatus: "pending",
        creationSource: "self_registered",
        createdBy: "self_registered",
      });

      await newPartner.save();

      // Auto-generate unique partnerId
      const prefix = "NVP";
      const cleanUser = (usernameToUse || cleanEmail).replace(/[^a-zA-Z0-9]/g, "");
      const code = cleanUser.slice(0, 3).toUpperCase() || "GEN";
      const year = new Date().getFullYear();
      const shortId = newPartner._id.toString().slice(-6).toUpperCase();
      const partnerId = `${prefix}-${code}-${year}-${shortId}`;

      newPartner.partnerId = partnerId;
      await newPartner.save();

      // CREATE APPROVAL RECORD IN SUPER ADMIN APPROVALS
      await Approval.findOneAndUpdate(
        { email: emailRegex, role: "Partner" },
        {
          $setOnInsert: {
            role: "Partner",
            email: cleanEmail,
            firstName: usernameToUse,
            businessName: usernameToUse,
            type: partnerTypeToUse,
            country: "India",
            status: "pending",
            date: new Date().toLocaleDateString("en-US", {
              weekday: "short", month: "short", day: "numeric", year: "numeric",
            }),
          }
        },
        { upsert: true, new: true }
      ).catch(() => {});

      deletePendingRegistration(cleanEmail);

      const token = jwt.sign({ id: newPartner._id }, process.env.JWT_SECRET_KEY, { expiresIn: "1d" });

      return res.status(200).json({
        success: true,
        message: "OTP verified successfully",
        token,
        partner: {
          id: newPartner._id,
          partnerId: newPartner.partnerId,
          username: newPartner.username,
          email: newPartner.email,
          partnerType: newPartner.partnerType,
          status: false,
          accountStatus: "pending",
          approvalStatus: "pending",
        },
      });
    }

    // 2. Fallback: check existing partner in DB (e.g. forgot password or legacy)
    const partner = await Partner.findOne({ email: emailRegex });
    if (!partner) {
      return res.status(400).json({ success: false, message: "Partner not found or OTP expired" });
    }

    if (partner.isOTPExpired()) {
      return res.status(400).json({ success: false, message: "OTP expired. Please request a new verification code." });
    }

    if (!partner.OTP || partner.OTP.toString().trim() !== cleanOtp) {
      return res.status(400).json({ success: false, message: "Invalid OTP. Please enter the correct OTP." });
    }

    partner.OTPverified = true;

    if (isForgotFlow) {
      partner.resetOtpVerified = true;
      await partner.save();
      return res.status(200).json({
        success: true,
        message: "OTP verified successfully",
      });
    }

    const isInternalPartner = partner.creationSource === "admin_created";
    const existingApproval = await Approval.findOne({ email: emailRegex, role: "Partner" });
    let resolvedApprovalStatus = "pending";
    if (partner.isBlocked || partner.accountStatus === "inactive") {
      resolvedApprovalStatus = existingApproval?.status === "rejected" ? "rejected" : "deactivated";
    } else if (isInternalPartner) {
      resolvedApprovalStatus = "approved";
    } else if (existingApproval?.status) {
      resolvedApprovalStatus = existingApproval.status;
    } else if (partner.accountStatus === "active" && partner.status === true) {
      resolvedApprovalStatus = "approved";
    }

    partner.status = resolvedApprovalStatus === "approved";
    if (!partner.accountStatus || partner.accountStatus === "pending") {
      partner.accountStatus = resolvedApprovalStatus === "approved" ? "active" : (resolvedApprovalStatus === "rejected" || resolvedApprovalStatus === "deactivated" ? "inactive" : "pending");
    }
    partner.OTP = null;
    await partner.save();

    if (!isInternalPartner) {
      await Approval.findOneAndUpdate(
        { email: emailRegex, role: "Partner" },
        {
          $setOnInsert: {
            role: "Partner",
            email: partner.email,
            firstName: partner.firstName || partner.username || cleanEmail.split("@")[0],
            businessName: partner.businessName || partner.username || cleanEmail.split("@")[0],
            type: partner.partnerType || "Distributor",
            country: partner.country || "India",
            status: resolvedApprovalStatus === "approved" ? "approved" : "pending",
            date: new Date().toLocaleDateString("en-US", {
              weekday: "short", month: "short", day: "numeric", year: "numeric",
            }),
          }
        },
        { upsert: true, new: true }
      ).catch(() => {});
    }

    const token = jwt.sign({ id: partner._id }, process.env.JWT_SECRET_KEY, { expiresIn: "1d" });

    return res.status(200).json({
      success: true,
      message: "OTP verified successfully",
      token,
      partner: {
        id: partner._id,
        partnerId: partner.partnerId,
        username: partner.username,
        email: partner.email,
        partnerType: partner.partnerType,
        status: partner.status,
        accountStatus: partner.accountStatus,
        approvalStatus: resolvedApprovalStatus,
      },
    });
  } catch (error) {
    console.error("Error verifying OTP:", error);
    return res.status(500).json({ success: false, message: "Server error during OTP verification" });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// UPDATE PASSWORD
// ─────────────────────────────────────────────────────────────────────────────
const updatePassword = async (req, res) => {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword)
      return res.status(400).json({ success: false, message: "Email, OTP code, and new password are required" });

    if (newPassword.length < 10) {
      return res.status(400).json({ success: false, message: "Password must be at least 10 characters long" });
    }

    const cleanEmail = (email || "").trim();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');
    const partner = await Partner.findOne({ email: emailRegex });
    if (!partner) return res.status(404).json({ success: false, message: "Partner not found" });

    const cleanCode = (code || "").toString().trim();
    const isCodeMatch = partner.OTP && String(partner.OTP).trim() === cleanCode;

    if (!isCodeMatch && !partner.resetOtpVerified) {
      return res.status(400).json({ success: false, message: "Invalid OTP. Please enter the correct OTP." });
    }

    if (partner.isOTPExpired()) {
      return res.status(400).json({ success: false, message: "OTP expired. Please request a new verification code." });
    }

    partner.password = newPassword;
    partner.OTP      = null;
    partner.resetOtpVerified = false;
    await partner.save();
    return res.status(200).json({ success: true, message: "Password updated successfully" });
  } catch (err) {
    console.error("Error updating password:", err);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// GET ALL PARTNERS
// ─────────────────────────────────────────────────────────────────────────────
const getAllPartners = async (req, res) => {
  try {
    const partners = await Partner.find({}, { password: 0 });
    return res.status(200).json({ success: true, message: "Partners retrieved successfully", partners });
  } catch (error) {
    console.error("Error fetching partners:", error);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// UPDATE PARTNER PROFILE — logs "approval" event on first profile submission
// ─────────────────────────────────────────────────────────────────────────────
const updatePartnerProfile = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ success: false, message: "Email is required" });

    const cleanEmail = email.trim();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&")}$`, "i");
    const partner = await Partner.findOne({ email: emailRegex });
    if (!partner) return res.status(404).json({ success: false, message: "Partner not found" });

    const existingApprovalBefore = await Approval.findOne({ email: emailRegex, role: "Partner" });
    if (
      partner.isBlocked ||
      partner.accountStatus === "inactive" ||
      existingApprovalBefore?.status === "rejected" ||
      existingApprovalBefore?.status === "deactivated"
    ) {
      return res.status(403).json({
        success: false,
        code: existingApprovalBefore?.status === "rejected" ? "PARTNER_APPROVAL_REJECTED" : "PARTNER_ACCOUNT_DEACTIVATED",
        approvalStatus: existingApprovalBefore?.status || "deactivated",
        reason: existingApprovalBefore?.reason || "",
        message: "Your Partner account is rejected or deactivated and cannot be updated.",
      });
    }

    let logoData = req.body.logo;
    // Automatically sanitize oversized raw base64 strings (>200KB) to prevent DB bloat and Compass UI crashes
    if (logoData && typeof logoData === "string" && logoData.length > 200000) {
      console.warn(`[PartnersController] Base64 logo size (${logoData.length} chars) is too large for inline DB storage. Preserving existing logo.`);
      logoData = partner.logo || "";
    }

    let cleanPhone = req.body.phone !== undefined ? req.body.phone : req.body.phoneNumber;
    if (typeof cleanPhone === "string") {
      cleanPhone = cleanPhone.replace(/[^0-9\s\-()+]/g, "").trim();
    }

    if (req.body.firstName !== undefined) {
      const fNameVal = validatePersonName(req.body.firstName, "First name");
      if (!fNameVal.isValid) {
        return res.status(400).json({ success: false, message: fNameVal.message });
      }
      req.body.firstName = fNameVal.cleanName;
    }

    if (req.body.lastName !== undefined && req.body.lastName.trim() !== "") {
      const lNameVal = validatePersonName(req.body.lastName, "Last name");
      if (!lNameVal.isValid) {
        return res.status(400).json({ success: false, message: lNameVal.message });
      }
      req.body.lastName = lNameVal.cleanName;
    }

    if (req.body.businessName !== undefined && req.body.businessName.trim() !== "") {
      const bNameVal = validateBusinessName(req.body.businessName);
      if (!bNameVal.isValid) {
        return res.status(400).json({ success: false, message: bNameVal.message });
      }
      req.body.businessName = bNameVal.cleanName;
    }

    if (req.body.pincode !== undefined && req.body.pincode.trim() !== "") {
      const pinVal = validatePostalCode(req.body.pincode, req.body.country);
      if (!pinVal.isValid) {
        return res.status(400).json({ success: false, message: pinVal.message });
      }
      req.body.pincode = pinVal.cleanPostalCode;
    }

    const updatedFields = {
      firstName:    req.body.firstName,
      lastName:     req.body.lastName,
      businessName: req.body.businessName,
      phone:        cleanPhone,
      phoneNumber:  cleanPhone,
      logo:         logoData,
      street:       req.body.street,
      city:         req.body.city,
      state:        req.body.state,
      pincode:      req.body.pincode,
      country:      req.body.country,
      description:  req.body.description,
      website:      req.body.website,
      partnerType:  req.body.partnerType || req.body.type,
      yourPosition: req.body.yourPosition !== undefined ? req.body.yourPosition : req.body.position,
    };

    const isInternal = partner.creationSource === "admin_created";
    if (!isInternal && String(updatedFields.partnerType || "").trim().toLowerCase() === "internal") {
      delete updatedFields.partnerType;
    }
    delete updatedFields.creationSource;
    delete updatedFields.createdBy;
    delete updatedFields.accountStatus;
    delete updatedFields.status;
    delete updatedFields.isBlocked;

    Object.keys(updatedFields).forEach(
      (key) => updatedFields[key] === undefined && delete updatedFields[key]
    );

    const existingApproval = existingApprovalBefore || await Approval.findOne({ email: emailRegex, role: "Partner" });
    const targetStatus = isInternal
      ? "approved"
      : existingApproval?.status === "approved"
      ? "approved"
      : "pending";

    if (!isInternal && targetStatus !== "approved") {
      updatedFields.status = false;
      updatedFields.accountStatus = "pending";
    }

    await Partner.updateOne({ email: emailRegex }, { $set: updatedFields });

    const approvalUpdates = {
      businessName: updatedFields.businessName || partner.businessName || partner.username,
      firstName:    updatedFields.firstName    || partner.firstName    || partner.username,
      lastName:     updatedFields.lastName     !== undefined ? updatedFields.lastName : (partner.lastName || ""),
      website:      updatedFields.website      !== undefined ? updatedFields.website  : (partner.website || ""),
      position:     updatedFields.yourPosition !== undefined ? updatedFields.yourPosition : (partner.yourPosition || ""),
      country:      updatedFields.country      !== undefined ? updatedFields.country : (partner.country || ""),
      type:         updatedFields.partnerType  || updatedFields.type || partner.partnerType || "Distributor",
      phone:        cleanPhone                 !== undefined ? cleanPhone : (partner.phone || partner.phoneNumber || ""),
      phoneNumber:  cleanPhone                 !== undefined ? cleanPhone : (partner.phone || partner.phoneNumber || ""),
      city:         updatedFields.city         !== undefined ? updatedFields.city : (partner.city || ""),
      state:        updatedFields.state        !== undefined ? updatedFields.state : (partner.state || ""),
      pincode:      updatedFields.pincode      !== undefined ? updatedFields.pincode : (partner.pincode || ""),
      street:       updatedFields.street       !== undefined ? updatedFields.street : (partner.street || ""),
      description:  updatedFields.description  !== undefined ? updatedFields.description : (partner.description || ""),
    };

    Object.keys(approvalUpdates).forEach(
      (key) => approvalUpdates[key] === undefined && delete approvalUpdates[key]
    );

    if (!existingApproval) {
      await Approval.create({
        role:         "Partner",
        email:        partner.email,
        ...approvalUpdates,
        date:         new Date().toDateString(),
        status:       targetStatus,
      });

      // [OK] Log approval-submitted event
      await logEvent({
        role:        "partner",
        email:       partner.email,
        displayName: approvalUpdates.businessName || partner.businessName || partner.username,
        partnerType: approvalUpdates.type || partner.partnerType || "",
        eventType:   "approval",
        title:       "Approval request submitted",
        desc:        `${approvalUpdates.businessName || partner.businessName} submitted profile for admin review`,
      });
    } else {
      if (!isInternal && existingApproval.status !== "approved") {
        approvalUpdates.status = "pending";
      }
      await Approval.updateOne({ email: emailRegex, role: "Partner" }, { $set: approvalUpdates });
    }

    const freshPartner = await Partner.findOne({ email: emailRegex });
    res.status(200).json({
      success: true,
      message: "Profile updated successfully!",
      approvalStatus: targetStatus,
      profileCreated: true,
      data: freshPartner,
    });
  } catch (error) {
    console.error("Error updating partner profile:", error);
    res.status(500).json({ success: false, message: "Internal server error" });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// GET PARTNER BY EMAIL
// ─────────────────────────────────────────────────────────────────────────────
const getPartnerByEmail = async (req, res) => {
  try {
    const { email } = req.query;
    if (!email) return res.status(400).json({ success: false, message: "Email is required" });

    const cleanEmail = email.trim();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');
    const partner = await Partner.findOne({ email: emailRegex });
    if (!partner) return res.status(200).json({ success: false, message: "No profile found", data: null });

    const partnerObj = partner.toObject ? partner.toObject() : { ...partner };

    const approval = await Approval.findOne({
      email: emailRegex,
      role: "Partner",
    });

    const isInternal = partner.creationSource === "admin_created";
    let approvalStatus = "pending";
    if (partner.isBlocked || partner.accountStatus === "inactive") {
      approvalStatus = approval?.status === "rejected" ? "rejected" : "deactivated";
    } else if (isInternal) {
      approvalStatus = "approved";
    } else if (approval && approval.status) {
      approvalStatus = approval.status;
    } else if (partner.accountStatus === "active" && partner.status === true) {
      approvalStatus = "approved";
    } else {
      approvalStatus = "pending";
    }

    const isApproved = approvalStatus === "approved";

    const hasRealProfile = Boolean(
      partner.businessName &&
      partner.businessName.trim() !== "" &&
      Boolean(partner.firstName || partner.city || partner.street || partner.website || partner.phone || partner.phoneNumber)
    );

    // Sync fields from Approval only when profile was actually submitted or already approved
    if (approval && (isApproved || hasRealProfile)) {
      if (!partnerObj.businessName && approval.businessName) partnerObj.businessName = approval.businessName;
      if (!partnerObj.firstName && approval.firstName) partnerObj.firstName = approval.firstName;
      if (!partnerObj.lastName && approval.lastName) partnerObj.lastName = approval.lastName;
      if (!partnerObj.website && approval.website) partnerObj.website = approval.website;
      if (!partnerObj.country && approval.country) partnerObj.country = approval.country;
      if (!partnerObj.yourPosition && approval.position) partnerObj.yourPosition = approval.position;
      if (!partnerObj.partnerType && approval.type) partnerObj.partnerType = approval.type;
      if (!partnerObj.type && approval.type) partnerObj.type = approval.type;
      if (!partnerObj.phone && (approval.phone || approval.phoneNumber)) partnerObj.phone = approval.phone || approval.phoneNumber;
      if (!partnerObj.phoneNumber && (approval.phone || approval.phoneNumber)) partnerObj.phoneNumber = approval.phone || approval.phoneNumber;
      if (!partnerObj.street && approval.street) partnerObj.street = approval.street;
      if (!partnerObj.city && approval.city) partnerObj.city = approval.city;
      if (!partnerObj.state && approval.state) partnerObj.state = approval.state;
      if (!partnerObj.pincode && approval.pincode) partnerObj.pincode = approval.pincode;
      if (!partnerObj.description && approval.description) partnerObj.description = approval.description;
    }

    if (isApproved) {
      if (!partnerObj.businessName) {
        partnerObj.businessName = partnerObj.username || cleanEmail.split("@")[0];
      }
      if (!partnerObj.firstName) {
        partnerObj.firstName = partnerObj.username || cleanEmail.split("@")[0];
      }
    }
    partnerObj.type = partnerObj.type || partnerObj.partnerType || "Distributor";
    partnerObj.partnerType = partnerObj.partnerType || partnerObj.type || "Distributor";
    partnerObj.yourPosition = partnerObj.yourPosition || partnerObj.position || "";
    partnerObj.position = partnerObj.yourPosition;
    partnerObj.phone = partnerObj.phone || partnerObj.phoneNumber || "";
    partnerObj.phoneNumber = partnerObj.phone;
    partnerObj.country = partnerObj.country || (isApproved ? "India" : "");
    partnerObj.street = partnerObj.street || "";
    partnerObj.city = partnerObj.city || "";
    partnerObj.state = partnerObj.state || "";
    partnerObj.pincode = partnerObj.pincode || "";
    partnerObj.description = partnerObj.description || "";
    partnerObj.approvalStatus = approvalStatus;
    partnerObj.rejectionReason = approval?.reason || "";

    // Auto-sync back to MongoDB Partner document if approved so fields are permanently populated
    if (isApproved && !partner.isBlocked) {
      Partner.updateOne(
        { _id: partner._id },
        {
          $set: {
            businessName: partnerObj.businessName,
            firstName: partnerObj.firstName,
            lastName: partnerObj.lastName || "",
            website: partnerObj.website || "",
            country: partnerObj.country || "India",
            yourPosition: partnerObj.yourPosition || "",
            partnerType: partnerObj.partnerType || partnerObj.type || "Distributor",
            phone: partnerObj.phone || "",
            phoneNumber: partnerObj.phoneNumber || "",
            street: partnerObj.street || "",
            city: partnerObj.city || "",
            state: partnerObj.state || "",
            pincode: partnerObj.pincode || "",
            description: partnerObj.description || "",
            status: true,
            accountStatus: "active",
            isBlocked: false,
          }
        }
      ).catch(() => {});
    }

    const hasProfile = Boolean(isApproved || hasRealProfile);

    return res.status(200).json({
      success: true,
      profileIncomplete: !hasProfile,
      approvalStatus,
      data: partnerObj,
    });
  } catch (error) {
    console.error("Error fetching partner:", error);
    res.status(500).json({ success: false, message: "Internal Server Error" });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// GET PARTNER PROFILE PIC
// ─────────────────────────────────────────────────────────────────────────────
const getPartnerProfilePic = async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ status: false, message: "Email is required" });

  try {
    const partner = await Partner.findOne({ email });
    if (!partner || !partner.logo)
      return res.status(404).json({ status: false, message: "Partner logo not found" });

    res.json({ status: true, profilePic: partner.logo });
  } catch (error) {
    console.error("Error fetching partner logo:", error);
    res.status(500).json({ status: false, message: "Server Error" });
  }
};


// ─────────────────────────────────────────────────────────────────────────────
// INTERNAL PARTNERS MANAGEMENT (SUPER ADMIN CONTROLLED)
// ─────────────────────────────────────────────────────────────────────────────

// CREATE INTERNAL PARTNER
const createInternalPartner = async (req, res) => {
  try {
    const {
      partnerName,
      organizationName,
      contactPerson,
      lastName,
      email,
      phone,
      category,
      website,
      yourPosition,
      street,
      city,
      state,
      pincode,
      country,
      description,
      tempPassword,
      accountStatus,
    } = req.body;

    if (!partnerName || !email || !contactPerson || !tempPassword) {
      return res.status(400).json({
        success: false,
        message: "Partner name, contact person, email, and temporary password are required",
      });
    }

    const contactVal = validatePersonName(contactPerson, "First name");
    if (!contactVal.isValid) {
      return res.status(400).json({ success: false, message: contactVal.message });
    }

    if (lastName && lastName.trim() !== "") {
      const lastVal = validatePersonName(lastName, "Last name");
      if (!lastVal.isValid) {
        return res.status(400).json({ success: false, message: lastVal.message });
      }
    }

    const cleanEmail = email.toLowerCase().trim();
    const existingPartner = await Partner.findOne({ email: cleanEmail });
    if (existingPartner) {
      return res.status(400).json({ success: false, message: "A partner with this email already exists" });
    }

    // Auto-generate partnerId
    const prefix = "NVP";
    const cleanUser = (partnerName || cleanEmail).replace(/[^a-zA-Z0-9]/g, "");
    const code = cleanUser.slice(0, 3).toUpperCase() || "INT";
    const year = new Date().getFullYear();
    const tempObjId = new mongoose.Types.ObjectId();
    const shortId = tempObjId.toString().slice(-6).toUpperCase();
    const partnerId = `${prefix}-${code}-${year}-${shortId}`;

    const newPartner = new Partner({
      _id: tempObjId,
      partnerId,
      username: partnerName,
      businessName: organizationName || partnerName || "Naaviverse Internal",
      firstName: contactPerson,
      lastName: lastName || "",
      email: cleanEmail,
      password: tempPassword, // pre-save hook will hash password!
      phone: phone || "",
      phoneNumber: phone || "",
      type: category || "Education & Learning",
      partnerType: category || "Education & Learning",
      website: website || "",
      yourPosition: yourPosition || "Internal Partner",
      street: street || "",
      city: city || "",
      state: state || "",
      pincode: pincode || "",
      country: country || "India",
      creationSource: "admin_created",
      mustChangePassword: true, // ALWAYS true upon admin creation
      accountStatus: accountStatus || "active",
      isBlocked: accountStatus === "inactive",
      OTPverified: true,
      status: true, // Auto-approved for internal partners!
      createdBy: "Super Admin",
      description: description || "Internal partner account.",
    });

    await newPartner.save();

    // Also auto-create approved record in Approval collection so internal partners bypass approval check
    await Approval.create({
      role: "Partner",
      businessName: newPartner.businessName,
      type: newPartner.partnerType,
      email: cleanEmail,
      firstName: contactPerson,
      date: new Date().toDateString(),
      status: "approved",
    }).catch(err => console.log("Approval record auto-creation notice:", err.message));

    // Log activity
    await logEvent({
      role: "admin",
      email: "admin@naaviverse.com",
      displayName: "Super Admin",
      eventType: "partner_creation",
      title: "Internal Partner Created",
      desc: `Super Admin created internal partner: ${partnerName} (${cleanEmail})`,
    }).catch(() => {});

    // Send Welcome Email with Login Credentials (with Naaviverse Logo Header)
    const mailBody = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>Welcome to Naaviverse Partner Network!</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8F9FB; font-family: 'Poppins', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F8F9FB; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 520px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 18px rgba(0, 0, 0, 0.05); border: 1px solid #EAE6DF;">
          
          <!-- LIGHT HEADER WITH LOGO -->
          <tr>
            <td style="background-color: #ffffff; padding: 24px 24px 16px; text-align: center; border-bottom: 1px solid #EBE5D8;">
              <img src="cid:naavi_logo" alt="Naaviverse" style="max-height: 44px; width: auto; max-width: 210px; display: block; margin: 0 auto 6px auto;" />
              <div style="color: #64748B; font-size: 10px; font-weight: 700; letter-spacing: 2.5px; text-transform: uppercase;">
                PARTNER NETWORK
              </div>
            </td>
          </tr>

          <!-- BODY CONTAINER -->
          <tr>
            <td style="padding: 28px 28px 20px; background-color: #ffffff;">
              <div style="display: inline-block; background-color: #E6F7F5; border-radius: 20px; padding: 5px 14px; margin-bottom: 14px;">
                <span style="color: #0D6E63; font-size: 12px; font-weight: 700; letter-spacing: 0.5px;">WELCOME TO THE NETWORK</span>
              </div>

              <h1 style="margin: 0 0 12px 0; color: #0A192F; font-family: 'Poppins', sans-serif; font-size: 22px; font-weight: 700; line-height: 1.25;">
                Welcome to Naaviverse Partner Network
              </h1>

              <p style="margin: 0 0 14px 0; color: #4A5568; font-size: 13.5px; line-height: 1.55;">
                Dear <strong>${contactPerson}</strong>,
              </p>
              <p style="margin: 0 0 20px 0; color: #4A5568; font-size: 13.5px; line-height: 1.55;">
                An internal partner account has been created for <strong>${partnerName}</strong> (${organizationName || "Naaviverse Internal"}). Below are your initial login credentials:
              </p>

              <div style="background-color: #F7F4EE; border: 1px solid #EBE5D8; border-left: 4px solid #0D6E63; border-radius: 8px; padding: 18px 20px; margin-bottom: 22px;">
                <div style="color: #8C8275; font-size: 10px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; margin-bottom: 10px;">
                  YOUR ACCOUNT CREDENTIALS
                </div>
                <p style="margin: 6px 0; font-size: 14px; color: #1E293B;">
                  <strong>Login Email:</strong> ${cleanEmail}
                </p>
                <p style="margin: 6px 0; font-size: 14px; color: #1E293B;">
                  <strong>Temporary Password:</strong> <span style="background: #E2E8F0; padding: 4px 10px; border-radius: 4px; font-family: monospace; font-size: 14px; font-weight: bold; color: #B45309; letter-spacing: 1px;">${tempPassword}</span>
                </p>
                <p style="margin: 10px 0 0 0; font-size: 11.5px; color: #64748B;">
                  * Note: You will be prompted to update this password when you first log in.
                </p>
              </div>

              <div style="text-align: center; margin: 24px 0 10px;">
                <a href="${process.env.PARTNER_LOGIN_URL || "http://localhost:3000/login?type=partner"}" style="background-color: #06152B; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 13.5px; display: inline-block;">
                  Log In to Partner Portal
                </a>
              </div>
            </td>
          </tr>

          <!-- BOTTOM FOOTER -->
          <tr>
            <td style="background-color: #F7F4EE; padding: 16px 20px; text-align: center; border-top: 1px solid #EBE5D8;">
              <p style="margin: 0 0 4px 0; color: #8C8275; font-size: 11.5px; font-weight: 600;">
                Naaviverse Partner Platform
              </p>
              <p style="margin: 0; color: #94A3B8; font-size: 11px;">
                This is an automated invitation email from Naaviverse Super Admin.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    await sendNotificationMail(
      cleanEmail,
      "Welcome to Naaviverse — Your Partner Account Credentials",
      mailBody
    ).catch((err) => console.error("Internal Partner email delivery error:", err.message));

    return res.status(201).json({
      success: true,
      message: `Internal Partner "${partnerName}" created successfully`,
      data: {
        id: newPartner._id,
        partnerId: newPartner.partnerId,
        partnerName: newPartner.username,
        organizationName: newPartner.businessName,
        contactPerson: newPartner.firstName,
        firstName: newPartner.firstName,
        lastName: newPartner.lastName,
        email: newPartner.email,
        phone: newPartner.phone || newPartner.phoneNumber || "—",
        category: newPartner.partnerType,
        website: newPartner.website,
        yourPosition: newPartner.yourPosition,
        street: newPartner.street,
        city: newPartner.city,
        state: newPartner.state,
        pincode: newPartner.pincode,
        country: newPartner.country,
        description: newPartner.description,
        partnerType: "internal",
        creationSource: newPartner.creationSource,
        accountStatus: newPartner.accountStatus,
        mustChangePassword: newPartner.mustChangePassword,
        createdBy: newPartner.createdBy,
        createdAt: newPartner.createdAt ? new Date(newPartner.createdAt).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
        lastLogin: "Never",
        totalOfferings: 0,
        totalRevenue: "₹0",
      },
    });
  } catch (error) {
    console.error("createInternalPartner Error:", error);
    return res.status(500).json({ success: false, message: "Error creating internal partner", error: error.message });
  }
};

// GET ALL INTERNAL PARTNERS
const getAllInternalPartners = async (req, res) => {
  try {
    const internalPartners = await Partner.find({
      $or: [
        { creationSource: "admin_created" },
        { partnerType: /^internal$/i }
      ]
    }).sort({ createdAt: -1 }).lean();

    const formatted = internalPartners.map(p => ({
      id: p._id,
      partnerId: p.partnerId,
      partnerName: p.username || p.businessName || "Unnamed Partner",
      organizationName: p.businessName || "Naaviverse Internal",
      contactPerson: p.firstName || p.username || "—",
      firstName: p.firstName || "",
      lastName: p.lastName || "",
      email: p.email,
      phone: p.phone || p.phoneNumber || p.contactNumber || p.mobile || "—",
      category: p.partnerType || "Education & Learning",
      website: p.website || "",
      yourPosition: p.yourPosition || "",
      street: p.street || "",
      city: p.city || "",
      state: p.state || "",
      pincode: p.pincode || "",
      country: p.country || "India",
      description: p.description || "",
      partnerType: "internal",
      creationSource: p.creationSource || "admin_created",
      accountStatus: p.isBlocked ? "inactive" : (p.accountStatus || "active"),
      mustChangePassword: !!p.mustChangePassword,
      createdBy: p.createdBy || "Super Admin",
      createdAt: p.createdAt ? new Date(p.createdAt).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
      lastLogin: p.updatedAt ? new Date(p.updatedAt).toLocaleString() : "Never",
      totalOfferings: 0,
      totalRevenue: "₹0",
    }));

    return res.status(200).json({ success: true, count: formatted.length, data: formatted });
  } catch (error) {
    console.error("getAllInternalPartners Error:", error);
    return res.status(500).json({ success: false, message: "Error fetching internal partners" });
  }
};

// UPDATE INTERNAL PARTNER
const updateInternalPartner = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      partnerName,
      organizationName,
      contactPerson,
      lastName,
      phone,
      category,
      website,
      yourPosition,
      street,
      city,
      state,
      pincode,
      country,
      description,
      accountStatus,
      mustChangePassword,
    } = req.body;

    const partner = await Partner.findById(id);
    if (!partner) {
      return res.status(404).json({ success: false, message: "Internal Partner not found" });
    }

    if (partnerName) partner.username = partnerName;
    if (organizationName) partner.businessName = organizationName;
    if (contactPerson) {
      const contactVal = validatePersonName(contactPerson, "First name");
      if (!contactVal.isValid) {
        return res.status(400).json({ success: false, message: contactVal.message });
      }
      partner.firstName = contactVal.cleanName;
    }
    if (lastName !== undefined && lastName.trim() !== "") {
      const lastVal = validatePersonName(lastName, "Last name");
      if (!lastVal.isValid) {
        return res.status(400).json({ success: false, message: lastVal.message });
      }
      partner.lastName = lastVal.cleanName;
    }
    if (phone !== undefined) {
      partner.phone = phone;
      partner.phoneNumber = phone;
    }
    if (category) partner.partnerType = category;
    if (website !== undefined) partner.website = website;
    if (yourPosition !== undefined) partner.yourPosition = yourPosition;
    if (street !== undefined) partner.street = street;
    if (city !== undefined) partner.city = city;
    if (state !== undefined) partner.state = state;
    if (pincode !== undefined) partner.pincode = pincode;
    if (country !== undefined) partner.country = country;
    if (description !== undefined) partner.description = description;
    if (accountStatus) {
      partner.accountStatus = accountStatus;
      partner.isBlocked = (accountStatus === "inactive");
      partner.status = (accountStatus === "active");
      if (accountStatus === "active") {
        partner.OTPverified = true;
      }

      const pEmail = (partner.email || "").trim();
      await Approval.findOneAndUpdate(
        { email: { $regex: new RegExp("^" + pEmail + "$", "i") } },
        {
          $set: {
            status: accountStatus === "active" ? "approved" : "deactivated",
            role: "Partner",
            email: partner.email,
            businessName: partner.businessName || partner.username,
            type: partner.partnerType || "Education & Learning",
            firstName: partner.firstName || partner.username,
          }
        },
        { upsert: true, new: true }
      ).catch(err => console.log("Approval sync notice:", err.message));
    }
    if (mustChangePassword !== undefined) partner.mustChangePassword = mustChangePassword;

    await partner.save();

    return res.status(200).json({
      success: true,
      message: "Internal Partner updated successfully",
      data: {
        id: partner._id,
        partnerId: partner.partnerId,
        partnerName: partner.username,
        organizationName: partner.businessName,
        contactPerson: partner.firstName,
        firstName: partner.firstName,
        lastName: partner.lastName,
        email: partner.email,
        phone: partner.phone || partner.phoneNumber || "—",
        category: partner.partnerType,
        website: partner.website,
        yourPosition: partner.yourPosition,
        street: partner.street,
        city: partner.city,
        state: partner.state,
        pincode: partner.pincode,
        country: partner.country,
        description: partner.description,
        partnerType: "internal",
        creationSource: partner.creationSource || "admin_created",
        accountStatus: partner.isBlocked ? "inactive" : (partner.accountStatus || "active"),
        mustChangePassword: partner.mustChangePassword,
        createdBy: partner.createdBy || "Super Admin",
        createdAt: partner.createdAt ? new Date(partner.createdAt).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
      }
    });
  } catch (error) {
    console.error("updateInternalPartner Error:", error);
    return res.status(500).json({ success: false, message: "Error updating internal partner" });
  }
};

// TOGGLE PARTNER STATUS (active / inactive)
const toggleInternalPartnerStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const partner = await Partner.findById(id);
    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner not found" });
    }

    const currentStatus = partner.isBlocked ? "inactive" : (partner.accountStatus || "active");
    const newStatus = currentStatus === "active" ? "inactive" : "active";
    partner.accountStatus = newStatus;
    partner.isBlocked = (newStatus === "inactive");
    partner.status = (newStatus === "active");
    if (newStatus === "active") {
      partner.OTPverified = true;
    }

    await partner.save();

    const pEmail = (partner.email || "").trim();
    await Approval.findOneAndUpdate(
      { email: { $regex: new RegExp("^" + pEmail + "$", "i") } },
      {
        $set: {
          status: newStatus === "active" ? "approved" : "deactivated",
          role: "Partner",
          email: partner.email,
          businessName: partner.businessName || partner.username,
          type: partner.partnerType || "Education & Learning",
          firstName: partner.firstName || partner.username,
        }
      },
      { upsert: true, new: true }
    ).catch(err => console.log("Approval sync notice:", err.message));

    return res.status(200).json({
      success: true,
      message: `Partner status changed to ${newStatus}`,
      accountStatus: newStatus,
    });
  } catch (error) {
    console.error("toggleInternalPartnerStatus Error:", error);
    return res.status(500).json({ success: false, message: "Error toggling status" });
  }
};

// RESET PARTNER PASSWORD
const resetInternalPartnerPassword = async (req, res) => {
  try {
    const { partnerId, newTempPassword } = req.body;
    if (!partnerId || !newTempPassword) {
      return res.status(400).json({ success: false, message: "partnerId and newTempPassword are required" });
    }

    const partner = await Partner.findOne({
      $or: [
        { _id: mongoose.Types.ObjectId.isValid(partnerId) ? partnerId : null },
        { email: typeof partnerId === "string" ? { $regex: new RegExp("^" + partnerId.trim() + "$", "i") } : partnerId }
      ]
    });

    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner not found" });
    }

    partner.password = newTempPassword; // pre-save hook will hash password!
    partner.mustChangePassword = true;
    partner.accountStatus = "active";
    partner.isBlocked = false;
    partner.status = true;
    partner.OTPverified = true;
    await partner.save();

    const pEmail = (partner.email || "").trim();
    await Approval.findOneAndUpdate(
      { email: { $regex: new RegExp("^" + pEmail + "$", "i") } },
      { $set: { status: "approved" } }
    ).catch(err => console.log("Approval sync notice:", err.message));

    // Send Password Reset Email with Naaviverse Logo Header
    const resetMailBody = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>Password Reset — Naaviverse Partner Account</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8F9FB; font-family: 'Poppins', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F8F9FB; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 520px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 18px rgba(0, 0, 0, 0.05); border: 1px solid #EAE6DF;">
          
          <!-- LIGHT HEADER WITH LOGO -->
          <tr>
            <td style="background-color: #ffffff; padding: 24px 24px 16px; text-align: center; border-bottom: 1px solid #EBE5D8;">
              <img src="cid:naavi_logo" alt="Naaviverse" style="max-height: 44px; width: auto; max-width: 210px; display: block; margin: 0 auto 6px auto;" />
              <div style="color: #64748B; font-size: 10px; font-weight: 700; letter-spacing: 2.5px; text-transform: uppercase;">
                PARTNER NETWORK
              </div>
            </td>
          </tr>

          <!-- BODY CONTAINER -->
          <tr>
            <td style="padding: 28px 28px 20px; background-color: #ffffff;">
              <div style="display: inline-block; background-color: #FEF3C7; border-radius: 20px; padding: 5px 14px; margin-bottom: 14px;">
                <span style="color: #B45309; font-size: 12px; font-weight: 700; letter-spacing: 0.5px;">PASSWORD RESET</span>
              </div>

              <h1 style="margin: 0 0 12px 0; color: #0A192F; font-family: 'Poppins', sans-serif; font-size: 22px; font-weight: 700; line-height: 1.25;">
                Password Reset — Partner Credentials
              </h1>

              <p style="margin: 0 0 14px 0; color: #4A5568; font-size: 13.5px; line-height: 1.55;">
                Dear <strong>${partner.firstName || partner.username || "Partner"}</strong>,
              </p>
              <p style="margin: 0 0 20px 0; color: #4A5568; font-size: 13.5px; line-height: 1.55;">
                Your password for internal partner account <strong>${partner.username || partner.businessName}</strong> has been reset by the Super Admin. Please use the temporary credentials below to sign in:
              </p>

              <div style="background-color: #F7F4EE; border: 1px solid #EBE5D8; border-left: 4px solid #0D6E63; border-radius: 8px; padding: 18px 20px; margin-bottom: 22px;">
                <div style="color: #8C8275; font-size: 10px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; margin-bottom: 10px;">
                  NEW TEMPORARY CREDENTIALS
                </div>
                <p style="margin: 6px 0; font-size: 14px; color: #1E293B;">
                  <strong>Login Email:</strong> ${partner.email}
                </p>
                <p style="margin: 6px 0; font-size: 14px; color: #1E293B;">
                  <strong>Temporary Password:</strong> <span style="background: #E2E8F0; padding: 4px 10px; border-radius: 4px; font-family: monospace; font-size: 14px; font-weight: bold; color: #B45309; letter-spacing: 1px;">${newTempPassword}</span>
                </p>
                <p style="margin: 10px 0 0 0; font-size: 11.5px; color: #64748B;">
                  * Note: You will be required to update this temporary password upon login.
                </p>
              </div>

              <div style="text-align: center; margin: 24px 0 10px;">
                <a href="${process.env.PARTNER_LOGIN_URL || "http://localhost:3000/login?type=partner"}" style="background-color: #06152B; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 700; font-size: 13.5px; display: inline-block;">
                  Log In to Partner Portal
                </a>
              </div>
            </td>
          </tr>

          <!-- BOTTOM FOOTER -->
          <tr>
            <td style="background-color: #F7F4EE; padding: 16px 20px; text-align: center; border-top: 1px solid #EBE5D8;">
              <p style="margin: 0 0 4px 0; color: #8C8275; font-size: 11.5px; font-weight: 600;">
                Naaviverse Partner Platform
              </p>
              <p style="margin: 0; color: #94A3B8; font-size: 11px;">
                This is an automated notification from Naaviverse Super Admin.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    await sendNotificationMail(
      partner.email,
      "Password Reset Notice — Naaviverse Partner Credentials",
      resetMailBody
    ).catch((err) => console.error("Password reset email delivery error:", err.message));

    return res.status(200).json({
      success: true,
      message: `Password reset successfully for ${partner.username || partner.email}`,
    });
  } catch (error) {
    console.error("resetInternalPartnerPassword Error:", error);
    return res.status(500).json({ success: false, message: "Error resetting password" });
  }
};

// CHANGE PARTNER PASSWORD
const changePartnerPassword = async (req, res) => {
  try {
    const { email, oldPassword, newPassword } = req.body;
    if (!email || !newPassword) {
      return res.status(400).json({ success: false, message: "Email and new password are required" });
    }

    const partner = await Partner.findOne({ email: email.toLowerCase() });
    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner not found" });
    }

    if (oldPassword) {
      const isMatch = await partner.matchPassword(oldPassword);
      if (!isMatch) {
        return res.status(400).json({ success: false, message: "Current password is incorrect" });
      }
    } else if (!partner.mustChangePassword) {
      return res.status(400).json({ success: false, message: "Current password is required" });
    }

    partner.password = newPassword; // pre-save hook will hash it!
    partner.mustChangePassword = false;
    partner.accountStatus = "active";
    partner.isBlocked = false;
    partner.status = true;
    partner.OTPverified = true;
    await partner.save();

    return res.status(200).json({ success: true, message: "Password updated successfully!" });
  } catch (error) {
    console.error("changePartnerPassword Error:", error);
    return res.status(500).json({ success: false, message: "Error updating password" });
  }
};


module.exports = {
  signUp,
  forgotPassword,
  login,
  sendConfirmationEmail,
  sendResetPasswordEmail,
  resetPassword,
  logout,
  verifyOtp,
  updatePassword,
  getAllPartners,
  updatePartnerProfile,
  getPartnerByEmail,
  getPartnerProfilePic,
  createInternalPartner,
  getAllInternalPartners,
  updateInternalPartner,
  toggleInternalPartnerStatus,
  resetInternalPartnerPassword,
  changePartnerPassword,
};

