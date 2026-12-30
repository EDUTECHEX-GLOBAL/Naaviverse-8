const userModel = require('../models/UsersModel');
const VaultTransaction = require('../models/VaultTransactionModel');
const Approval = require('../models/ApprovalModel');
const { validatePersonName } = require('../utils/emailValidator');

const escapeRegex = (val) => String(val || "").trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");

const buildEmailRegex = (email) => new RegExp(`^${escapeRegex(email)}$`, "i");

const isUserBlockedOrRejected = (user, approval) => {
    if (!user) return false;
    return Boolean(
        user.isBlocked ||
        user.status === "inactive" ||
        user.status === "rejected" ||
        user.accountStatus === "inactive" ||
        approval?.status === "rejected" ||
        approval?.status === "deactivated"
    );
};

const syncUserApprovalRecord = async (user) => {
    if (!user || !user.email) return null;
    const emailRegex = buildEmailRegex(user.email);
    const existing = await Approval.findOne({ email: { $regex: emailRegex }, role: "User" });

    const profileFields = {
        businessName: user.name || user.username || "",
        firstName: user.name || user.username || "",
        country: user.country || "",
        type: user.userType || "student",
        phone: user.phoneNumber || "",
        phoneNumber: user.phoneNumber || "",
        city: user.city || "",
        state: user.state || "",
        pincode: user.postalCode || "",
    };

    if (!existing) {
        const initialStatus = user.status === "active" || user.status === "approved"
            ? "approved"
            : user.status === "rejected"
            ? "rejected"
            : user.status === "inactive" || user.accountStatus === "inactive"
            ? "deactivated"
            : "pending";
        return Approval.create({
            role: "User",
            email: user.email.trim().toLowerCase(),
            ...profileFields,
            status: initialStatus,
            date: new Date().toLocaleDateString("en-US", {
                weekday: "short", month: "short", day: "numeric", year: "numeric",
            }),
        });
    }

    const updateSet = { ...profileFields };
    if (existing.status !== "approved" && existing.status !== "rejected" && existing.status !== "deactivated") {
        updateSet.status = "pending";
    }
    return Approval.findOneAndUpdate(
        { _id: existing._id },
        { $set: updateSet },
        { new: true }
    );
};

// Controller to add or update profile data
const addUserProfile = async (req, res) => {
    try {
        if (req.body.name !== undefined) {
            const nameVal = validatePersonName(req.body.name, "Full name");
            if (!nameVal.isValid) {
                return res.status(400).json({ status: false, message: nameVal.message });
            }
            req.body.name = nameVal.cleanName;
        }

        const cleanEmail = (req.body.email || "").trim().toLowerCase();
        // Check if the user already exists by email (case-insensitive)
        let user = cleanEmail
            ? await userModel.findOne({ email: { $regex: buildEmailRegex(cleanEmail) } })
            : null;

        if (user) {
            const existingApproval = user.email
                ? await Approval.findOne({ email: { $regex: buildEmailRegex(user.email) }, role: "User" })
                : null;
            if (isUserBlockedOrRejected(user, existingApproval)) {
                return res.status(403).json({
                    status: false,
                    approvalStatus: existingApproval?.status || (user.status === "rejected" ? "rejected" : "deactivated"),
                    message: "Account is rejected or deactivated and cannot be modified",
                });
            }

            // User exists, update missing profile fields
            let profileUpdated = false;

            // Update profile details if not present
            const fieldsToUpdate = [
                'name', 'country', 'state', 'city',
                'postalCode', 'profilePicture',
                'username', 'phoneNumber', 'userType'
            ];

            fieldsToUpdate.forEach(field => {
                if (req.body[field] !== undefined) {
                    user[field] = req.body[field];
                    profileUpdated = true;
                }
            });

            if (!user.profileComplete) {
                if ((user.user_level || 0) < 1) user.user_level = 1;
                user.profileComplete = true;
                profileUpdated = true;

                // [OK] Award welcome bonus when profile is first completed
                try {
                    const alreadyGiven = await VaultTransaction.findOne({
                        email: user.email,
                        "metadata.type": "welcome_bonus",
                    });
                    if (!alreadyGiven) {
                        await VaultTransaction.create({
                            email: user.email,
                            type: "credit",
                            amount: 50,
                            metadata: {
                                type: "welcome_bonus",
                                description: "Welcome Bonus",
                                source: "signup",
                            },
                        });
                        console.log("Welcome bonus applied for:", user.email);
                    }
                } catch (bonusErr) {
                    console.error("Welcome bonus failed:", bonusErr.message);
                }
            }

            // Never auto-approve on profile submission
            if (user.status !== "active" && user.status !== "approved") {
                user.status = "pending";
                user.accountStatus = "pending";
            }

            // Save updated user details if any field was modified
            if (profileUpdated) {
                await user.save();
                console.log('User profile updated:', user);  // Debugging line

                // Sync to Approval collection
                let syncedApproval = existingApproval;
                try {
                    syncedApproval = await syncUserApprovalRecord(user);
                } catch (e) {
                    console.warn("Could not sync approval record in addUserProfile:", e.message);
                }

                return res.json({
                    status: true,
                    message: 'Profile details added successfully',
                    approvalStatus: syncedApproval?.status || (user.status === "active" ? "approved" : "pending"),
                    data: user,
                });
            } else {
                return res.json({
                    status: true,
                    message: 'Profile is already complete',
                    approvalStatus: existingApproval?.status || (user.status === "active" ? "approved" : "pending"),
                    data: user,
                });
            }
        } else {
            // Create a new user if not found (defaults to pending approval)
            const newUser = new userModel({
                email: cleanEmail || req.body.email,
                name: req.body.name,
                country: req.body.country,
                state: req.body.state,
                city: req.body.city,
                postalCode: req.body.postalCode,
                profilePicture: req.body.profilePicture,
                username: req.body.username,
                phoneNumber: req.body.phoneNumber,
                userType: req.body.userType || "student",
                user_level: 1,
                profileComplete: true,
                status: "pending",
                accountStatus: "pending",
            });

            await newUser.save();
            console.log('New user created:', newUser);

            // Sync new user to Approval collection
            let syncedApproval = null;
            try {
                syncedApproval = await syncUserApprovalRecord(newUser);
            } catch (e) {
                console.warn("Could not sync approval record for new user:", e.message);
            }

            // [OK] Award welcome bonus to brand new users
            try {
                const alreadyGiven = await VaultTransaction.findOne({
                    email: newUser.email,
                    "metadata.type": "welcome_bonus",
                });
                if (!alreadyGiven) {
                    await VaultTransaction.create({
                        email: newUser.email,
                        type: "credit",
                        amount: 50,
                        metadata: {
                            type: "welcome_bonus",
                            description: "Welcome Bonus",
                            source: "signup",
                        },
                    });
                    console.log("Welcome bonus applied for:", newUser.email);
                }
            } catch (bonusErr) {
                console.error("Welcome bonus failed:", bonusErr.message);
                // Never block signup if bonus fails
            }

            return res.json({
                status: true,
                message: 'User created successfully',
                data: newUser,
            });
        }
    } catch (err) {
        console.error('Error in addUserProfile:', err);
        return res.json({
            status: false,
            message: 'Error in adding user profile',
        });
    }
};

