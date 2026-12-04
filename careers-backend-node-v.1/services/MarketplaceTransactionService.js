const crypto = require("crypto");
const Razorpay = require("razorpay");
const Payment = require("../models/PaymentModel");
const Subscription = require("../models/SubscriptionModel");
const VaultTransaction = require("../models/VaultTransactionModel");
const {
  buildPaymentPurchaseEventId,
  enqueueAndMaybeProcess,
} = require("./MarketplaceEventBufferService");

const CREDIT_COSTS = {
  login_bonus: 50,
  micro: 2,
  nano: 4,
};

function timingSafeHexEqual(a, b) {
  if (!a || !b || typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Computes Vault credit balance respecting 14-day welcome_bonus expiry rules.
 */
function computeVaultBalance(txns = []) {
  const now = new Date();
  const bonusTxn = txns.find((t) => t.type === "credit" && t.metadata?.type === "welcome_bonus");

  let bonusExpired = false;
  if (bonusTxn) {
    let expiryDate;
    if (bonusTxn.expiresAt) {
      expiryDate = new Date(bonusTxn.expiresAt);
    } else {
      expiryDate = new Date(bonusTxn.timestamp);
      expiryDate.setDate(expiryDate.getDate() + 14);
    }
    bonusExpired = expiryDate < now;
  }

  const totalCredits = txns.filter((t) => t.type === "credit").reduce((s, t) => s + Number(t.amount || 0), 0);
  const totalDebits = txns.filter((t) => t.type === "debit").reduce((s, t) => s + Number(t.amount || 0), 0);
  let balance = totalCredits - totalDebits;

  if (bonusExpired && bonusTxn) {
    const bonusAmount = Number(bonusTxn.amount || 0);
    const bonusSpent = Math.min(bonusAmount, totalDebits);
    const unusedBonus = bonusAmount - bonusSpent;
    balance -= unusedBonus;
  }

  return Math.max(0, balance);
}

class MarketplaceTransactionService {
  constructor(options = {}) {
    this._userLocks = new Map();
    this._razorpayFactory = options.razorpayFactory || null;
  }

  _getRazorpayClient() {
    if (typeof this._razorpayFactory === "function") {
      return this._razorpayFactory();
    }
    const keyId = process.env.RAZORPAY_KEY_ID || "";
    const keySecret = process.env.RAZORPAY_SECRET_KEY || "";
    if (!keyId || !keySecret) {
      const err = new Error("Razorpay gateway credentials are not configured");
      err.statusCode = 503;
      throw err;
    }
    return new Razorpay({ key_id: keyId, key_secret: keySecret });
  }

  /**
   * Serializes concurrent credit/entitlement mutations per student email.
   */
  async _withUserLock(email, fn) {
    const key = String(email || "").trim().toLowerCase();
    const prev = this._userLocks.get(key) || Promise.resolve();
    let release;
    const current = new Promise((res) => { release = res; });
    const nextChain = prev.then(() => current);
    this._userLocks.set(key, nextChain);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this._userLocks.get(key) === nextChain) {
        this._userLocks.delete(key);
      }
    }
  }

  // ── 1. Credit Management (Atomic, Idempotent, Auditable) ───────────────────
  async getCreditBalance(email) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    const txns = await VaultTransaction.find({ email: cleanEmail }).lean();
    return computeVaultBalance(txns);
  }

  async allocateCredits({ email, amount, type = "credit_allocation", description = "", source = "system", expiresAt = null, idempotencyKey = null, referenceId = "" }) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    const numAmt = Number(amount);
    if (!cleanEmail || !Number.isFinite(numAmt) || numAmt <= 0) {
      const err = new Error("Valid email and positive credit amount are required");
      err.statusCode = 400;
      throw err;
    }

    return this._withUserLock(cleanEmail, async () => {
      if (idempotencyKey) {
        const existing = await VaultTransaction.findOne({ email: cleanEmail, idempotencyKey }).lean();
        if (existing) {
          const balance = await this.getCreditBalance(cleanEmail);
          return { duplicate: true, transaction: existing, balance };
        }
      }

      const txn = await VaultTransaction.create({
        email: cleanEmail,
        type: "credit",
        amount: numAmt,
        expiresAt,
        idempotencyKey: idempotencyKey || undefined,
        referenceId,
        metadata: { type, description, source },
      });
      const balance = await this.getCreditBalance(cleanEmail);
      return { duplicate: false, transaction: txn, balance };
    });
  }

  async deductCreditsAtomic({ email, amount, stepId = "", layer = "", description = "", idempotencyKey = null, referenceId = "" }) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    const numAmt = Number(amount);
    if (!cleanEmail || !Number.isFinite(numAmt) || numAmt <= 0) {
      const err = new Error("Valid email and positive credit amount are required");
      err.statusCode = 400;
      throw err;
    }

    return this._withUserLock(cleanEmail, async () => {
      if (idempotencyKey) {
        const existing = await VaultTransaction.findOne({ email: cleanEmail, idempotencyKey }).lean();
        if (existing) {
          const balance = await this.getCreditBalance(cleanEmail);
          return { duplicate: true, transaction: existing, balance };
        }
      }

      const currentBalance = await this.getCreditBalance(cleanEmail);
      if (currentBalance < numAmt) {
        const err = new Error(`Insufficient credits: balance=${currentBalance}, required=${numAmt}`);
        err.statusCode = 400;
        err.code = "INSUFFICIENT_CREDITS";
        throw err;
      }

      const txn = await VaultTransaction.create({
        email: cleanEmail,
        type: "debit",
        amount: numAmt,
        idempotencyKey: idempotencyKey || undefined,
        referenceId: referenceId || stepId,
        metadata: {
          type: "marketplace_unlock",
          description: description || `Unlocked ${layer || "step"} ${stepId}`.trim(),
          source: "marketplace_credit_ledger",
        },
      });

      const newBalance = await this.getCreditBalance(cleanEmail);
      return { duplicate: false, transaction: txn, balance: newBalance };
    });
  }

  async refundCredits({ email, amount, referenceId, reason = "Credit refund", idempotencyKey = null }) {
    return this.allocateCredits({
      email,
      amount,
      type: "credit_refund",
      description: reason,
      source: "refund_reversal",
      idempotencyKey: idempotencyKey || (referenceId ? `refund_${referenceId}` : null),
      referenceId,
    });
  }

  // ── 2. Step Credit Unlock & Macro/Micro/Nano Entitlements ──────────────────
  async unlockStepWithCredits({ email, stepId, layer, resourceId = "", idempotencyKey = null }) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanLayer = String(layer || "").trim().toLowerCase();
    if (!cleanEmail || !stepId || !["micro", "nano"].includes(cleanLayer)) {
      const err = new Error("Valid email, stepId, and layer (micro|nano) are required");
      err.statusCode = 400;
      throw err;
    }

    const creditCost = CREDIT_COSTS[cleanLayer];
    const dedupeKey = idempotencyKey || `unlock_${cleanEmail}_${stepId}_${cleanLayer}`;

    // Check if already unlocked to prevent duplicate deductions & duplicate entitlements
    const existingSub = await Subscription.findOne({ userEmail: cleanEmail }).lean();
    const alreadyUnlocked = existingSub?.unlockedSteps?.some(
      (u) => String(u.step_id) === String(stepId) && u.layer === cleanLayer
    );
    if (alreadyUnlocked) {
      const balance = await this.getCreditBalance(cleanEmail);
      return { alreadyUnlocked: true, creditsSpent: 0, balance, layer: cleanLayer, stepId };
    }

    const deduction = await this.deductCreditsAtomic({
      email: cleanEmail,
      amount: creditCost,
      stepId,
      layer: cleanLayer,
      idempotencyKey: dedupeKey,
      referenceId: resourceId || stepId,
    });

    await Subscription.findOneAndUpdate(
      { userEmail: cleanEmail },
      {
        $setOnInsert: {
          userEmail: cleanEmail,
          productId: "naavi-credits",
          productName: "Naavi Credit Unlock",
          tier: "credit_only",
          billingMethod: "credit_only",
          status: "active",
        },
        $push: {
          unlockedSteps: {
            step_id: String(stepId),
            layer: cleanLayer,
            credits_spent: creditCost,
            unlocked_at: new Date(),
          },
        },
      },
      { upsert: true, new: true }
    );

    return {
      alreadyUnlocked: false,
      creditsSpent: creditCost,
      balance: deduction.balance,
      layer: cleanLayer,
      stepId,
      transactionId: deduction.transaction?._id || null,
    };
  }

  // ── 3. Commission Calculation (Never Invents Rates) ────────────────────────
  computeCommissionSplit(grossAmount, { workflowType = "internal", commissionRateOverride = null } = {}) {
    const gross = Math.max(0, Number(grossAmount) || 0);
    if (workflowType === "external_direct" || gross === 0) {
      return {
        grossAmount: gross,
        commissionRate: 0,
        platformFee: 0,
        partnerAmount: gross,
        commissionStatus: "none",
      };
    }

    const envRate = process.env.NAAVI_PLATFORM_COMMISSION_RATE !== undefined
      ? Number(process.env.NAAVI_PLATFORM_COMMISSION_RATE)
      : null;
    const rate = commissionRateOverride !== null && commissionRateOverride !== undefined
      ? Number(commissionRateOverride)
      : (Number.isFinite(envRate) ? envRate : 0);

    const boundedRate = Math.min(1, Math.max(0, rate));
    const platformFee = Math.round(gross * boundedRate * 100) / 100;
    const partnerAmount = Math.round((gross - platformFee) * 100) / 100;

    return {
      grossAmount: gross,
      commissionRate: boundedRate,
      platformFee,
      partnerAmount,
      commissionStatus: gross > 0 ? "pending" : "none",
    };
  }

  // ── 4. Marketplace Order Creation & Signature Verification ─────────────────
  async createMarketplaceOrder({
    userEmail,
    resourceId,
    productName,
    amount,
    currency = "INR",
    tier = "micro",
    billingMethod = "lifetime",
    stepId = "",
    resourceSource = "mongodb",
    partnerId = null,
    partnerEmail = null,
    allowExternalCheckout = false,
    idempotencyKey = null,
  }) {
    const cleanEmail = String(userEmail || "").trim().toLowerCase();
    const cleanTier = String(tier || "micro").toLowerCase();
    if (!cleanEmail || !resourceId) {
      const err = new Error("userEmail and resourceId are required");
      err.statusCode = 400;
      throw err;
    }

    // External provider-direct resources do not collect Naavi payments unless explicitly configured
    if ((resourceSource === "verified_external" || resourceSource === "s3_excel") && !allowExternalCheckout) {
      const err = new Error("External marketplace resources use provider-direct checkout; Naavi payment collection is disabled");
      err.statusCode = 400;
      err.code = "EXTERNAL_DIRECT_ONLY";
      throw err;
    }

    if (idempotencyKey) {
      const existing = await Payment.findOne({ userEmail: cleanEmail, idempotencyKey }).lean();
      if (existing) {
        return { duplicate: true, payment: existing, order: { id: existing.razorpayOrderId || `free_${existing._id}` } };
      }
    }

    const numAmount = Math.max(0, Number(amount) || 0);
    if (cleanTier === "macro" || numAmount === 0) {
      const freePayment = await Payment.create({
        userEmail: cleanEmail,
        productId: String(resourceId),
        productName: productName || "Naavi Marketplace Resource",
        billingMethod: "lifetime",
        tier: cleanTier === "nano" ? "nano" : cleanTier === "micro" ? "micro" : "macro",
        planTier: "standard",
        amount: 0,
        currency,
        status: "paid",
        stepId: String(stepId || ""),
        resourceId: String(resourceId),
        resourceSource,
        workflowType: "internal",
        partnerId,
        partnerEmail,
        idempotencyKey: idempotencyKey || undefined,
      });
      return { duplicate: false, free: true, payment: freePayment, order: { id: `free_${freePayment._id}` } };
    }

    const commission = this.computeCommissionSplit(numAmount, { workflowType: "internal" });
    const payment = await Payment.create({
      userEmail: cleanEmail,
      productId: String(resourceId),
      productName: productName || "Naavi Marketplace Resource",
      billingMethod,
      tier: cleanTier === "nano" ? "nano" : "micro",
      planTier: "standard",
      amount: numAmount,
      currency,
      status: "pending",
      stepId: String(stepId || ""),
      resourceId: String(resourceId),
      resourceSource,
      workflowType: "internal",
      partnerId,
      partnerEmail,
      idempotencyKey: idempotencyKey || undefined,
      ...commission,
    });

    const rzp = this._getRazorpayClient();
    const order = await rzp.orders.create({
      amount: Math.round(numAmount * 100),
      currency,
      receipt: `mkt_${payment._id}`,
      notes: { userEmail: cleanEmail, resourceId: String(resourceId), stepId: String(stepId || ""), tier: cleanTier },
    });

    payment.razorpayOrderId = order.id;
    await payment.save();

    return { duplicate: false, free: false, payment, order };
  }

  async verifyMarketplacePayment({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      const err = new Error("razorpay_order_id, razorpay_payment_id, and razorpay_signature are required");
      err.statusCode = 400;
      throw err;
    }

    const secret = process.env.RAZORPAY_SECRET_KEY || "";
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (!timingSafeHexEqual(expectedSig, razorpay_signature)) {
      await Payment.findOneAndUpdate(
        { razorpayOrderId: razorpay_order_id, status: { $ne: "paid" } },
        {
          status: "failed",
          razorpayPaymentId: razorpay_payment_id,
          failureReason: "Invalid Razorpay payment signature",
          errorCode: "INVALID_SIGNATURE",
        }
      );
      const err = new Error("Invalid payment signature");
      err.statusCode = 400;
      throw err;
    }

    const existing = await Payment.findOne({ razorpayOrderId: razorpay_order_id });
    if (!existing) {
      const err = new Error("Payment record not found");
      err.statusCode = 404;
      throw err;
    }

    // Idempotent check: already paid
    if (existing.status === "paid" && existing.razorpayPaymentId === razorpay_payment_id) {
      return { alreadyProcessed: true, payment: existing };
    }

    existing.status = "paid";
    existing.razorpayPaymentId = razorpay_payment_id;
    existing.razorpaySignature = razorpay_signature;
    if (existing.commissionStatus === "pending") {
      existing.commissionStatus = "approved";
    }
    if (existing.resourceId) {
      existing.analyticsEventId = buildPaymentPurchaseEventId("razorpay", razorpay_payment_id);
      existing.analyticsEnqueueStatus = "pending";
    }
    await existing.save();

    await this._activateEntitlementForPayment(existing);

    if (existing.resourceId) {
      const eventId = buildPaymentPurchaseEventId("razorpay", razorpay_payment_id);
      try {
        await enqueueAndMaybeProcess({
          idempotencyKey: eventId,
          serviceId: existing.resourceId,
          action: "purchase",
          partnerEmail: existing.partnerEmail || "",
          actorId: existing.userEmail || "",
          workerId: "tx_verify_inline_worker",
        });
        existing.analyticsEventId = eventId;
        existing.analyticsEnqueueStatus = "enqueued";
        existing.analyticsEnqueueError = null;
        await existing.save().catch(() => {});
      } catch (err) {
        existing.analyticsEventId = eventId;
        existing.analyticsEnqueueStatus = "enqueue_failed";
        existing.analyticsEnqueueError = err.message;
        await existing.save().catch(() => {});
      }
    }

    return { alreadyProcessed: false, payment: existing };
  }

  async _activateEntitlementForPayment(payment) {
    if (!payment || !["micro", "nano"].includes(payment.tier)) return;

    const endDate =
      payment.billingMethod === "annual"
        ? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
        : payment.billingMethod === "monthly"
          ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
          : null;

    const sub = await Subscription.findOne({ userEmail: payment.userEmail, productId: payment.productId });
    if (sub && payment.stepId) {
      const hasStep = (sub.unlockedSteps || []).some(
        (u) => String(u.step_id) === String(payment.stepId) && u.layer === payment.tier
      );
      if (hasStep) return; // Prevent duplicate entitlement
    }

    const updateDoc = {
      $set: {
        userEmail: payment.userEmail,
        productId: payment.productId,
        productName: payment.productName || "Naavi Marketplace",
        billingMethod: payment.billingMethod || "lifetime",
        tier: payment.tier,
        planTier: payment.planTier || "standard",
        startDate: new Date(),
        endDate,
        status: "active",
      },
    };
    if (payment.stepId) {
      updateDoc.$push = {
        unlockedSteps: {
          step_id: String(payment.stepId),
          layer: payment.tier,
          credits_spent: 0,
          unlocked_at: new Date(),
        },
      };
    }

    await Subscription.findOneAndUpdate(
      { userEmail: payment.userEmail, productId: payment.productId },
      updateDoc,
      { upsert: true, new: true }
    );
  }

  // ── 5. Webhook Verification (HMAC + Event Deduplication) ─────────────────
  async handleWebhook({ rawBody, signature, eventId = "", payload }) {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_SECRET_KEY || "";
    if (!webhookSecret || !signature) {
      const err = new Error("Missing webhook signature or secret");
      err.statusCode = 400;
      throw err;
    }

    const bodyStr = typeof rawBody === "string" ? rawBody : JSON.stringify(payload || {});
    const expected = crypto.createHmac("sha256", webhookSecret).update(bodyStr).digest("hex");
    if (!timingSafeHexEqual(expected, signature)) {
      const err = new Error("Invalid webhook signature");
      err.statusCode = 400;
      throw err;
    }

    const evt = payload || JSON.parse(bodyStr);
    const eventType = evt.event;
    const entity = evt.payload?.payment?.entity || evt.payload?.refund?.entity || {};
    const orderId = entity.order_id;
    const paymentId = entity.payment_id || entity.id;

    if (!orderId && !paymentId) {
      return { processed: false, reason: "NO_ORDER_OR_PAYMENT_ID" };
    }

    const payment = await Payment.findOne(orderId ? { razorpayOrderId: orderId } : { razorpayPaymentId: paymentId });
    if (!payment) {
      return { processed: false, reason: "PAYMENT_NOT_FOUND" };
    }

    // Duplicate webhook protection
    if (eventId && Array.isArray(payment.webhookEventIds) && payment.webhookEventIds.includes(eventId)) {
      return { duplicate: true, processed: false, paymentId: payment._id };
    }

    if (eventId) {
      payment.webhookEventIds = payment.webhookEventIds || [];
      payment.webhookEventIds.push(eventId);
    }

    if (eventType === "payment.captured" && payment.status !== "paid") {
      const itemIds =
        Array.isArray(payment.resourceIds) && payment.resourceIds.length > 0
          ? payment.resourceIds.filter(Boolean)
          : payment.resourceId
            ? [payment.resourceId]
            : [];
      payment.status = "paid";
      payment.razorpayPaymentId = paymentId;
      if (payment.commissionStatus === "pending") payment.commissionStatus = "approved";
      if (itemIds.length > 0 && paymentId) {
        payment.analyticsEventId = buildPaymentPurchaseEventId(
          "razorpay",
          paymentId,
          itemIds.length > 1 ? itemIds[0] : null
        );
        payment.analyticsEnqueueStatus = "pending";
      }
      await payment.save();
      await this._activateEntitlementForPayment(payment);
      if (itemIds.length > 0 && paymentId) {
        let lastEventId = payment.analyticsEventId;
        let enqueueFailedErr = null;
        for (const itemServiceId of itemIds) {
          const eventId = buildPaymentPurchaseEventId(
            "razorpay",
            paymentId,
            itemIds.length > 1 ? itemServiceId : null
          );
          lastEventId = eventId;
          try {
            await enqueueAndMaybeProcess({
              idempotencyKey: eventId,
              serviceId: itemServiceId,
              action: "purchase",
              partnerEmail: payment.partnerEmail || "",
              actorId: payment.userEmail || "",
              workerId: "tx_webhook_inline_worker",
            });
          } catch (err) {
            enqueueFailedErr = err;
          }
        }
        payment.analyticsEventId = lastEventId;
        payment.analyticsEnqueueStatus = enqueueFailedErr ? "enqueue_failed" : "enqueued";
        payment.analyticsEnqueueError = enqueueFailedErr ? enqueueFailedErr.message : null;
        await payment.save().catch(() => {});
      }
    } else if (eventType === "payment.failed" && payment.status !== "paid") {
      payment.status = "failed";
      payment.failureReason = entity.error_description || "Payment failed via webhook";
      payment.errorCode = entity.error_code || "WEBHOOK_FAILED";
      await payment.save();
    } else if (eventType === "refund.processed") {
      const refundAmt = entity.amount ? entity.amount / 100 : payment.amount;
      payment.status = refundAmt >= payment.amount ? "refunded" : "partially_refunded";
      payment.refundStatus = "processed";
      payment.refundId = entity.id || payment.refundId;
      payment.refundAmount = refundAmt;
      payment.refundedAt = new Date();
      payment.commissionStatus = "reversed";
      await payment.save();
      await Subscription.findOneAndUpdate(
        { userEmail: payment.userEmail, productId: payment.productId },
        { $set: { status: "expired" } }
      );
    } else {
      await payment.save();
    }

    return { duplicate: false, processed: true, eventType, payment };
  }

  // ── 6. Refunds & Reconciliation ────────────────────────────────────────────
  async processRefund({ paymentId, amount = null, reason = "Admin refund" }) {
    const payment = await Payment.findById(paymentId);
    if (!payment) {
      const err = new Error("Payment record not found");
      err.statusCode = 404;
      throw err;
    }
    if (payment.status !== "paid") {
      const err = new Error(`Cannot refund payment in status "${payment.status}"`);
      err.statusCode = 400;
      throw err;
    }

    const refundAmt = amount !== null && amount !== undefined ? Math.min(payment.amount, Number(amount)) : payment.amount;
    let rzpRefund = null;
    if (payment.razorpayPaymentId && payment.amount > 0) {
      const rzp = this._getRazorpayClient();
      rzpRefund = await rzp.payments.refund(payment.razorpayPaymentId, {
        amount: Math.round(refundAmt * 100),
        notes: { reason },
      });
    }

    payment.status = refundAmt >= payment.amount ? "refunded" : "partially_refunded";
    payment.refundId = rzpRefund?.id || `local_ref_${payment._id}`;
    payment.refundAmount = refundAmt;
    payment.refundStatus = "processed";
    payment.refundReason = reason;
    payment.refundedAt = new Date();
    payment.commissionStatus = "reversed";
    await payment.save();

    // Revoke active entitlement
    await Subscription.findOneAndUpdate(
      { userEmail: payment.userEmail, productId: payment.productId },
      { $set: { status: "expired" } }
    );

    return payment;
  }

  async reconcilePendingPayments() {
    const pending = await Payment.find({
      status: "pending",
      razorpayOrderId: { $exists: true, $ne: null },
    }).limit(50);

    const rzp = this._getRazorpayClient();
    const reconciled = [];

    for (const p of pending) {
      try {
        const orderPayments = await rzp.orders.fetchPayments(p.razorpayOrderId);
        const items = orderPayments?.items || [];
        const captured = items.find((it) => it.status === "captured");
        if (captured) {
          p.status = "paid";
          p.razorpayPaymentId = captured.id;
          if (p.commissionStatus === "pending") p.commissionStatus = "approved";
          await p.save();
          await this._activateEntitlementForPayment(p);
          reconciled.push({ paymentId: p._id, newStatus: "paid" });
        } else if (items.length > 0 && items.every((it) => it.status === "failed")) {
          p.status = "failed";
          p.failureReason = items[0].error_description || "Reconciled as failed";
          await p.save();
          reconciled.push({ paymentId: p._id, newStatus: "failed" });
        }
      } catch (_) {}
    }

    return { checked: pending.length, reconciled };
  }

  // ── 7. External Provider-Direct Transaction Evidence ───────────────────────
  async recordExternalDirectTransaction({ userEmail, resourceId, productName, partnerId = null, partnerEmail = null, amount = 0, confirmationRef, stepId = "" }) {
    if (!confirmationRef || !String(confirmationRef).trim()) {
      const err = new Error("External provider-direct transaction requires confirmationRef evidence");
      err.statusCode = 400;
      throw err;
    }

    const payment = await Payment.create({
      userEmail: String(userEmail || "").trim().toLowerCase(),
      productId: String(resourceId),
      productName: productName || "External Provider Resource",
      billingMethod: "lifetime",
      tier: "macro",
      amount: Math.max(0, Number(amount) || 0),
      status: "paid",
      stepId: String(stepId || ""),
      resourceId: String(resourceId),
      resourceSource: "verified_external",
      workflowType: "external_direct",
      partnerId,
      partnerEmail,
      externalConfirmationRef: String(confirmationRef).trim(),
      commissionStatus: "none",
      grossAmount: Math.max(0, Number(amount) || 0),
      platformFee: 0,
      partnerAmount: Math.max(0, Number(amount) || 0),
    });
    return payment;
  }

  // ── 8. Admin & Partner Transaction Intelligence ────────────────────────────
  async getAdminTransactionAnalytics(filters = {}) {
    const query = {};
    if (filters.partnerId) query.partnerId = String(filters.partnerId).trim();
    if (filters.status) query.status = String(filters.status).trim();
    if (filters.startDate || filters.endDate) {
      query.createdAt = {};
      if (filters.startDate) query.createdAt.$gte = new Date(filters.startDate);
      if (filters.endDate) query.createdAt.$lte = new Date(filters.endDate);
    }

    const [payments, vaultTxns] = await Promise.all([
      Payment.find(query).select("-razorpaySignature -webhookEventIds").sort({ createdAt: -1 }).lean().catch(() => []),
      VaultTransaction.find().lean().catch(() => []),
    ]);

    let paidCount = 0, failedCount = 0, pendingCount = 0, refundedCount = 0;
    let totalRevenue = 0, totalRefunds = 0, totalPlatformFee = 0, totalPartnerCommissions = 0;

    for (const p of payments) {
      if (p.status === "paid") {
        paidCount++;
        totalRevenue += Number(p.amount || 0);
        totalPlatformFee += Number(p.platformFee || 0);
        totalPartnerCommissions += Number(p.partnerAmount || 0);
      } else if (p.status === "failed") {
        failedCount++;
      } else if (p.status === "pending") {
        pendingCount++;
      } else if (p.status === "refunded" || p.status === "partially_refunded") {
        refundedCount++;
        totalRefunds += Number(p.refundAmount || 0);
      }
    }

    const creditsAllocated = vaultTxns.filter((t) => t.type === "credit").reduce((s, t) => s + Number(t.amount || 0), 0);
    const creditsConsumed = vaultTxns.filter((t) => t.type === "debit").reduce((s, t) => s + Number(t.amount || 0), 0);

    return {
      totals: {
        totalTransactions: payments.length,
        successfulPayments: paidCount,
        failedPayments: failedCount,
        pendingPayments: pendingCount,
        refundedPayments: refundedCount,
        totalRevenue: Math.round(totalRevenue * 100) / 100,
        totalRefunds: Math.round(totalRefunds * 100) / 100,
        totalPlatformFee: Math.round(totalPlatformFee * 100) / 100,
        totalPartnerCommissions: Math.round(totalPartnerCommissions * 100) / 100,
        creditsAllocated,
        creditsConsumed,
      },
      transactions: payments.slice(0, 100),
    };
  }

  async getPartnerTransactionSummary(partner = {}, filters = {}) {
    const partnerEmail = String(partner.email || "").trim().toLowerCase();
    const partnerId = String(partner.partnerId || "").trim();
    const query = {
      $or: [
        ...(partnerId ? [{ partnerId }] : []),
        ...(partnerEmail ? [{ partnerEmail: { $regex: new RegExp(`^${partnerEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") } }] : []),
      ],
    };
    if (query.$or.length === 0) return { totals: {}, transactions: [] };

    if (filters.startDate || filters.endDate) {
      query.createdAt = {};
      if (filters.startDate) query.createdAt.$gte = new Date(filters.startDate);
      if (filters.endDate) query.createdAt.$lte = new Date(filters.endDate);
    }

    const payments = await Payment.find(query)
      .select("productId productName amount currency status workflowType grossAmount platformFee partnerAmount commissionStatus refundAmount createdAt")
      .sort({ createdAt: -1 })
      .lean();

    let gross = 0, platformFee = 0, netPartner = 0, refunds = 0;
    for (const p of payments) {
      if (p.status === "paid") {
        gross += Number(p.grossAmount ?? p.amount ?? 0);
        platformFee += Number(p.platformFee || 0);
        netPartner += Number(p.partnerAmount ?? p.amount ?? 0);
      } else if (p.status === "refunded" || p.status === "partially_refunded") {
        refunds += Number(p.refundAmount || 0);
      }
    }

    return {
      partner: { partnerId: partnerId || null, email: partnerEmail },
      totals: {
        totalTransactions: payments.length,
        grossAmount: Math.round(gross * 100) / 100,
        platformFee: Math.round(platformFee * 100) / 100,
        partnerNetAmount: Math.round(netPartner * 100) / 100,
        refundAmount: Math.round(refunds * 100) / 100,
      },
      transactions: payments,
    };
  }
}

const marketplaceTransactionService = new MarketplaceTransactionService();

module.exports = {
  MarketplaceTransactionService,
  marketplaceTransactionService,
  computeVaultBalance,
  CREDIT_COSTS,
};
