const mongoose = require("mongoose");

/**
 * Durable idempotency ledger recording events committed to marketplace_analytics.
 * Retention/TTL is intentionally unconfigured pending formal lifecycle approval.
 */
const MarketplaceAppliedEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true, index: true },
    serviceId: { type: String, required: true, index: true },
    appliedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: "applied_events" }
);

module.exports = mongoose.model("applied_events", MarketplaceAppliedEventSchema);
