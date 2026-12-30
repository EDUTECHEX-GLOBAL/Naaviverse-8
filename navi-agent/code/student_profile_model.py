"""
=============================================================================
NAAVI NORMALIZED STUDENT PROFILE MODEL
=============================================================================
Defines the standard data contract for student academic profiles.
Used across route generation, graph routing, workload scheduling, Observer,
and multi-attribute ranking.

Guiding Principles:
1. Transparently handles missing attributes with sensible defaults without
   inventing fake academic grades, financial capacity, or test scores.
2. Anchored in approved Indian CBSE Science (PCM+CS) scope for US Bachelor's admission.
=============================================================================
"""

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class NormalizedStudentProfile(BaseModel):
    """Normalized, validated student profile representation."""
    current_grade: int = Field(default=11, ge=9, le=12, description="Current secondary school grade (9, 10, 11, or 12)")
    education_board: str = Field(default="CBSE", description="Secondary school education board (e.g. CBSE, ICSE)")
    stream: str = Field(default="Science (PCM + Computer Science)", description="Academic subject stream")
    strong_subjects: List[str] = Field(default_factory=lambda: ["Mathematics", "Computer Science"])
    weak_subjects: List[str] = Field(default_factory=list)
    subject_performance: Optional[Dict[str, float]] = Field(
        default=None,
        description="Self-reported percentages or grades in key subjects (empty if not provided)"
    )
    intended_major: str = Field(default="Computer Science", description="Intended Bachelor's degree major")
    target_universities: List[str] = Field(
        default_factory=lambda: ["University of California, Irvine (UC Irvine)"],
        description="Target US universities"
    )
    english_proficiency_status: str = Field(
        default="Preparing / Not Taken",
        description="English proficiency test status (e.g. 'IELTS 7.5+', 'TOEFL 100+', 'Preparing')"
    )
    standardized_testing_status: str = Field(
        default="Digital SAT 1500+ Target",
        description="Standardized testing status or target"
    )
    extracurricular_interests: List[str] = Field(
        default_factory=lambda: ["Competitive Programming", "Robotics Club", "Science Fair"]
    )
    financial_constraint_tier: str = Field(
        default="standard",
        description="Financial constraint: 'low_cost' (need aid/waivers), 'moderate', 'standard' (full pay)"
    )
    weekly_study_availability_hours: float = Field(
        default=20.0,
        ge=5.0,
        le=40.0,
        description="Realistic weekly hours available for outside-school study and college prep"
    )
    preferred_timeline_months: Optional[int] = Field(
        default=None,
        description="Preferred completion timeline in months (defaults to standard grade duration)"
    )
    application_timing: str = Field(
        default="standard",
        description="Target submission timing: 'early_action', 'regular_decision', 'standard'"
    )
    location_country: str = Field(default="India")
    target_country: str = Field(default="USA")
    has_missing_data: bool = Field(default=False)
    missing_fields_summary: List[str] = Field(default_factory=list)


