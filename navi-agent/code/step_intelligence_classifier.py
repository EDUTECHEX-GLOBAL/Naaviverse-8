"""
=============================================================================
NALI STEP INTELLIGENCE CLASSIFICATION ENGINE
=============================================================================
Determines what learning intelligence (if any) applies to a given path step
across all 4 NaaviVerse domains (academic, jobs, practical, non_academic)
and School K-12 sub-segments. Prevents quizzes or mastery scoring on
non-learning administrative, document, or mental health counselling steps.
=============================================================================
"""

import re
from typing import Any, Dict, List, Optional, Tuple
from nali_models import StepClassifyResponse, StepIntelligenceType


_ADMIN_PATTERNS = re.compile(
    r"\b(i-20|i20|sevis|ds-160|ds160|visa\s+biometrics|visa\s+appointment|passport|flight\s+booking|housing|immunization|bank\s+statement|tuition\s+deposit|orientation\s+check-in|pre-departure)\b",
    re.IGNORECASE,
)
_DOC_PATTERNS = re.compile(
    r"\b(transcript|lor|letter\s+of\s+recommendation|sop|statement\s+of\s+purpose|personal\s+essay|resume|cv\s+draft|dossier|marksheet|credential\s+evaluation|wes\s+evaluation)\b",
    re.IGNORECASE,
)
_APP_PATTERNS = re.compile(
    r"\b(common\s+app|ucas|fafsa|css\s+profile|scholarship\s+application|university\s+shortlist|college\s+application|submit\s+application|early\s+decision|regular\s+decision)\b",
    re.IGNORECASE,
)
_INTERVIEW_PATTERNS = re.compile(
    r"\b(mock\s+interview|alumni\s+interview|visa\s+interview|technical\s+interview|behavioral\s+interview|hr\s+interview|panel\s+interview)\b",
    re.IGNORECASE,
)
_EXAM_PATTERNS = re.compile(
    r"\b(sat|act|ielts|toefl|gre|gmat|jee|neet|ap\s+exam|board\s+exam|mock\s+test|standardized\s+test|entrance\s+exam)\b",
    re.IGNORECASE,
)
_PROJECT_PATTERNS = re.compile(
    r"\b(capstone|project|research\s+paper|science\s+fair|hackathon|lab\s+experiment|prototype|portfolio\s+build)\b",
    re.IGNORECASE,
)
_PRACTICE_PATTERNS = re.compile(
    r"\b(practice|drill|problem\s+set|exercise|worksheet|mock\s+drill|revision)\b",
    re.IGNORECASE,
)
_COUNSELLING_PATTERNS = re.compile(
    r"\b(counselling|counseling|stress\s+management|mental\s+health|mindfulness|wellbeing|well-being|therapy|cbt\s+mindfulness)\b",
    re.IGNORECASE,
)
_META_PLANNING_PATTERNS = re.compile(
    r"\b(study\s+habits?|deliberate\s+practice\s+protocol|error\s+log|desmos\s+graphing|campus\s+culture|student\s+organizations?|technical\s+clubs?|support\s+services|school\s+selection|academic\s+targets|internship\s+planning|testing\s+calendar|stream\s+alignment\s+audit)\b|^\s*(?:diagnostic\s+test|step\s+\d+)\s*$",
    re.IGNORECASE,
)

