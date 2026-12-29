const mongoose = require("mongoose");
const User = require("../models/UsersModel");
const Partner = require("../models/PartnerModel");
const Approval = require("../models/ApprovalModel");
require("dotenv").config({ path: ".env" });
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const UserPath = require("../models/UserPathsModel"); // <- ADD THIS
const VaultTransaction = require("../models/VaultTransactionModel");
const BASE_URL = process.env.REACT_APP_API_BASE_URL;
const {
  generateOTP,
  sendOTP,
  sendNotificationMail,
  setPendingRegistration,
  getPendingRegistration,
  deletePendingRegistration,
} = require("../middlewares/verifySignUp");
const { getOtpEmailContent } = require("../utils/otpEmailTemplate");
const { validateEmail } = require("../utils/emailValidator");

// ── Activity logger (non-blocking — never breaks login if it fails) ───────────
const { logActivityInternal } = require("./ActivityController");

const signUp = async (req, res) => {
  try {
    const { email, username, password } = req.body;

    if (!email || !username || !password) {
      return res.status(400).json({ success: false, message: "All fields are required" });
    }

    const cleanEmail = email.trim().toLowerCase();
    const emailVal = validateEmail(cleanEmail);
    if (!emailVal.isValid) {
      return res.status(400).json({ success: false, message: emailVal.message });
    }
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');

    // Check if verified user exists
    const existingUser = await User.findOne({ email: emailRegex, OTPverified: true });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        code: "ALREADY_REGISTERED",
        registeredRole: "User",
        message: "This email is already registered as a User account."
      });
    }

    const existingPartner = await Partner.findOne({ email: emailRegex, OTPverified: true });
    if (existingPartner) {
      return res.status(400).json({
        success: false,
        code: "REGISTERED_AS_PARTNER",
        registeredRole: "Partner",
        message: "This email is already registered as a Partner account."
      });
    }

    const cleanUser = username.trim();
    const cleanUserLower = cleanUser.toLowerCase();

    // Check if verified user exists with this username
    const existingUsername = await User.findOne({ usernameLower: cleanUserLower, OTPverified: true });
    if (existingUsername) {
      return res.status(400).json({
        success: false,
        code: "USERNAME_TAKEN",
        message: "This username is already taken. Please choose another username."
      });
    }

    // Clean up any old unverified user record with this email or username in MongoDB if one existed from before
    await User.deleteMany({
      $or: [
        { email: emailRegex, OTPverified: { $ne: true } },
        { usernameLower: cleanUserLower, OTPverified: { $ne: true } }
      ]
    });

    const OTP = generateOTP();

    // Store in-memory pending registration ONLY — DO NOT persist to MongoDB until OTP is verified!
    setPendingRegistration(cleanEmail, {
      username: cleanUser,
      email: cleanEmail,
      password,
      role: "user",
      otp: OTP,
    });

    const { subject: otpSubject, html: otpHtml } = getOtpEmailContent({
      type: "user_signup",
      otpCode: OTP,
      recipientName: username,
      expiresIn: "10 minutes",
    });

    sendNotificationMail(cleanEmail, otpSubject, otpHtml)
      .catch((err) => console.error("Mail failed:", err));

    return res.status(200).json({
      success: true,
      otpSent: true,
      message: "OTP sent successfully",
      otp: OTP,
    });
  } catch (err) {
    console.error("SignUp error:", err);
    return res.status(500).json({ success: false, message: "Signup failed" });
  }
};

const checkEmailDuplicate = async (req, res) => {
  try {
    const email = req.body?.email || req.query?.email;
    if (!email) return res.status(400).json({ success: false, message: "Email is required" });

    const cleanEmail = email.toLowerCase().trim();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

    const user = await User.findOne({ email: emailRegex, OTPverified: true });
    const partner = await Partner.findOne({ email: emailRegex, OTPverified: true });

    if (user && partner) {
      return res.status(200).json({
        exists: true,
        count: 2,
        registeredRole: "Both",
        message: "This email is registered as both a User and a Partner account."
      });
    }

    if (user) {
      return res.status(200).json({
        exists: true,
        count: 1,
        registeredRole: "User",
        message: "This email is already registered as a User account."
      });
    }

    if (partner) {
      return res.status(200).json({
        exists: true,
        count: 1,
        registeredRole: "Partner",
        message: "This email is already registered as a Partner account."
      });
    }

    return res.status(200).json({
      exists: false,
      count: 0,
      registeredRole: null,
      message: "Email is available"
    });
  } catch (error) {
    console.error("Error checking email:", error);
    res.status(500).json({ success: false, message: "Something went wrong, email check failed" });
  }
};

