const Approval = require("../models/ApprovalModel");
const { sendNotificationMail } = require("../middlewares/verifySignUp");
const { getApprovalEmailContent, getRejectionEmailContent } = require("../utils/otpEmailTemplate");
const User = require("../models/UsersModel");
const Partner = require("../models/PartnerModel");
const { validatePersonName } = require("../utils/emailValidator");
const crypto = require("crypto");

exports.createApproval = async (req, res) => {
  try {
    const { role, email, businessName, type, website,
            firstName, lastName, position, country } = req.body;

    if (!email || !role) {
      return res.status(400).json({ status: false, message: "email and role are required" });
    }

    if (firstName) {
      const fNameVal = validatePersonName(firstName, "First name");
      if (!fNameVal.isValid) {
        return res.status(400).json({ status: false, message: fNameVal.message });
      }
    }

    if (lastName) {
      const lNameVal = validatePersonName(lastName, "Last name");
      if (!lNameVal.isValid) {
        return res.status(400).json({ status: false, message: lNameVal.message });
      }
    }

    const normalisedRole = role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();

    const existing = await Approval.findOne({ email, role: normalisedRole });
    if (existing) {
      return res.json({ status: true, data: existing, message: "Approval record already exists" });
    }

    const date = new Date().toLocaleDateString("en-US", {
      weekday: "short", month: "short", day: "numeric", year: "numeric",
    });

    const approval = await Approval.create({
      role: normalisedRole, email, businessName, type,
      website, firstName, lastName, position, country,
      status: "pending", date,
    });

    res.json({ status: true, data: approval });
  } catch (err) {
    console.error("createApproval error:", err);
    res.status(500).json({ status: false, message: "Error creating approval record" });
  }
};

// [OK] GET approvals — filtered by role if provided
// Enriches Partner approvals with partnerScope: "internal" | "external"
exports.getApprovals = async (req, res) => {
  try {
    const { role } = req.query;

    const query = role
      ? { role: role.charAt(0).toUpperCase() + role.slice(1).toLowerCase() }
      : {};

    const approvals = await Approval.find(query).sort({ createdAt: -1 });

    const normRole = role ? role.charAt(0).toUpperCase() + role.slice(1).toLowerCase() : null;

    // Collect emails for both Partner and User enrichment
    const partnerEmails = approvals
      .filter((a) => a.role === "Partner" && a.email)
      .map((a) => a.email.toLowerCase().trim());

    const userEmails = approvals
      .filter((a) => a.role === "User" && a.email)
      .map((a) => a.email.toLowerCase().trim());

    const [partners, users] = await Promise.all([
      partnerEmails.length
        ? Partner.find({ email: { $in: partnerEmails } }).lean()
        : Promise.resolve([]),
      userEmails.length
        ? User.find({ email: { $in: userEmails } }).lean()
        : Promise.resolve([]),
    ]);

    const pMap = new Map();
    partners.forEach((p) => {
      if (p.email) pMap.set(p.email.toLowerCase().trim(), p);
    });

    const uMap = new Map();
    users.forEach((u) => {
      if (u.email) uMap.set(u.email.toLowerCase().trim(), u);
    });

    const enriched = approvals.map((a) => {
      const obj = a.toObject ? a.toObject() : { ...a };
      if (obj.role === "Partner") {
        const p = obj.email ? pMap.get(obj.email.toLowerCase().trim()) : null;
        const isInternal = Boolean(
          (p && p.creationSource === "admin_created") ||
          (obj.businessName && /naaviverse\s+internal/i.test(obj.businessName))
        );
        obj.partnerScope = isInternal ? "internal" : "external";
        if (p) {
          obj.businessName = p.businessName || obj.businessName || p.username || "";
          obj.firstName    = p.firstName    || obj.firstName    || p.username || "";
          obj.lastName     = p.lastName     || obj.lastName     || "";
          obj.website      = p.website      || obj.website      || "";
          obj.country      = p.country      || obj.country      || "";
          obj.position     = p.yourPosition || obj.position     || "";
          obj.type         = p.partnerType  || obj.type         || "Distributor";
          obj.phone        = p.phone        || p.phoneNumber    || obj.phone || "";
          obj.phoneNumber  = p.phone        || p.phoneNumber    || obj.phoneNumber || "";
          obj.city         = p.city         || obj.city         || "";
          obj.state        = p.state        || obj.state        || "";
          obj.pincode      = p.pincode      || obj.pincode      || "";
          obj.street       = p.street       || obj.street       || "";
          obj.description  = p.description  || obj.description  || "";
          obj.logo         = p.logo         || obj.logo         || "";
        }
      } else if (obj.role === "User") {
        const u = obj.email ? uMap.get(obj.email.toLowerCase().trim()) : null;
        if (u) {
          obj.businessName       = u.name || obj.businessName || u.username || "";
          obj.firstName          = u.name || obj.firstName    || u.username || "";
          obj.username           = u.username || obj.username || "";
          obj.country            = u.country || obj.country   || "";
          obj.type               = u.userType || obj.type     || "student";
          obj.phone              = u.phoneNumber || obj.phone || "";
          obj.phoneNumber        = u.phoneNumber || obj.phoneNumber || "";
          obj.city               = u.city || obj.city || "";
          obj.state              = u.state || obj.state || "";
          obj.postalCode         = u.postalCode || obj.pincode || "";
          obj.pincode            = u.postalCode || obj.pincode || "";
          obj.user_level         = u.user_level || 0;
          obj.profileComplete    = Boolean(u.profileComplete);
          obj.school             = u.school || "";
          obj.grade              = u.grade || "";
          obj.stream             = u.stream || "";
          obj.curriculum         = u.curriculum || "";
          obj.performance        = u.performance || "";
          obj.financialSituation = u.financialSituation || "";
          obj.linkedin           = u.linkedin || "";
          obj.personality        = u.personality || "";
        }
      }
      return obj;
    });

    return res.json({ status: true, data: enriched });
  } catch (err) {
    console.error("getApprovals error:", err);
    res.status(500).json({ status: false, message: "Error fetching approvals" });
  }
};