def normalize_student_profile(
    raw_profile: Optional[Dict[str, Any]] = None,
    current_position: str = "",
    target_goal: str = ""
) -> NormalizedStudentProfile:
    """
    Parses and normalizes a raw profile dictionary or derives profile context
    from current_position and target_goal strings without fabricating unverifiable data.
    """
    # Safely read the raw profile dict and track any fields that had to fall back to defaults.
    p = raw_profile or {}
    missing_fields: List[str] = []

    # Step 1: Determine the student's current grade (9, 10, 11, or 12).
    # First check explicit numeric fields; if absent, infer from current_position text.
    grade = 11
    if p.get("current_grade") is not None:
        try:
            grade = int(p["current_grade"])
        except (ValueError, TypeError):
            grade = 11
    elif p.get("grade") is not None:
        try:
            grade = int(p["grade"])
        except (ValueError, TypeError):
            grade = 11
    else:
        # Heuristic from current_position
        c_low = (current_position or "").lower()
        if "grade 9" in c_low or "9th" in c_low or "class 9" in c_low:
            grade = 9
        elif "grade 10" in c_low or "10th" in c_low or "class 10" in c_low:
            grade = 10
        elif "grade 11" in c_low or "11th" in c_low or "class 11" in c_low:
            grade = 11
        elif "grade 12" in c_low or "12th" in c_low or "class 12" in c_low:
            grade = 12
        else:
            missing_fields.append("current_grade (defaulted to 11)")

    # Step 2: Determine weekly study availability (in hours) from any supported key alias.
    avail_hours = 20.0
    if p.get("weekly_study_availability_hours") is not None:
        avail_hours = float(p["weekly_study_availability_hours"])
    elif p.get("weeklyAvailableHours") is not None:
        avail_hours = float(p["weeklyAvailableHours"])
    elif p.get("available_study_hours") is not None:
        avail_hours = float(p["available_study_hours"])
    else:
        missing_fields.append("weekly_study_availability_hours (defaulted to 20h/wk)")

    # Step 3: Determine the student's financial tier ('low_cost', 'moderate', or 'standard').
    fin_tier = "standard"
    if p.get("financial_constraint_tier"):
        fin_tier = str(p["financial_constraint_tier"]).lower()
    elif p.get("financial_tier"):
        fin_tier = str(p["financial_tier"]).lower()
    elif p.get("financialConstraints"):
        fin_tier = str(p["financialConstraints"]).lower()
    elif p.get("budget_level"):
        fin_tier = str(p["budget_level"]).lower()
    elif p.get("budget"):
        b_str = str(p["budget"]).lower()
        if any(k in b_str for k in ["low", "need", "scholarship", "budget", "aid"]):
            fin_tier = "low_cost"
        elif "mod" in b_str:
            fin_tier = "moderate"
        else:
            fin_tier = "standard"
    else:
        missing_fields.append("financial_constraint_tier (defaulted to standard)")

    # Step 4: Extract target US universities and intended major (with goal-text fallback).
    target_univs = p.get("target_universities") or []
    if not target_univs and p.get("targetUniversity"):
        target_univs = [str(p["targetUniversity"])]
    if not target_univs and p.get("target_institution"):
        target_univs = [str(p["target_institution"])]
    if not target_univs:
        # Check target_goal
        g_low = (target_goal or "").lower()
        if "irvine" in g_low or "uci" in g_low:
            target_univs = ["University of California, Irvine (UC Irvine)"]
        elif "berkeley" in g_low or "ucb" in g_low:
            target_univs = ["University of California, Berkeley"]
        elif "purdue" in g_low:
            target_univs = ["Purdue University"]
        elif "asu" in g_low or "arizona" in g_low:
            target_univs = ["Arizona State University (ASU)"]
        else:
            target_univs = ["University of California, Irvine (UC Irvine)"]
            missing_fields.append("target_universities (defaulted to UC Irvine)")

    major = p.get("intended_major") or p.get("target_major") or "Computer Science"

    # Step 5: Determine application timing preference (early action vs. standard).
    timing = p.get("application_timing") or p.get("timing") or ("early_action" if p.get("is_early_action") else "standard")

    # Build and return the validated profile object, recording whether any defaults were used.
    return NormalizedStudentProfile(
        current_grade=grade,
        education_board=p.get("education_board", "CBSE"),
        stream=p.get("stream", "Science (PCM + Computer Science)"),
        strong_subjects=p.get("strong_subjects", ["Mathematics", "Computer Science"]),
        weak_subjects=p.get("weak_subjects", []),
        subject_performance=p.get("subject_performance"),
        intended_major=major,
        target_universities=target_univs,
        english_proficiency_status=p.get("english_proficiency_status", "Preparing / Not Taken"),
        standardized_testing_status=p.get("standardized_testing_status", "Digital SAT 1500+ Target"),
        extracurricular_interests=p.get("extracurricular_interests", ["Competitive Programming", "Robotics Club"]),
        financial_constraint_tier=fin_tier,
        weekly_study_availability_hours=avail_hours,
        preferred_timeline_months=p.get("preferred_timeline_months"),
        application_timing=timing,
        location_country=p.get("location_country", "India"),
        target_country=p.get("target_country", "USA"),
        has_missing_data=len(missing_fields) > 0,
        missing_fields_summary=missing_fields
    )

