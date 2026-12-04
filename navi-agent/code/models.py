# =============================================================================
# NAAVI CORE DATA SCHEMAS & DOMAIN MODELS
# =============================================================================
# This module defines the canonical Pydantic contracts governing the entire Naavi
# agentic ecosystem. These models establish strict validation boundaries for:
# 1. 3-Tier Multi-Granularity Steps (Macro phase, Micro unit, Nano task).
# 2. Marketplace & Educational Resource Providers (Mentors, Vendors, Institutions).
# 3. Pure Student Signals (Academic, Financial, Geographic, Personality).
# 4. Roadmap Data Payloads (Readiness score, total durations, milestones).
# 5. Pathway Persistence & Audit Governance (Pending vs Published paths, edits).
# =============================================================================

from datetime import datetime
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field


# ─────────────────────────────────────────────────────────────────────────────
# MARKETPLACE & EDUCATIONAL RESOURCE MODELS
# ─────────────────────────────────────────────────────────────────────────────
# Naavi categorizes learning resources into distinct economic and delivery tiers
# so students receive tailored recommendations based on their financial profile
# and learning style (free self-study vs paid bootcamps vs 1-on-1 expert advisory).

# Free learning materials (open-source textbooks, YouTube series, MIT OCW).
# Used for Budget-Conscious route archetypes and prerequisite foundational drills.
class FreeResource(BaseModel):
    name: str
    type: str
    why: str
    next_step: str
    tags: List[str] = Field(default_factory=list)
     
      
# Paid courses, standardized test prep subscriptions (e.g. UWorld, Coursera, Khan Academy Plus).
# Includes transparent cost and duration fields for financial feasibility audits.
class PaidResource(BaseModel):
    name: str
    type: str
    cost: str
    duration: str
    value: str
    next_step: str
    tags: List[str] = Field(default_factory=list)


# Certified mentors, admissions counselors, or specialized subject tutors.
# Supplies session details and expected deliverables for high-touch student support.
class ExpertResource(BaseModel):
    name: str
    type: str
    price: str
    session_details: str
    expected_outcomes: str
    tags: List[str] = Field(default_factory=list)


# Unified marketplace provider schema representing third-party service entities.
# Validated by marketplace_validation_agent to filter placeholder or hallucinated vendors.
class MarketplaceProvider(BaseModel):
    name: str
    type: str
    category: str
    provider_type: str
    structure: Optional[str] = None
    discount: Optional[str] = None
    cost: Optional[str] = None
    price: Optional[str] = None
    duration: Optional[str] = None
    why: Optional[str] = None
    value: Optional[str] = None
    next_step: Optional[str] = None
    session_details: Optional[str] = None
    expected_outcomes: Optional[str] = None
    tags: List[str] = Field(default_factory=list)
    section: Optional[str] = None
    view: Optional[str] = None
    url: Optional[str] = None
    website: Optional[str] = None


# Groups verified marketplace recommendations by provider role:
# - mentors: 1-on-1 human guidance and portfolio reviews.
# - vendors: EdTech platforms, question banks, and learning software.
# - institutions: Accredited universities, colleges, and certified testing centers.
# - distributors: Authorized educational book sellers and resource providers.
class ViewMarketplace(BaseModel):
    mentors: List[MarketplaceProvider] = Field(default_factory=list)
    vendors: List[MarketplaceProvider] = Field(default_factory=list)
    institutions: List[MarketplaceProvider] = Field(default_factory=list)
    distributors: List[MarketplaceProvider] = Field(default_factory=list)


# ─────────────────────────────────────────────────────────────────────────────
# 3-TIER GRANULAR STEP ARCHITECTURE (Macro, Micro, Nano)
# ─────────────────────────────────────────────────────────────────────────────
# Naavi deconstructs every multi-year educational journey into 3 zoom levels:
# - Macro: High-level academic semester or stage (e.g., 'Grade 11 CBSE Preparation').
# - Micro: Month-level learning sprint (e.g., 'Calculus & Mechanics Deep-Dive').
# - Nano: Day-to-day actionable execution tasks with verified learning deliverables.

class MacroView(BaseModel):
    description: str
    marketplace: ViewMarketplace = Field(default_factory=ViewMarketplace)


class MicroView(BaseModel):
    description: str
    marketplace: ViewMarketplace = Field(default_factory=ViewMarketplace)


class NanoView(BaseModel):
    description: str
    marketplace: ViewMarketplace = Field(default_factory=ViewMarketplace)


# Discrete, concrete micro-task within a milestone.
# Enforces high actionability by pairing a task directive with an exact verified resource.
class MicroStep(BaseModel):
    task: str
    resource: str