_SUBJECT_KEYWORDS = {
    "Mathematics": ("math", "mathematics", "algebra", "calculus", "trigonometry", "geometry", "statistics", "probability", "linear algebra", "arithmetic progression", "geometric progression", "ap and gp"),
    "Physics": ("physics", "mechanics", "thermodynamics", "electromagnetism", "optics", "kinematics"),
    "Chemistry": ("chemistry", "organic", "inorganic", "stoichiometry", "thermochemistry", "electrochemistry"),
    "Biology": ("biology", "genetics", "cell", "ecology", "anatomy", "physiology"),
    "Computer Science": ("computer science", "python", "java", "c++", "data structures", "algorithms", "programming", "sql", "machine learning", "web development", "software"),
    "English": ("english", "reading", "writing", "grammar", "literature", "comprehension", "essay writing", "ielts", "toefl"),
    "Economics": ("economics", "microeconomics", "macroeconomics", "elasticity", "gdp"),
    "Accountancy": ("accountancy", "accounting", "balance sheet", "journal entry", "ledger", "depreciation", "trial balance"),
    "Business Studies": ("business studies", "management", "marketing", "entrepreneurship", "organizational"),
    "Business": ("corporate finance", "npv", "wacc", "valuation", "business", "gmat"),
    "Engineering": ("circuit analysis", "kirchhoff", "thevenin", "carnot", "engineering"),
}


def infer_subject(text: str, explicit_subject: str = "") -> str:
    if explicit_subject and explicit_subject.strip() and explicit_subject.strip().lower() != "general":
        return explicit_subject.strip()
    low = (text or "").lower()
    for subject, kws in _SUBJECT_KEYWORDS.items():
        if any(kw in low for kw in kws):
            return subject
    return "General"


def infer_curriculum(text: str, explicit_curriculum: str = "") -> str:
    if explicit_curriculum and explicit_curriculum.strip() and explicit_curriculum.strip().lower() != "general":
        return explicit_curriculum.strip()
    # Mask arithmetic/geometric progression shorthand ("AP and GP") so it is not misread as Advanced Placement
    src = re.sub(
        r"\b(?:ap\s*(?:and|&|/|vs\.?)\s*gp|arithmetic\s+and\s+geometric\s+progressions?(?:\s*\([^)]*\))?)\b",
        " ",
        text or "",
        flags=re.IGNORECASE,
    )
    if re.search(r"\b(?:igcse|cambridge)\b", src, re.IGNORECASE):
        return "IGCSE"
    for curr in ("CBSE", "ISC", "ICSE", "IB", "A-Levels", "Common Core", "ACT", "JEE", "NEET", "GRE", "GMAT", "AP", "State Board"):
        if re.search(rf"\b{re.escape(curr)}\b", src, re.IGNORECASE):
            return curr
    return "General"


def infer_grade(text: str, explicit_grade: str = "") -> str:
    if explicit_grade and str(explicit_grade).strip() and str(explicit_grade).strip().lower() != "general":
        return str(explicit_grade).strip()
    src = text or ""
    m = re.search(r"\b(?:grade|class)\s*(9|10|11|12|[1-8])\b", src, re.IGNORECASE)
    if m:
        return f"Grade {m.group(1)}"
    if re.search(r"\b(postgraduate|master'?s?|mba|phd|gre|gmat)\b", src, re.IGNORECASE):
        return "Postgraduate"
    if re.search(r"\b(undergraduate|bachelor'?s?|b\.?tech|b\.?s\.?)\b", src, re.IGNORECASE):
        return "Undergraduate"
    return "General"


def extract_path_context(doc: Optional[Dict[str, Any]]) -> Dict[str, str]:
    """Extracts non-hardcoded curriculum, grade, stream, and subject from path metadata."""
    if not doc or not isinstance(doc, dict):
        return {"curriculum": "", "grade": "", "stream": "", "subject": ""}
    prof = doc.get("profile") if isinstance(doc.get("profile"), dict) else {}
    pos_text = " ".join(
        str(x) for x in (doc.get("current_position"), doc.get("target_goal")) if x
    )
    explicit_curr = str(prof.get("curriculum") or doc.get("curriculum") or "").strip()
    explicit_grade = str(prof.get("grade") or doc.get("grade") or "").strip()
    curr = explicit_curr if (explicit_curr and explicit_curr.lower() != "general") else infer_curriculum(pos_text)
    grade = explicit_grade if (explicit_grade and explicit_grade.lower() != "general") else infer_grade(pos_text)
    stream = str(prof.get("stream") or doc.get("stream") or "").strip()
    subj = str(prof.get("subject") or doc.get("subject") or "").strip()
    return {
        "curriculum": "" if curr == "General" else curr,
        "grade": "" if grade == "General" else grade,
        "stream": stream,
        "subject": "" if subj.lower() == "general" else subj,
    }


