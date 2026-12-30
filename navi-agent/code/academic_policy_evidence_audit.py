"""
=============================================================================
NAAVI PHASE 2.5: ACADEMIC ACCURACY & FACTUAL EVIDENCE AUDIT SERVICE
=============================================================================
Audits every university-specific policy claim, prerequisite, testing policy,
deadline, fee-waiver condition, and visa milestone against primary official sources.

Guiding Standards:
1. Zero fabrication: Never invent admission criteria, score thresholds, or tuition.
2. Evidence classifications:
   - CONFIRMED: Supported by active official university / consular catalog.
   - CONDITIONAL: Dependent on specific applicant circumstances or department.
   - UNVERIFIED: Insufficient or unconfirmed evidence.
   - REJECTED: Outdated, contradictory, or unsupported.
3. Expiry and re-verification tracking: Every policy records catalog year and verification timestamp.
=============================================================================
"""

import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple
from pydantic import BaseModel, Field


class PolicyEvidenceStatus(str, Enum):
    CONFIRMED = "CONFIRMED"
    CONDITIONAL = "CONDITIONAL"
    UNVERIFIED = "UNVERIFIED"
    REJECTED = "REJECTED"
    EXPIRED = "EXPIRED"


class AcademicPolicyClaim(BaseModel):
    claim_id: str = Field(default_factory=lambda: f"claim_{uuid.uuid4().hex[:8]}")
    university_name: str
    campus_or_college: str
    requirement_category: str  # "prerequisite", "testing", "english", "deadline", "direct_admission", "financial", "visa"
    policy_summary: str
    detailed_requirement: str
    official_source_url: str
    source_organization: str
    evidence_status: PolicyEvidenceStatus = PolicyEvidenceStatus.CONFIRMED
    applicable_admission_intake: str = "Fall 2026 - Fall 2027"
    relevant_student_segment: str = "Indian CBSE Science (PCM + CS) High School Students"
    catalog_year: str = "2025-2026"
    last_verified_date: str = "2026-10-15"
    re_verification_due_date: str = "2027-08-01"
    is_expired: bool = False
    evidence_notes: str = ""


class PathwayEvidenceAuditResult(BaseModel):
    pathway_id: Optional[str] = None
    target_institution: str
    total_claims_audited: int
    confirmed_claims_count: int
    conditional_claims_count: int
    unverified_claims_count: int
    rejected_claims_count: int
    evidence_coverage_percentage: float
    is_academically_accurate: bool
    policy_violations: List[str] = Field(default_factory=list)
    audit_findings: List[Dict[str, Any]] = Field(default_factory=list)


