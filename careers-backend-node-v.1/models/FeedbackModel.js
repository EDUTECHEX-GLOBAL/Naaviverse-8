const mongoose = require("mongoose");

const FeedbackSchema = new mongoose.Schema(
  {
    studentEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    type: {
      type: String,
      enum: ["step", "marketplace"],
      required: true,
    },
    pathId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "paths",
      required: function () {
        return this.type === "step";
      },
      default: null,
    },
    stepId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "career_steps",
      required: function () {
        return this.type === "step";
      },
      default: null,
    },
    // viewType applies only when type === 'step' (macro, micro, nano)
    viewType: {
      type: String,
      enum: ["macro", "micro", "nano"],
      default: undefined,
    },
    // providerName & providerType apply only when type === 'marketplace'
    providerName: {
      type: String,
      default: "",
    },
    providerType: {
      type: String,
      default: "",
    },
    resourceId: {
      type: String,
      default: "",
    },
    resourceSource: {
      type: String,
      enum: ["s3_excel", "mongodb", "verified_external", ""],
      default: "",
    },
    action: {
      type: String,
      required: true, // e.g. helpful, notRelevant, comment, skip
    },
    comment: {
      type: String,
      default: "",
    },
    path_source: {
      type: String,
      enum: ["AI", "PARTNER"],
      default: "AI",
    },
    owner_id: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: ["pending", "synced", "failed"],
      default: "pending",
    },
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

module.exports = mongoose.model("Feedback", FeedbackSchema);
