"""
=============================================================================
NAAVI MASTER PHASE 4: SHARED AGENT CONTRACTS & DATA MODELS
=============================================================================
HOW INTER-AGENT COMMUNICATION CONTRACTS ARE ARCHITECTED:
-----------------------------------------------------------------------------
All specialized agents (Uniqueness, Completeness, Sequence, Marketplace, Observer)
must adhere strictly to these standardized Pydantic contracts:
1. AgentInputContext:
   - Holds the pathway payload, student profile (Grade 9-12, budget, hours),
     target destination universities, and execution flags.
   - Prevents ad-hoc dictionary passing and guarantees type safety.
2. AgentResponseContract:
   - Standardized envelope returned by every agent.
   - Contains: status (PASSED, WARNING, FAILED), validated_data,
     structured issues (List[AgentIssue]), warnings, recommendations, and execution telemetry.
3. AgentIssue:
   - Standard defect schema holding: severity (CRITICAL, HIGH, MEDIUM, LOW),
     dimension, activity_id, what_is_wrong, why_it_is_wrong, expected_correction,
     supporting_evidence, and suggested_action.
=============================================================================
"""

import time
import uuid
from enum import Enum
from typing import Any, Dict, List, Optional, Set, Tuple, Union
from pydantic import BaseModel, Field


# Standard status values that every Naavi agent returns after processing a pathway.
class AgentStatus(str, Enum):
    PASSED = "PASSED"
    WARNING = "WARNING"
    NEEDS_REPAIR = "NEEDS_REPAIR"
    REPAIRED = "REPAIRED"
    FAILED = "FAILED"
    REJECTED = "REJECTED"


# Severity levels used to classify defects found by auditing or validation agents.
class IssueSeverity(str, Enum):
    INFO = "INFO"
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class AgentIssue(BaseModel):
    """Structured issue finding identified by an agent."""
    issue_id: str = Field(default_factory=lambda: f"iss_{uuid.uuid4().hex[:8]}")
    severity: IssueSeverity = IssueSeverity.MEDIUM
    dimension: str = "general"
    activity_id: Optional[Union[int, str]] = None
    activity_title: Optional[str] = None
    what_is_wrong: str
    why_it_is_wrong: str
    expected_correction: Optional[str] = None
    supporting_evidence: Optional[str] = None
    suggested_action: Optional[str] = None


class AgentExecutionMetadata(BaseModel):
    """Metadata recorded for each agent invocation."""
    execution_id: str = Field(default_factory=lambda: f"exec_{uuid.uuid4().hex[:10]}")
    agent_name: str
    timestamp: float = Field(default_factory=time.time)
    execution_time_ms: float = 0.0
    model_used: Optional[str] = "deterministic_engine"
    token_usage: Optional[Dict[str, int]] = None
    retry_count: int = 0
    errors_encountered: List[str] = Field(default_factory=list)


class AgentInputContext(BaseModel):
    """
    Authoritative, shared context provided to every agent.
    Prevents grade divergence, timeline mismatches, lost activity IDs, or stale roadmaps.
    """
    execution_id: str = Field(default_factory=lambda: f"ctx_{uuid.uuid4().hex[:10]}")
    student_email: str = "student@cbse.org"
    starting_grade: int = 11                     # 9, 10, 11, or 12
    education_board: str = "CBSE"                # Central Board of Secondary Education
    stream: str = "Science (PCM + CS)"           # PCM + Computer Science
    academic_goal: str = "Bachelor of Science in Computer Science in the USA"
    target_country: str = "USA"
    target_institutions: List[str] = Field(default_factory=lambda: ["University of California, Irvine (UC Irvine)"])
    target_major: str = "Computer Science"
    
    # Authoritative Timeline
    authoritative_timeline_months: int = 24       # Grade 9=48, 10=36, 11=24, 12=12
    authoritative_timeline_display: str = "24 months"
    weekly_available_hours: float = 15.0
    financial_tier: str = "moderate"
    
    # Roadmap Data
    current_roadmap: Dict[str, Any] = Field(default_factory=dict)
    activities: List[Dict[str, Any]] = Field(default_factory=list)
    completed_activity_ids: Set[Union[int, str]] = Field(default_factory=set)
    in_progress_activity_ids: Set[Union[int, str]] = Field(default_factory=set)
    
    # Institutional Requirements & Upstream Validation Results
    verified_policy_claims: List[Dict[str, Any]] = Field(default_factory=list)
    prior_validation_results: Dict[str, Any] = Field(default_factory=dict)

    class Config:
        arbitrary_types_allowed = True


class AgentResponseContract(BaseModel):
    """
    Standardized response contract returned by every upgraded Naavi agent.
    """
    status: AgentStatus = AgentStatus.PASSED
    agent_name: str
    validated_data: Dict[str, Any] = Field(default_factory=dict)
    issues: List[AgentIssue] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    recommendations: List[str] = Field(default_factory=list)
    changes_made: List[Dict[str, Any]] = Field(default_factory=list)
    execution_metadata: AgentExecutionMetadata

    def has_critical_errors(self) -> bool:
        """Checks if any reported issue has CRITICAL severity."""
        return any(issue.severity == IssueSeverity.CRITICAL for issue in self.issues)

    def get_issues_by_severity(self, severity: IssueSeverity) -> List[AgentIssue]:
        return [iss for iss in self.issues if iss.severity == severity]


def validate_agent_contract_output(response: Any, expected_agent_name: Optional[str] = None) -> Tuple[bool, List[str]]:
    """
    Strict output validator for orchestrator integration.
    Validates that an agent response adheres to the AgentResponseContract schema.
    """
    errors: List[str] = []
    # Step 1: Verify the response object actually uses the shared contract class.
    if not isinstance(response, AgentResponseContract):
        errors.append(f"Response must be an instance of AgentResponseContract, got {type(response)}")
        return False, errors

    # Step 2: Confirm the response came from the expected agent when a name is specified.
    if expected_agent_name and response.agent_name != expected_agent_name:
        errors.append(f"Expected agent_name '{expected_agent_name}', got '{response.agent_name}'")

    # Step 3: Ensure the status is a valid AgentStatus enum member.
    if not isinstance(response.status, AgentStatus):
        errors.append(f"Invalid status value: {response.status}")

    # Step 4: Require execution metadata for tracing and debugging.
    if not response.execution_metadata:
        errors.append("Execution metadata is required")

    # Return True only if zero validation errors were collected.
    return len(errors) == 0, errors
