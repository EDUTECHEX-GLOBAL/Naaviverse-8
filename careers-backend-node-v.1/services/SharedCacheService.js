/**
 * Shared multi-instance cache abstraction.
 * Uses Redis when REDIS_URL is configured and `ioredis` is available,
 * and falls back cleanly to process-local in-memory TTL caching when Redis
 * is not deployed or temporarily disconnected.
 */
class SharedCacheService {
  constructor(options = {}) {
    this._memory = new Map();
    this._redisClient = options.redisClient || null;
    this._mode = this._redisClient ? "redis" : "memory";
    this._redisUrl = options.redisUrl !== undefined ? options.redisUrl : (process.env.REDIS_URL || "");
    this._redisHealthy = Boolean(this._redisClient);

    if (!this._redisClient && this._redisUrl) {
      try {
        // eslint-disable-next-line global-require
        const Redis = require("ioredis");
        this._redisClient = new Redis(this._redisUrl, {
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          connectTimeout: 2000,
          retryStrategy: (times) => (times > 2 ? null : Math.min(times * 200, 1000)),
        });
        this._redisClient.on("error", (err) => {
          this._redisHealthy = false;
          if (process.env.NODE_ENV !== "test") {
            console.warn("[SharedCache] Redis connection error (using memory fallback):", err.message);
          }
        });
        this._redisClient.on("ready", () => {
          this._redisHealthy = true;
        });
        this._mode = "redis";
        this._redisHealthy = true;
      } catch (_) {
        console.warn("[SharedCache] REDIS_URL is set but 'ioredis' is not installed; falling back to in-memory cache.");
        this._mode = "memory";
      }
    }
  }

  getMode() {
    return this._mode;
  }

  isRedisHealthy() {
    return this._mode === "redis" && this._redisHealthy;
  }

  async get(key) {
    if (this._mode === "redis" && this._redisClient) {
      try {
        const raw = await this._redisClient.get(key);
        this._redisHealthy = true;
        if (raw) return JSON.parse(raw);
      } catch (err) {
        this._redisHealthy = false;
        console.warn("[SharedCache] Redis get failed, falling back to memory:", err.message);
      }
    }

    const entry = this._memory.get(key);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      this._memory.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key, value, ttlMs = 60000) {
    // Always keep process-local fallback warm in case Redis disconnects mid-flight
    this._memory.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });

    if (this._mode === "redis" && this._redisClient) {
      try {
        const ttlSec = Math.max(1, Math.ceil(ttlMs / 1000));
        await this._redisClient.set(key, JSON.stringify(value), "EX", ttlSec);
        this._redisHealthy = true;
        return true;
      } catch (err) {
        this._redisHealthy = false;
        console.warn("[SharedCache] Redis set failed, using memory fallback:", err.message);
      }
    }

    return true;
  }

  async delPrefix(prefix) {
    for (const k of this._memory.keys()) {
      if (k.startsWith(prefix)) this._memory.delete(k);
    }

    if (this._mode === "redis" && this._redisClient) {
      try {
        if (typeof this._redisClient.scan === "function") {
          let cursor = "0";
          do {
            const [nextCursor, keys] = await this._redisClient.scan(cursor, "MATCH", `${prefix}*`, "COUNT", 100);
            cursor = String(nextCursor);
            if (Array.isArray(keys) && keys.length > 0) {
              await this._redisClient.del(...keys);
            }
          } while (cursor !== "0");
        } else if (typeof this._redisClient.keys === "function") {
          const keys = await this._redisClient.keys(`${prefix}*`);
          if (keys.length > 0) await this._redisClient.del(...keys);
        }
        this._redisHealthy = true;
      } catch (err) {
        this._redisHealthy = false;
        console.warn("[SharedCache] Redis delPrefix failed:", err.message);
      }
    }
  }

  async disconnect() {
    if (this._redisClient && typeof this._redisClient.quit === "function") {
      try {
        await this._redisClient.quit();
      } catch (_) {
        if (typeof this._redisClient.disconnect === "function") {
          this._redisClient.disconnect();
        }
      }
    }
  }
}

const sharedCacheService = new SharedCacheService();

module.exports = {
  SharedCacheService,
  sharedCacheService,
};