# The atomic milestone node in the academic pathway Directed Acyclic Graph (DAG).
# Contains topological sequence metadata, 3-tier views, and itemized micro-steps.
class Milestone(BaseModel):
    id: int
    title: str
    duration: str
    description: str
    macro_view: MacroView
    micro_view: MicroView
    nano_view: NanoView
    micro_steps: List[MicroStep] = Field(default_factory=list)


# ─────────────────────────────────────────────────────────────────────────────
# COMPLETE ROADMAP DATA PAYLOAD
# ─────────────────────────────────────────────────────────────────────────────
# The primary data contract returned by PathPlanningOrchestrator and consumed
# by the frontend UI, MongoDB persistence layer, and ObserverAgent evaluation.
#
# Readiness Score Semantics:
# - Calculated by AcademicPreAdmissionEngine or DurationService.
# - Scaled [0, 100], indicating baseline student profile readiness for the target goal.
class RoadmapData(BaseModel):
    readiness_score: int
    readiness_label: str
    total_duration: str
    total_duration_months: Optional[int] = None
    duration_status: Optional[str] = "calculated"
    duration_calculation: Optional[List[Dict[str, Any]]] = None
    steps: List[Milestone] = Field(default_factory=list)
    blind_spots: List[str] = Field(default_factory=list)


# ── PURE STUDENT SIGNALS MODELS ──
# Deconstructs raw student inputs into normalized semantic dimensions
# utilized by StudentProfileAlignment audits and personalization filters.

class PersonalInformationModel(BaseModel):
    name: str = ""
    age: Optional[str] = ""
    dateOfBirth: Optional[str] = ""
    gender: Optional[str] = ""


class LocationModel(BaseModel):
    country: str = ""
    state: str = ""
    city: str = ""


# Captures current academic level (School K-12 vs UG vs PG).
# Directly dictates the expected pathway duration (e.g., Grade 11 = 24 months).
class AcademicInformationModel(BaseModel):
    educationStage: str = "undergraduate"  # "school" | "undergraduate" | "postgraduate"
    # Stage: School Student (Grades 1-12)
    gradeLevel: str = ""
    schoolName: str = ""
    curriculum: str = ""  # CBSE, ICSE, IB, IGCSE, State Board, etc.
    academicStream: str = ""  # Science, Commerce, Arts, etc.
    # Stage: Undergraduate Student
    undergraduateDegree: str = ""  # B.Tech, B.Sc, BBA, etc.
    undergraduateMajor: str = ""
    collegeOrUniversity: str = ""
    currentYearOrSemester: str = ""
    # Stage: Postgraduate Student
    postgraduateDegree: str = ""  # Master's, MBA, M.Tech, PhD
    postgraduateSpecialization: str = ""
    postgraduateUniversity: str = ""
    postgraduateCurrentYear: str = ""
    # Universal academic performance
    academicPerformance: str = ""


# Financial constraints guiding route archetype selection:
# - Low budget / High scholarship demand -> Routes prioritized for Budget-Conscious Self-Study.
# - High budget / Moderate capacity -> Balanced private tutoring & university prep.
class FinancialInformationModel(BaseModel):
    financialSituation: str = ""  # "0-25%", "25-50%", "50-75%", "75-100%"
    budgetRange: str = ""  # e.g. "$10,000 - $25,000 / year"
    scholarshipRequirement: str = ""  # "None", "Partial", "Full"


class StudentCharacteristicsModel(BaseModel):
    interests: str = ""
    skills: str = ""
    personalitySignal: str = ""
    preferences: str = ""


# Legacy models retained for backwards compatibility
class PersonalityGeographyModel(BaseModel):
    country: str = ""
    state: str = ""
    city: str = ""
    financialSituation: str = ""
    personalitySignal: str = ""


class AcademicsProfileModel(BaseModel):
    degreeType: str = ""
    gradeLevel: str = ""
    curriculum: str = ""
    academicStream: str = ""
    schoolOrCollege: str = ""
    currentPerformance: str = ""


# ─────────────────────────────────────────────────────────────────────────────
# STUDENT PROFILE & AUDIT GOVERNANCE MODELS
# ─────────────────────────────────────────────────────────────────────────────

