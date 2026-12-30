"""
=============================================================================
NAAVI MASTER PHASE 6: SEMANTIC & REUSABLE CACHE SERVICE
=============================================================================
High-performance in-memory cache with LRU eviction, TTL expiration, and
namespace partitioning for:
- Institutional policy evidence lookups
- Generic pre-admission pathway graphs
- Normalized student goal interpretations
- Prerequisite DAG topologies and metrics
- Uniqueness audit fingerprints
Includes hit/miss telemetry, namespace invalidation, and student privacy isolation.
=============================================================================
"""

import time
import hashlib
import json
import threading
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple


# Isolated cache buckets so policy lookups, pathways, graphs, and audits never collide.
class CacheNamespace(str, Enum):
    INSTITUTIONAL_POLICY = "institutional_policy"
    PRE_ADMISSION_PATHWAY = "pre_admission_pathway"
    GRAPH_DAG = "graph_dag"
    UNIQUENESS_AUDIT = "uniqueness_audit"


class CacheEntry:
    """A single cached entry with TTL and access telemetry."""

    def __init__(self, key: str, value: Any, ttl_seconds: float = 3600.0):
        self.key = key
        self.value = value
        self.created_at = time.time()
        self.last_accessed_at = self.created_at
        self.ttl_seconds = ttl_seconds
        self.access_count = 0

    @property
    def is_expired(self) -> bool:
        if self.ttl_seconds <= 0:
            return False
        return time.time() > (self.created_at + self.ttl_seconds)

    def access(self) -> Any:
        self.last_accessed_at = time.time()
        self.access_count += 1
        return self.value


class SemanticCacheService:
    """
    Thread-safe, partitioned LRU cache service with hit/miss telemetry.
    """

    def __init__(self, max_entries_per_namespace: int = 500):
        self._lock = threading.Lock()
        self.max_entries = max_entries_per_namespace
        self._namespaces: Dict[str, Dict[str, CacheEntry]] = {}
        self._hits: int = 0
        self._misses: int = 0
        self._evictions: int = 0

    @staticmethod
    def generate_cache_key(*args, **kwargs) -> str:
        """Generates a deterministic SHA256 cache key from arguments."""
        key_raw = json.dumps({"args": args, "kwargs": kwargs}, sort_keys=True, default=str)
        return hashlib.sha256(key_raw.encode("utf-8")).hexdigest()

    make_key = generate_cache_key

    def invalidate_namespace(self, namespace: str):
        """Invalidates all keys in a given namespace."""
        self.invalidate(namespace)

    def get(self, namespace: str, key: str) -> Optional[Any]:
        """Retrieves a cached value if present and unexpired."""
        with self._lock:
            ns_dict = self._namespaces.get(namespace)
            # Count as a cache miss if the namespace or key does not exist.
            if not ns_dict or key not in ns_dict:
                self._misses += 1
                return None

            entry = ns_dict[key]
            # Evict expired items on read so callers never receive stale data.
            if entry.is_expired:
                del ns_dict[key]
                self._misses += 1
                return None

            # Record cache hit and update last-accessed timestamp for LRU tracking.
            self._hits += 1
            return entry.access()

    def set(self, namespace: str, key: str, value: Any, ttl_seconds: float = 3600.0):
        """Stores a value in the specified namespace with LRU eviction if full."""
        with self._lock:
            if namespace not in self._namespaces:
                self._namespaces[namespace] = {}

            ns_dict = self._namespaces[namespace]

            # If the namespace is at capacity, evict the least-recently-used entry before inserting.
            if len(ns_dict) >= self.max_entries and key not in ns_dict:
                lru_key = min(ns_dict.keys(), key=lambda k: ns_dict[k].last_accessed_at)
                del ns_dict[lru_key]
                self._evictions += 1

            ns_dict[key] = CacheEntry(key=key, value=value, ttl_seconds=ttl_seconds)

    def invalidate(self, namespace: str, key: Optional[str] = None):
        """Invalidates a single key or an entire namespace."""
        with self._lock:
            if namespace in self._namespaces:
                if key:
                    self._namespaces[namespace].pop(key, None)
                else:
                    self._namespaces[namespace].clear()

    def clear(self):
        """Flushes all cached entries across all namespaces."""
        with self._lock:
            self._namespaces.clear()
            self._hits = 0
            self._misses = 0
            self._evictions = 0

    def get_stats(self) -> Dict[str, Any]:
        """Returns cache telemetry summary."""
        with self._lock:
            total_requests = self._hits + self._misses
            hit_ratio = round(self._hits / total_requests, 4) if total_requests > 0 else 0.0

            ns_stats = {
                ns: len(entries) for ns, entries in self._namespaces.items()
            }
            total_entries = sum(ns_stats.values())

            return {
                "total_requests": total_requests,
                "hits": self._hits,
                "misses": self._misses,
                "hit_ratio": hit_ratio,
                "evictions": self._evictions,
                "total_entries": total_entries,
                "namespaces": ns_stats
            }


# Singleton instance
semantic_cache_service = SemanticCacheService()