class StepIntelligenceClassifier:
    """
    Deterministic classifier mapping any NaaviVerse path step to its exact
    learning-intelligence policy.
    """

    def classify(
        self,
        title: str,
        description: str = "",
        category: str = "academic",
        sub_segment: str = "",
        curriculum: str = "",
        grade: str = "",
        subject: str = "",
        objectives: Optional[List[Dict[str, Any]]] = None,
    ) -> StepClassifyResponse:
        cat = (category or "academic").strip().lower()
        sub = (sub_segment or "").strip().lower()
        combined = f"{title} {description}".strip()

        resolved_curr = infer_curriculum(combined, curriculum)
        resolved_grade = infer_grade(combined, grade)
        resolved_subj = infer_subject(combined, subject)

        matched_obj_ids: List[str] = []
        matched_skill_ids: List[str] = []
        for obj in objectives or []:
            matched_obj_ids.append(obj["objective_id"])
            for sid in obj.get("skill_ids") or []:
                if sid not in matched_skill_ids:
                    matched_skill_ids.append(sid)

        # 1. Strict domain boundary: non_academic counselling/mental health NEVER gets graded quizzes
        if (
            cat in ("non_academic", "non-academic", "counselling", "mental_health")
            or "counselling" in sub
            or "mental" in sub
            or _COUNSELLING_PATTERNS.search(combined)
        ):
            return StepClassifyResponse(
                step_intelligence_type=StepIntelligenceType.NON_ACADEMIC_COUNSELLING,
                assessment_enabled=False,
                mastery_scoring_enabled=False,
                human_review_required=False,
                required_evidence_types=["other"],
                resolved_curriculum=resolved_curr,
                resolved_grade=resolved_grade,
                resolved_subject="Wellbeing",
            )

        # 2. Administrative / Visa / Logistics milestones NEVER get academic quizzes
        if _ADMIN_PATTERNS.search(combined):
            return StepClassifyResponse(
                step_intelligence_type=StepIntelligenceType.NON_LEARNING_ADMIN,
                assessment_enabled=False,
                mastery_scoring_enabled=False,
                human_review_required=True,
                required_evidence_types=["certificate", "other"],
                resolved_curriculum=resolved_curr,
                resolved_grade=resolved_grade,
                resolved_subject=resolved_subj,
            )

        # 3. Document preparation & University/Scholarship applications: no quiz, human review
        if _DOC_PATTERNS.search(combined):
            return StepClassifyResponse(
                step_intelligence_type=StepIntelligenceType.DOCUMENT_PREP,
                assessment_enabled=False,
                mastery_scoring_enabled=False,
                human_review_required=True,
                required_evidence_types=["transcript", "other"],
                resolved_curriculum=resolved_curr,
                resolved_grade=resolved_grade,
                resolved_subject=resolved_subj,
            )

        if _APP_PATTERNS.search(combined):
            return StepClassifyResponse(
                step_intelligence_type=StepIntelligenceType.UNIVERSITY_APPLICATION,
                assessment_enabled=False,
                mastery_scoring_enabled=False,
                human_review_required=True,
                required_evidence_types=["other"],
                resolved_curriculum=resolved_curr,
                resolved_grade=resolved_grade,
                resolved_subject=resolved_subj,
            )

        # 4. Projects & Practical work: enable skill-check diagnostic when curriculum objectives match
        if _PROJECT_PATTERNS.search(combined):
            has_objs = bool(matched_obj_ids)
            return StepClassifyResponse(
                step_intelligence_type=StepIntelligenceType.PROJECT_PRACTICAL,
                assessment_enabled=has_objs,
                mastery_scoring_enabled=has_objs,
                human_review_required=True,
                required_evidence_types=["portfolio_link", "other"],
                learning_objective_ids=matched_obj_ids,
                skill_ids=matched_skill_ids,
                resolved_curriculum=resolved_curr,
                resolved_grade=resolved_grade,
                resolved_subject=resolved_subj,
            )

        # 5. Interview prep: rubric / mock check (no MCQ mastery quiz unless rubrics attached)
        if _INTERVIEW_PATTERNS.search(combined):
            return StepClassifyResponse(
                step_intelligence_type=StepIntelligenceType.INTERVIEW_PREP,
                assessment_enabled=False,
                mastery_scoring_enabled=False,
                human_review_required=True,
                required_evidence_types=["counselor_attestation", "other"],
                learning_objective_ids=matched_obj_ids,
                skill_ids=matched_skill_ids,
                resolved_curriculum=resolved_curr,
                resolved_grade=resolved_grade,
                resolved_subject=resolved_subj,
            )

        # 5b. Study-habit planning, campus research & generic meta-steps: no academic quiz
        if _META_PLANNING_PATTERNS.search(combined):
            return StepClassifyResponse(
                step_intelligence_type=StepIntelligenceType.DOCUMENT_PREP,
                assessment_enabled=False,
                mastery_scoring_enabled=False,
                human_review_required=False,
                required_evidence_types=["other"],
                learning_objective_ids=[],
                skill_ids=[],
                resolved_curriculum=resolved_curr,
                resolved_grade=resolved_grade,
                resolved_subject=resolved_subj,
                assessment_unavailable_reason=(
                    "This milestone is a study-planning, campus-research, or strategy step "
                    "and does not use academic diagnostic assessments."
                ),
            )

        has_objectives = True if objectives is None else len(matched_obj_ids) > 0
        no_obj_reason = (
            None
            if has_objectives
            else "No mapped academic learning objectives are available for diagnostic assessment on this step."
        )

        # 6. Entrance / Standardized exam prep
        if _EXAM_PATTERNS.search(combined):
            return StepClassifyResponse(
                step_intelligence_type=StepIntelligenceType.ENTRANCE_EXAM_PREP,
                assessment_enabled=has_objectives,
                mastery_scoring_enabled=has_objectives,
                human_review_required=False,
                required_evidence_types=["assessment_report", "score_report"],
                learning_objective_ids=matched_obj_ids,
                skill_ids=matched_skill_ids,
                resolved_curriculum=resolved_curr,
                resolved_grade=resolved_grade,
                resolved_subject=resolved_subj,
                assessment_unavailable_reason=no_obj_reason,
            )

        # 7. Jobs / Practical skill development
        if cat in ("jobs", "practical", "skills"):
            return StepClassifyResponse(
                step_intelligence_type=StepIntelligenceType.SKILL_DEVELOPMENT,
                assessment_enabled=has_objectives,
                mastery_scoring_enabled=has_objectives,
                human_review_required=False,
                required_evidence_types=["assessment_report", "portfolio_link"],
                learning_objective_ids=matched_obj_ids,
                skill_ids=matched_skill_ids,
                resolved_curriculum=resolved_curr,
                resolved_grade=resolved_grade,
                resolved_subject=resolved_subj,
                assessment_unavailable_reason=no_obj_reason,
            )

        # 8. Topic practice vs Subject learning
        step_type = (
            StepIntelligenceType.TOPIC_PRACTICE
            if _PRACTICE_PATTERNS.search(combined)
            else StepIntelligenceType.SUBJECT_LEARNING
        )
        return StepClassifyResponse(
            step_intelligence_type=step_type,
            assessment_enabled=has_objectives,
            mastery_scoring_enabled=has_objectives,
            human_review_required=False,
            required_evidence_types=["assessment_report", "transcript"],
            learning_objective_ids=matched_obj_ids,
            skill_ids=matched_skill_ids,
            resolved_curriculum=resolved_curr,
            resolved_grade=resolved_grade,
            resolved_subject=resolved_subj,
            assessment_unavailable_reason=no_obj_reason,
        )


step_intelligence_classifier = StepIntelligenceClassifier()