// [OK] GET approval status by email + role
exports.getApprovalByEmail = async (req, res) => {
  try {
    const { email, role } = req.query;

    if (!email) {
      return res.status(400).json({ status: false, message: "Email is required" });
    }

    const normalisedRole = role
      ? role.charAt(0).toUpperCase() + role.slice(1).toLowerCase()
      : "Partner";

    const cleanEmail = email.trim();
    const emailRegex = new RegExp("^" + cleanEmail.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&") + "$", "i");

    let approval = await Approval.findOne({ email: emailRegex, role: normalisedRole });

    if (!approval) {
      if (normalisedRole === "User") {
        const user = await User.findOne({ email: emailRegex });
        if (user && user.OTPverified) {
          let fallbackStatus = "pending";
          if (user.isBlocked || user.status === "inactive" || user.accountStatus === "inactive") {
            fallbackStatus = user.status === "rejected" ? "rejected" : "deactivated";
          } else if (user.status === "rejected") {
            fallbackStatus = "rejected";
          } else if (user.status === "active" || user.status === "approved") {
            fallbackStatus = "approved";
          }
          approval = await Approval.findOneAndUpdate(
            { email: emailRegex, role: "User" },
            {
              $setOnInsert: {
                status: fallbackStatus,
                role: "User",
                email: user.email,
                firstName: user.name || user.username || cleanEmail.split("@")[0],
                businessName: user.username || cleanEmail.split("@")[0],
                type: user.userType || "student",
                country: user.country || "India",
                date: new Date().toLocaleDateString("en-US", {
                  weekday: "short", month: "short", day: "numeric", year: "numeric",
                }),
              }
            },
            { upsert: true, new: true }
          );
        }
      } else if (normalisedRole === "Partner") {
        const partner = await Partner.findOne({ email: emailRegex });
        if (partner && partner.OTPverified) {
          let fallbackStatus = "pending";
          if (partner.isBlocked || partner.accountStatus === "inactive") {
            fallbackStatus = "deactivated";
          } else if (partner.creationSource === "admin_created" || (partner.accountStatus === "active" && partner.status === true)) {
            fallbackStatus = "approved";
          }
          approval = await Approval.findOneAndUpdate(
            { email: emailRegex, role: "Partner" },
            {
              $setOnInsert: {
                status: fallbackStatus,
                role: "Partner",
                email: partner.email,
                firstName: partner.firstName || partner.username || cleanEmail.split("@")[0],
                businessName: partner.businessName || partner.username || cleanEmail.split("@")[0],
                type: partner.partnerType || "Distributor",
                country: partner.country || "India",
                date: new Date().toLocaleDateString("en-US", {
                  weekday: "short", month: "short", day: "numeric", year: "numeric",
                }),
              }
            },
            { upsert: true, new: true }
          );
        }
      }
    }

    if (!approval) {
      return res.json({ status: false, message: "No approval record found", data: null });
    }

    res.json({ status: true, data: approval });
  } catch (err) {
    console.error("getApprovalByEmail error:", err);
    res.status(500).json({ status: false, message: "Error fetching approval status" });
  }
};

// [OK] UPDATE approval status — role-aware email notification & DB status sync
exports.updateApproval = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, reason } = req.body;

    const updateFields = { status };
    if (reason !== undefined) {
      updateFields.reason = reason || "";
    } else if (status === "approved") {
      updateFields.reason = "";
    }

    const approval = await Approval.findByIdAndUpdate(id, updateFields, { new: true });

    if (!approval) {
      return res.status(404).json({ status: false, message: "Approval record not found" });
    }

    const isUser    = approval.role?.toLowerCase() === "user";
    const escapedEmail = (approval.email || "").trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
    const emailQuery = { email: { $regex: new RegExp("^" + escapedEmail + "$", "i") } };

    if (status === "approved") {
      const { subject: appSubject, html: appHtml } = getApprovalEmailContent({
        role: approval.role,
        email: approval.email,
        recipientName: approval.firstName || approval.businessName || approval.email,
      });

      sendNotificationMail(approval.email, appSubject, appHtml);

      if (isUser) {
        await User.findOneAndUpdate(emailQuery, { status: "active", accountStatus: "active", isBlocked: false, OTPverified: true });
      } else {
        const partnerUpdates = {
          status: true,
          isBlocked: false,
          accountStatus: "active",
          OTPverified: true,
        };
        if (approval.businessName) partnerUpdates.businessName = approval.businessName;
        if (approval.firstName) partnerUpdates.firstName = approval.firstName;
        if (approval.lastName) partnerUpdates.lastName = approval.lastName;
        if (approval.type) partnerUpdates.partnerType = approval.type;
        if (approval.website) partnerUpdates.website = approval.website;
        if (approval.country) partnerUpdates.country = approval.country;
        if (approval.position) partnerUpdates.yourPosition = approval.position;

        await Partner.findOneAndUpdate(emailQuery, partnerUpdates);

        // Ensure User record is also activated so approved partner can access and work in both User Flow and Partner Flow
        const existingUserRecord = await User.findOne(emailQuery);
        if (existingUserRecord) {
          existingUserRecord.status = "active";
          existingUserRecord.accountStatus = "active";
          existingUserRecord.isBlocked = false;
          existingUserRecord.OTPverified = true;
          await existingUserRecord.save();
        } else {
          const rawUsername = (approval.firstName || approval.businessName || approval.email.split("@")[0]).replace(/[^a-zA-Z0-9_]/g, "");
          const uniqueSuffix = Math.floor(1000 + Math.random() * 9000);
          const newUsername = `${rawUsername || "user"}_${uniqueSuffix}`;
          await User.create({
            email: approval.email.toLowerCase().trim(),
            name: approval.firstName || approval.businessName || rawUsername,
            username: newUsername,
            usernameLower: newUsername.toLowerCase(),
            password: crypto.randomBytes(16).toString("hex"),
            profilePicture: "",
            userType: "user",
            OTPverified: true,
            status: "active",
            accountStatus: "active",
            isBlocked: false,
          }).catch(() => {});
        }
      }
    } else if (status === "rejected") {
      const { subject: rejSubject, html: rejHtml } = getRejectionEmailContent({
        role: approval.role,
        email: approval.email,
        recipientName: approval.firstName || approval.businessName || approval.email,
        reason: reason || "",
      });

      sendNotificationMail(approval.email, rejSubject, rejHtml);

      if (isUser) {
        await User.findOneAndUpdate(emailQuery, { status: "rejected", accountStatus: "inactive" });
      } else {
        await Partner.findOneAndUpdate(emailQuery, { status: false, accountStatus: "inactive" });
        await User.findOneAndUpdate(emailQuery, { status: "rejected", accountStatus: "inactive" });
      }
    } else if (status === "deactivated") {
      if (isUser) {
        await User.findOneAndUpdate(emailQuery, { status: "inactive", accountStatus: "inactive", isBlocked: true });
      } else {
        await Partner.findOneAndUpdate(emailQuery, { status: false, isBlocked: true, accountStatus: "inactive" });
        await User.findOneAndUpdate(emailQuery, { status: "inactive", accountStatus: "inactive", isBlocked: true });
      }
    }

    res.json({ status: true, data: approval });
  } catch (err) {
    console.error("updateApproval error:", err);
    res.status(500).json({ status: false, message: "Error updating approval" });
  }
};

