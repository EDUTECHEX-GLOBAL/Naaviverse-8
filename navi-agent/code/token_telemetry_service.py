"""
=============================================================================
NAAVI MASTER PHASE 6: TOKEN TELEMETRY & COST MONITORING SERVICE
=============================================================================
Provides centralized tracking and estimation of LLM token consumption and cost:
- Input tokens, output tokens, total tokens
- Model name, agent name, request ID, execution duration
- Accurate pricing engine with per-model rate cards
- Agent and model breakdown summaries
- Context compression metrics
=============================================================================
"""

import time
import threading
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


# Official rate cards ($ per 1 Million tokens)
# Sources: Groq official pricing / standard open-source API pricing
MODEL_PRICING_TABLE = {
    "llama-3.3-70b-versatile": {"input": 0.59, "output": 0.79},
    "llama-3.1-70b-versatile": {"input": 0.59, "output": 0.79},
    "llama-3.1-8b-instant": {"input": 0.05, "output": 0.08},
    "llama3-70b-8192": {"input": 0.59, "output": 0.79},
    "llama3-8b-8192": {"input": 0.05, "output": 0.08},
    "mixtral-8x7b-32768": {"input": 0.24, "output": 0.24},
    "gemma2-9b-it": {"input": 0.20, "output": 0.20},
    "openai/gpt-oss-20b": {"input": 0.20, "output": 0.20},
    "default": {"input": 0.10, "output": 0.15}
}


class TokenUsageRecord(BaseModel):
    """Immutable audit record for a single LLM invocation."""
    record_id: str
    request_id: Optional[str] = None
    agent_name: str
    model_name: str
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0
    execution_duration_ms: float = 0.0
    estimated_cost_usd: float = 0.0
    timestamp: float = Field(default_factory=time.time)
    was_cached: bool = False
    context_tokens_saved: int = 0


class TokenTelemetryService:
    """
    Centralized Token Tracking & Cost Management Service.
    """

    def __init__(self):
        self._lock = threading.Lock()
        self._records: List[TokenUsageRecord] = []
        self._counter: int = 0

    @staticmethod
    def calculate_cost(model_name: str, input_tokens: int, output_tokens: int) -> float:
        """Calculates accurate estimated USD cost based on token counts and model rate card."""
        # Look up per-million-token prices for this model, falling back to 'default' if unlisted.
        rates = MODEL_PRICING_TABLE.get(model_name, MODEL_PRICING_TABLE["default"])
        input_cost = (input_tokens / 1_000_000.0) * rates["input"]
        output_cost = (output_tokens / 1_000_000.0) * rates["output"]
        return round(input_cost + output_cost, 6)

    def record_usage(
        self,
        agent_name: str,
        model_name: str,
        input_tokens: int,
        output_tokens: int,
        execution_duration_ms: float = 0.0,
        request_id: Optional[str] = None,
        was_cached: bool = False,
        context_tokens_saved: int = 0
    ) -> TokenUsageRecord:
        """Records token metrics for an LLM call or cached operation."""
        # Cached responses do not call the LLM, so their API cost is $0.
        cost = self.calculate_cost(model_name, input_tokens, output_tokens) if not was_cached else 0.0
        total = input_tokens + output_tokens

        # Append the new record under a thread lock so concurrent async/thread callers stay safe.
        with self._lock:
            self._counter += 1
            rec = TokenUsageRecord(
                record_id=f"tok_{self._counter}_{int(time.time()*1000)}",
                request_id=request_id,
                agent_name=agent_name,
                model_name=model_name,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                total_tokens=total,
                execution_duration_ms=round(execution_duration_ms, 2),
                estimated_cost_usd=cost,
                was_cached=was_cached,
                context_tokens_saved=context_tokens_saved
            )
            self._records.append(rec)
            return rec

    def get_summary(self) -> Dict[str, Any]:
        """Returns overall token telemetry and cost metrics."""
        with self._lock:
            # Aggregate token counts, costs, and cache savings across all recorded calls.
            total_in = sum(r.input_tokens for r in self._records)
            total_out = sum(r.output_tokens for r in self._records)
            total_toks = sum(r.total_tokens for r in self._records)
            total_cost = sum(r.estimated_cost_usd for r in self._records)
            total_saved = sum(r.context_tokens_saved for r in self._records)
            cached_calls = sum(1 for r in self._records if r.was_cached)
            total_calls = len(self._records)

            return {
                "total_invocations": total_calls,
                "cached_invocations": cached_calls,
                "cache_hit_rate": round(cached_calls / total_calls, 4) if total_calls > 0 else 0.0,
                "total_input_tokens": total_in,
                "total_output_tokens": total_out,
                "total_tokens_consumed": total_toks,
                "total_context_tokens_saved": total_saved,
                "total_estimated_cost_usd": round(total_cost, 6),
                "average_tokens_per_call": round(total_toks / total_calls, 1) if total_calls > 0 else 0.0
            }

    def get_agent_breakdown(self) -> Dict[str, Dict[str, Any]]:
        """Returns token usage and cost grouped by agent."""
        with self._lock:
            breakdown: Dict[str, Dict[str, Any]] = {}
            for r in self._records:
                if r.agent_name not in breakdown:
                    breakdown[r.agent_name] = {
                        "calls_count": 0,
                        "input_tokens": 0,
                        "output_tokens": 0,
                        "total_tokens": 0,
                        "estimated_cost_usd": 0.0
                    }
                ag = breakdown[r.agent_name]
                ag["calls_count"] += 1
                ag["input_tokens"] += r.input_tokens
                ag["output_tokens"] += r.output_tokens
                ag["total_tokens"] += r.total_tokens
                ag["estimated_cost_usd"] = round(ag["estimated_cost_usd"] + r.estimated_cost_usd, 6)
            return breakdown

    def get_model_breakdown(self) -> Dict[str, Dict[str, Any]]:
        """Returns token usage and cost grouped by model."""
        with self._lock:
            breakdown: Dict[str, Dict[str, Any]] = {}
            for r in self._records:
                if r.model_name not in breakdown:
                    breakdown[r.model_name] = {
                        "calls_count": 0,
                        "total_tokens": 0,
                        "estimated_cost_usd": 0.0
                    }
                m = breakdown[r.model_name]
                m["calls_count"] += 1
                m["total_tokens"] += r.total_tokens
                m["estimated_cost_usd"] = round(m["estimated_cost_usd"] + r.estimated_cost_usd, 6)
            return breakdown

    def clear(self):
        with self._lock:
            self._records.clear()
            self._counter = 0


# Singleton instance
token_telemetry_service = TokenTelemetryService()

