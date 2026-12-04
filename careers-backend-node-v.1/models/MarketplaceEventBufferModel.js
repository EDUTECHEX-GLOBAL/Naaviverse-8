const mongoose = require("mongoose");

/**
 * Durable buffer for analytics events before/during atomic application.
 * Retention/TTL is intentionally unconfigured pending formal lifecycle approval.
 */
const MarketplaceEventBufferSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true, index: true },
    payloadHash: { type: String, required: true },
    serviceId: { type: String, required: true, index: true },
    action: { type: String, required: true },
    value: { type: Number, default: 1 },
    rating: { type: Number, default: null },
    partnerEmail: { type: String, default: "" },
    actorId: { type: String, default: "" },
    tenantId: { type: String, default: "naavi-mock" },
    status: {
      type: String,
      enum: ["PENDING", "PROCESSING", "APPLIED", "FAILED", "PERMANENTLY_FAILED"],
      default: "PENDING",
      index: true,
    },
    workerId: { type: String, default: null },
    fencingToken: { type: Number, default: 0 },
    leaseExpiresAt: { type: Number, default: 0 },
    attempts: { type: Number, default: 0 },
    nextRetryAt: { type: Number, default: 0 },
    lastError: { type: String, default: null },
    appliedAt: { type: Date, default: null },
    replayHistory: [
      {
        replayedBy: { type: String, default: "" },
        replayedByEmail: { type: String, default: "" },
        replayedAt: { type: Date, default: Date.now },
        reason: { type: String, default: "" },
      },
    ],
  },
  { timestamps: true, collection: "event_buffer" }
);

module.exports = mongoose.model("event_buffer", MarketplaceEventBufferSchema);
