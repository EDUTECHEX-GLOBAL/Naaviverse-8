const os = require("os");
const crypto = require("crypto");
const {
  claimEvent,
  processClaimedEvent,
  reconcileFailedEnqueues,
} = require("./MarketplaceEventBufferService");

class MarketplaceEventWorker {
  constructor(options = {}) {
    this.pollIntervalMs = Math.max(50, Number(options.pollIntervalMs ?? process.env.NAAVI_EVENT_WORKER_POLL_MS) || 1000);
    this.reconcileIntervalMs = Math.max(
      100,
      Number(options.reconcileIntervalMs ?? process.env.NAAVI_EVENT_WORKER_RECONCILE_MS) || 30000
    );
    this.reconcileBatchLimit = Math.max(
      1,
      Number(options.reconcileBatchLimit ?? process.env.NAAVI_EVENT_WORKER_RECONCILE_LIMIT) || 50
    );
    this.concurrency = Math.max(1, Number(options.concurrency ?? process.env.NAAVI_EVENT_WORKER_CONCURRENCY) || 2);
    this.leaseMs = Math.max(200, Number(options.leaseMs ?? process.env.NAAVI_EVENT_WORKER_LEASE_MS) || 5000);
    this.maxAttempts = Math.max(1, Number(options.maxAttempts ?? process.env.NAAVI_EVENT_WORKER_MAX_ATTEMPTS) || 3);
    this.shutdownTimeoutMs = Math.max(
      100,
      Number(options.shutdownTimeoutMs ?? process.env.NAAVI_EVENT_WORKER_SHUTDOWN_TIMEOUT_MS) || 10000
    );
    this.workerId =
      options.workerId || `worker:${os.hostname()}:${process.pid}:${crypto.randomBytes(3).toString("hex")}`;

    this.running = false;
    this.stopping = false;
    this._timer = null;
    this._reconcileTimer = null;
    this._inFlight = new Set();
    this._inFlightReconcile = null;
    this._reconcileRuns = 0;
    this._lastReconcileAt = null;
    this._lastReconcileError = null;
  }

  async _processSingle(claimed) {
    try {
      await processClaimedEvent(claimed, { maxAttempts: this.maxAttempts });
      return "applied";
    } catch (err) {
      if (err && err.isFencingError) {
        return "fencing_rejected";
      }
      return "failed";
    }
  }

  async runOnce() {
    if (this.stopping) {
      return { claimed: 0, applied: 0, failed: 0, fencingRejected: 0 };
    }

    const availableSlots = Math.max(0, this.concurrency - this._inFlight.size);
    if (availableSlots === 0) {
      return { claimed: 0, applied: 0, failed: 0, fencingRejected: 0 };
    }

    const tasks = [];
    let claimedCount = 0;
    for (let i = 0; i < availableSlots; i++) {
      if (this.stopping) break;
      const claimed = await claimEvent({
        workerId: this.workerId,
        leaseMs: this.leaseMs,
        maxAttempts: this.maxAttempts,
      });
      if (!claimed) break;
      claimedCount += 1;

      const p = this._processSingle(claimed).finally(() => {
        this._inFlight.delete(p);
      });
      this._inFlight.add(p);
      tasks.push(p);
    }

    const outcomes = await Promise.all(tasks);
    return {
      claimed: claimedCount,
      applied: outcomes.filter((o) => o === "applied").length,
      failed: outcomes.filter((o) => o === "failed").length,
      fencingRejected: outcomes.filter((o) => o === "fencing_rejected").length,
    };
  }

  _scheduleNext() {
    if (!this.running || this.stopping) return;
    this._timer = setTimeout(async () => {
      try {
        await this.runOnce();
      } catch (err) {
        console.error(`[EventWorker ${this.workerId}] Poll error:`, err.message);
      } finally {
        this._scheduleNext();
      }
    }, this.pollIntervalMs);
    if (typeof this._timer.unref === "function") {
      this._timer.unref();
    }
  }

  async reconcileOnce() {
    if (this.stopping) {
      return { skipped: true, reason: "STOPPING" };
    }
    if (this._inFlightReconcile) {
      return { skipped: true, reason: "ALREADY_RUNNING" };
    }

    const p = (async () => {
      try {
        const result = await reconcileFailedEnqueues({ limit: this.reconcileBatchLimit });
        this._reconcileRuns += 1;
        this._lastReconcileAt = new Date();
        this._lastReconcileError = null;
        return { skipped: false, ...result };
      } catch (err) {
        this._lastReconcileError = err.message;
        console.error(`[EventWorker ${this.workerId}] Reconciliation error:`, err.message);
        return { skipped: false, error: err.message };
      } finally {
        this._inFlightReconcile = null;
      }
    })();

    this._inFlightReconcile = p;
    return p;
  }

  _scheduleNextReconcile() {
    if (!this.running || this.stopping) return;
    this._reconcileTimer = setTimeout(async () => {
      try {
        await this.reconcileOnce();
      } finally {
        this._scheduleNextReconcile();
      }
    }, this.reconcileIntervalMs);
    if (typeof this._reconcileTimer.unref === "function") {
      this._reconcileTimer.unref();
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.stopping = false;
    this.reconcileOnce().catch(() => {});
    this._scheduleNext();
    this._scheduleNextReconcile();
  }

  async stop() {
    this.stopping = true;
    this.running = false;
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    if (this._reconcileTimer) {
      clearTimeout(this._reconcileTimer);
      this._reconcileTimer = null;
    }
    const pendingTasks = [...this._inFlight];
    if (this._inFlightReconcile) {
      pendingTasks.push(this._inFlightReconcile);
    }
    if (pendingTasks.length === 0) {
      return { drained: true, timedOut: false, remainingInFlight: 0 };
    }
    let timer = null;
    const drainPromise = Promise.allSettled(pendingTasks).then(() => "drained");
    const timeoutPromise = new Promise((resolve) => {
      timer = setTimeout(() => resolve("timeout"), this.shutdownTimeoutMs);
      if (typeof timer.unref === "function") timer.unref();
    });
    const outcome = await Promise.race([drainPromise, timeoutPromise]);
    if (timer) clearTimeout(timer);
    return {
      drained: outcome === "drained",
      timedOut: outcome === "timeout",
      remainingInFlight: this._inFlight.size + (this._inFlightReconcile ? 1 : 0),
    };
  }

  getStatus() {
    return {
      workerId: this.workerId,
      running: this.running,
      stopping: this.stopping,
      inFlight: this._inFlight.size,
      reconcileInFlight: Boolean(this._inFlightReconcile),
      reconcileRuns: this._reconcileRuns,
      lastReconcileAt: this._lastReconcileAt,
      lastReconcileError: this._lastReconcileError,
      pollIntervalMs: this.pollIntervalMs,
      reconcileIntervalMs: this.reconcileIntervalMs,
      concurrency: this.concurrency,
      leaseMs: this.leaseMs,
      maxAttempts: this.maxAttempts,
      shutdownTimeoutMs: this.shutdownTimeoutMs,
    };
  }
}

const marketplaceEventWorker = new MarketplaceEventWorker();

module.exports = {
  MarketplaceEventWorker,
  marketplaceEventWorker,
};
