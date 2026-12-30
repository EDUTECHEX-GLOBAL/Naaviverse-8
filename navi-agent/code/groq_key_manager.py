"""
=============================================================================
NAAVI MASTER PHASE 6: FIVE-KEY GROQ KEY & RATE LIMIT MANAGER
=============================================================================
Manages high-throughput, rate-limit aware execution across the Groq API key pool:
- Per-key request tracking (requests, successes, failures, 429s)
- Key health states (HEALTHY, COOLDOWN, EXHAUSTED)
- Least-loaded concurrent selection (prevents concurrent exhaustion of the same key)
- Automatic exponential cooldown on HTTP 429 rate-limit responses
- Failure isolation and seamless failover to healthy keys
- Secret protection: API keys are masked in all logs and string representations
=============================================================================
"""

import os
import time
import random
import asyncio
import threading
from pathlib import Path
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple
from groq import Groq, AsyncGroq
from dotenv import load_dotenv

# Ensure .env is loaded
_code_dir = Path(__file__).parent.resolve()
load_dotenv(_code_dir / ".env")
load_dotenv()


# Health states for each Groq API key in the pool.
class KeyHealthStatus(str, Enum):
    HEALTHY = "HEALTHY"
    COOLDOWN = "COOLDOWN"
    EXHAUSTED = "EXHAUSTED"


class KeyMetrics:
    """Tracks live metrics and concurrency for a single API key."""

    def __init__(self, key_id: str, raw_key: str):
        self.key_id = key_id
        self._raw_key = raw_key
        self.masked_key = self._mask_key(raw_key)
        self.status = KeyHealthStatus.HEALTHY
        self.active_in_flight: int = 0
        self.total_requests: int = 0
        self.successful_requests: int = 0
        self.failed_requests: int = 0
        self.rate_limit_hits_429: int = 0
        self.cooldown_until: float = 0.0
        self.last_used_timestamp: float = 0.0
        self.consecutive_failures: int = 0

    @staticmethod
    def _mask_key(key: str) -> str:
        """Masks sensitive API key for safe logging (e.g. gsk_...1a2b)."""
        if not key or len(key) < 8:
            return "gsk_***"
        return f"{key[:4]}...{key[-4:]}"

    @property
    def is_available(self) -> bool:
        """Returns True if the key is not in active cooldown."""
        # If the key was in cooldown, automatically restore it to HEALTHY once its timer expires.
        if self.status == KeyHealthStatus.COOLDOWN:
            if time.time() >= self.cooldown_until:
                self.status = KeyHealthStatus.HEALTHY
                self.consecutive_failures = 0
                return True
            return False
        return self.status == KeyHealthStatus.HEALTHY

    def mark_used(self):
        self.total_requests += 1
        self.active_in_flight += 1
        self.last_used_timestamp = time.time()

    def mark_success(self):
        self.active_in_flight = max(0, self.active_in_flight - 1)
        self.successful_requests += 1
        self.consecutive_failures = 0
        if self.status != KeyHealthStatus.HEALTHY:
            self.status = KeyHealthStatus.HEALTHY

    def mark_failure(self, is_429: bool = False, cooldown_seconds: float = 60.0):
        # Decrement active request counter and record the failure.
        self.active_in_flight = max(0, self.active_in_flight - 1)
        self.failed_requests += 1
        self.consecutive_failures += 1

        # On HTTP 429 (rate limit), put this key into exponential backoff cooldown with random jitter.
        if is_429:
            self.rate_limit_hits_429 += 1
            backoff = cooldown_seconds * (1.5 ** min(self.consecutive_failures - 1, 3))
            jitter = random.uniform(0.5, 2.5) if cooldown_seconds > 1.0 else 0.0
            self.cooldown_until = time.time() + backoff + jitter
            self.status = KeyHealthStatus.COOLDOWN
        elif self.consecutive_failures >= 3:
            # After 3 consecutive non-429 errors, pause the key briefly so other keys handle traffic.
            self.cooldown_until = time.time() + 30.0 + random.uniform(0.5, 2.0)
            self.status = KeyHealthStatus.COOLDOWN

    def get_status_dict(self) -> Dict[str, Any]:
        """Returns safe status dictionary without exposing secret keys."""
        cooldown_remaining = max(0.0, round(self.cooldown_until - time.time(), 1))
        return {
            "key_id": self.key_id,
            "masked_key": self.masked_key,
            "status": self.status.value,
            "is_available": self.is_available,
            "active_in_flight": self.active_in_flight,
            "total_requests": self.total_requests,
            "successful_requests": self.successful_requests,
            "failed_requests": self.failed_requests,
            "rate_limit_hits_429": self.rate_limit_hits_429,
            "cooldown_remaining_seconds": cooldown_remaining,
            "consecutive_failures": self.consecutive_failures
        }


