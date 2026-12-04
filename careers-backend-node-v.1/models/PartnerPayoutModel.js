const mongoose = require("mongoose");

const PartnerPayoutSchema = new mongoose.Schema(
  {
    partnerId: { type: String, required: true, index: true },
    partnerEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
    amount: { type: Number, required: true, min: 0.01 },
    currency: { type: String, default: "INR" },
    idempotencyKey: { type: String, unique: true, sparse: true },

    status: {
      type: String,
      enum: ["requested", "under_review", "approved", "processing", "completed", "failed", "rejected"],
      default: "requested",
      index: true,
    },

    settlementRef: { type: String, default: "" },
    payoutMethod: { type: String, default: "manual_admin_settlement" },
    failureReason: { type: String, default: "" },
    retryCount: { type: Number, default: 0 },

    reviewedBy: { type: String, default: "" },
    reviewedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },

    auditHistory: [
      {
        action: { type: String, required: true },
        fromStatus: { type: String, default: "" },
        toStatus: { type: String, default: "" },
        actorEmail: { type: String, default: "" },
        comment: { type: String, default: "" },
        timestamp: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model("partner_payouts", PartnerPayoutSchema);
