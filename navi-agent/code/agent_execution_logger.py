"""
=============================================================================
NAAVI MASTER PHASE 4: AGENT EXECUTION LOGGER
=============================================================================
Central logging and telemetry service for all agent operations:
- Records execution trace with unique execution IDs
- Tracks timing, model/engine used, token usage, and retry counts
- Captures errors, warnings, issues, and changes made
- Supports auditing, debugging, and historical performance tracking
=============================================================================
"""

import time
import threading
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

from agent_contracts import AgentResponseContract, AgentStatus


class AgentExecutionRecord(BaseModel):
    """Complete audit record for a single agent execution."""
    execution_id: str
    agent_name: str
    timestamp: float = Field(default_factory=time.time)
    execution_time_ms: float
    input_summary: Dict[str, Any] = Field(default_factory=dict)
    output_status: AgentStatus
    issues_count: int = 0
    critical_issues_count: int = 0
    warnings_count: int = 0
    recommendations_count: int = 0
    changes_count: int = 0
    model_used: Optional[str] = None
    retry_count: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0
    estimated_cost_usd: float = 0.0
    errors: List[str] = Field(default_factory=list)
    final_decision: str = "ACCEPTED"
    metadata: Dict[str, Any] = Field(default_factory=dict)


class AgentExecutionLogger:
    """
    Thread-safe execution logging registry for Naavi agents.
    """

    def __init__(self):
        self._records: List[AgentExecutionRecord] = []
        self._lock = threading.Lock()

    def log_execution(
        self,
        contract_response: AgentResponseContract,
        input_summary: Optional[Dict[str, Any]] = None,
        final_decision: str = "ACCEPTED",
        extra_metadata: Optional[Dict[str, Any]] = None
    ) -> AgentExecutionRecord:
        """Logs an agent execution response into the audit log."""
        # Step 1: Extract execution metadata and count any CRITICAL severity issues.
        meta = contract_response.execution_metadata
        crit_count = sum(1 for iss in contract_response.issues if getattr(iss, "severity", None) == "CRITICAL" or getattr(iss.severity, "value", None) == "CRITICAL")
        
        # Step 2: Read token counts if the agent used an LLM, then forward them to TokenTelemetryService.
        in_tok = getattr(meta, "prompt_tokens", 0) or (extra_metadata or {}).get("prompt_tokens", 0)
        out_tok = getattr(meta, "completion_tokens", 0) or (extra_metadata or {}).get("completion_tokens", 0)
        tot_tok = in_tok + out_tok

        from token_telemetry_service import token_telemetry_service
        cost = token_telemetry_service.calculate_cost(meta.model_used or "default", in_tok, out_tok)
        if tot_tok > 0:
            token_telemetry_service.record_usage(
                agent_name=contract_response.agent_name,
                model_name=meta.model_used or "deterministic_python",
                input_tokens=in_tok,
                output_tokens=out_tok,
                execution_duration_ms=meta.execution_time_ms,
                request_id=meta.execution_id
            )

        # Step 3: Build the immutable audit record and append it safely under the thread lock.
        record = AgentExecutionRecord(
            execution_id=meta.execution_id,
            agent_name=contract_response.agent_name,
            timestamp=meta.timestamp,
            execution_time_ms=round(meta.execution_time_ms, 2),
            input_summary=input_summary or {},
            output_status=contract_response.status,
            issues_count=len(contract_response.issues),
            critical_issues_count=crit_count,
            warnings_count=len(contract_response.warnings),
            recommendations_count=len(contract_response.recommendations),
            changes_count=len(contract_response.changes_made),
            model_used=meta.model_used,
            retry_count=meta.retry_count,
            input_tokens=in_tok,
            output_tokens=out_tok,
            total_tokens=tot_tok,
            estimated_cost_usd=cost,
            errors=meta.errors_encountered,
            final_decision=final_decision,
            metadata=extra_metadata or {}
        )

        with self._lock:
            self._records.append(record)

        return record

    def get_records_by_agent(self, agent_name: str) -> List[AgentExecutionRecord]:
        with self._lock:
            return [r for r in self._records if r.agent_name == agent_name]

    def get_records_by_execution_id(self, execution_id: str) -> List[AgentExecutionRecord]:
        with self._lock:
            return [r for r in self._records if r.execution_id == execution_id]

    def get_all_records(self) -> List[AgentExecutionRecord]:
        with self._lock:
            return list(self._records)

    def clear(self):
        with self._lock:
            self._records.clear()


# Global Singleton Instance
agent_execution_logger = AgentExecutionLogger()