# Master student entity model persisted in MongoDB 'student_profiles' collection.
# Integrates Pure Student Signals (structured sub-models) while maintaining
# legacy flat attributes for complete backward compatibility with older portal code.
class StudentProfileModel(BaseModel):
    id: Optional[str] = Field(default=None, alias="_id")
    email: str
    name: Optional[str] = ""

    # Pure Student Signals structured components
    personalInfo: PersonalInformationModel = Field(default_factory=PersonalInformationModel)
    location: LocationModel = Field(default_factory=LocationModel)
    academicInfo: AcademicInformationModel = Field(default_factory=AcademicInformationModel)
    financialInfo: FinancialInformationModel = Field(default_factory=FinancialInformationModel)
    characteristics: StudentCharacteristicsModel = Field(default_factory=StudentCharacteristicsModel)

    # Legacy embedded containers for backwards compatibility
    personalityGeography: PersonalityGeographyModel = Field(default_factory=PersonalityGeographyModel)
    academics: AcademicsProfileModel = Field(default_factory=AcademicsProfileModel)

    # Legacy flat fields for backward compatibility
    grade: Optional[str] = ""
    degreeType: Optional[str] = ""
    curriculum: Optional[str] = ""
    stream: Optional[str] = ""
    school: Optional[str] = ""
    performance: Optional[str] = ""
    financialSituation: Optional[str] = ""
    personality: Optional[str] = ""
    country: Optional[str] = ""
    state: Optional[str] = ""
    city: Optional[str] = ""
    created_at: datetime = Field(default_factory=datetime.utcnow)

    class Config:
        populate_by_name = True
        json_encoders = {
            datetime: lambda dt: dt.isoformat() + "Z" if not dt.tzinfo else dt.isoformat()
        }


# Tracks fine-grained attribute-level delta when an educational counselor or admin edits a roadmap.
class ModificationChange(BaseModel):
    field: str
    old_value: Optional[Any] = None
    new_value: Optional[Any] = None


# Append-only modification history attached to roadmaps.
# Guarantees auditability and human-in-the-loop governance for student pathways.
class ModificationRecord(BaseModel):
    timestamp: datetime = Field(default_factory=datetime.utcnow)
    edited_by: Optional[str] = None
    action: str
    details: str
    changes: List[ModificationChange] = Field(default_factory=list)


# Staging model for newly generated pathways in MongoDB 'pending_paths' collection.
# Stored here until verified by ObserverAgent or approved by human academic reviewer.
class PendingPathModel(BaseModel):
    id: Optional[str] = Field(default=None, alias="_id")
    query: str
    current_position: str
    target_goal: str
    profile: Optional[Dict[str, Any]] = None
    roadmap_data: RoadmapData
    created_at: datetime = Field(default_factory=datetime.utcnow)
    created_by: Optional[str] = Field(default=None, alias="createdBy")
    generation_id: Optional[str] = None
    original_alternative_name: Optional[str] = None
    original_roadmap_data: Optional[Dict[str, Any]] = None
    modifications: List[ModificationRecord] = Field(default_factory=list)

    class Config:
        populate_by_name = True
        json_encoders = {
            datetime: lambda dt: dt.isoformat() + "Z" if not dt.tzinfo else dt.isoformat()
        }


# Production model for approved, verified pathways in MongoDB 'published_paths' collection.
# Consumed by the student frontend dashboard for live journey tracking and navigation.
class PublishedPathModel(BaseModel):
    id: Optional[str] = Field(default=None, alias="_id")
    query: str
    current_position: str
    target_goal: str
    profile: Optional[Dict[str, Any]] = None
    roadmap_data: RoadmapData
    published_at: datetime = Field(default_factory=datetime.utcnow)
    created_at: datetime
    created_by: Optional[str] = Field(default=None, alias="createdBy")
    generation_id: Optional[str] = None
    original_alternative_name: Optional[str] = None
    original_roadmap_data: Optional[Dict[str, Any]] = None
    modifications: List[ModificationRecord] = Field(default_factory=list)

    class Config:
        populate_by_name = True
        json_encoders = {
            datetime: lambda dt: dt.isoformat() + "Z" if not dt.tzinfo else dt.isoformat()
        }


# Captures qualitative counselor feedback on AI-generated pathways.
# Used by ContinuousImprovementEngine to iteratively refine prompts and templates.
class AdminFeedbackModel(BaseModel):
    id: Optional[str] = Field(default=None, alias="_id")
    timestamp: datetime = Field(default_factory=datetime.utcnow)
    admin_email: str
    target_goal: str
    student_profile: Dict[str, Any]
    feedback_text: str
    category: str = "general"
    path_id: Optional[str] = None

    class Config:
        populate_by_name = True
        json_encoders = {
            datetime: lambda dt: dt.isoformat() + "Z" if not dt.tzinfo else dt.isoformat()
        }
