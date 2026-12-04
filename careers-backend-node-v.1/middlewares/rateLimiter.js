/**
 * Zero-dependency in-memory rate limiter middleware for Marketplace endpoints.
 * Keys by authenticated userId/adminId when available, otherwise client IP.
 */
function createRateLimiter({ windowMs = 60 * 1000, max = 20, keyPrefix = "rl" } = {}) {
  const hits = new Map();

  // Periodic cleanup of expired windows (unref so it never blocks process exit)
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now >= entry.resetAt) {
        hits.delete(key);
      }
    }
  }, Math.max(windowMs, 30000));
  if (typeof cleanupTimer.unref === "function") {
    cleanupTimer.unref();
  }

  return function rateLimiterMiddleware(req, res, next) {
    const identity = req.userId || req.adminId || req.ip || req.connection?.remoteAddress || "unknown";
    const bucketKey = `${keyPrefix}:${identity}`;
    const now = Date.now();

    let entry = hits.get(bucketKey);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(bucketKey, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));

    if (entry.count > max) {
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        status: false,
        message: "Too many requests. Please try again later.",
        retryAfterSeconds: retryAfterSec,
      });
    }

    return next();
  };
}

module.exports = { createRateLimiter };