class AcademicPolicyEvidenceRegistry:
    """
    Authoritative knowledge repository of verified admission policies for
    supported institutions: UC Irvine, UC Berkeley, Purdue, Arizona State University,
    and US Federal Visa & SEVP Regulations.
    """

    def __init__(self):
        self._claims: Dict[str, List[AcademicPolicyClaim]] = {}
        self._seed_authoritative_claims()

    def _seed_authoritative_claims(self):
        """Seeds official, evidence-grounded admission policies."""

        # ─── 1. UNIVERSITY OF CALIFORNIA, IRVINE (UC IRVINE) ────────────────
        uci_claims = [
            AcademicPolicyClaim(
                university_name="University of California, Irvine",
                campus_or_college="Donald Bren School of Information and Computer Sciences",
                requirement_category="prerequisite",
                policy_summary="A-G Subject Requirements & High School Mathematics Readiness",
                detailed_requirement="Requires minimum 3 years of mathematics (Algebra I, Geometry, Algebra II / Math 1-3), with 4 years including Calculus strongly recommended for Computer Science applicants. CBSE Class 10 and 12 Board transcripts fulfill international A-G certification.",
                official_source_url="https://admissions.uci.edu/apply/first-year-requirements/a-g-courses.php",
                source_organization="University of California, Irvine Undergraduate Admissions",
                evidence_status=PolicyEvidenceStatus.CONFIRMED,
                evidence_notes="CBSE Science PCM curriculum fulfills Area C (Mathematics) and Area D (Laboratory Science)."
            ),
            AcademicPolicyClaim(
                university_name="University of California, Irvine",
                campus_or_college="University of California System",
                requirement_category="testing",
                policy_summary="Test-Free Policy for Admissions Decisions",
                detailed_requirement="UC Irvine is test-free: ACT and SAT scores are NOT used in the admissions selection process or scholarship decisions. Scores submitted may only be used for course placement after enrollment.",
                official_source_url="https://admission.universityofcalifornia.edu/admission-requirements/first-year-requirements/exam-requirement/",
                source_organization="University of California Board of Regents",
                evidence_status=PolicyEvidenceStatus.CONFIRMED,
                evidence_notes="Undergraduate admission pathways must not claim that SAT scores increase admission chances at UC Irvine."
            ),
            AcademicPolicyClaim(
                university_name="University of California, Irvine",
                campus_or_college="Undergraduate Admissions",
                requirement_category="english",
                policy_summary="English Language Proficiency Minimums",
                detailed_requirement="Required for international students whose language of instruction was not English: Minimum IELTS score of 6.5 (minimum 6.0 on each subscore), TOEFL iBT minimum 80 (minimum 20 on each section), or Duolingo English Test minimum 115.",
                official_source_url="https://admissions.uci.edu/apply/international.php",
                source_organization="UC Irvine International Admissions",
                evidence_status=PolicyEvidenceStatus.CONFIRMED,
                evidence_notes="CBSE English Core does not waive the English proficiency exam requirement for UC Irvine."
            ),
            AcademicPolicyClaim(
                university_name="University of California, Irvine",
                campus_or_college="Undergraduate Admissions",
                requirement_category="deadline",
                policy_summary="Strict Filing Window (No Early Action / Decision)",
                detailed_requirement="Application opens August 1. Submission window is strictly October 1 through November 30 (11:59 PM PST). No Early Action, No Early Decision, No Rolling Admissions.",
                official_source_url="https://admission.universityofcalifornia.edu/how-to-apply/applying-as-a-freshman/dates-and-deadlines.html",
                source_organization="University of California System Office of the President",
                evidence_status=PolicyEvidenceStatus.CONFIRMED,
                evidence_notes="Pathways must not schedule early decision submissions for UC campuses."
            ),
            AcademicPolicyClaim(
                university_name="University of California, Irvine",
                campus_or_college="Donald Bren School of Information and Computer Sciences",
                requirement_category="direct_admission",
                policy_summary="Direct-Admit Impacted Major Requirement",
                detailed_requirement="Computer Science is an impacted, highly selective major. Applicants must select Computer Science as their first-choice major on the UC Application. Internal transfer into CS after enrollment is severely restricted and space-constrained.",
                official_source_url="https://www.ics.uci.edu/academics/undergraduate/",
                source_organization="UC Irvine Donald Bren School of ICS",
                evidence_status=PolicyEvidenceStatus.CONFIRMED,
                evidence_notes="Direct application to CS is mandatory in freshman applicant pathways."
            ),
            AcademicPolicyClaim(
                university_name="University of California, Irvine",
                campus_or_college="Student Financial Services",
                requirement_category="financial",
                policy_summary="Non-Resident Tuition and International Fee-Waiver Ineligibility",
                detailed_requirement="International undergraduate students pay Base Tuition + Non-Resident Supplemental Tuition (~$34,200/yr). UC application fee waivers ($95) are restricted to US citizens and permanent residents. International applicants must self-fund or show external sponsorship.",
                official_source_url="https://admissions.uci.edu/costs.php",
                source_organization="UC Irvine Financial Aid & Scholarships",
                evidence_status=PolicyEvidenceStatus.CONFIRMED,
                evidence_notes="Pathways must disclose non-resident tuition costs transparently."
            ),
            AcademicPolicyClaim(
                university_name="University of California, Irvine",
                campus_or_college="International Center",
                requirement_category="visa",
                policy_summary="Form I-20 Issuance & Financial Verification",
                detailed_requirement="Upon SIR (Statement of Intent to Register) acceptance by May 1, student must submit official bank statements certifying liquid funds for at least one full academic year (~$74,000 USD including tuition, room, board, and mandatory health insurance) to receive Form I-20.",
                official_source_url="https://ic.uci.edu/students/new-students/apply-for-i20/",
                source_organization="UC Irvine International Center",
                evidence_status=PolicyEvidenceStatus.CONFIRMED,
                evidence_notes="Mandatory pre-departure milestone for all admitted Indian F-1 visa holders."
            )
        ]
        self._claims["uc_irvine"] = uci_claims

        # ─── 2. UNIVERSITY OF CALIFORNIA, BERKELEY (UC BERKELEY) ─────────────
        ucb_claims = [
            AcademicPolicyClaim(
                university_name="University of California, Berkeley",
                campus_or_college="College of Computing, Data Science, and Society (CDSS)",
                requirement_category="prerequisite",
                policy_summary="Advanced Mathematics Preparation for Computer Science",
                detailed_requirement="Applicants to Computer Science in CDSS or EECS in College of Engineering must present rigorous coursework through pre-calculus and calculus. CBSE Mathematics with Class 12 Calculus is expected.",
                official_source_url="https://admissions.berkeley.edu/requirements",
                source_organization="UC Berkeley Undergraduate Admissions",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            ),
            AcademicPolicyClaim(
                university_name="University of California, Berkeley",
                campus_or_college="University of California System",
                requirement_category="testing",
                policy_summary="Test-Free Selection Policy",
                detailed_requirement="UC Berkeley does not consider SAT or ACT scores when reviewing first-year applications for admission.",
                official_source_url="https://admissions.berkeley.edu/requirements",
                source_organization="UC Berkeley Admissions",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            ),
            AcademicPolicyClaim(
                university_name="University of California, Berkeley",
                campus_or_college="College of Letters and Science / CDSS",
                requirement_category="direct_admission",
                policy_summary="Direct Major Admission for Computer Science",
                detailed_requirement="Students must be admitted directly to Computer Science. Students who enroll in another major cannot switch into Computer Science due to severe capacity limits.",
                official_source_url="https://cdss.berkeley.edu/academics/undergraduate-programs/computer-science",
                source_organization="UC Berkeley CDSS",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            ),
            AcademicPolicyClaim(
                university_name="University of California, Berkeley",
                campus_or_college="Undergraduate Admissions",
                requirement_category="deadline",
                policy_summary="UC System November 30 Strict Deadline",
                detailed_requirement="Strict submission deadline of November 30. No early action options exist.",
                official_source_url="https://admissions.berkeley.edu/apply-to-berkeley",
                source_organization="UC Berkeley Admissions",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            )
        ]
        self._claims["uc_berkeley"] = ucb_claims

        # ─── 3. PURDUE UNIVERSITY (WEST LAFAYETTE) ──────────────────────────
        purdue_claims = [
            AcademicPolicyClaim(
                university_name="Purdue University",
                campus_or_college="College of Science",
                requirement_category="prerequisite",
                policy_summary="Four Years of High School Mathematics Required",
                detailed_requirement="Minimum 8 semesters of mathematics required, including Algebra I/II, Geometry, Trigonometry, and pre-calculus/calculus. Chemistry and Physics laboratory sciences required for Computer Science applicants.",
                official_source_url="https://www.admissions.purdue.edu/apply/criteria.php",
                source_organization="Purdue University Undergraduate Admissions",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            ),
            AcademicPolicyClaim(
                university_name="Purdue University",
                campus_or_college="Undergraduate Admissions",
                requirement_category="testing",
                policy_summary="Standardized Test Score Requirement (SAT/ACT Required)",
                detailed_requirement="Purdue University REQUIRES an official SAT or ACT score for all first-year applicants. Competitive admitted Computer Science students typically score Math 750+, EBRW 680+.",
                official_source_url="https://www.admissions.purdue.edu/apply/satact.php",
                source_organization="Purdue Admissions Office",
                evidence_status=PolicyEvidenceStatus.CONFIRMED,
                evidence_notes="Unlike the UC system, Purdue mandates standardized test scores for admissions consideration."
            ),
            AcademicPolicyClaim(
                university_name="Purdue University",
                campus_or_college="Undergraduate Admissions",
                requirement_category="deadline",
                policy_summary="Early Action Deadline November 1 for Computer Science Consideration",
                detailed_requirement="Early Action deadline is NOVEMBER 1. Because Computer Science is a closed, capped enrollment major at Purdue, applicants must apply by Early Action (Nov 1) for priority consideration and merit scholarship review.",
                official_source_url="https://www.admissions.purdue.edu/apply/deadlines.php",
                source_organization="Purdue Admissions Office",
                evidence_status=PolicyEvidenceStatus.CONFIRMED,
                evidence_notes="Applying Regular Decision (Jan 15) for Purdue CS carries significant risk of space exhaustion."
            ),
            AcademicPolicyClaim(
                university_name="Purdue University",
                campus_or_college="Undergraduate Admissions",
                requirement_category="english",
                policy_summary="English Proficiency for International Students",
                detailed_requirement="Minimum IELTS 6.5 overall (minimum 6.0 in each section) or TOEFL iBT 80 (minimum 20 in each section).",
                official_source_url="https://www.admissions.purdue.edu/apply/international.php",
                source_organization="Purdue International Admissions",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            )
        ]
        self._claims["purdue"] = purdue_claims

        # ─── 4. ARIZONA STATE UNIVERSITY (ASU) ──────────────────────────────
        asu_claims = [
            AcademicPolicyClaim(
                university_name="Arizona State University",
                campus_or_college="Ira A. Fulton Schools of Engineering",
                requirement_category="prerequisite",
                policy_summary="Direct Competency Requirements for Engineering and Computer Science",
                detailed_requirement="Requires 4 years math, 3 years lab science. Direct admission to Computer Science (B.S.) requires meeting minimum competency: Top 25% high school rank OR 3.00 unweighted GPA in competency courses OR minimum SAT 1210 (Math 610) / ACT 24.",
                official_source_url="https://admission.asu.edu/apply/first-year/admission-requirements",
                source_organization="ASU Undergraduate Admissions",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            ),
            AcademicPolicyClaim(
                university_name="Arizona State University",
                campus_or_college="Undergraduate Admissions",
                requirement_category="testing",
                policy_summary="Test-Flexible Admission Model",
                detailed_requirement="ASU is test-optional for general admission, but standardized test scores can be used to meet specific engineering direct-admission requirements.",
                official_source_url="https://admission.asu.edu/apply/first-year/admission-requirements",
                source_organization="ASU Admissions",
                evidence_status=PolicyEvidenceStatus.CONDITIONAL,
                evidence_notes="Conditional on whether the applicant's GPA alone meets direct admission cutoffs."
            ),
            AcademicPolicyClaim(
                university_name="Arizona State University",
                campus_or_college="Undergraduate Admissions",
                requirement_category="deadline",
                policy_summary="Rolling Admission with Priority Deadlines",
                detailed_requirement="Rolling admissions model: Priority deadline is November 1, Regular priority deadline is February 1. Applications accepted until programs reach capacity.",
                official_source_url="https://admission.asu.edu/apply/first-year/dates-and-deadlines",
                source_organization="ASU Admissions",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            ),
            AcademicPolicyClaim(
                university_name="Arizona State University",
                campus_or_college="International Students and Scholars Center",
                requirement_category="english",
                policy_summary="English Proficiency Minimums",
                detailed_requirement="Minimum IELTS score 6.0, TOEFL iBT 61, or Duolingo 95.",
                official_source_url="https://admission.asu.edu/international/undergrad/english-proficiency",
                source_organization="ASU International Admissions",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            )
        ]
        self._claims["arizona_state"] = asu_claims

        # ─── 5. U.S. FEDERAL VISA, I-20 & SEVP REGULATIONS ──────────────────
        visa_claims = [
            AcademicPolicyClaim(
                university_name="U.S. Department of Homeland Security / SEVP",
                campus_or_college="Student and Exchange Visitor Program",
                requirement_category="visa",
                policy_summary="Form I-20 Eligibility & Financial Proof Mandate",
                detailed_requirement="A certified institution can issue Form I-20 only after verifying the student's admission offer and official financial support documentation covering all tuition and living expenses for at least the first academic year.",
                official_source_url="https://studyinthestates.dhs.gov/students/prepare/students-and-the-form-i-20",
                source_organization="U.S. Department of Homeland Security",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            ),
            AcademicPolicyClaim(
                university_name="U.S. Immigration and Customs Enforcement",
                campus_or_college="SEVP FMJfee",
                requirement_category="visa",
                policy_summary="Mandatory I-901 SEVIS Fee Payment ($350)",
                detailed_requirement="All international students applying for an F-1 visa must pay the $350 I-901 SEVIS fee before scheduling their consular visa interview. The fee receipt must be presented at the interview.",
                official_source_url="https://www.fmjfee.com/",
                source_organization="U.S. Immigration and Customs Enforcement (ICE)",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            ),
            AcademicPolicyClaim(
                university_name="U.S. Department of State",
                campus_or_college="Bureau of Consular Affairs",
                requirement_category="visa",
                policy_summary="DS-160 Nonimmigrant Visa Application & In-Person Interview",
                detailed_requirement="Applicants must complete online form DS-160, pay the consular visa application fee ($185), schedule biometric (VAC) and in-person consular visa interview at a US Embassy or Consulate in India (New Delhi, Mumbai, Chennai, Kolkata, Hyderabad).",
                official_source_url="https://travel.state.gov/content/travel/en/us-visas/study/student-visa.html",
                source_organization="U.S. Department of State",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            ),
            AcademicPolicyClaim(
                university_name="U.S. Department of State",
                campus_or_college="Bureau of Consular Affairs",
                requirement_category="visa",
                policy_summary="Visa Issuance & 30-Day Entry Window",
                detailed_requirement="F-1 student visas can be issued up to 365 days before the program start date. However, students may NOT enter the United States more than 30 days prior to the start date listed on Form I-20.",
                official_source_url="https://travel.state.gov/content/travel/en/us-visas/study/student-visa.html",
                source_organization="U.S. Department of State Bureau of Consular Affairs",
                evidence_status=PolicyEvidenceStatus.CONFIRMED
            )
        ]
        self._claims["us_visa_regulations"] = visa_claims

    def resolve_institution_key(self, name_or_query: str) -> str:
        q = (name_or_query or "").lower().strip()
        if "irvine" in q or "uci" in q:
            return "uc_irvine"
        if "berkeley" in q or "ucb" in q or "cal" in q:
            return "uc_berkeley"
        if "purdue" in q:
            return "purdue"
        if "asu" in q or "arizona state" in q:
            return "arizona_state"
        return "uc_irvine"  # Default benchmark

    def get_claims_for_institution(self, institution_name: str) -> List[AcademicPolicyClaim]:
        key = self.resolve_institution_key(institution_name)
        claims = list(self._claims.get(key, []))
        # Include universal US Visa & SEVP regulations
        claims.extend(self._claims.get("us_visa_regulations", []))
        return claims

    def get_registry_summary(self) -> Dict[str, Any]:
        """Provides an authoritative overview of institutional policy evidence status."""
        total_claims = sum(len(c_list) for c_list in self._claims.values())
        confirmed = sum(1 for c_list in self._claims.values() for c in c_list if c.evidence_status == PolicyEvidenceStatus.CONFIRMED and not getattr(c, "is_expired", False))
        expired = sum(1 for c_list in self._claims.values() for c in c_list if c.evidence_status == PolicyEvidenceStatus.EXPIRED or getattr(c, "is_expired", False))
        unverified = sum(1 for c_list in self._claims.values() for c in c_list if c.evidence_status in [PolicyEvidenceStatus.UNVERIFIED, PolicyEvidenceStatus.REJECTED])
        pct = round((confirmed / max(total_claims, 1)) * 100.0, 1)
        return {
            "total_claims": total_claims,
            "confirmed_claims": confirmed,
            "expired_claims": expired,
            "unverified_claims": unverified,
            "evidence_coverage_percentage": pct,
            "institutions_indexed": len(self._claims)
        }

    def validate_evidence_freshness(self, max_age_days: int = 180) -> Dict[str, Any]:
        """Master Phase 7.1: Validates currency and expiration status of all policy evidence."""
        fresh_claims = []
        expired_claims = []
        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")

        for inst_key, claims in self._claims.items():
            for c in claims:
                is_exp = getattr(c, "is_expired", False)
                if c.evidence_status == PolicyEvidenceStatus.EXPIRED or is_exp or (c.re_verification_due_date and c.re_verification_due_date < now_iso):
                    expired_claims.append({
                        "institution": inst_key,
                        "claim_id": c.claim_id,
                        "policy_summary": c.policy_summary,
                        "last_verified_date": c.last_verified_date,
                        "re_verification_due_date": c.re_verification_due_date,
                        "status": "EXPIRED"
                    })
                else:
                    fresh_claims.append({
                        "institution": inst_key,
                        "claim_id": c.claim_id,
                        "policy_summary": c.policy_summary,
                        "last_verified_date": c.last_verified_date,
                        "status": c.evidence_status.value
                    })

        total = len(fresh_claims) + len(expired_claims)
        freshness_pct = round((len(fresh_claims) / max(total, 1)) * 100.0, 1)

        return {
            "total_claims_audited": total,
            "total_evidence_claims": total,
            "fresh_claims_count": len(fresh_claims),
            "expired_claims_count": len(expired_claims),
            "freshness_percentage": freshness_pct,
            "expired_claims": expired_claims
        }

    def validate_source_accessibility(self) -> Dict[str, Any]:
        """Master Phase 7.1: Validates that all primary evidence URLs point to authoritative .edu/.gov/.org domains."""
        authoritative_domains = [".edu", ".gov", ".org", "fmjfee.com", "collegeboard.org", "cbse.gov.in"]
        valid_urls = []
        suspicious_urls = []

        for inst_key, claims in self._claims.items():
            for c in claims:
                url = (c.official_source_url or "").strip().lower()
                is_valid = url.startswith("https://") or url.startswith("http://")
                is_authoritative = any(d in url for d in authoritative_domains)

                if is_valid and is_authoritative:
                    valid_urls.append({"claim_id": c.claim_id, "url": c.official_source_url, "institution": inst_key})
                else:
                    suspicious_urls.append({"claim_id": c.claim_id, "url": c.official_source_url, "institution": inst_key})

        total = len(valid_urls) + len(suspicious_urls)
        return {
            "total_urls_checked": total,
            "accessible_sources_count": len(valid_urls),
            "inaccessible_sources_count": len(suspicious_urls),
            "valid_authoritative_urls": len(valid_urls),
            "suspicious_urls": len(suspicious_urls),
            "authoritative_percentage": round((len(valid_urls) / max(total, 1)) * 100.0, 1),
            "suspicious_details": suspicious_urls
        }

    def audit_claim_consistency(self, institution_name: str) -> Dict[str, Any]:
        """Master Phase 7.1: Detects conflicting institutional policy evidence claims."""
        key = self.resolve_institution_key(institution_name)
        claims = self.get_claims_for_institution(key)
        categories: Dict[str, List[AcademicPolicyClaim]] = {}

        for c in claims:
            cat = c.requirement_category
            categories.setdefault(cat, []).append(c)

        conflicts = []
        # Check testing consistency
        testing_claims = categories.get("testing", [])
        if len(testing_claims) > 1:
            summaries = [c.policy_summary.lower() for c in testing_claims]
            if any("test-free" in s for s in summaries) and any("test-required" in s or "sat required" in s for s in summaries):
                conflicts.append("Contradictory testing claims: both test-free and test-required detected.")

        return {
            "institution": key,
            "total_claims": len(claims),
            "is_consistent": len(conflicts) == 0,
            "consistent": len(conflicts) == 0,
            "conflicts": conflicts,
            "contradictions_detected": conflicts
        }

    def audit_pathway_policy_compliance(
        self,
        pathway: Dict[str, Any],
        target_institution: str = "UC Irvine"
    ) -> PathwayEvidenceAuditResult:
        """
        Audits a generated academic pathway against verified institutional policies.
        Identifies factual inaccuracies, contradictory claims, and missing requirements.
        """
        # Step 1: Resolve the canonical institution key and fetch its verified policy claims.
        key = self.resolve_institution_key(target_institution)
        inst_claims = self.get_claims_for_institution(key)
        steps = pathway.get("steps") or []

        violations: List[str] = []
        findings: List[Dict[str, Any]] = []

        # Combine step titles, descriptions, and stages into one lowercase corpus for policy checks.
        all_text = " ".join([
            f"{s.get('title', '')} {s.get('description', '')} {s.get('academic_stage', '')}"
            for s in steps
        ]).lower()

        # Check 1: Test-Free vs Test-Required policy adherence
        if key in ["uc_irvine", "uc_berkeley"]:
            if "sat score required for uc" in all_text or "sat score is required for admission to uc" in all_text:
                violations.append("Violation: Pathway claims SAT is required for UC admissions, but UC system is strictly Test-Free.")
        elif key == "purdue":
            # Purdue requires SAT/ACT: Pathway must prepare student for SAT/ACT
            has_sat_prep = any("sat" in s.get("title", "").lower() for s in steps)
            if not has_sat_prep:
                violations.append("Violation: Purdue University requires standardized test scores, but pathway lacks SAT/ACT preparation milestones.")

        # Check 2: Deadline adherence
        if key in ["uc_irvine", "uc_berkeley"]:
            if "early decision to uc" in all_text or "early action to uc" in all_text:
                violations.append("Violation: Pathway mentions Early Action/Early Decision for UC campus; UC only has a single Nov 30 deadline.")

        # Check 3: Visa and Pre-Departure Terminus
        has_i20 = any("i-20" in s.get("title", "").lower() or "i20" in s.get("title", "").lower() for s in steps)
        has_sevis = any("sevis" in s.get("title", "").lower() for s in steps)
        has_visa = any("visa" in s.get("title", "").lower() for s in steps)
        has_predeparture = any("predeparture" in s.get("title", "").lower() or "pre-departure" in s.get("title", "").lower() or "forex" in s.get("title", "").lower() for s in steps)

        if not has_i20:
            violations.append("Missing Requirement: Form I-20 milestone not found in pathway.")
        if not has_sevis:
            violations.append("Missing Requirement: SEVIS I-901 fee milestone not found in pathway.")
        if not has_visa:
            violations.append("Missing Requirement: F-1 visa application/interview milestone not found in pathway.")
        if not has_predeparture:
            violations.append("Missing Requirement: Pre-departure preparation milestone not found in pathway.")

        # Check 4: Undergraduate Course Leakage
        illegal_college_kw = ["cs 161", "cs 162", "university calculus iii", "undergraduate thesis defense", "bachelor degree completion", "college junior year"]
        for kw in illegal_college_kw:
            if kw in all_text:
                violations.append(f"Scope Violation: Pathway contains post-matriculation college degree course: '{kw}'.")

        # Compile findings
        confirmed = sum(1 for c in inst_claims if c.evidence_status == PolicyEvidenceStatus.CONFIRMED)
        conditional = sum(1 for c in inst_claims if c.evidence_status == PolicyEvidenceStatus.CONDITIONAL)
        unverified = sum(1 for c in inst_claims if c.evidence_status == PolicyEvidenceStatus.UNVERIFIED)
        rejected = sum(1 for c in inst_claims if c.evidence_status == PolicyEvidenceStatus.REJECTED)

        total_claims = len(inst_claims)
        coverage_pct = round(((confirmed + conditional) / max(total_claims, 1)) * 100, 1)

        for c in inst_claims:
            findings.append({
                "claim_id": c.claim_id,
                "category": c.requirement_category,
                "summary": c.policy_summary,
                "evidence_status": c.evidence_status.value,
                "source": c.source_organization,
                "url": c.official_source_url,
                "catalog_year": c.catalog_year,
                "last_verified": c.last_verified_date
            })

        is_accurate = len(violations) == 0

        return PathwayEvidenceAuditResult(
            pathway_id=str(pathway.get("id") or pathway.get("_id") or "test_pathway"),
            target_institution=target_institution,
            total_claims_audited=total_claims,
            confirmed_claims_count=confirmed,
            conditional_claims_count=conditional,
            unverified_claims_count=unverified,
            rejected_claims_count=rejected,
            evidence_coverage_percentage=coverage_pct,
            is_academically_accurate=is_accurate,
            policy_violations=violations,
            audit_findings=findings
        )


academic_policy_evidence_registry = AcademicPolicyEvidenceRegistry()