const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ success: false, message: "Email is required" });

    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');
    const userFound = await User.findOne({ email: emailRegex });
    if (!userFound) {
      return res.status(404).json({ success: false, message: "No user account found with this email address" });
    }

    const OTP = generateOTP();
    userFound.OTP = OTP;
    userFound.OTPCreatedTime = new Date();
    await userFound.save();

    const { subject: otpSubject, html: otpHtml } = getOtpEmailContent({
      type: "user_forgot",
      otpCode: OTP,
      recipientName: userFound.username,
      expiresIn: "10 minutes",
    });

    await sendNotificationMail(cleanEmail, otpSubject, otpHtml);

    const token = jwt.sign({ id: userFound._id }, process.env.JWT_SECRET_KEY, { expiresIn: 86400 });
    return res.status(200).json({ success: true, token, message: "OTP sent successfully to your email address" });
  } catch (err) {
    console.error("Forgot password error:", err);
    return res.status(500).json({ success: false, message: "Something went wrong while sending the OTP" });
  }
};

const sendConfirmationEmail = async (req, res) => {
  try {
    const userFound = await User.findOne({ email: req.body.email });
    if (!userFound) return res.status(404).json({ message: "User not found" });

    const url = `${BASE_URL}/api/auth/verification/${userFound._id}`;

    await sendNotificationMail(
      userFound.email,
      "Naavi Account Confirmation",
      `Dear ${userFound.username || "User"},<br>Please confirm your account:<br><a href="${url}">${url}</a>`
    );

    return res.status(200).json({ success: true, message: "Account confirmation email has been sent successfully" });
  } catch (error) {
    console.error("sendConfirmationEmail error:", error);
    return res.status(500).json({ message: "Something went wrong", error: error.message });
  }
};