const updateUserProfile = async (req, res) => {
    try {
        const { profileDataId } = req.params;

        const allowedFields = [
            'name', 'country', 'state', 'city',
            'postalCode', 'profilePicture', 'username',
            'phoneNumber', 'userType',
            'financialSituation', 'school', 'performance',
            'curriculum', 'stream', 'grade', 'linkedin',
            'personality'
        ];

        const mongoose = require('mongoose');
        let user = null;

        if (profileDataId && mongoose.Types.ObjectId.isValid(profileDataId)) {
            user = await userModel.findById(profileDataId);
        }

        if (!user && req.body.email) {
            const rawEmail = (req.body.email || "").trim();
            user = await userModel.findOne({
                email: { $regex: buildEmailRegex(rawEmail) }
            });
        }

        if (!user) return res.json({ status: false, message: "User not found" });

        const existingApproval = user.email
            ? await Approval.findOne({ email: { $regex: buildEmailRegex(user.email) }, role: "User" })
            : null;
        if (isUserBlockedOrRejected(user, existingApproval)) {
            return res.status(403).json({
                status: false,
                approvalStatus: existingApproval?.status || (user.status === "rejected" ? "rejected" : "deactivated"),
                message: "Account is rejected or deactivated and cannot be modified",
            });
        }

        // [OK] Check for username conflict BEFORE saving
        if (req.body.username && req.body.username !== user.username) {
            const newUsernameLower = req.body.username.trim().toLowerCase();
            const conflict = await userModel.findOne({
                usernameLower: newUsernameLower,
                _id: { $ne: user._id },
            });
            if (conflict) {
                return res.json({ status: false, message: "Username already taken" });
            }
        }

        // [OK] Check for name validity if provided
        if (req.body.name !== undefined) {
            const nameVal = validatePersonName(req.body.name, "Full name");
            if (!nameVal.isValid) {
                return res.status(400).json({ status: false, message: nameVal.message });
            }
            req.body.name = nameVal.cleanName;
        }

        // [OK] Assign fields directly so Mongoose tracks changes
        allowedFields.forEach(field => {
            if (req.body[field] !== undefined) {
                user[field] = req.body[field];
            }
        });

        if (user.username) {
            user.username = user.username.trim();
            user.usernameLower = user.username.toLowerCase();
        }

        if (req.body.school || req.body.grade || req.body.financialSituation) {
            if ((user.user_level || 0) < 2) user.user_level = 2;
        }

        await user.save(); // [OK] Triggers pre("save") → usernameLower synced

        // [OK] Sync approval record if present so Admin dashboard stays updated
        let syncedApproval = existingApproval;
        try {
            syncedApproval = await syncUserApprovalRecord(user);
        } catch (e) {
            console.warn("Could not sync approval record in updateUserProfile:", e.message);
        }

        return res.json({
            status: true,
            message: "Profile updated successfully",
            approvalStatus: syncedApproval?.status || (user.status === "active" ? "approved" : "pending"),
            data: user,
        });
    } catch (err) {
        console.error("Error in updateUserProfile:", err);
        if (err.code === 11000 && err.keyPattern?.usernameLower) {
            return res.json({ status: false, message: "Username already taken" });
        }
        return res.status(500).json({ status: false, message: "Update failed" });
    }
};