// [OK] DEACTIVATE approval & mark user/partner deactivated in DB
exports.deactivateApproval = async (req, res) => {
  try {
    const { id } = req.params;

    const approval = await Approval.findByIdAndUpdate(
      id,
      { status: "deactivated" },
      { new: true }
    );

    if (!approval) {
      return res.status(404).json({ status: false, message: "Approval record not found" });
    }

    const isUser = approval.role?.toLowerCase() === "user";
    const escapedEmail = (approval.email || "").trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
    const emailQuery = { email: { $regex: new RegExp("^" + escapedEmail + "$", "i") } };
    if (isUser) {
      await User.findOneAndUpdate(
        emailQuery,
        { status: "inactive", accountStatus: "inactive", isBlocked: true }
      );
    } else {
      await Partner.findOneAndUpdate(
        emailQuery,
        { status: false, isBlocked: true, accountStatus: "inactive" }
      );
      await User.findOneAndUpdate(
        emailQuery,
        { status: "inactive", accountStatus: "inactive", isBlocked: true }
      );
    }

    res.json({ status: true, data: approval, message: "Record deactivated in DB successfully" });
  } catch (err) {
    console.error("deactivateApproval error:", err);
    res.status(500).json({ status: false, message: "Error deactivating record" });
  }
};

