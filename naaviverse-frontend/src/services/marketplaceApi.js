import axios from "axios";

const BASE_URL =
  process.env.REACT_APP_API_BASE_URL ||
  process.env.REACT_APP_API_URL ||
  "http://localhost:4545";

function getTokenForRole(role = "user") {
  if (role === "super-admin") {
    return localStorage.getItem("superAdminToken") || "";
  }
  if (role === "admin") {
    return (
      localStorage.getItem("adminToken") ||
      localStorage.getItem("superAdminToken") ||
      localStorage.getItem("authToken") ||
      ""
    );
  }
  return localStorage.getItem("authToken") || "";
}

function authConfig(role = "user", params = undefined) {
  const token = getTokenForRole(role);
  return {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(params ? { params } : {}),
  };
}

function extractErrorMessage(err, fallback = "Request failed") {
  return (
    err?.response?.data?.message ||
    err?.response?.data?.error ||
    err?.message ||
    fallback
  );
}

const marketplaceApi = {
  BASE_URL,
  extractErrorMessage,

  // ── Student: Recommendations & History (P2/P4/P5) ────────────────────────
  async getStepRecommendations(payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/recommendations/step`,
      payload,
      authConfig("user")
    );
    return res.data;
  },

  async getPathwayRecommendations(payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/recommendations/pathway`,
      payload,
      authConfig("user")
    );
    return res.data;
  },

  async getRecommendationHistory(params = {}) {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/intelligence/history`,
      authConfig("user", params)
    );
    return res.data;
  },

  async submitFeedback(payload = {}) {
    const idempotencyKey =
      payload.idempotencyKey ||
      (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `ui:${crypto.randomUUID()}`
        : `ui:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`);
    const body = { ...payload, idempotencyKey };
    const cfg = authConfig("user");
    cfg.headers = {
      ...(cfg.headers || {}),
      "x-idempotency-key": idempotencyKey,
    };

    try {
      const res = await axios.post(`${BASE_URL}/api/marketplace/analytics`, body, cfg);
      return res.data;
    } catch (err) {
      const status = err?.response?.status;
      if (!status || status >= 500) {
        const retryRes = await axios.post(`${BASE_URL}/api/marketplace/analytics`, body, cfg);
        return retryRes.data;
      }
      throw err;
    }
  },

  // ── Student: Transactions, Credits & External Confirm (P7) ───────────────
  async getSubscriptionStatus(email) {
    const res = await axios.get(
      `${BASE_URL}/api/subscriptions/status`,
      authConfig("user", { email })
    );
    return res.data;
  },

  async getStepUnlockStatus(stepId, email) {
    const res = await axios.get(
      `${BASE_URL}/api/subscriptions/step-unlock/check`,
      authConfig("user", { stepId, email })
    );
    return res.data;
  },

  async createTransactionOrder(payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/transactions/order`,
      payload,
      authConfig("user")
    );
    return res.data;
  },

  async verifyTransactionPayment(payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/transactions/verify`,
      payload,
      authConfig("user")
    );
    return res.data;
  },

  async unlockStepWithCredits(payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/transactions/credit-unlock`,
      payload,
      authConfig("user")
    );
    return res.data;
  },

  async recordExternalDirectTransaction(payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/transactions/external-confirm`,
      payload,
      authConfig("user")
    );
    return res.data;
  },

  async getUserTransactions(email) {
    const res = await axios.get(
      `${BASE_URL}/api/payment/transactions`,
      authConfig("user", { email })
    );
    return res.data;
  },

  async getUserPurchases(email) {
    const res = await axios.get(
      `${BASE_URL}/api/payment/user-purchases`,
      authConfig("user", { email })
    );
    return res.data;
  },

  // ── Partner: Onboarding, Resources, Earnings & Payouts (P8) ──────────────
  async registerPartnerOnboarding(payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/partners/register`,
      payload,
      { headers: { "Content-Type": "application/json" } }
    );
    return res.data;
  },

  async resubmitPartnerOnboarding(payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/partners/resubmit`,
      payload,
      authConfig("partner")
    );
    return res.data;
  },

  async submitPartnerResource(payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/partners/me/resources`,
      payload,
      authConfig("partner")
    );
    return res.data;
  },

  async listPartnerResources(params = {}) {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/partners/me/resources`,
      authConfig("partner", params)
    );
    return res.data;
  },

  async updatePartnerResource(resourceId, payload) {
    const res = await axios.patch(
      `${BASE_URL}/api/marketplace/partners/me/resources/${resourceId}`,
      payload,
      authConfig("partner")
    );
    return res.data;
  },

  async getPartnerEarnings(params = {}) {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/partners/me/earnings`,
      authConfig("partner", params)
    );
    return res.data;
  },

  async requestPartnerPayout(payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/partners/me/payouts`,
      payload,
      authConfig("partner")
    );
    return res.data;
  },

  async listPartnerPayouts() {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/partners/me/payouts`,
      authConfig("partner")
    );
    return res.data;
  },

  async getPartnerAnalytics(params = {}) {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/partners/me/analytics`,
      authConfig("partner", params)
    );
    return res.data;
  },

  // ── Path Engine Admin: Curation & Lifecycle (P6, no Super Admin ops) ─────
  async getPathEngineCurationInsights(params = {}) {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/path-engine/curation`,
      authConfig("admin", params)
    );
    return res.data;
  },

  async getStaleResources(params = {}) {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/admin/stale-check`,
      authConfig("admin", params)
    );
    return res.data;
  },

  async transitionResourceLifecycle(resourceId, payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/admin/lifecycle/${resourceId}`,
      payload,
      authConfig("admin")
    );
    return res.data;
  },

  async getResourceVerificationHistory(resourceId) {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/admin/verification-history/${resourceId}`,
      authConfig("admin")
    );
    return res.data;
  },

  // ── Super Admin: Governance, Partners, Payouts & Revenue (P6/P7/P8) ──────
  async getSuperAdminOverview(params = {}) {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/super-admin/overview`,
      authConfig("super-admin", params)
    );
    return res.data;
  },

  async getSuperAdminTransactionAnalytics(params = {}) {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/transactions/admin/analytics`,
      authConfig("super-admin", params)
    );
    return res.data;
  },

  async reconcileMarketplaceTransactions() {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/transactions/reconcile`,
      {},
      authConfig("super-admin")
    );
    return res.data;
  },

  async refundMarketplaceTransaction(payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/transactions/refund`,
      payload,
      authConfig("super-admin")
    );
    return res.data;
  },

  async listPartnersForAdmin(params = {}) {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/partners/admin/all`,
      authConfig("super-admin", params)
    );
    return res.data;
  },

  async reviewPartnerOnboarding(partnerId, payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/partners/admin/${partnerId}/review`,
      payload,
      authConfig("super-admin")
    );
    return res.data;
  },

  async reviewPartnerPayout(payoutId, payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/partners/admin/payouts/${payoutId}/review`,
      payload,
      authConfig("super-admin")
    );
    return res.data;
  },

  async superAdminTransitionResourceLifecycle(resourceId, payload) {
    const res = await axios.post(
      `${BASE_URL}/api/marketplace/admin/lifecycle/${resourceId}`,
      payload,
      authConfig("super-admin")
    );
    return res.data;
  },

  async superAdminGetVerificationHistory(resourceId) {
    const res = await axios.get(
      `${BASE_URL}/api/marketplace/admin/verification-history/${resourceId}`,
      authConfig("super-admin")
    );
    return res.data;
  },
};

export default marketplaceApi;
