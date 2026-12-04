const mongoose = require("mongoose");

const MarketplaceSchema = new mongoose.Schema(
{
  partner_email: { type: String, required: true },

  path_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "paths",
  },

  step_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "career_steps",
  },

  layer: {
    type: String,
    enum: ["macro","micro","nano"],
    required: true
  },

  role: { type: String },
  category: {
    type: String,
    enum: ["mentor", "vendor", "distributor", "institution", "resource"],
    default: "vendor"
  },
  name: { type: String },

  access: { type: String },
  cost: { type: String },

  goal: { type: String },
  outcomes: { type: String },

  iterations: { type: String },
  duration: { type: String },

  discount: { type: String },
  features: { type: String },

  status: {
    type: String,
    enum: ["draft", "pending_review", "approved", "active", "inactive", "rejected", "expired"],
    default: "active"
  },

  approvedAt: { type: Date, default: null },
  approvedBy: { type: String, default: "" },
  rejectedAt: { type: Date, default: null },
  rejectedBy: { type: String, default: "" },
  rejectionReason: { type: String, default: "" },
  lastVerifiedAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  adminComments: [
    {
      comment: { type: String, required: true },
      authorEmail: { type: String, default: "" },
      authorRole: { type: String, default: "admin" },
      createdAt: { type: Date, default: Date.now },
    }
  ],
  verificationHistory: [
    {
      action: { type: String, required: true },
      fromStatus: { type: String, default: "" },
      toStatus: { type: String, default: "" },
      actorEmail: { type: String, default: "" },
      actorRole: { type: String, default: "" },
      comment: { type: String, default: "" },
      timestamp: { type: Date, default: Date.now },
    }
  ],

},
{ timestamps:true }
);

module.exports = mongoose.model("marketplace_items", MarketplaceSchema);