const submitForgotPassword = async (req, res) => {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword) {
      return res.status(400).json({ success: false, message: "All fields are required" });
    }

    const cleanEmail = (email || "").trim().toLowerCase();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');
    const user = await User.findOne({ email: emailRegex });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const otpTime = user.OTPCreatedTime ? new Date(user.OTPCreatedTime).getTime() : null;
    if (otpTime && Date.now() - otpTime > 10 * 60 * 1000) {
      return res.status(400).json({ success: false, message: "OTP expired. Please request a new verification code." });
    }

    const cleanCode = (code || "").toString().trim();
    const isCodeMatch = user.OTP && String(user.OTP).trim() === cleanCode;

    if (!isCodeMatch && !user.resetOtpVerified) {
      return res.status(400).json({ success: false, message: "Invalid OTP. Please enter the correct OTP." });
    }

    user.password = newPassword;
    user.OTP = null;
    user.OTPCreatedTime = null;
    user.resetOtpVerified = false;
    user.OTPverified = true;
    await user.save();

    return res.status(200).json({ success: true, message: "Password reset successfully" });
  } catch (err) {
    console.error("submitForgotPassword error:", err);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

// ── LOGIN — activity logging integrated ───────────────────────────────────────
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: "Both email and password are required" });
    }

    const cleanEmail = email.trim().toLowerCase();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');
    const user = await User.findOne({ email: emailRegex });

    if (!user) {
      // Check if this email is registered as a Partner
      const partner = await Partner.findOne({ email: emailRegex });
      if (partner) {
        const partnerApproval = await Approval.findOne({ email: emailRegex, role: "Partner" });
        const isInternalPartner = partner.creationSource === "admin_created";
        const isPartnerApproved = Boolean(
          !partner.isBlocked &&
          partner.accountStatus !== "inactive" &&
          partnerApproval?.status !== "rejected" &&
          partnerApproval?.status !== "deactivated" &&
          (
            partnerApproval?.status === "approved" ||
            isInternalPartner ||
            (!partnerApproval && partner.accountStatus === "active" && partner.status === true)
          )
        );

        if (!isPartnerApproved) {
          const pStatus = partnerApproval?.status || (partner.accountStatus === "inactive" ? "deactivated" : "pending");
          return res.status(403).json({
            success: false,
            code: pStatus === "rejected" ? "PARTNER_APPROVAL_REJECTED" : pStatus === "deactivated" ? "PARTNER_ACCOUNT_DEACTIVATED" : "PARTNER_APPROVAL_PENDING",
            approvalStatus: pStatus,
            reason: partnerApproval?.reason || "",
            message:
              pStatus === "rejected"
                ? `Your Partner account was rejected by Super Admin.${partnerApproval?.reason ? " Reason: " + partnerApproval.reason : ""}`
                : pStatus === "deactivated"
                ? "Your Partner account has been deactivated."
                : "Your Partner account is pending Super Admin approval. Access to both Partner Flow and User Flow is blocked until approved.",
          });
        }

        return res.status(400).json({
          success: false,
          code: "REGISTERED_AS_PARTNER",
          registeredRole: "Partner",
          message: "This email is registered as a Partner account. Please switch to Partner login.",
        });
      }

      return res.status(404).json({
        success: false,
        code: "USER_NOT_FOUND",
        message: "No user account found with this email. Please check your email or create a new account.",
      });
    }

    if (!user.OTPverified) {
      return res.status(401).json({
        success: false,
        code: "OTP_NOT_VERIFIED",
        message: "Please verify your email via OTP before logging in"
      });
    }
    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        code: "INVALID_PASSWORD",
        message: "The password you entered is incorrect. Please try again or reset your password."
      });
    }

    // ── Check approval status without auto-approving ─────────────────
    const approval = await Approval.findOne({ email: emailRegex, role: "User" });
    let approvalStatus = "pending";
    if (user.isBlocked || user.status === "inactive" || user.accountStatus === "inactive") {
      approvalStatus = approval?.status === "rejected" || user.status === "rejected" ? "rejected" : "deactivated";
    } else if (approval && approval.status) {
      approvalStatus = approval.status;
    } else if (user.status === "active" || user.status === "approved") {
      approvalStatus = "approved";
    } else if (user.status === "rejected") {
      approvalStatus = "rejected";
    } else {
      approvalStatus = "pending";
      await Approval.create({
        role: "User",
        email: user.email,
        firstName: user.name || user.username || cleanEmail.split("@")[0],
        businessName: user.username || cleanEmail.split("@")[0],
        type: user.userType || "student",
        country: user.country || "India",
        status: "pending",
        date: new Date().toLocaleDateString("en-US", {
          weekday: "short", month: "short", day: "numeric", year: "numeric",
        }),
      }).catch(() => {});
    }

    let needUserSave = false;
    if (approvalStatus === "approved" && !user.isBlocked) {
      if (user.status !== "active") { user.status = "active"; needUserSave = true; }
      if (user.accountStatus !== "active") { user.accountStatus = "active"; needUserSave = true; }
    } else if (approvalStatus === "rejected") {
      if (user.status !== "rejected") { user.status = "rejected"; needUserSave = true; }
      if (user.accountStatus !== "inactive") { user.accountStatus = "inactive"; needUserSave = true; }
    } else if (approvalStatus === "deactivated") {
      if (user.status !== "inactive") { user.status = "inactive"; needUserSave = true; }
      if (user.accountStatus !== "inactive") { user.accountStatus = "inactive"; needUserSave = true; }
    } else {
      if (user.status !== "pending") { user.status = "pending"; needUserSave = true; }
      if (user.accountStatus !== "pending") { user.accountStatus = "pending"; needUserSave = true; }
    }
    if (needUserSave) {
      await user.save();
    }

    // ── Auto-restore selectedPath if missing ──────────────────────────
    if (!user.selectedPath) {
      const latestUserPath = await UserPath.findOne(
        { email: emailRegex, status: "active" },
        { pathId: 1 },
        { sort: { updatedAt: -1, createdAt: -1 } }
      ).lean();

      if (latestUserPath) {
        user.selectedPath = latestUserPath.pathId;
        await user.save();
      }
    }
    // ──────────────────────────────────────────────────────────────────

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET_KEY, { expiresIn: "1d" });

    // [OK] Log login activity — non-blocking, never breaks login
    logActivityInternal({
      userId: user._id.toString(),
      email:  user.email,
      type:   "login",
      title:  "Logged in",
      desc:   `Session started · ${user.city || "Unknown location"}`,
    }).catch(() => {});

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      user: {
        id:                 user._id,
        _id:                user._id,
        username:           user.username,
        email:              user.email,
        name:               user.name || user.username,
        profilePicture:     user.profilePicture || "",
        userType:           user.userType || "student",
        phoneNumber:        user.phoneNumber || "",
        country:            user.country || "",
        state:              user.state || "",
        city:               user.city || "",
        postalCode:         user.postalCode || "",
        school:             user.school || "",
        grade:              user.grade || "",
        curriculum:         user.curriculum || "",
        stream:             user.stream || "",
        performance:        user.performance || "",
        financialSituation: user.financialSituation || "",
        linkedin:           user.linkedin || "",
        personality:        user.personality || "",
        user_level:         user.user_level || 0,
        profileComplete:    Boolean(
          user.profileComplete ||
          (user.user_level >= 3 && Boolean(user.personality)) ||
          Boolean(user.name && user.country && user.city && user.school && user.grade && user.curriculum && user.personality)
        ),
        isProfileCompleted: Boolean(
          user.profileComplete ||
          (user.user_level >= 3 && Boolean(user.personality)) ||
          Boolean(user.name && user.country && user.city && user.school && user.grade && user.curriculum && user.personality)
        ),
        status:             user.status || "pending",
        accountStatus:      user.accountStatus || "pending",
        approvalStatus:     approvalStatus || "pending",
        rejectionReason:    approval?.reason || "",
        selectedPath:       user.selectedPath || null,
      },
    });
  } catch (error) {
    console.error("Login Error:", error);
    return res.status(500).json({ success: false, message: "Something went wrong" });
  }
};

const logout = async (req, res) => {
  try {
    res.clearCookie("delivery-app-session-token");
    return res.status(200).json({ success: true, message: "User has logout successfully" });
  } catch (error) {
    console.log(error);
    return res.status(500).json({ message: error });
  }
};

