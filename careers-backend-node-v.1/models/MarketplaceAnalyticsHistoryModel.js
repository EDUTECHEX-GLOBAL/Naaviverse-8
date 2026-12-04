const mongoose = require("mongoose");

/**
 * Preserved historical candidate analytics records (uncertain/colliding).
 * Excluded from live ranking, partner quality scores, and conversion metrics.
 */
const MarketplaceAnalyticsHistorySchema = new mongoose.Schema(
  {
    service_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    linkedCanonicalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "marketplace_items",
      required: true,
      index: true,
    },
    uncertaintyClass: {
      type: String,
      enum: ["POSSIBLE_DUPLICATE_ACTIVITY", "MANUAL_REVIEW_REQUIRED", "INSUFFICIENT_EVIDENCE", "SAFE_TO_SUM"],
      required: true,
    },
    originalAnalyticsId: { type: mongoose.Schema.Types.ObjectId, default: null },
    partner_id: { type: String, default: "" },
    partner_email: { type: String, default: "" },
    views: { type: Number, default: 0 },
    clicks: { type: Number, default: 0 },
    cart_additions: { type: Number, default: 0 },
    wishlist_count: { type: Number, default: 0 },
    purchase_count: { type: Number, default: 0 },
    completion_count: { type: Number, default: 0 },
    repeat_purchases: { type: Number, default: 0 },
    average_rating: { type: Number, default: 0 },
    rating_count: { type: Number, default: 0 },
    helpful_feedback: { type: Number, default: 0 },
    not_relevant_feedback: { type: Number, default: 0 },
    comments: { type: Number, default: 0 },
    replacement_requests: { type: Number, default: 0 },
    refund_count: { type: Number, default: 0 },
    complaint_count: { type: Number, default: 0 },
    cancellation_count: { type: Number, default: 0 },
    last_updated: { type: Date, default: null },
  },
  { timestamps: true, collection: "marketplace_analytics_history" }
);

module.exports = mongoose.model("marketplace_analytics_history", MarketplaceAnalyticsHistorySchema);