class GroqKeyManager:
    """
    Central Manager for the 5-Key Groq Architecture.
    Dispatches requests to the healthiest, least-loaded key in the pool.
    """

    def __init__(self, keys: Optional[List[str]] = None):
        self._lock = threading.Lock()
        self._keys: List[str] = keys or self._load_keys_from_env()
        if not self._keys:
            self._keys = ["dummy_key_naavi_placeholder"]

        self.key_metrics: List[KeyMetrics] = [
            KeyMetrics(key_id=f"Key_{i+1}", raw_key=k) for i, k in enumerate(self._keys)
        ]
        self._sync_clients: List[Groq] = [Groq(api_key=k) for k in self._keys]
        self._async_clients: List[AsyncGroq] = [AsyncGroq(api_key=k) for k in self._keys]
        self._round_robin_cursor: int = 0

    @staticmethod
    def _load_keys_from_env() -> List[str]:
        """Loads Groq API keys securely from environment variables."""
        # Collect unique non-empty keys from numbered env vars (GROQ_API_KEY_1..9, GROQ_API_KEY1..9),
        # comma-separated GROQ_API_KEYS, and the single GROQ_API_KEY fallback.
        keys = []
        for i in range(1, 10):
            k = os.environ.get(f"GROQ_API_KEY_{i}", "").strip()
            if k and k not in keys:
                keys.append(k)
        for i in range(1, 10):
            k = os.environ.get(f"GROQ_API_KEY{i}", "").strip()
            if k and k not in keys:
                keys.append(k)
        raw_list = os.environ.get("GROQ_API_KEYS", "")
        if raw_list:
            for k in raw_list.split(","):
                k = k.strip()
                if k and k not in keys:
                    keys.append(k)
        default_k = os.environ.get("GROQ_API_KEY", "").strip()
        if default_k and default_k not in keys:
            keys.append(default_k)
        return keys

    @property
    def total_keys(self) -> int:
        return len(self._keys)

    def get_healthy_keys_count(self) -> int:
        with self._lock:
            return sum(1 for km in self.key_metrics if km.is_available)

    def select_best_key_index(self) -> int:
        """
        Selects the best key index using least-concurrency + round-robin tiebreaker.
        Filters out keys in cooldown.
        """
        with self._lock:
            available_indices = [i for i, km in enumerate(self.key_metrics) if km.is_available]
            if not available_indices:
                # If all keys are in cooldown, pick the one with earliest cooldown expiry
                earliest_idx = min(range(len(self.key_metrics)), key=lambda i: self.key_metrics[i].cooldown_until)
                return earliest_idx

            # Find minimum active in-flight count among available keys
            min_in_flight = min(self.key_metrics[i].active_in_flight for i in available_indices)
            candidates = [i for i in available_indices if self.key_metrics[i].active_in_flight == min_in_flight]

            # Round-robin cursor to distribute evenly across equally loaded candidates
            self._round_robin_cursor = (self._round_robin_cursor + 1) % len(candidates)
            selected_idx = candidates[self._round_robin_cursor]
            self.key_metrics[selected_idx].mark_used()
            return selected_idx

    def release_key(self, key_idx: int, success: bool, is_429: bool = False, cooldown_seconds: float = 60.0):
        """Updates health status and decrements active in-flight request count."""
        with self._lock:
            if 0 <= key_idx < len(self.key_metrics):
                if success:
                    self.key_metrics[key_idx].mark_success()
                else:
                    self.key_metrics[key_idx].mark_failure(is_429=is_429, cooldown_seconds=cooldown_seconds)

    def get_async_client(self, key_idx: int) -> AsyncGroq:
        return self._async_clients[key_idx % len(self._async_clients)]

    def get_sync_client(self, key_idx: int) -> Groq:
        return self._sync_clients[key_idx % len(self._sync_clients)]

    def get_pool_status(self) -> Dict[str, Any]:
        """Returns safe telemetry summary of the entire key pool."""
        with self._lock:
            statuses = [km.get_status_dict() for km in self.key_metrics]
            total_active = sum(km.active_in_flight for km in self.key_metrics)
            total_reqs = sum(km.total_requests for km in self.key_metrics)
            total_success = sum(km.successful_requests for km in self.key_metrics)
            total_429s = sum(km.rate_limit_hits_429 for km in self.key_metrics)
            healthy_count = sum(1 for km in self.key_metrics if km.is_available)

            return {
                "total_keys_configured": len(self.key_metrics),
                "healthy_keys_count": healthy_count,
                "in_cooldown_count": len(self.key_metrics) - healthy_count,
                "total_active_in_flight": total_active,
                "total_requests_dispatched": total_reqs,
                "total_successful_requests": total_success,
                "total_429_rate_limits": total_429s,
                "keys": statuses
            }

    async def execute_async(
        self,
        coro_fn: Any,
        task_id: str = "expansion_task",
        model: str = "openai/gpt-oss-120b",
        max_retries: int = 3
    ) -> Any:
        """
        Executes an asynchronous Groq API task with least-concurrency key selection,
        automatic failover across the 5 keys, exponential backoff on 429 rate limits,
        and structured privacy-safe execution logging.
        """
        last_error = None
        req_id = f"req_{int(time.time()*1000)%1000000}_{random.randint(100, 999)}"
        try:
            from execution_logger import log_key_pool_status, log_llm_request, log_llm_response, log_key_rotation
        except Exception:
            log_key_pool_status = log_llm_request = log_llm_response = log_key_rotation = None

        prev_slot = None
        # Retry loop: pick the least-loaded healthy key, run the async Groq call, and fail over on errors.
        for attempt in range(max_retries):
            key_idx = self.select_best_key_index()
            km = self.key_metrics[key_idx]
            client = self.get_async_client(key_idx)
            t0 = time.perf_counter()
            if attempt == 0 and log_key_pool_status:
                log_key_pool_status(self.total_keys, km.key_id, self.get_pool_status().get("keys"))
            if prev_slot and prev_slot != km.key_id and log_key_rotation:
                log_key_rotation(prev_slot, km.key_id, reason="Retry / rate-limit failover")
            prev_slot = km.key_id
            if log_llm_request:
                log_llm_request(agent=task_id, model=model, key_slot=km.key_id, attempt=attempt + 1, max_attempts=max_retries)
            try:
                result, in_tok, out_tok = await coro_fn(client, km.key_id)
                dur = time.perf_counter() - t0
                self.release_key(key_idx, success=True)
                total_tok = in_tok + out_tok
                if log_llm_response:
                    log_llm_response(
                        agent=task_id,
                        model=model,
                        key_slot=km.key_id,
                        input_tokens=in_tok,
                        output_tokens=out_tok,
                        total_tokens=total_tok,
                        duration_s=dur,
                        status="Success",
                        retries=attempt,
                    )
                return result
            except Exception as e:
                dur = time.perf_counter() - t0
                err_str = str(e).lower()
                is_429 = "429" in err_str or "rate limit" in err_str
                self.release_key(key_idx, success=False, is_429=is_429, cooldown_seconds=30.0)
                last_error = e
                if log_llm_response:
                    log_llm_response(
                        agent=task_id,
                        model=model,
                        key_slot=km.key_id,
                        duration_s=dur,
                        status="Rate Limited (429)" if is_429 else "Failed",
                        retries=attempt,
                        error_msg=f"{type(e).__name__}: {str(e)[:120]}",
                    )
                if attempt < max_retries - 1:
                    await asyncio.sleep(0.5 * (attempt + 1))
        if last_error:
            raise last_error
        raise RuntimeError(f"execute_async failed for task {task_id}")

    def execute_sync(self, fn: Any, max_retries: int = 3) -> Any:
        """Executes a callable with automatic key failover and retry on transient errors."""
        last_error = None
        for attempt in range(max_retries):
            key_idx = self.select_best_key_index()
            client = self.get_sync_client(key_idx)
            try:
                res = fn(client)
                self.release_key(key_idx, success=True)
                return res
            except Exception as e:
                err_str = str(e).lower()
                is_429 = "429" in err_str or "rate limit" in err_str
                self.release_key(key_idx, success=False, is_429=is_429)
                last_error = e
                if attempt < max_retries - 1:
                    time.sleep(0.01 * (attempt + 1))
        if last_error:
            raise last_error
        raise RuntimeError("execute_sync failed with no explicit error")

    def reset_cooldowns(self):
        """Forces cooldown reset (for testing and manual overrides)."""
        with self._lock:
            for km in self.key_metrics:
                km.status = KeyHealthStatus.HEALTHY
                km.cooldown_until = 0.0
                km.consecutive_failures = 0
                km.active_in_flight = 0


# Singleton instance
groq_key_manager = GroqKeyManager()
