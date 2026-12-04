const mongoose = require("mongoose");

const PaymentSchema = new mongoose.Schema(
  {
    userEmail: { type: String, required: true },
    profileId: { type: String },
    productId: { type: String, required: true },
    productName: { type: String, required: true },

    billingMethod: {
      type: String,
      enum: ["monthly", "annual", "lifetime"],
      required: true,
    },

    // tier: macro (free pathway/services), micro (subscriptions/guided), nano (per-step unlock)
    tier: {
      type: String,
      enum: ["macro", "micro", "nano"],
      default: "micro",
    },

    // planTier: matches frontend plan keys exactly
    planTier: {
      type: String,
      enum: ["standard", "pro", "proplus"],
      default: null,
    },

    amount: { type: Number, required: true },
    currency: { type: String, default: "INR" },

    status: {
      type: String,
      enum: ["pending", "paid", "failed", "refunded", "partially_refunded"],
      default: "pending",
    },

    idempotencyKey: { type: String, index: true, sparse: true },
    stepId: { type: String, default: "" },
    resourceId: { type: String, default: "" },
    resourceIds: [{ type: String }],
    resourceSource: { type: String, enum: ["mongodb", "s3_excel", "verified_external", ""], default: "" },
    workflowType: { type: String, enum: ["internal", "external_direct"], default: "internal" },
    externalConfirmationRef: { type: String, default: "" },

    grossAmount: { type: Number, default: 0 },
    commissionRate: { type: Number, default: 0 },
    platformFee: { type: Number, default: 0 },
    partnerAmount: { type: Number, default: 0 },
    commissionStatus: {
      type: String,
      enum: ["none", "pending", "approved", "settled", "reversed"],
      default: "none",
    },

    refundId: { type: String, default: null },
    refundAmount: { type: Number, default: 0 },
    refundStatus: { type: String, default: null },
    refundReason: { type: String, default: null },
    refundedAt: { type: Date, default: null },
    webhookEventIds: [{ type: String }],

    razorpayOrderId: { type: String },
    razorpayPaymentId: { type: String },
    razorpaySignature: { type: String },
    partnerId: { type: String, default: null },
    partnerEmail: { type: String, default: null },

    // Failure tracking details
    failureReason: { type: String, default: null },
    errorCode: { type: String, default: null },
    errorDescription: { type: String, default: null },
    errorSource: { type: String, default: null },
    errorStep: { type: String, default: null },

    // Recoverable analytics enqueue tracking
    analyticsEventId: { type: String, default: null },
    analyticsEnqueueStatus: {
      type: String,
      enum: ["none", "pending", "enqueued", "enqueue_failed"],
      default: "none",
    },
    analyticsEnqueueError: { type: String, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Payment", PaymentSchema);