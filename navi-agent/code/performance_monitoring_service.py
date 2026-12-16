"""
=============================================================================
NAAVI MASTER PHASE 6: CENTRAL PERFORMANCE MONITORING SERVICE
=============================================================================
Aggregates telemetry across planning, caching, Groq key pool, token usage,
agent execution, and database indexes:
- End-to-end planning latency (P50, P95, Mean, Min, Max)
- Per-agent execution durations
- Token consumption and accurate cost attribution
- Semantic cache hit/miss ratio
- Key pool health and concurrency metrics
- Request deduplication and idempotency statistics
- Real-time admin dashboard observability
=============================================================================
"""

import time
import statistics
import threading
from typing import Any, Dict, List, Optional

from groq_key_manager import groq_key_manager
from token_telemetry_service import token_telemetry_service
from semantic_cache_service import semantic_cache_service
from request_idempotency_service import request_idempotency_service
from db_optimization_service import db_optimization_service
from agent_execution_logger import agent_execution_logger


class PerformanceMonitoringService:
    """
    Central Performance & Telemetry Aggregator for Naavi.
    """

    def __init__(self):
        self._lock = threading.Lock()
        self._e2e_latencies: List[float] = []
        self._successful_planning_ops: int = 0
        self._failed_planning_ops: int = 0

    def record_planning_operation(self, duration_ms: float, success: bool = True):
        """Records the end-to-end duration of a path planning operation."""
        with self._lock:
            self._e2e_latencies.append(round(duration_ms, 2))
            if success:
                self._successful_planning_ops += 1
            else:
                self._failed_planning_ops += 1
            # Keep only the most recent 1,000 latency samples so memory stays bounded.
            if len(self._e2e_latencies) > 1000:
                self._e2e_latencies = self._e2e_latencies[-1000:]

    def get_latency_metrics(self) -> Dict[str, float]:
        """Calculates P50, P95, Mean, Min, and Max latencies."""
        with self._lock:
            if not self._e2e_latencies:
                return {"p50_ms": 0.0, "p95_ms": 0.0, "mean_ms": 0.0, "min_ms": 0.0, "max_ms": 0.0, "samples": 0}

            # Sort latencies ascending to compute median (P50) and 95th percentile (P95).
            sorted_l = sorted(self._e2e_latencies)
            n = len(sorted_l)
            p50 = statistics.median(sorted_l)
            p95_idx = min(int(0.95 * n), n - 1)
            p95 = sorted_l[p95_idx]
            mean_val = statistics.mean(sorted_l)

            return {
                "p50_ms": round(p50, 2),
                "p95_ms": round(p95, 2),
                "mean_ms": round(mean_val, 2),
                "min_ms": round(sorted_l[0], 2),
                "max_ms": round(sorted_l[-1], 2),
                "samples": n
            }

    def get_full_performance_dashboard(self) -> Dict[str, Any]:
        """Generates comprehensive system telemetry dashboard for administrators."""
        # Gather live snapshots from every telemetry, cache, key-pool, and DB subsystem.
        latency_info = self.get_latency_metrics()
        token_info = token_telemetry_service.get_summary()
        cache_info = semantic_cache_service.get_stats()
        key_pool_info = groq_key_manager.get_pool_status()
        idemp_info = request_idempotency_service.get_stats()
        db_info = db_optimization_service.get_audit_summary()

        total_ops = self._successful_planning_ops + self._failed_planning_ops
        success_rate = round(self._successful_planning_ops / total_ops, 4) if total_ops > 0 else 1.0

        return {
            "system_status": "OPTIMAL",
            "timestamp": time.time(),
            "planning_operations": {
                "total_completed": total_ops,
                "successful": self._successful_planning_ops,
                "failed": self._failed_planning_ops,
                "success_rate": success_rate,
                "latency_metrics": latency_info
            },
            "token_and_cost_telemetry": token_info,
            "cache_performance": cache_info,
            "groq_key_pool": key_pool_info,
            "request_idempotency": idemp_info,
            "database_indexes": db_info,
            "agent_breakdown": token_telemetry_service.get_agent_breakdown()
        }

    def clear(self):
        with self._lock:
            self._e2e_latencies.clear()
            self._successful_planning_ops = 0
            self._failed_planning_ops = 0


# Singleton instance
performance_monitoring_service = PerformanceMonitoringService()