// [OK] ACTIVATE / REACTIVATE approval & mark user/partner active in DB
exports.activateApproval = async (req, res) => {
  try {
    const { id } = req.params;

    const approval = await Approval.findByIdAndUpdate(
      id,
      { status: "approved", reason: "" },
      { new: true }
    );

    if (!approval) {
      return res.status(404).json({ status: false, message: "Approval record not found" });
    }

    const isUser = approval.role?.toLowerCase() === "user";
    const escapedEmail = (approval.email || "").trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
    const emailQuery = { email: { $regex: new RegExp("^" + escapedEmail + "$", "i") } };
    if (isUser) {
      await User.findOneAndUpdate(
        emailQuery,
        { status: "active", accountStatus: "active", isBlocked: false, OTPverified: true }
      );
    } else {
      const partnerUpdates = {
        status: true,
        isBlocked: false,
        accountStatus: "active",
        OTPverified: true,
      };
      if (approval.businessName) partnerUpdates.businessName = approval.businessName;
      if (approval.firstName) partnerUpdates.firstName = approval.firstName;
      if (approval.lastName) partnerUpdates.lastName = approval.lastName;
      if (approval.type) partnerUpdates.partnerType = approval.type;
      if (approval.website) partnerUpdates.website = approval.website;
      if (approval.country) partnerUpdates.country = approval.country;
      if (approval.position) partnerUpdates.yourPosition = approval.position;

      await Partner.findOneAndUpdate(emailQuery, partnerUpdates);

      // Ensure User record is also activated so approved partner can access and work in both User Flow and Partner Flow
      const existingUserRecord = await User.findOne(emailQuery);
      if (existingUserRecord) {
        existingUserRecord.status = "active";
        existingUserRecord.accountStatus = "active";
        existingUserRecord.isBlocked = false;
        existingUserRecord.OTPverified = true;
        await existingUserRecord.save();
      } else {
        const rawUsername = (approval.firstName || approval.businessName || approval.email.split("@")[0]).replace(/[^a-zA-Z0-9_]/g, "");
        const uniqueSuffix = Math.floor(1000 + Math.random() * 9000);
        const newUsername = `${rawUsername || "user"}_${uniqueSuffix}`;
        await User.create({
          email: approval.email.toLowerCase().trim(),
          name: approval.firstName || approval.businessName || rawUsername,
          username: newUsername,
          usernameLower: newUsername.toLowerCase(),
          password: crypto.randomBytes(16).toString("hex"),
          profilePicture: "",
          userType: "user",
          OTPverified: true,
          status: "active",
          accountStatus: "active",
          isBlocked: false,
        }).catch(() => {});
      }
    }

    res.json({ status: true, data: approval, message: "Record activated in DB successfully" });
  } catch (err) {
    console.error("activateApproval error:", err);
    res.status(500).json({ status: false, message: "Error activating record" });
  }
};

// [OK] DELETE approval & delete user/partner from DB
exports.deleteApproval = async (req, res) => {
  try {
    const { id } = req.params;

    const approval = await Approval.findByIdAndDelete(id);

    if (!approval) {
      return res.status(404).json({ status: false, message: "Approval record not found" });
    }

    const isUser = approval.role?.toLowerCase() === "user";
    const escapedEmail = (approval.email || "").trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
    const emailQuery = { email: { $regex: new RegExp("^" + escapedEmail + "$", "i") } };
    if (isUser) {
      await User.findOneAndDelete(emailQuery);
    } else {
      await Partner.findOneAndDelete(emailQuery);
      await User.findOneAndDelete(emailQuery);
    }

    res.json({ status: true, message: "Record deleted from database successfully", id });
  } catch (err) {
    console.error("deleteApproval error:", err);
    res.status(500).json({ status: false, message: "Error deleting record" });
  }
};
