"""
Structured, privacy-safe real-time terminal execution logger for NaaviVerse Path Generation.
Uses contextvars so concurrent/parallel async tasks share the same Request ID cleanly.
Logging failures are strictly swallowed so they never interrupt path generation.
"""

from __future__ import annotations

import contextvars
import threading
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

# ContextVar stores the active request's trace so parallel async tasks share the same request_id.
_CURRENT_TRACE: contextvars.ContextVar[Optional["ExecutionTrace"]] = contextvars.ContextVar(
    "naavi_execution_trace", default=None
)


# Format current UTC time with millisecond precision for terminal log lines.
def _ts() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3] + "Z"


# Print helper that swallows I/O errors so logging never crashes path generation.
def _safe_print(text: str) -> None:
    try:
        print(text, flush=True)
    except Exception:
        pass


class ExecutionTrace:
    """Holds per-request execution telemetry across sequential and parallel agents."""

    def __init__(self, request_id: Optional[str] = None, student_summary: str = "Anonymous Path Request"):
        self.request_id = request_id or f"nv_{uuid.uuid4().hex[:10]}"
        self.student_summary = student_summary
        self.started_at = time.perf_counter()
        self._lock = threading.Lock()
        self.agents_executed: List[Dict[str, Any]] = []
        self.llm_calls: List[Dict[str, Any]] = []
        self.total_steps_generated: int = 0
        self.duplicates_removed: int = 0
        self.validation_status: str = "Not Run"
        self.observer_score: Optional[float] = None
        self.s3_accessed: bool = False
        self.final_status: str = "Success"

    def record_agent(self, name: str, duration_s: float, status: str = "Completed", metrics: Optional[Dict[str, Any]] = None) -> None:
        # Store timing and summary metrics for a single agent run in a thread-safe list.
        with self._lock:
            self.agents_executed.append({
                "name": name,
                "duration_s": round(duration_s, 3),
                "status": status,
                "metrics": metrics or {},
            })
            # Update top-level trace counters whenever an agent reports key metrics.
            if metrics:
                if "steps_generated" in metrics and metrics["steps_generated"] is not None:
                    self.total_steps_generated = max(self.total_steps_generated, int(metrics["steps_generated"]))
                if "duplicates_removed" in metrics and metrics["duplicates_removed"] is not None:
                    self.duplicates_removed += int(metrics["duplicates_removed"])
                if "quality_score" in metrics and metrics["quality_score"] is not None:
                    self.observer_score = metrics["quality_score"]
                if "validation_status" in metrics and metrics["validation_status"]:
                    self.validation_status = str(metrics["validation_status"])

    def record_llm(
        self,
        agent: str,
        model: str,
        key_slot: str,
        input_tokens: int,
        output_tokens: int,
        total_tokens: int,
        duration_s: float,
        status: str = "Success",
        estimated: bool = False,
        retries: int = 0,
    ) -> None:
        with self._lock:
            self.llm_calls.append({
                "agent": agent,
                "model": model,
                "key_slot": key_slot,
                "input_tokens": int(input_tokens or 0),
                "output_tokens": int(output_tokens or 0),
                "total_tokens": int(total_tokens or 0),
                "duration_s": round(duration_s, 3),
                "status": status,
                "estimated": estimated,
                "retries": retries,
            })

    def get_model_breakdown(self) -> Dict[str, Dict[str, int]]:
        with self._lock:
            by_model: Dict[str, Dict[str, int]] = {}
            for c in self.llm_calls:
                m = c["model"] or "unknown"
                if m not in by_model:
                    by_model[m] = {"calls": 0, "input_tokens": 0, "output_tokens": 0, "total_tokens": 0}
                by_model[m]["calls"] += 1
                by_model[m]["input_tokens"] += c["input_tokens"]
                by_model[m]["output_tokens"] += c["output_tokens"]
                by_model[m]["total_tokens"] += c["total_tokens"]
            return by_model


def start_trace(student_summary: str = "Path Request", request_id: Optional[str] = None) -> tuple[ExecutionTrace, contextvars.Token]:
    # Create a new trace for this request and bind it to the current async context.
    trace = ExecutionTrace(request_id=request_id, student_summary=student_summary)
    token = _CURRENT_TRACE.set(trace)
    return trace, token


def end_trace(token: contextvars.Token) -> None:
    # Restore the previous ContextVar state when the request finishes.
    try:
        _CURRENT_TRACE.reset(token)
    except Exception:
        pass


def get_current_trace() -> Optional[ExecutionTrace]:
    return _CURRENT_TRACE.get()


def log_key_pool_status(total_keys: int, selected_slot: str, slot_statuses: Optional[List[Dict[str, Any]]] = None) -> None:
    try:
        trace = get_current_trace()
        req_id = trace.request_id if trace else "global"
        lines = [
            f"\n[{_ts()}] [LLM KEY MANAGER] (Request ID: {req_id})",
            f"Configured Keys: {total_keys}",
        ]
        if slot_statuses:
            for st in slot_statuses:
                slot_name = str(st.get("key_id", "KEY")).upper()
                avail = "Available" if st.get("is_available", True) else f"Cooldown ({st.get('cooldown_remaining_seconds', 0)}s)"
                lines.append(f"{slot_name}: {avail}")
        else:
            for i in range(1, total_keys + 1):
                lines.append(f"KEY_{i}: Available")
        lines.append(f"Selected: {selected_slot.upper()}")
        _safe_print("\n".join(lines))
    except Exception:
        pass


def log_key_rotation(from_slot: str, to_slot: str, reason: str = "Rate limit / failover") -> None:
    try:
        trace = get_current_trace()
        req_id = trace.request_id if trace else "global"
        _safe_print(
            f"[{_ts()}] [LLM KEY MANAGER] (Request ID: {req_id}) Key Rotation: {from_slot.upper()} -> {to_slot.upper()} | Reason: {reason}"
        )
    except Exception:
        pass


