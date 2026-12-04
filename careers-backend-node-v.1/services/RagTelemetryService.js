const fs = require("fs");
const path = require("path");

/**
 * Reusable telemetry service for RAG Marketplace operations.
 * Tracks Groq/embedding tokens, model usage, reliable cost (only when published),
 * S3/MongoDB/Vector cache hits, stage latencies, and failure/empty rates.
 * Persists events to a JSONL log file so telemetry survives backend restarts.
 */

const PUBLISHED_MODEL_PRICING_PER_1M = {
  "llama-3.3-70b-versatile": { input: 0.59, output: 0.79 },
  "llama-3.1-8b-instant": { input: 0.05, output: 0.08 },
  "text-embedding-3-small": { input: 0.02, output: 0.0 },
  "text-embedding-3-large": { input: 0.13, output: 0.0 },
};

const DEFAULT_TELEMETRY_LOG_PATH = path.join(__dirname, "..", "logs", "rag_telemetry.jsonl");

class RagTelemetryService {
  constructor(options = {}) {
    this._maxRecent = Number(options.maxRecent) || 100;
    this._persistPath = options.persistPath !== undefined
      ? options.persistPath
      : (process.env.RAG_TELEMETRY_LOG_PATH || DEFAULT_TELEMETRY_LOG_PATH);
    this._persistEnabled = options.persistEnabled !== undefined
      ? Boolean(options.persistEnabled)
      : process.env.RAG_TELEMETRY_PERSIST !== "false";

    this._recentEvents = [];
    this._counters = this._emptyCounters();

    if (this._persistEnabled && this._persistPath) {
      this._hydrateFromDisk();
    }
  }

  _emptyCounters() {
    return {
      totalRequests: 0,
      failedRequests: 0,
      emptyResults: 0,
      s3CacheHits: 0,
      s3CacheMisses: 0,
      mongoCacheHits: 0,
      mongoCacheMisses: 0,
      vectorIndexHits: 0,
      vectorIndexMisses: 0,
      groqInputTokens: 0,
      groqOutputTokens: 0,
      embeddingTokens: 0,
    };
  }

  _applyEventToState(record) {
    this._counters.totalRequests += 1;
    if (record.failed) this._counters.failedRequests += 1;
    if (record.emptyResult) this._counters.emptyResults += 1;

    if (record.s3CacheHit === true) this._counters.s3CacheHits += 1;
    else if (record.s3CacheHit === false) this._counters.s3CacheMisses += 1;

    if (record.mongoCacheHit === true) this._counters.mongoCacheHits += 1;
    else if (record.mongoCacheHit === false) this._counters.mongoCacheMisses += 1;

    if (record.vectorIndexHit === true) this._counters.vectorIndexHits += 1;
    else if (record.vectorIndexHit === false) this._counters.vectorIndexMisses += 1;

    this._counters.groqInputTokens += Number(record.groqInputTokens || 0);
    this._counters.groqOutputTokens += Number(record.groqOutputTokens || 0);
    this._counters.embeddingTokens += Number(record.embeddingTokens || 0);

    this._recentEvents.push(record);
    if (this._recentEvents.length > this._maxRecent) {
      this._recentEvents.shift();
    }
  }

  _hydrateFromDisk() {
    try {
      if (!fs.existsSync(this._persistPath)) return;
      const lines = fs.readFileSync(this._persistPath, "utf8").split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        try {
          const rec = JSON.parse(line);
          if (rec && rec.timestamp) {
            this._applyEventToState(rec);
          }
        } catch (_) {
          // Skip malformed lines
        }
      }
    } catch (err) {
      console.warn("[RagTelemetry] Failed to hydrate telemetry log:", err.message);
    }
  }

  _appendToDisk(record) {
    if (!this._persistEnabled || !this._persistPath) return;
    try {
      const dir = path.dirname(this._persistPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.appendFileSync(this._persistPath, `${JSON.stringify(record)}\n`, "utf8");
    } catch (err) {
      console.warn("[RagTelemetry] Failed to persist telemetry event:", err.message);
    }
  }

  calculateCostUsd(model, inputTokens = 0, outputTokens = 0) {
    const pricing = PUBLISHED_MODEL_PRICING_PER_1M[model];
    if (!pricing) return null;
    const cost = (inputTokens / 1_000_000) * pricing.input + (outputTokens / 1_000_000) * pricing.output;
    return Math.round(cost * 1_000_000) / 1_000_000;
  }

  recordEvent(event = {}) {
    const groqIn = Number(event.groqInputTokens || 0);
    const groqOut = Number(event.groqOutputTokens || 0);
    const embTok = Number(event.embeddingTokens || 0);
    const groqCostUsd = event.groqModel ? this.calculateCostUsd(event.groqModel, groqIn, groqOut) : null;
    const embeddingCostUsd = event.embeddingModel ? this.calculateCostUsd(event.embeddingModel, embTok, 0) : null;

    const record = {
      timestamp: new Date().toISOString(),
      retrievalMode: event.retrievalMode || "hybrid",
      embeddingProvider: event.embeddingProvider || "local_dense",
      groqModel: event.groqModel || null,
      groqInputTokens: groqIn,
      groqOutputTokens: groqOut,
      groqCostUsd,
      embeddingTokens: embTok,
      embeddingCostUsd,
      s3CacheHit: event.s3CacheHit ?? null,
      mongoCacheHit: event.mongoCacheHit ?? null,
      vectorIndexHit: event.vectorIndexHit ?? null,
      vectorIndexingMs: Number(event.vectorIndexingMs || 0),
      retrievalMs: Number(event.retrievalMs || 0),
      externalVerificationMs: Number(event.externalVerificationMs || 0),
      totalApiMs: Number(event.totalApiMs || 0),
      resultCount: Number(event.resultCount || 0),
      emptyResult: Boolean(event.emptyResult),
      failed: Boolean(event.failed),
      errorCode: event.errorCode || null,
    };

    this._applyEventToState(record);
    this._appendToDisk(record);

    if (process.env.RAG_TELEMETRY_LOG !== "false") {
      console.log("[RagTelemetry]", JSON.stringify(record));
    }

    return record;
  }

  getSummary() {
    return {
      counters: { ...this._counters },
      recentCount: this._recentEvents.length,
      persisted: this._persistEnabled,
      persistPath: this._persistEnabled ? path.basename(this._persistPath) : null,
    };
  }

  getRecentEvents(limit = 20) {
    return this._recentEvents.slice(-Math.max(1, Math.min(100, Number(limit) || 20)));
  }

  reset({ clearDisk = false } = {}) {
    this._recentEvents = [];
    this._counters = this._emptyCounters();
    if (clearDisk && this._persistPath && fs.existsSync(this._persistPath)) {
      try {
        fs.unlinkSync(this._persistPath);
      } catch (_) {}
    }
  }
}

const ragTelemetryService = new RagTelemetryService();

module.exports = {
  RagTelemetryService,
  ragTelemetryService,
  PUBLISHED_MODEL_PRICING_PER_1M,
};
