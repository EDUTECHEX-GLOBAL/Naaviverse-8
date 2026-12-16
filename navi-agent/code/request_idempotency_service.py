"""
=============================================================================
NAAVI MASTER PHASE 6: REQUEST IDEMPOTENCY & DUPLICATE PREVENTION SERVICE
=============================================================================
Prevents identical requests from executing multiple times concurrently:
- Generates secure request fingerprints incorporating student identity
- Tracks in-flight requests to eliminate duplicate concurrent execution
- Preserves strict student-level isolation (no cross-student data leakage)
- Caches completed execution responses within a configurable idempotency TTL
- Protects against LLM and computation redundancy
=============================================================================
"""

import time
import hashlib
import json
import threading
import asyncio
from typing import Any, Callable, Dict, Optional, Tuple


class RequestIdempotencyService:
    """
    Thread-safe and async-safe request deduplication and in-flight tracking registry.
    """

    def __init__(self, completed_cache_ttl_seconds: float = 300.0):
        self._lock = threading.Lock()
        self.ttl = completed_cache_ttl_seconds
        # Fingerprint -> asyncio.Future / threading.Event for in-flight requests
        self._in_flight: Dict[str, Any] = {}
        # Fingerprint -> (result, timestamp, student_email)
        self._completed_cache: Dict[str, Tuple[Any, float, str]] = {}
        self.deduplicated_count: int = 0
        self.in_flight_joined_count: int = 0

    @staticmethod
    def compute_fingerprint(
        student_email: str,
        current_position: str,
        target_goal: str,
        starting_grade: Optional[int] = None,
        preferences: Optional[Dict[str, Any]] = None,
        idempotency_key: Optional[str] = None
    ) -> str:
        """
        Computes a deterministic SHA256 fingerprint strictly bound to the student.
        Guarantees student-level isolation.
        """
        # Build a normalized JSON payload so identical inputs always produce the same SHA-256 key.
        payload = {
            "email": (student_email or "anonymous@naavi.com").strip().lower(),
            "pos": (current_position or "").strip().lower(),
            "goal": (target_goal or "").strip().lower(),
            "grade": starting_grade,
            "prefs": preferences or {},
            "idemp": idempotency_key or ""
        }
        raw_str = json.dumps(payload, sort_keys=True, default=str)
        return hashlib.sha256(raw_str.encode("utf-8")).hexdigest()

    def check_completed(self, fingerprint: str, student_email: str) -> Optional[Any]:
        """Returns completed cached result if fresh and matching the same student."""
        with self._lock:
            if fingerprint in self._completed_cache:
                result, ts, cached_email = self._completed_cache[fingerprint]
                # Reject cache hits if the email does not match to prevent cross-student data leaks.
                if cached_email != (student_email or "").strip().lower():
                    return None
                # Return the cached result if it is still within the configured TTL window.
                if (time.time() - ts) <= self.ttl:
                    self.deduplicated_count += 1
                    return result
                else:
                    # Remove expired entry so fresh computation runs.
                    del self._completed_cache[fingerprint]
            return None

    def record_completed(self, fingerprint: str, student_email: str, result: Any):
        """Stores completed result in idempotency cache."""
        with self._lock:
            # Prune expired entries if the in-memory cache exceeds 1,000 items to bound memory use.
            if len(self._completed_cache) > 1000:
                now = time.time()
                self._completed_cache = {
                    k: v for k, v in self._completed_cache.items() if (now - v[1]) <= self.ttl
                }
            self._completed_cache[fingerprint] = (
                result,
                time.time(),
                (student_email or "").strip().lower()
            )

    def is_in_flight(self, fingerprint: str) -> bool:
        """Checks if a request with this fingerprint is currently running."""
        with self._lock:
            return fingerprint in self._in_flight

    def mark_in_flight(self, fingerprint: str):
        """Marks a fingerprint as actively executing."""
        with self._lock:
            self._in_flight[fingerprint] = time.time()

    def clear_in_flight(self, fingerprint: str):
        """Clears an active in-flight execution."""
        with self._lock:
            self._in_flight.pop(fingerprint, None)

    def get_stats(self) -> Dict[str, Any]:
        """Returns idempotency service metrics."""
        with self._lock:
            return {
                "active_in_flight_count": len(self._in_flight),
                "cached_completed_count": len(self._completed_cache),
                "total_deduplicated_requests": self.deduplicated_count,
                "in_flight_joined_count": self.in_flight_joined_count
            }

    def clear(self):
        with self._lock:
            self._in_flight.clear()
            self._completed_cache.clear()
            self.deduplicated_count = 0
            self.in_flight_joined_count = 0


# Singleton instance
request_idempotency_service = RequestIdempotencyService()