const sendResetPasswordEmail = async (req, res) => {
  try {
    const userFound = await User.findOne({ email: req.body.email });
    if (!userFound) return res.status(422).json({ success: false, message: "Doesn't exits account link with that email" });

    const token = jwt.sign(
      { id: userFound._id, expiration: Date.now() + 10 * 60 * 1000 },
      process.env.JWT_SECRET_KEY
    );

    const url = `${process.env.HOST || "localhost:3000"}/#/authentication/resetPassword/${token}`;
    await sendResetPasswordEmailFunction(url, req.body.email);

    return res.status(200).json({ success: true, message: "Reset password email has been send successfully" });
  } catch (err) {
    console.log(err);
    return res.status(500).json({ success: false, message: "Something went wrong, fail to to send reset password email" });
  }
};

const resetPassword = async (req, res) => {
  try {
    const token = decodeURIComponent(req.params.token.trim());
    const { newPassword, confirmPassword } = req.body;

    if (!newPassword || !confirmPassword) return res.status(400).json({ message: "Password fields are required" });
    if (newPassword !== confirmPassword)  return res.status(400).json({ message: "Passwords don't match" });

    const decoded  = jwt.verify(token, process.env.JWT_SECRET_KEY);
    const userFound = await User.findById(decoded.id);
    if (!userFound) return res.status(404).json({ message: "User not found" });

    userFound.password = newPassword;
    await userFound.save();

    return res.status(200).json({ success: true, message: "Password updated successfully" });
  } catch (err) {
    console.error("Reset password error:", err);
    return res.status(401).json({ message: "Invalid or expired token" });
  }
};

const verifyOTP = async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) return res.status(400).json({ success: false, message: "Email and OTP are required" });

    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.toString().trim();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');

    const isForgotFlow = req.body.purpose === "forgot_password" || req.body.type === "forgot_password" || req.body.forReset === true;

    // 1. Check pending registration (new user registration flow)
    const pending = getPendingRegistration(cleanEmail);
    if (pending && !isForgotFlow) {
      if (pending.otp.toString().trim() !== cleanOtp) {
        pending.attempts = (pending.attempts || 0) + 1;
        if (pending.attempts >= 5) {
          deletePendingRegistration(cleanEmail);
        }
        return res.status(400).json({ success: false, message: "Invalid OTP. Please enter the correct OTP." });
      }

      // Valid OTP! Create permanent user in MongoDB now
      const passwordToUse = pending.password || req.body.password;
      const usernameToUse = pending.username || req.body.username || cleanEmail.split("@")[0];
      const cleanUserLower = usernameToUse.trim().toLowerCase();

      // Remove any leftover unverified records for this email or username
      await User.deleteMany({
        $or: [
          { email: emailRegex, OTPverified: { $ne: true } },
          { usernameLower: cleanUserLower, OTPverified: { $ne: true } }
        ]
      });

      const newUser = new User({
        username: usernameToUse,
        email: cleanEmail,
        password: passwordToUse,
        OTPverified: true,
        status: "pending",
        accountStatus: "pending",
      });

      try {
        await newUser.save();
      } catch (saveErr) {
        if (saveErr.code === 11000) {
          // If usernameLower collided with an unverified user, clean up and retry
          await User.deleteMany({ usernameLower: cleanUserLower, OTPverified: { $ne: true } });
          try {
            await newUser.save();
          } catch (retryErr) {
            const uniqueSuffix = Math.floor(1000 + Math.random() * 9000);
            newUser.username = `${usernameToUse}${uniqueSuffix}`;
            newUser.usernameLower = `${cleanUserLower}${uniqueSuffix}`;
            await newUser.save();
          }
        } else {
          throw saveErr;
        }
      }

      deletePendingRegistration(cleanEmail);

      // Create pending Approval record in Super Admin approvals collection
      await Approval.findOneAndUpdate(
        { email: emailRegex, role: "User" },
        {
          $setOnInsert: {
            role: "User",
            email: cleanEmail,
            firstName: usernameToUse,
            businessName: usernameToUse,
            type: "student",
            country: "India",
            status: "pending",
            date: new Date().toLocaleDateString("en-US", {
              weekday: "short", month: "short", day: "numeric", year: "numeric",
            }),
          }
        },
        { upsert: true, new: true }
      ).catch(() => {});

      const token = jwt.sign({ id: newUser._id }, process.env.JWT_SECRET_KEY, { expiresIn: "1d" });

      return res.status(200).json({
        success: true,
        message: "OTP Verified successfully",
        token,
        user: {
          id: newUser._id,
          username: newUser.username,
          email: newUser.email,
          status: "pending",
          approvalStatus: "pending",
        },
      });
    }

    // 2. Existing user check (for password reset / confirmation / legacy flow)
    const userFound = await User.findOne({ email: emailRegex });
    if (!userFound) return res.status(404).json({ success: false, message: "No pending registration found or user not found" });

    if (userFound.OTPCreatedTime && new Date() - userFound.OTPCreatedTime > 10 * 60 * 1000) {
      return res.status(400).json({ success: false, message: "OTP expired. Please request a new verification code." });
    }

    if (!userFound.OTP || cleanOtp !== userFound.OTP.toString().trim()) {
      return res.status(400).json({ success: false, message: "Invalid OTP. Please enter the correct OTP." });
    }

    userFound.OTPverified = true;
    const existingUserApproval = await Approval.findOne({ email: emailRegex, role: "User" });
    let resolvedUserApprovalStatus = "pending";
    if (userFound.isBlocked || userFound.status === "inactive" || userFound.accountStatus === "inactive") {
      resolvedUserApprovalStatus = existingUserApproval?.status === "rejected" || userFound.status === "rejected" ? "rejected" : "deactivated";
    } else if (existingUserApproval?.status) {
      resolvedUserApprovalStatus = existingUserApproval.status;
    } else if (userFound.status === "active" || userFound.status === "approved") {
      resolvedUserApprovalStatus = "approved";
    } else if (userFound.status === "rejected") {
      resolvedUserApprovalStatus = "rejected";
    }
    if (!userFound.status || userFound.status === "false") {
      userFound.status = resolvedUserApprovalStatus === "approved" ? "active" : "pending";
    }

    if (isForgotFlow) {
      userFound.resetOtpVerified = true;
      await userFound.save();
      return res.status(200).json({
        success: true,
        message: "OTP verified successfully",
      });
    }

    userFound.OTP = null;
    userFound.OTPCreatedTime = null;
    await userFound.save();

    // Ensure Approval record exists in Super Admin approvals collection
    await Approval.findOneAndUpdate(
      { email: emailRegex, role: "User" },
      {
        $setOnInsert: {
          role: "User",
          email: cleanEmail,
          firstName: userFound.name || userFound.username || cleanEmail.split("@")[0],
          businessName: userFound.username || cleanEmail.split("@")[0],
          type: userFound.userType || "student",
          country: userFound.country || "India",
          status: resolvedUserApprovalStatus === "approved" ? "approved" : "pending",
          date: new Date().toLocaleDateString("en-US", {
            weekday: "short", month: "short", day: "numeric", year: "numeric",
          }),
        }
      },
      { upsert: true, new: true }
    ).catch(() => {});

    const token = jwt.sign({ id: userFound._id }, process.env.JWT_SECRET_KEY, { expiresIn: "1d" });

    return res.status(200).json({
      success: true,
      message: "OTP Verified successfully",
      token,
      user: {
        id: userFound._id,
        username: userFound.username,
        email: userFound.email,
        status: userFound.status || "pending",
        approvalStatus: resolvedUserApprovalStatus,
      },
    });
  } catch (err) {
    console.error("verifyOTP error:", err);
    return res.status(500).json({ success: false, message: "Something went wrong during OTP verification" });
  }
};