def log_llm_request(agent: str, model: str, key_slot: str, attempt: int = 1, max_attempts: int = 1) -> None:
    try:
        trace = get_current_trace()
        req_id = trace.request_id if trace else "standalone"
        _safe_print(
            "\n".join([
                f"\n[{_ts()}] [LLM REQUEST] (Request ID: {req_id})",
                f"Agent: {agent}",
                "Provider: Groq",
                f"Model: {model}",
                f"Key Slot: {key_slot.upper()}",
                f"Attempt: {attempt}/{max_attempts}",
                "Status: Request Started",
            ])
        )
    except Exception:
        pass


def log_llm_response(
    agent: str,
    model: str,
    key_slot: str,
    input_tokens: int = 0,
    output_tokens: int = 0,
    total_tokens: Optional[int] = None,
    duration_s: float = 0.0,
    status: str = "Success",
    estimated: bool = False,
    retries: int = 0,
    error_msg: Optional[str] = None,
) -> None:
    try:
        trace = get_current_trace()
        req_id = trace.request_id if trace else "standalone"
        tot = total_tokens if total_tokens is not None else (int(input_tokens or 0) + int(output_tokens or 0))
        tok_suffix = " (estimated)" if estimated else ""
        if trace:
            trace.record_llm(
                agent=agent,
                model=model,
                key_slot=key_slot,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                total_tokens=tot,
                duration_s=duration_s,
                status=status,
                estimated=estimated,
                retries=retries,
            )
        lines = [
            f"[{_ts()}] [LLM RESPONSE] (Request ID: {req_id})",
            f"Agent: {agent}",
            f"Model: {model}",
            f"Key Slot: {key_slot.upper()}",
            f"Input Tokens: {input_tokens}{tok_suffix}",
            f"Output Tokens: {output_tokens}{tok_suffix}",
            f"Total Tokens: {tot}{tok_suffix}",
            f"Duration: {duration_s:.2f} seconds",
            f"Retries: {retries}",
            f"Status: {status}",
        ]
        if error_msg:
            lines.append(f"Error: {str(error_msg)[:180]}")
        _safe_print("\n".join(lines))
    except Exception:
        pass


def log_agent_start(agent_name: str, parallel: bool = False, workers: Optional[int] = None) -> None:
    try:
        trace = get_current_trace()
        req_id = trace.request_id if trace else "standalone"
        p_note = f" [PARALLEL: {workers or 'multi'} workers]" if parallel else ""
        _safe_print(f"\n[{_ts()}] [AGENT EXECUTION] (Request ID: {req_id})\nStarting: {agent_name}{p_note}\nStatus: In Progress")
    except Exception:
        pass


def log_agent_end(
    agent_name: str,
    duration_s: float,
    status: str = "Completed",
    metrics: Optional[Dict[str, Any]] = None,
    parallel: bool = False,
) -> None:
    try:
        trace = get_current_trace()
        req_id = trace.request_id if trace else "standalone"
        if trace:
            trace.record_agent(agent_name, duration_s=duration_s, status=status, metrics=metrics)
        lines = [
            f"[{_ts()}] [AGENT EXECUTION] (Request ID: {req_id})",
            f"Completed: {agent_name}" + (" [PARALLEL]" if parallel else ""),
            f"Status: {status}",
            f"Duration: {duration_s:.2f} seconds",
        ]
        if metrics:
            for k, v in metrics.items():
                if v is not None:
                    label = k.replace("_", " ").title()
                    lines.append(f"{label}: {v}")
        _safe_print("\n".join(lines))
    except Exception:
        pass


def log_summary(trace: Optional[ExecutionTrace] = None, final_status: str = "Success") -> None:
    try:
        tr = trace or get_current_trace()
        if not tr:
            return
        tr.final_status = final_status
        total_dur = time.perf_counter() - tr.started_at
        by_model = tr.get_model_breakdown()
        total_in = sum(v["input_tokens"] for v in by_model.values())
        total_out = sum(v["output_tokens"] for v in by_model.values())
        total_tok = sum(v["total_tokens"] for v in by_model.values())
        models_list = ", ".join(by_model.keys()) if by_model else "None"

        lines = [
            "\n" + "=" * 68,
            f"[{_ts()}] [NAAVIVERSE PATH GENERATION SUMMARY]",
            f"Request ID: {tr.request_id}",
            f"Student Input: {tr.student_summary}",
            f"Agents Executed: {len(tr.agents_executed)}",
            f"Total Steps Generated: {tr.total_steps_generated}",
            f"Duplicates Removed: {tr.duplicates_removed}",
            f"Validation Status: {tr.validation_status}",
            f"Observer Score: {f'{tr.observer_score}/100' if tr.observer_score is not None else 'Not Evaluated'}",
            f"LLM Models Used: {models_list}",
            f"Total Input Tokens: {total_in}",
            f"Total Output Tokens: {total_out}",
            f"Total Tokens: {total_tok}",
        ]
        if by_model:
            for m, stats in by_model.items():
                lines.append(
                    f"  - {m}: calls={stats['calls']}, in={stats['input_tokens']}, out={stats['output_tokens']}, total={stats['total_tokens']}"
                )
        lines.extend([
            f"S3 Dataset Accessed: {'Yes' if tr.s3_accessed else 'No'}",
            f"Total Execution Time: {total_dur:.2f} seconds",
            f"Final Status: {final_status}",
            "=" * 68 + "\n",
        ])
        _safe_print("\n".join(lines))
    except Exception:
        pass