// Controller to fetch user profile details
const getUserProfile = async (req, res) => {
    try {
        const rawEmail = (req.params.email || "").trim();
        const user = await userModel.findOne({
            email: { $regex: buildEmailRegex(rawEmail) }
        });

        if (!user) {
            return res.status(404).json({
                status: false,
                message: 'User not found',
            });
        }

        const approval = user.email
            ? await Approval.findOne({ email: { $regex: buildEmailRegex(user.email) }, role: "User" })
            : null;

        let approvalStatus = "pending";
        if (user.isBlocked || user.status === "inactive" || user.accountStatus === "inactive") {
            approvalStatus = approval?.status === "rejected" || user.status === "rejected" ? "rejected" : "deactivated";
        } else if (approval && approval.status) {
            approvalStatus = approval.status;
        } else if (user.status === "active" || user.status === "approved") {
            approvalStatus = "approved";
        } else if (user.status === "rejected") {
            approvalStatus = "rejected";
        }

        // Define required fields for profile completeness
        const requiredFields = [
            user.name,
            user.country,
            user.state,
            user.city,
            user.postalCode,
            user.profilePicture,
            user.phoneNumber,
        ];

        // Check if Level 1 + full 3-level profile are complete
        const isLevel1Complete = requiredFields.every((field) => field && String(field).trim() !== '');
        const isFullProfileComplete = Boolean(
            (user.user_level >= 3 && user.personality) ||
            (isLevel1Complete && user.school && user.grade && user.curriculum && user.personality)
        );

        return res.json({
            status: true,
            data: {
                ...user._doc,
                name: user.name || user.username || "",
                user_level: user.user_level || 0,
                approvalStatus,
                rejectionReason: approval?.reason || "",
                isProfileCompleted: isFullProfileComplete,
            },
            profileComplete: isLevel1Complete,
            isProfileCompleted: isFullProfileComplete,
            approvalStatus,
            rejectionReason: approval?.reason || "",
        });
    } catch (error) {
        console.error('Error in getUserProfile:', error);
        return res.status(500).json({
            status: false,
            message: 'Error in fetching user details',
        });
    }
};

const updateLevelTwoProfile = async (req, res) => {
    return updateUserProfile(req, res);
};

const addPersonality = async (req, res) => {
    const { userId, personality, email } = req.body; // Get userId and personality from the request body

    // Ensure personality is valid
    const validPersonalities = ['realistic', 'investigative', 'artistic', 'social', 'enterprising', 'conventional'];
    if (!validPersonalities.includes(personality)) {
        return res.status(400).json({ status: false, message: 'Invalid personality type' });
    }

    try {
        const mongoose = require('mongoose');
        let user = null;
        if (userId && mongoose.Types.ObjectId.isValid(userId)) {
            user = await userModel.findById(userId);
        }
        if (!user && (email || req.body.email)) {
            user = await userModel.findOne({ email: { $regex: buildEmailRegex(email || req.body.email) } });
        }

        // Check if the user exists
        if (!user) {
            return res.status(404).json({ status: false, message: 'User not found' });
        }

        const existingApproval = user.email
            ? await Approval.findOne({ email: { $regex: buildEmailRegex(user.email) }, role: "User" })
            : null;
        if (isUserBlockedOrRejected(user, existingApproval)) {
            return res.status(403).json({
                status: false,
                approvalStatus: existingApproval?.status || (user.status === "rejected" ? "rejected" : "deactivated"),
                message: 'Account is rejected or deactivated and cannot be modified',
            });
        }

        // Update the user's personality field & mark profile completed (keeping pending approval until Superadmin approves)
        user.personality = personality;
        user.user_level = 3;
        user.profileComplete = true;
        if (user.status !== "active" && user.status !== "approved") {
            user.status = "pending";
            user.accountStatus = "pending";
        }
        await user.save();

        const syncedApproval = await syncUserApprovalRecord(user).catch(() => existingApproval);

        // Respond with success
        return res.status(200).json({
            status: true,
            message: 'Personality data added successfully',
            approvalStatus: syncedApproval?.status || (user.status === "active" ? "approved" : "pending"),
            data: user,
        });
    } catch (error) {
        console.error('Error in addPersonality:', error);
        return res.status(500).json({ status: false, message: 'Server error' });
    }
};



module.exports = {
    addUserProfile,
    getUserProfile,
    updateUserProfile,
    updateLevelTwoProfile,
    addPersonality,
};