const updatePassword = async (req, res) => {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword) {
      return res.status(400).json({ success: false, message: "Email, OTP code, and new password are required" });
    }

    if (newPassword.length < 10) {
      return res.status(400).json({ success: false, message: "Password must be at least 10 characters long" });
    }

    const cleanEmail = (email || "").trim().toLowerCase();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}$`, 'i');
    const user = await User.findOne({ email: emailRegex });
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const cleanCode = (code || "").toString().trim();
    const isCodeMatch = user.OTP && String(user.OTP).trim() === cleanCode;

    if (!isCodeMatch && !user.resetOtpVerified) {
      return res.status(400).json({ success: false, message: "Invalid OTP. Please enter the correct OTP." });
    }

    const otpTime = user.OTPCreatedTime ? new Date(user.OTPCreatedTime).getTime() : null;
    if (otpTime && Date.now() - otpTime > 10 * 60 * 1000) {
      return res.status(400).json({ success: false, message: "OTP expired. Please request a new verification code." });
    }

    user.password = newPassword;
    user.OTP = null;
    user.OTPCreatedTime = null;
    user.resetOtpVerified = false;
    user.OTPverified = true;
    await user.save();

    return res.status(200).json({ success: true, message: "Password updated successfully" });
  } catch (error) {
    console.error("Error updating password:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

const getAllUsers = async (req, res) => {
  console.log("GET /users hit");
  try {
    const users = await User.find();
    return res.status(200).json({ success: true, data: users, message: "Users fetched successfully" });
  } catch (error) {
    console.error("Error fetching all users:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch users" });
  }
};

const getUserProfilePic = async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ status: false, message: "Email is required" });

  try {
    const user = await User.findOne({ email });
    if (!user || !user.profilePicture) {
      return res.status(404).json({ status: false, message: "User profile picture not found" });
    }
    res.json({ status: true, profilePic: user.profilePicture });
  } catch (error) {
    console.error("Error fetching user profile picture:", error);
    res.status(500).json({ status: false, message: "Server Error" });
  }
};

const checkUsername = async (req, res) => {
  try {
    const { username } = req.query;
    if (!username) return res.status(400).json({ available: false, message: "No username provided" });
    const user = await User.findOne({ username });
    return res.json({ available: !user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const googleLogin = async (req, res) => {
  try {
    const { email, name, picture, role } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required from Google account" });
    }

    const cleanEmail = email.toLowerCase().trim();
    const emailRegex = new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

    const requestedRole = (role === "Accountants" || role === "partner") ? "partner" : "user";

    // Check existing records
    let existingUser = await User.findOne({ email: emailRegex });
    let existingPartner = await Partner.findOne({ email: emailRegex });

    // Check partner approval status
    const partnerApproval = existingPartner
      ? await Approval.findOne({ email: emailRegex, role: "Partner" })
      : null;
    const isInternalExistingPartner = Boolean(existingPartner && existingPartner.creationSource === "admin_created");
    const isPartnerApproved = Boolean(
      existingPartner &&
      !existingPartner.isBlocked &&
      existingPartner.accountStatus !== "inactive" &&
      partnerApproval?.status !== "rejected" &&
      partnerApproval?.status !== "deactivated" &&
      (
        partnerApproval?.status === "approved" ||
        isInternalExistingPartner ||
        (!partnerApproval && existingPartner.accountStatus === "active" && existingPartner.status === true)
      )
    );

    // Cross-role handling
    if (requestedRole === "user" && existingPartner) {
      if (!isPartnerApproved) {
        const pStatus = partnerApproval?.status || (existingPartner.accountStatus === "inactive" ? "deactivated" : "pending");
        return res.status(403).json({
          success: false,
          code: pStatus === "rejected" ? "PARTNER_APPROVAL_REJECTED" : pStatus === "deactivated" ? "PARTNER_ACCOUNT_DEACTIVATED" : "PARTNER_APPROVAL_PENDING",
          approvalStatus: pStatus,
          reason: partnerApproval?.reason || "",
          message:
            pStatus === "rejected"
              ? `Your Google Partner account was rejected by Super Admin.${partnerApproval?.reason ? " Reason: " + partnerApproval.reason : ""}`
              : pStatus === "deactivated"
              ? "Your Google Partner account has been deactivated."
              : "Your Google Partner account is pending Super Admin approval. Access to both Partner Flow and User Flow is blocked until approved.",
        });
      }
      // If partner IS approved, allow access and work in User Flow
      if (!existingUser) {
        const randomPassword = crypto.randomBytes(16).toString("hex");
        const baseUsername = (name || existingPartner.username || cleanEmail.split("@")[0] || "user").replace(/[^a-zA-Z0-9_]/g, "");
        const uniqueSuffix = Math.floor(1000 + Math.random() * 9000);
        const username = `${baseUsername || "user"}_${uniqueSuffix}`;

        existingUser = new User({
          email: cleanEmail,
          name: name || existingPartner.firstName || baseUsername,
          username,
          usernameLower: username.toLowerCase(),
          password: randomPassword,
          profilePicture: picture || existingPartner.logo || "",
          userType: "user",
          OTPverified: true,
          status: "active",
          accountStatus: "active",
        });
        await existingUser.save();
      } else if (existingUser.status !== "active") {
        existingUser.status = "active";
        existingUser.accountStatus = "active";
        existingUser.OTPverified = true;
        await existingUser.save();
      }
    }

    if (requestedRole === "partner" && !existingPartner && existingUser) {
      return res.status(400).json({
        success: false,
        code: "REGISTERED_AS_USER",
        registeredRole: "User",
        message: "This email is registered as a User account. Please switch to User login."
      });
    }

    // Process as USER
    if (requestedRole === "user") {
      let user = existingUser;

      if (!user) {
        const randomPassword = crypto.randomBytes(16).toString("hex");
        const baseUsername = (name || cleanEmail.split("@")[0] || "user").replace(/[^a-zA-Z0-9_]/g, "");
        const uniqueSuffix = Math.floor(1000 + Math.random() * 9000);
        const username = `${baseUsername || "user"}_${uniqueSuffix}`;

        user = new User({
          email: cleanEmail,
          name: name || baseUsername,
          username,
          usernameLower: username.toLowerCase(),
          password: randomPassword,
          profilePicture: picture || "",
          userType: "user",
          OTPverified: true,
          status: "pending",
        });

        await user.save();
        console.log("[OK] Created new Google User:", cleanEmail);

        // CREATE APPROVAL RECORD IN SUPER ADMIN APPROVALS
        await Approval.findOneAndUpdate(
          { email: emailRegex, role: "User" },
          {
            $setOnInsert: {
              role: "User",
              email: cleanEmail,
              firstName: name || baseUsername,
              businessName: username,
              type: "student",
              country: "India",
              status: "pending",
              date: new Date().toLocaleDateString("en-US", {
                weekday: "short", month: "short", day: "numeric", year: "numeric",
              }),
            }
          },
          { upsert: true, new: true }
        ).catch(() => {});
      } else {
        let changed = false;
        if (!user.OTPverified) {
          user.OTPverified = true;
          changed = true;
        }
        if (!user.profilePicture && picture) {
          user.profilePicture = picture;
          changed = true;
        }
        if (!user.name && name) {
          user.name = name;
          changed = true;
        }
        if (changed) {
          await user.save();
        }
      }

      // Award 50 welcome bonus credits for Google Users who haven't received any wallet transactions yet
      try {
        const hasAnyTxn = await VaultTransaction.findOne({ email: emailRegex });
        if (!hasAnyTxn) {
          const expiresAt = new Date();
          expiresAt.setDate(expiresAt.getDate() + 14);
          await VaultTransaction.create({
            email: cleanEmail,
            type: "credit",
            amount: 50,
            expiresAt,
            metadata: {
              type: "welcome_bonus",
              description: "Welcome Bonus (expires in 14 days)",
              source: "signup",
            },
          });
          console.log("[OK] Welcome bonus applied for Google User:", cleanEmail);
        }
      } catch (bonusErr) {
        console.error("Google User welcome bonus failed:", bonusErr.message);
      }

      // Restore selectedPath if missing
      if (!user.selectedPath) {
        const latestUserPath = await UserPath.findOne(
          { email: cleanEmail, status: "active" },
          { pathId: 1 },
          { sort: { createdAt: -1 } }
        ).lean();

        if (latestUserPath) {
          user.selectedPath = latestUserPath.pathId;
          await user.save();
        }
      }

      const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET_KEY, { expiresIn: "1d" });

      const userApproval = await Approval.findOne({ email: emailRegex, role: "User" });
      let approvalStatus = "pending";
      if (user.isBlocked || user.status === "inactive" || user.accountStatus === "inactive") {
        approvalStatus = userApproval?.status === "rejected" || user.status === "rejected" ? "rejected" : "deactivated";
      } else if (userApproval && userApproval.status) {
        approvalStatus = userApproval.status;
      } else if (user.status === "active" || user.status === "approved") {
        approvalStatus = "approved";
      } else if (user.status === "rejected") {
        approvalStatus = "rejected";
      }

      const isUserProfileCompleted = Boolean(
        user.profileComplete ||
        (user.user_level >= 3 && Boolean(user.personality)) ||
        Boolean(user.name && user.country && user.city && user.school && user.grade && user.curriculum && user.personality)
      );

      logActivityInternal({
        userId: user._id.toString(),
        email: user.email,
        type: "login",
        title: "Logged in via Google",
        desc: `Google Sign-in · ${user.city || "Unknown location"}`,
      }).catch(() => {});

      return res.status(200).json({
        success: true,
        message: "Google login successful",
        token,
        userType: "user",
        user: {
          id: user._id,
          _id: user._id,
          username: user.username,
          name: user.name || user.username,
          email: user.email,
          profilePicture: user.profilePicture || "",
          userType: user.userType || "student",
          phoneNumber: user.phoneNumber || "",
          country: user.country || "",
          state: user.state || "",
          city: user.city || "",
          postalCode: user.postalCode || "",
          school: user.school || "",
          grade: user.grade || "",
          curriculum: user.curriculum || "",
          stream: user.stream || "",
          performance: user.performance || "",
          financialSituation: user.financialSituation || "",
          linkedin: user.linkedin || "",
          personality: user.personality || "",
          user_level: user.user_level || 0,
          profileComplete: isUserProfileCompleted,
          isProfileCompleted: isUserProfileCompleted,
          status: user.status || "pending",
          accountStatus: user.accountStatus || "pending",
          approvalStatus,
          rejectionReason: userApproval?.reason || "",
        },
      });
    }

    // Process as PARTNER
    let partner = existingPartner;

    if (!partner) {
      const randomPassword = crypto.randomBytes(16).toString("hex");
      const baseUsername = (name || cleanEmail.split("@")[0] || "partner").replace(/[^a-zA-Z0-9_]/g, "");
      const nameParts = (name || "").trim().split(/\s+/);
      const googleFirstName = nameParts[0] || baseUsername;
      const googleLastName = nameParts.slice(1).join(" ") || "";
      const effectiveBusinessName = name || baseUsername;

      partner = new Partner({
        email: cleanEmail,
        username: baseUsername,
        firstName: "",
        lastName: "",
        businessName: "",
        password: randomPassword,
        logo: picture || "",
        partnerType: "Distributor",
        userType: "partner",
        OTPverified: true,
        status: false,
        accountStatus: "pending",
        creationSource: "self_registered",
        createdBy: "self_registered",
      });

      await partner.save();

      const prefix = "NVP";
      const cleanUser = cleanEmail.replace(/[^a-zA-Z0-9]/g, "");
      const code = cleanUser.slice(0, 3).toUpperCase();
      const year = new Date().getFullYear();
      const shortId = partner._id.toString().slice(-6).toUpperCase();
      partner.partnerId = `${prefix}-${code}-${year}-${shortId}`;
      await partner.save();

      // CREATE APPROVAL RECORD IN SUPER ADMIN APPROVALS
      await Approval.findOneAndUpdate(
        { email: emailRegex, role: "Partner" },
        {
          $setOnInsert: {
            role: "Partner",
            email: cleanEmail,
            firstName: googleFirstName,
            lastName: googleLastName,
            businessName: effectiveBusinessName,
            type: "Distributor",
            country: "India",
            status: "pending",
            date: new Date().toLocaleDateString("en-US", {
              weekday: "short", month: "short", day: "numeric", year: "numeric",
            }),
          }
        },
        { upsert: true, new: true }
      );

      console.log("[OK] Created new Google Partner with Pending Approval:", cleanEmail);
    } else {
      let changed = false;
      if (!partner.OTPverified) {
        partner.OTPverified = true;
        changed = true;
      }
      if (!partner.logo && picture) {
        partner.logo = picture;
        changed = true;
      }
      if (changed) {
        await partner.save();
      }
    }

    if (!partner.partnerId) {
      const pType = (partner.partnerType || "GEN").slice(0, 4).toUpperCase();
      const shortId = String(partner._id).slice(-4).toUpperCase();
      partner.partnerId = `NVP-${pType}-${new Date().getFullYear()}-${shortId}`;
      await partner.save();
    }

    const token = jwt.sign({ id: partner._id }, process.env.JWT_SECRET_KEY, { expiresIn: "1d" });

    const isInternal = partner.creationSource === "admin_created";
    let approval = await Approval.findOne({ email: emailRegex, role: "Partner" });

    // If no approval record exists in Super Admin approvals yet, create it with pending status so it displays in Super Admin flow
    if (!approval && !isInternal) {
      approval = await Approval.create({
        role: "Partner",
        email: cleanEmail,
        firstName: partner.firstName || partner.username || cleanEmail.split("@")[0],
        lastName: partner.lastName || "",
        businessName: partner.businessName || partner.username || cleanEmail.split("@")[0],
        type: partner.partnerType || "Distributor",
        country: partner.country || "India",
        status: partner.accountStatus === "active" && partner.status === true ? "approved" : "pending",
        date: new Date().toLocaleDateString("en-US", {
          weekday: "short", month: "short", day: "numeric", year: "numeric",
        }),
      }).catch(() => {});
    }

    let approvalStatus = "pending";
    if (partner.isBlocked || partner.accountStatus === "inactive") {
      approvalStatus = approval?.status === "rejected" ? "rejected" : "deactivated";
    } else if (isInternal) {
      approvalStatus = "approved";
    } else if (approval && approval.status) {
      approvalStatus = approval.status;
    } else if (partner.accountStatus === "active" && partner.status === true) {
      approvalStatus = "approved";
    }

    // Sync partner document status strictly with Super Admin approvalStatus
    let needPartnerSave = false;
    if (approvalStatus === "approved" && !partner.isBlocked) {
      if (partner.accountStatus !== "active") { partner.accountStatus = "active"; needPartnerSave = true; }
      if (!partner.status) { partner.status = true; needPartnerSave = true; }
    } else if (approvalStatus === "rejected" || approvalStatus === "deactivated") {
      if (partner.accountStatus !== "inactive") { partner.accountStatus = "inactive"; needPartnerSave = true; }
      if (partner.status !== false) { partner.status = false; needPartnerSave = true; }
    } else {
      if (partner.accountStatus !== "pending") { partner.accountStatus = "pending"; needPartnerSave = true; }
      if (partner.status !== false) { partner.status = false; needPartnerSave = true; }
    }
    if (needPartnerSave) {
      await partner.save();
    }

    const profileCreated = Boolean(
      approvalStatus === "approved" ||
      (partner.businessName && partner.businessName.trim() !== "" &&
        Boolean(partner.firstName || partner.city || partner.street || partner.website || partner.phone || partner.phoneNumber))
    );

    return res.status(200).json({
      success: true,
      message: "Google login successful",
      token,
      userType: "partner",
      mustChangePassword: false,
      partner: {
        id: partner._id,
        _id: partner._id,
        partnerId: partner.partnerId,
        username: partner.username,
        businessName: partner.businessName || "",
        firstName: partner.firstName || "",
        lastName: partner.lastName || "",
        logo: partner.logo || picture || "",
        email: partner.email,
        partnerType: partner.partnerType || "Distributor",
        type: partner.partnerType || "Distributor",
        phone: partner.phone || partner.phoneNumber || "",
        phoneNumber: partner.phone || partner.phoneNumber || "",
        country: partner.country || "",
        city: partner.city || "",
        state: partner.state || "",
        street: partner.street || "",
        pincode: partner.pincode || "",
        yourPosition: partner.yourPosition || "",
        description: partner.description || "",
        website: partner.website || "",
        creationSource: partner.creationSource || "self_registered",
        mustChangePassword: false,
        accountStatus: partner.accountStatus || "pending",
        profileCreated,
        approvalStatus,
        rejectionReason: approval?.reason || "",
        status: approvalStatus === "approved",
      },
    });

  } catch (error) {
    console.error("Google Login Error:", error);
    return res.status(500).json({ success: false, message: "Google authentication failed" });
  }
};

module.exports = {
  signUp, forgotPassword, login,
  checkEmailDuplicate, sendConfirmationEmail,
  sendResetPasswordEmail, resetPassword,
  logout, verifyOTP, updatePassword,
  getAllUsers, getUserProfilePic,
  submitForgotPassword, checkUsername,
  googleLogin,
};
